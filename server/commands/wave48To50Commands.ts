/**
 * Waves 48–50 Modular Commands (`server/commands/wave48To50Commands.ts`):
 * - Wave 48.2: `manageRepoPermissions` (`.taksal/permissions.json` allow/ask/deny rules)
 * - Wave 48.3: `manageWorklistTasks` (`.taksal/worklist.json` Autonomous Task Worklist queue)
 * - Wave 49.1: `inspectScopedWorktreeDiff` (`working` | `staged` | `branch_base` diff scopes)
 * - Wave 49.2: `runWorktreeTestSuite` (auto-detected interactive test runner + failure prompt)
 * - Wave 49.3: `findSymbolReferencesCmd` (cross-file symbol reference finder)
 * - Wave 50.3: `generateEngineeringDigest` (daily/weekly Markdown + CSV engineering digest)
 */
import { existsSync } from 'node:fs';
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import { buildEngineeringDigest } from '../digest.ts';
import {
  listKnowledgeDocs,
  removeKnowledgeDoc,
  saveKnowledgeDoc,
  searchKnowledgeDocs,
} from '../knowledgeBase.ts';
import {
  loadRepoPermissionPolicy,
  saveRepoPermissionPolicy,
} from '../permissions.ts';
import {
  buildFixFailingTestPrompt,
  runWorktreeTests,
} from '../testRunner.ts';
import {
  buildWorklistDigestMarkdown,
  enqueueWorklistTask,
  loadWorklistTasks,
  removeWorklistTask,
  updateWorklistTaskStatus,
  type WorklistTaskStatus,
} from '../worklist.ts';
import {
  inspectWorktreeDiff,
  openWorktreeSandbox,
  searchWorktreeFiles,
  shellQuote,
} from '../worktree.ts';
import { home } from './shared.ts';

/** Wave 48.2: Read or save repo-native `.taksal/permissions.json` rules. */
export const manageRepoPermissions = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice(['get', 'save'] as const),
    allow_csv: field.text({ max: 4000, optional: true }),
    ask_csv: field.text({ max: 4000, optional: true }),
    deny_csv: field.text({ max: 4000, optional: true }),
    deny_paths_csv: field.text({ max: 4000, optional: true }),
    sandbox_shell: field.choice(['host', 'os'] as const, { optional: true }),
    sandbox_network: field.choice(['none', 'host'] as const, { optional: true }),
  },
  output: shape({
    policy_json: text({ max: 12_000 }),
    exists_on_disk: bool(),
    file_path: text({ max: 120 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const parseLines = (raw?: string) =>
      raw !== undefined
        ? raw
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (input.action === 'save') {
      const saved = saveRepoPermissionPolicy(record.local_path, {
        ...(input.allow_csv !== undefined ? { allowCommands: parseLines(input.allow_csv) } : {}),
        ...(input.ask_csv !== undefined ? { askCommands: parseLines(input.ask_csv) } : {}),
        ...(input.deny_csv !== undefined ? { denyCommands: parseLines(input.deny_csv) } : {}),
        ...(input.deny_paths_csv !== undefined ? { denyPaths: parseLines(input.deny_paths_csv) } : {}),
        ...(input.sandbox_shell !== undefined ? { sandboxShell: input.sandbox_shell } : {}),
        ...(input.sandbox_network !== undefined ? { sandboxNetwork: input.sandbox_network } : {}),
      });
      return {
        policy: saved,
        existsOnDisk: true,
        filePath: '.taksal/permissions.json',
        message: `Saved repo permission rules to .taksal/permissions.json (${saved.allowCommands.length} allow, ${saved.askCommands.length} ask, ${saved.denyCommands.length} deny, shell=${saved.sandboxShell ?? 'host'}).`,
      };
    }

    const loaded = loadRepoPermissionPolicy(record.local_path);
    return {
      policy: loaded.policy,
      existsOnDisk: loaded.existsOnDisk,
      filePath: loaded.filePath,
      message: loaded.existsOnDisk
        ? `Loaded .taksal/permissions.json for ${record.name}.`
        : `Using safe default permission rules for ${record.name}.`,
    };
  },
  async handle({ prepared }) {
    return {
      policy_json: JSON.stringify(prepared.policy).slice(0, 12_000),
      exists_on_disk: prepared.existsOnDisk,
      file_path: prepared.filePath,
      message: prepared.message.slice(0, 240),
    };
  },
});

/** Wave 48.3 / Wave 53: Manage and autonomously execute repo-native Task Worklist queue (`.taksal/worklist.json`). */
export const manageWorklistTasks = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice(['list', 'add', 'remove', 'update_status', 'digest', 'run_queue'] as const),
    task_id: field.text({ max: 80, optional: true }),
    title: field.text({ max: 140, optional: true }),
    prompt: field.text({ max: 4000, optional: true }),
    branch: field.text({ max: 96, optional: true }),
    source_kind: field.choice(['manual', 'github_issue', 'connector'] as const, { optional: true }),
    status: field.choice(['queued', 'running', 'completed', 'failed', 'paused_budget'] as const, { optional: true }),
    summary: field.text({ max: 320, optional: true }),
    auto_run_tests: field.bool({ optional: true }),
    max_tasks: field.int({ min: 1, max: 20, optional: true }),
    daily_usd_cap: field.number({ min: 0, max: 10_000, optional: true }),
    current_spend_usd: field.number({ min: 0, max: 10_000, optional: true }),
    sandbox_mode: field.choice(['host', 'os', 'docker', 'ssh'] as const, { optional: true }),
    remote_runner_name: field.text({ max: 64, optional: true }),
  },
  output: shape({
    tasks_json: text({ max: 32_000 }),
    digest_markdown: text({ max: 12_000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, now }, input) {
    const stamp = now().toISOString();
    let tasks = loadWorklistTasks(record.local_path);
    let message = `Loaded ${tasks.length} worklist task(s) for ${record.name}.`;

    if (input.action === 'run_queue') {
      const { runAutonomousWorklistBatch } = await import('../worklistRunner.ts');
      const report = await runAutonomousWorklistBatch(record.local_path, record.name, {
        maxTasks: input.max_tasks ?? 3,
        autoRunTests: Boolean(input.auto_run_tests),
        dailyUsdCap: input.daily_usd_cap ?? 0,
        currentSpendUsd: input.current_spend_usd ?? 0,
        sandboxMode: input.sandbox_mode ?? 'host',
        ...(input.remote_runner_name?.trim() ? { remoteRunnerName: input.remote_runner_name.trim() } : {}),
        nowIso: stamp,
      });
      return { tasks: [...report.tasks], digest: report.digestMarkdown, message: report.message };
    }

    if (input.action === 'add') {
      const prompt = input.prompt?.trim() ?? '';
      if (!prompt) refuse('Task prompt is required to add a worklist item.');
      const res = enqueueWorklistTask(
        record.local_path,
        {
          title: input.title?.trim() || prompt.slice(0, 64),
          prompt,
          branch: input.branch?.trim() || undefined,
          source: input.source_kind ?? 'manual',
        },
        stamp,
      );
      tasks = res.all;
      message = `Queued worklist task "${res.created.title}" (${tasks.length} total).`;
    } else if (input.action === 'remove') {
      const tid = input.task_id?.trim() ?? '';
      if (!tid) refuse('task_id is required to remove a worklist item.');
      tasks = removeWorklistTask(record.local_path, tid);
      message = `Removed worklist task ${tid} (${tasks.length} remaining).`;
    } else if (input.action === 'update_status') {
      const tid = input.task_id?.trim() ?? '';
      if (!tid) refuse('task_id is required to update worklist status.');
      tasks = updateWorklistTaskStatus(
        record.local_path,
        tid,
        {
          ...(input.status ? { status: input.status as WorklistTaskStatus } : {}),
          ...(input.summary ? { summary: input.summary.trim() } : {}),
        },
        stamp,
      );
      message = `Updated worklist task ${tid} → ${input.status ?? 'updated'}.`;
    }

    const digest = buildWorklistDigestMarkdown(record.name, tasks);
    return { tasks, digest, message };
  },
  async handle({ prepared }) {
    return {
      tasks_json: JSON.stringify(prepared.tasks).slice(0, 32_000),
      digest_markdown: prepared.digest.slice(0, 12_000),
      count: prepared.tasks.length,
      message: prepared.message.slice(0, 240),
    };
  },
});

/** Wave 49.1: Inspect worktree diff by scope (`working` | `staged` | `branch_base`). */
export const inspectScopedWorktreeDiff = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['workspace'],
  write: [],
  input: {
    scope: field.choice(['working', 'staged', 'branch_base'] as const),
  },
  output: shape({
    scope: text({ max: 24 }),
    unified_diff: text({ max: 65_000 }),
    files_changed: int(),
    insertions: int(),
    deletions: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    if (!existsSync(record.worktree_path)) {
      return {
        scope: input.scope,
        unifiedDiff: '',
        filesChanged: 0,
        insertions: 0,
        deletions: 0,
        message: 'Worktree is not materialized on disk.',
      };
    }

    if (input.scope === 'working') {
      const live = await inspectWorktreeDiff(record.worktree_path);
      return {
        scope: 'working',
        unifiedDiff: live.unifiedDiff,
        filesChanged: live.filesChanged,
        insertions: live.insertions,
        deletions: live.deletions,
        message: `Working tree: ${live.filesChanged} file(s) (+${live.insertions}/-${live.deletions}).`,
      };
    }

    const sandbox = openWorktreeSandbox(record.worktree_path);
    const base = record.base_branch?.trim() || 'main';
    const diffCmd =
      input.scope === 'staged'
        ? 'git diff --cached --unified=3'
        : `git diff ${shellQuote(`${base}...HEAD`)} --unified=3`;
    const statCmd =
      input.scope === 'staged'
        ? 'git diff --cached --numstat'
        : `git diff ${shellQuote(`${base}...HEAD`)} --numstat`;

    const [diffRes, statRes] = await Promise.all([sandbox.exec(diffCmd), sandbox.exec(statCmd)]);
    let filesChanged = 0;
    let insertions = 0;
    let deletions = 0;
    for (const line of (statRes.stdout ?? '').split('\n')) {
      const parts = line.trim().split('\t');
      if (parts.length >= 3) {
        filesChanged += 1;
        insertions += Number.parseInt(parts[0] ?? '0', 10) || 0;
        deletions += Number.parseInt(parts[1] ?? '0', 10) || 0;
      }
    }
    const label = input.scope === 'staged' ? 'Staged index' : `Branch vs ${base}`;
    return {
      scope: input.scope,
      unifiedDiff: (diffRes.stdout ?? '').slice(0, 64_000),
      filesChanged,
      insertions,
      deletions,
      message: `${label}: ${filesChanged} file(s) (+${insertions}/-${deletions}).`,
    };
  },
  async handle({ prepared }) {
    return {
      scope: prepared.scope,
      unified_diff: prepared.unifiedDiff.slice(0, 65_000),
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
      message: prepared.message.slice(0, 240),
    };
  },
});

/** Wave 49.2: Run auto-detected test suite or single test file inside a worktree. */
export const runWorktreeTestSuite = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['workspace'],
  write: [],
  input: {
    target_file: field.text({ max: 240, optional: true }),
  },
  output: shape({
    ok: bool(),
    framework: text({ max: 32 }),
    command: text({ max: 240 }),
    passed_count: int(),
    failed_count: int(),
    skipped_count: int(),
    duration_ms: int(),
    cases_json: text({ max: 24_000 }),
    failure_excerpt: text({ max: 4_000 }),
    fix_prompt: text({ max: 4_000 }),
    summary: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    if (!existsSync(record.worktree_path)) {
      refuse('Worktree directory does not exist on disk.');
    }
    const report = await runWorktreeTests(record.worktree_path, {
      targetFile: input.target_file?.trim() || undefined,
      timeoutMs: 60_000,
      workspaceId: record.id,
    });
    const fixPrompt = report.ok
      ? ''
      : buildFixFailingTestPrompt({
          command: report.command,
          failedTestName: report.cases.find((c) => c.status === 'failed')?.name,
          failureExcerpt: report.failureExcerpt,
        });
    return { report, fixPrompt };
  },
  async handle({ prepared }) {
    const r = prepared.report;
    return {
      ok: r.ok,
      framework: r.framework,
      command: r.command.slice(0, 240),
      passed_count: r.passedCount,
      failed_count: r.failedCount,
      skipped_count: r.skippedCount,
      duration_ms: r.durationMs,
      cases_json: JSON.stringify(r.cases).slice(0, 24_000),
      failure_excerpt: r.failureExcerpt.slice(0, 4_000),
      fix_prompt: prepared.fixPrompt.slice(0, 4_000),
      summary: r.summary.slice(0, 280),
    };
  },
});

/** Wave 49.3: Find cross-file callers/references for a symbol in the active worktree. */
export const findSymbolReferencesCmd = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['workspace'],
  write: [],
  input: {
    symbol: field.text({ min: 2, max: 120 }),
  },
  output: shape({
    symbol: text({ max: 120 }),
    matches_json: text({ max: 24_000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const sym = input.symbol.trim();
    if (!existsSync(record.worktree_path)) {
      return { sym, matches: [], message: 'Worktree path not available on disk.' };
    }
    const report = await searchWorktreeFiles(record.worktree_path, sym, { maxHits: 40 });
    return {
      sym,
      matches: report.hits.map((h) => ({ path: h.path, line: h.line, preview: h.preview.trim().slice(0, 180) })),
      message: `Found ${report.hits.length} reference(s) to "${sym}".`,
    };
  },
  async handle({ prepared }) {
    return {
      symbol: prepared.sym.slice(0, 120),
      matches_json: JSON.stringify(prepared.matches).slice(0, 24_000),
      count: prepared.matches.length,
      message: prepared.message.slice(0, 240),
    };
  },
});

/** Wave 50.3: Generate structured Markdown + CSV Engineering Digest report. */
export const generateEngineeringDigest = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['session', 'github_pr', 'verification_run'] } as const,
  read: ['repository', 'session', 'github_pr', 'verification_run'],
  write: [],
  input: {
    window_days: field.int({ min: 1, max: 90, optional: true }),
  },
  output: shape({
    digest_json: text({ max: 24_000 }),
    markdown: text({ max: 16_000 }),
    csv: text({ max: 4_000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ sources, now }, input) {
    const windowDays = input.window_days ?? 7;
    const [sessions, prs, vruns] = await Promise.all([
      sources.taksal.session.where(),
      sources.taksal.github_pr.where(),
      sources.taksal.verification_run.where(),
    ]);
    const report = buildEngineeringDigest({
      windowDays,
      generatedAtIso: now().toISOString(),
      sessions: sessions.map((s) => ({
        title: s.title,
        status: s.status,
        tokensUsed: s.tokens_used ?? 0,
        cachedTokens: s.cached_tokens ?? 0,
        estimatedCostUsd: s.estimated_cost_usd ?? 0,
        updatedAt: s.updated_at,
      })),
      prs: prs.map((p) => ({
        repoSlug: p.repo_slug,
        prNumber: p.pr_number,
        title: p.title,
        state: p.state,
        ciStatus: p.ci_status,
      })),
      verifications: vruns.map((v) => ({
        status: v.status,
        passedChecks: v.passed_checks ?? 0,
        totalChecks: v.total_checks ?? 0,
      })),
    });
    return { report };
  },
  async handle({ prepared }) {
    return {
      digest_json: JSON.stringify(prepared.report).slice(0, 24_000),
      markdown: prepared.report.markdown.slice(0, 16_000),
      csv: prepared.report.csv.slice(0, 4_000),
      message: `Generated ${prepared.report.windowDays}d engineering digest (${prepared.report.totalSessions} sessions, ${prepared.report.verifyPassRatePct}% verify pass rate).`,
    };
  },
});

/** Wave 55.2 (Mistri 1.12.0): Manage `.taksal/knowledge/` docs (`.md`/`.txt`/`.pdf`) and search with numbered citations. */
export const manageKnowledgeBase = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice(['list', 'save', 'remove', 'search'] as const),
    filename: field.text({ max: 120, optional: true }),
    text_content: field.text({ max: 60_000, optional: true }),
    base64_content: field.text({ max: 65_536, optional: true }),
    query: field.text({ max: 200, optional: true }),
  },
  output: shape({
    docs_json: text({ max: 32_000 }),
    citations_json: text({ max: 24_000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    if (input.action === 'save') {
      const filename = input.filename?.trim() ?? '';
      if (!filename) refuse('filename is required to save a knowledge document.');
      try {
        const res = saveKnowledgeDoc(record.local_path, {
          filename,
          textContent: input.text_content,
          base64Content: input.base64_content,
        });
        return {
          docs: res.docs,
          citations: [] as readonly unknown[],
          message: `Saved ${res.saved.filename} (${res.saved.charsExtracted.toLocaleString()} chars indexed).`,
        };
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    }
    if (input.action === 'remove') {
      const filename = input.filename?.trim() ?? '';
      if (!filename) refuse('filename is required to remove a knowledge document.');
      const docs = removeKnowledgeDoc(record.local_path, filename);
      return { docs, citations: [] as readonly unknown[], message: `Removed ${filename} (${docs.length} remaining).` };
    }
    if (input.action === 'search') {
      const q = input.query?.trim() ?? '';
      const docs = listKnowledgeDocs(record.local_path);
      const citations = q ? searchKnowledgeDocs(record.local_path, q, 8) : [];
      return {
        docs,
        citations,
        message: q
          ? `Found ${citations.length} knowledge citation(s) for "${q}".`
          : `Loaded ${docs.length} knowledge document(s).`,
      };
    }
    const docs = listKnowledgeDocs(record.local_path);
    return { docs, citations: [] as readonly unknown[], message: `Loaded ${docs.length} knowledge document(s) for ${record.name}.` };
  },
  async handle({ prepared }) {
    return {
      docs_json: JSON.stringify(prepared.docs).slice(0, 32_000),
      citations_json: JSON.stringify(prepared.citations).slice(0, 24_000),
      count: prepared.docs.length,
      message: prepared.message.slice(0, 240),
    };
  },
});

