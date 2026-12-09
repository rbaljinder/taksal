/**
 * Multi-Agent Task DAG, Conflict-Aware Branch Synthesis & Reusable Workflow Templates (`server/workflows.ts`).
 *
 * Wave 20 capabilities:
 * - Topological multi-wave Task DAG planner (`buildTaskDagPlan`) with cycle detection
 * - Pre-flight parallel file collision detector (`detectDagFileCollisions`)
 * - Bounded-concurrency Task DAG executor (`executeTaskDag`) with parent -> child artifact handoff
 * - Conflict-aware worker branch synthesis (`synthesizeWorkerBranches`) with clean merge-abort on conflict
 * - Built-in + repo-native `.taksal/workflows/*.json` template discovery & persistence
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type TaskDagRole = 'researcher' | 'coder' | 'reviewer';

export interface TaskDagNodeInput {
  readonly id: string;
  readonly title: string;
  readonly role: TaskDagRole;
  readonly prompt: string;
  readonly dependsOn?: readonly string[];
  readonly targetFiles?: readonly string[];
  readonly tokenBudget?: number;
}

export interface TaskDagPlan {
  readonly ok: boolean;
  readonly hasCycle: boolean;
  readonly cycleNodeIds: readonly string[];
  readonly waves: readonly (readonly TaskDagNodeInput[])[];
  readonly totalNodes: number;
  readonly collisions: readonly DagFileCollision[];
}

export interface DagFileCollision {
  readonly waveIndex: number;
  readonly file: string;
  readonly taskIds: readonly string[];
}

/** Detect file-ownership collisions between sibling tasks scheduled in the same parallel wave. */
export function detectDagFileCollisions(waves: readonly (readonly TaskDagNodeInput[])[]): readonly DagFileCollision[] {
  const collisions: DagFileCollision[] = [];
  for (let waveIndex = 0; waveIndex < waves.length; waveIndex += 1) {
    const wave = waves[waveIndex]!;
    const ownersByFile = new Map<string, string[]>();
    for (const node of wave) {
      for (const rawFile of node.targetFiles ?? []) {
        const file = rawFile.trim().replace(/^\/+/, '');
        if (!file) continue;
        const list = ownersByFile.get(file) ?? [];
        if (!list.includes(node.id)) list.push(node.id);
        ownersByFile.set(file, list);
      }
    }
    for (const [file, taskIds] of ownersByFile.entries()) {
      if (taskIds.length > 1) {
        collisions.push({ waveIndex, file, taskIds });
      }
    }
  }
  return collisions;
}

/** Compile a list of task nodes into topologically ordered parallel waves (Kahn's algorithm). */
export function buildTaskDagPlan(nodes: readonly TaskDagNodeInput[]): TaskDagPlan {
  if (nodes.length === 0) {
    return { ok: true, hasCycle: false, cycleNodeIds: [], waves: [], totalNodes: 0, collisions: [] };
  }

  const byId = new Map<string, TaskDagNodeInput>();
  for (const n of nodes) {
    const id = n.id.trim();
    if (!id) continue;
    byId.set(id, { ...n, id });
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const id of byId.keys()) {
    inDegree.set(id, 0);
    dependents.set(id, []);
  }

  for (const node of byId.values()) {
    const uniqueDeps = new Set((node.dependsOn ?? []).map((d) => d.trim()).filter((d) => byId.has(d) && d !== node.id));
    inDegree.set(node.id, uniqueDeps.size);
    for (const dep of uniqueDeps) {
      dependents.get(dep)!.push(node.id);
    }
  }

  const waves: TaskDagNodeInput[][] = [];
  const placed = new Set<string>();

  while (placed.size < byId.size) {
    const ready: TaskDagNodeInput[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (!placed.has(id) && deg === 0) {
        ready.push(byId.get(id)!);
      }
    }
    if (ready.length === 0) break;
    ready.sort((a, b) => a.id.localeCompare(b.id));
    waves.push(ready);
    for (const node of ready) {
      placed.add(node.id);
      for (const childId of dependents.get(node.id) ?? []) {
        inDegree.set(childId, Math.max(0, (inDegree.get(childId) ?? 0) - 1));
      }
    }
  }

  const cycleNodeIds = [...byId.keys()].filter((id) => !placed.has(id)).sort();
  const hasCycle = cycleNodeIds.length > 0;
  const collisions = detectDagFileCollisions(waves);

  return {
    ok: !hasCycle,
    hasCycle,
    cycleNodeIds,
    waves,
    totalNodes: byId.size,
    collisions,
  };
}

export interface TaskDagNodeOutcome {
  readonly id: string;
  readonly title: string;
  readonly role: TaskDagRole;
  readonly waveIndex: number;
  readonly status: 'completed' | 'failed' | 'skipped';
  readonly summary: string;
  readonly tokensUsed: number;
  readonly durationMs: number;
}

export interface TaskDagExecutionResult {
  readonly ok: boolean;
  readonly plan: TaskDagPlan;
  readonly outcomes: readonly TaskDagNodeOutcome[];
  readonly totalTokens: number;
  readonly summary: string;
}

/**
 * Execute a compiled Task DAG wave-by-wave in parallel, forwarding parent task summaries
 * to dependent child tasks and short-circuiting downstream dependents if an ancestor fails.
 */
export interface TaskDagProgressEvent {
  readonly type: 'dag_start' | 'wave_start' | 'node_start' | 'node_done' | 'dag_done';
  readonly wavesCount?: number;
  readonly waveIndex?: number;
  readonly node?: {
    readonly id: string;
    readonly title: string;
    readonly role: string;
    readonly waveIndex: number;
    readonly status: 'queued' | 'running' | 'completed' | 'failed' | 'skipped';
    readonly summary?: string;
    readonly tokensUsed?: number;
    readonly durationMs?: number;
  };
  readonly ok?: boolean;
  readonly summary?: string;
}

export async function executeTaskDag(options: {
  readonly nodes: readonly TaskDagNodeInput[];
  readonly onEvent?: (event: TaskDagProgressEvent) => void;
  readonly runTask: (
    node: TaskDagNodeInput,
    upstreamContext: Readonly<Record<string, string>>,
  ) => Promise<{ readonly ok: boolean; readonly summary: string; readonly tokensUsed?: number }>;
}): Promise<TaskDagExecutionResult> {
  const plan = buildTaskDagPlan(options.nodes);
  if (plan.hasCycle) {
    return {
      ok: false,
      plan,
      outcomes: [],
      totalTokens: 0,
      summary: `Cannot execute Task DAG: dependency cycle involving ${plan.cycleNodeIds.join(', ')}.`,
    };
  }

  options.onEvent?.({ type: 'dag_start', wavesCount: plan.waves.length });

  const outcomes: TaskDagNodeOutcome[] = [];
  const summaryById = new Map<string, string>();
  const failedIds = new Set<string>();
  let totalTokens = 0;

  for (let waveIndex = 0; waveIndex < plan.waves.length; waveIndex += 1) {
    const wave = plan.waves[waveIndex]!;
    options.onEvent?.({ type: 'wave_start', waveIndex, wavesCount: plan.waves.length });
    const waveResults = await Promise.all(
      wave.map(async (node): Promise<TaskDagNodeOutcome> => {
        const deps = (node.dependsOn ?? []).map((d) => d.trim());
        const failedDep = deps.find((d) => failedIds.has(d));
        if (failedDep) {
          failedIds.add(node.id);
          const skipped: TaskDagNodeOutcome = {
            id: node.id,
            title: node.title,
            role: node.role,
            waveIndex,
            status: 'skipped',
            summary: `Skipped because dependency "${failedDep}" failed.`,
            tokensUsed: 0,
            durationMs: 0,
          };
          options.onEvent?.({ type: 'node_done', waveIndex, node: skipped });
          return skipped;
        }

        const upstream: Record<string, string> = {};
        for (const dep of deps) {
          const text = summaryById.get(dep);
          if (text) upstream[dep] = text;
        }

        options.onEvent?.({
          type: 'node_start',
          waveIndex,
          node: { id: node.id, title: node.title, role: node.role, waveIndex, status: 'running' },
        });
        const started = Date.now();
        try {
          const res = await options.runTask(node, upstream);
          const tokens = Math.max(0, Math.round(res.tokensUsed ?? 0));
          if (!res.ok) failedIds.add(node.id);
          else summaryById.set(node.id, res.summary);
          const outcome: TaskDagNodeOutcome = {
            id: node.id,
            title: node.title,
            role: node.role,
            waveIndex,
            status: res.ok ? 'completed' : 'failed',
            summary: res.summary.slice(0, 400),
            tokensUsed: tokens,
            durationMs: Math.max(0, Date.now() - started),
          };
          options.onEvent?.({ type: 'node_done', waveIndex, node: outcome });
          return outcome;
        } catch (err) {
          failedIds.add(node.id);
          const failedOutcome: TaskDagNodeOutcome = {
            id: node.id,
            title: node.title,
            role: node.role,
            waveIndex,
            status: 'failed',
            summary: err instanceof Error ? err.message.slice(0, 240) : 'Task execution error',
            tokensUsed: 0,
            durationMs: Math.max(0, Date.now() - started),
          };
          options.onEvent?.({ type: 'node_done', waveIndex, node: failedOutcome });
          return failedOutcome;
        }
      }),
    );

    for (const r of waveResults) {
      totalTokens += r.tokensUsed;
      outcomes.push(r);
    }
  }

  const completedCount = outcomes.filter((o) => o.status === 'completed').length;
  const failedCount = outcomes.filter((o) => o.status === 'failed').length;
  const skippedCount = outcomes.filter((o) => o.status === 'skipped').length;
  const ok = failedCount === 0 && skippedCount === 0;
  const summary = `Task DAG (${plan.waves.length} wave(s)): ${completedCount}/${outcomes.length} completed${failedCount ? `, ${failedCount} failed` : ''}${skippedCount ? `, ${skippedCount} skipped` : ''}${plan.collisions.length ? ` · ${plan.collisions.length} file overlap warning(s)` : ''}.`;
  options.onEvent?.({ type: 'dag_done', ok, summary, wavesCount: plan.waves.length });

  return { ok, plan, outcomes, totalTokens, summary };
}

export interface BranchSynthesisOutcome {
  readonly branch: string;
  readonly status: 'merged' | 'conflict' | 'skipped';
  readonly conflictingFiles: readonly string[];
  readonly message: string;
}

async function runGitSafe(
  cwd: string,
  args: readonly string[],
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  try {
    const res = await execFileAsync('git', [...args], {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: 'Taksal Synthesizer',
        GIT_AUTHOR_EMAIL: 'taksal@local.dev',
        GIT_COMMITTER_NAME: 'Taksal Synthesizer',
        GIT_COMMITTER_EMAIL: 'taksal@local.dev',
      },
    });
    return { exitCode: 0, stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? ''),
    };
  }
}

/**
 * Conflict-aware branch synthesis: creates/checks out an integration branch from `baseBranch`
 * and merges each worker branch cleanly, aborting with exact conflicting files on collision.
 */
export async function synthesizeWorkerBranches(options: {
  readonly repoPath: string;
  readonly baseBranch: string;
  readonly integrationBranch: string;
  readonly workerBranches: readonly string[];
}): Promise<{
  readonly ok: boolean;
  readonly integrationBranch: string;
  readonly outcomes: readonly BranchSynthesisOutcome[];
  readonly summary: string;
}> {
  const root = resolve(options.repoPath);
  const validRef = /^[A-Za-z0-9._/-]+$/;
  if (!validRef.test(options.baseBranch) || !validRef.test(options.integrationBranch)) {
    return {
      ok: false,
      integrationBranch: options.integrationBranch,
      outcomes: [],
      summary: 'Invalid branch name supplied for synthesis.',
    };
  }

  const orig = (await runGitSafe(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
  const status = (await runGitSafe(root, ['status', '--porcelain'])).stdout.trim();
  if (status.length > 0) {
    return {
      ok: false,
      integrationBranch: options.integrationBranch,
      outcomes: [],
      summary: 'Working tree has uncommitted changes; commit or stash before synthesizing worker branches.',
    };
  }

  const checkoutBase = await runGitSafe(root, ['checkout', '-B', options.integrationBranch, options.baseBranch]);
  if (checkoutBase.exitCode !== 0) {
    return {
      ok: false,
      integrationBranch: options.integrationBranch,
      outcomes: [],
      summary: `Failed to create integration branch ${options.integrationBranch}: ${checkoutBase.stderr.slice(0, 160)}`,
    };
  }

  const outcomes: BranchSynthesisOutcome[] = [];
  let allOk = true;

  try {
    for (const branch of options.workerBranches) {
      if (!validRef.test(branch)) {
        outcomes.push({ branch, status: 'skipped', conflictingFiles: [], message: 'Invalid branch name.' });
        continue;
      }
      const merge = await runGitSafe(root, [
        'merge',
        '--no-ff',
        '-m',
        `merge: synthesize ${branch} into ${options.integrationBranch}`,
        branch,
      ]);
      if (merge.exitCode === 0) {
        outcomes.push({
          branch,
          status: 'merged',
          conflictingFiles: [],
          message: `Merged ${branch} cleanly into ${options.integrationBranch}.`,
        });
      } else {
        const uFiles = (await runGitSafe(root, ['diff', '--name-only', '--diff-filter=U'])).stdout
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        await runGitSafe(root, ['merge', '--abort']);
        allOk = false;
        outcomes.push({
          branch,
          status: 'conflict',
          conflictingFiles: uFiles,
          message: `Conflict merging ${branch} (aborted cleanly; ${uFiles.length} file(s) collided).`,
        });
        break;
      }
    }
  } finally {
    if (orig && orig !== 'HEAD' && orig !== options.integrationBranch) {
      await runGitSafe(root, ['checkout', orig]);
    }
  }

  const mergedCount = outcomes.filter((o) => o.status === 'merged').length;
  const conflictCount = outcomes.filter((o) => o.status === 'conflict').length;
  return {
    ok: allOk,
    integrationBranch: options.integrationBranch,
    outcomes,
    summary: `Synthesized ${mergedCount}/${options.workerBranches.length} worker branch(es) into ${options.integrationBranch}${conflictCount ? ` (${conflictCount} conflict aborted)` : ''}.`,
  };
}

export interface WorkflowTemplate {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'builtin' | 'repo';
  readonly filePath?: string;
  readonly nodes: readonly TaskDagNodeInput[];
}

export const BUILTIN_WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    slug: 'fix-ci-and-pr',
    name: 'Fix CI & Open PR',
    description: 'Diagnose failing CI logs, apply minimal fix in worktree, run tests, and review diff.',
    source: 'builtin',
    nodes: [
      { id: 'triage', title: 'Triage CI failure logs', role: 'researcher', prompt: 'Inspect failing CI logs and pinpoint root cause.' },
      { id: 'patch', title: 'Implement minimal fix & test', role: 'coder', prompt: 'Fix the failing check with targeted unit tests.', dependsOn: ['triage'] },
      { id: 'audit', title: 'Grounded Pre-PR Diff Review', role: 'reviewer', prompt: 'Review the diff for regressions, security, and hygiene.', dependsOn: ['patch'] },
    ],
  },
  {
    slug: 'security-audit-patch',
    name: 'Security Audit & Hardening',
    description: 'Scan changed files for secret leaks/unsafe calls, patch findings, and verify tests pass.',
    source: 'builtin',
    nodes: [
      { id: 'scan', title: 'Audit secrets & unsafe primitives', role: 'researcher', prompt: 'Scan repository for credential leaks, injection risks, and missing rel attributes.' },
      { id: 'harden', title: 'Apply security fixes', role: 'coder', prompt: 'Patch all high/medium security findings with regression tests.', dependsOn: ['scan'] },
      { id: 'verify', title: 'Verify security checklist', role: 'reviewer', prompt: 'Confirm zero high-severity findings remain and tests pass.', dependsOn: ['harden'] },
    ],
  },
  {
    slug: 'feature-parallel-swarm',
    name: 'Feature Spec → Parallel Code & Review',
    description: 'Research codebase first, run parallel backend + UI coders on disjoint files, then run unified review.',
    source: 'builtin',
    nodes: [
      { id: 'spec', title: 'Map architecture & contract', role: 'researcher', prompt: 'Map affected files, schema, and API contract.' },
      { id: 'backend', title: 'Implement server logic & tests', role: 'coder', prompt: 'Implement backend modules and unit tests.', dependsOn: ['spec'], targetFiles: ['server/'] },
      { id: 'frontend', title: 'Implement UI surface & E2E', role: 'coder', prompt: 'Implement UI components and keyboard/accessibility polish.', dependsOn: ['spec'], targetFiles: ['pages/'] },
      { id: 'review', title: 'Cross-cutting review & PR proof', role: 'reviewer', prompt: 'Review integrated diff and draft PR verification proof.', dependsOn: ['backend', 'frontend'] },
    ],
  },
];

/** Save a repo-native workflow template to `.taksal/workflows/<slug>.json` (strictly path-contained). */
export async function saveRepoWorkflowTemplate(
  repoPath: string,
  template: {
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly nodes: readonly TaskDagNodeInput[];
  },
): Promise<{ readonly slug: string; readonly filePath: string }> {
  const root = resolve(repoPath);
  const safeSlug = template.slug.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'workflow';
  const dir = resolve(root, '.taksal', 'workflows');
  const outPath = resolve(dir, `${safeSlug}.json`);
  if (!outPath.startsWith(dir + '/')) {
    throw new Error('Workflow template path escapes .taksal/workflows directory.');
  }
  await mkdir(dir, { recursive: true });
  await writeFile(
    outPath,
    `${JSON.stringify({ slug: safeSlug, name: template.name, description: template.description, nodes: template.nodes }, null, 2)}\n`,
    'utf8',
  );
  return { slug: safeSlug, filePath: `.taksal/workflows/${safeSlug}.json` };
}

/** Discover built-in plus repo-native `.taksal/workflows/*.json` templates. */
export async function discoverRepoWorkflowTemplates(repoPath?: string | null): Promise<readonly WorkflowTemplate[]> {
  const out: WorkflowTemplate[] = [...BUILTIN_WORKFLOW_TEMPLATES];
  if (!repoPath || !existsSync(repoPath)) return out;
  const dir = resolve(repoPath, '.taksal', 'workflows');
  if (!existsSync(dir)) return out;
  try {
    const entries = await readdir(dir);
    for (const file of entries.sort()) {
      if (!file.endsWith('.json')) continue;
      const full = resolve(dir, file);
      if (!full.startsWith(dir + '/')) continue;
      try {
        const parsed = JSON.parse(await readFile(full, 'utf8')) as {
          slug?: string;
          name?: string;
          description?: string;
          nodes?: TaskDagNodeInput[];
        };
        if (!parsed.name || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) continue;
        const slug = (parsed.slug || file.replace(/\.json$/, '')).trim();
        const existingIdx = out.findIndex((t) => t.slug === slug);
        const entry: WorkflowTemplate = {
          slug,
          name: parsed.name.trim(),
          description: (parsed.description ?? '').trim(),
          source: 'repo',
          filePath: `.taksal/workflows/${file}`,
          nodes: parsed.nodes,
        };
        if (existingIdx >= 0) out[existingIdx] = entry;
        else out.push(entry);
      } catch {
        // skip malformed template json
      }
    }
  } catch {
    // ignore unreadable directory
  }
  return out;
}
