/**
 * Self-Healing PR & CI Autopilot + Stacked PR Graph + Pre-PR Walkthrough (`server/prAutopilot.ts`).
 *
 * Wave 76:
 * - Persists per-PR opt-in Autopilot watch configs in `.taksal/autopilot.json`.
 * - Evaluates failing CI checks + unresolved review threads against spend caps & sandbox mode,
 *   producing a deterministic self-healing fix plan and verifiable proof-reply draft.
 * - Computes topological parent -> child Stacked PR graphs for visual cascade rebase & merge trains.
 * - Groups changed files into structured architectural walkthroughs for Pre-PR Review & GitHub PR bodies.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildPrAutoFixPlan, type PrReviewThreadInput } from './prAutoFixer.ts';

export type AutopilotSandboxMode = 'host' | 'docker' | 'ssh';

export interface PrAutopilotRule {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly branch: string;
  readonly enabled: boolean;
  readonly watchCi: boolean;
  readonly watchReviewThreads: boolean;
  readonly sandboxMode: AutopilotSandboxMode;
  readonly maxAutoFixAttempts: number;
  readonly attemptsUsed: number;
  readonly lastStatus: 'idle' | 'ready' | 'plan_queued' | 'blocked_spend_cap' | 'max_attempts';
  readonly lastCheckedAt: string | null;
  readonly lastSummary: string | null;
}

export interface PrAutopilotStateFile {
  readonly version: 1;
  readonly updatedAt: string;
  readonly rules: readonly PrAutopilotRule[];
}

export interface PrAutopilotEvaluation {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly action: 'fix_ci' | 'fix_threads' | 'fix_both' | 'ready' | 'blocked_spend_cap' | 'max_attempts';
  readonly sandboxMode: AutopilotSandboxMode;
  readonly actionableThreads: number;
  readonly failingChecks: readonly string[];
  readonly summary: string;
  readonly scopedPrompt: string | null;
  readonly draftReplyMarkdown: string | null;
}

export interface StackPrInput {
  readonly id: number;
  readonly pr_number: number;
  readonly repo_slug: string;
  readonly title: string;
  readonly head_branch: string;
  readonly base_branch: string;
  readonly ci_status: string;
  readonly review_status: string;
  readonly unresolved_comments: number;
  readonly draft: number;
}

export interface StackedPrNode {
  readonly pr: StackPrInput;
  readonly parentPrNumber: number | null;
  readonly depth: number;
  readonly ready: boolean;
  readonly blockedReason: string | null;
}

export interface WalkthroughLayerGroup {
  readonly layer: 'Backend & API' | 'Workbench UI' | 'Schema & DB' | 'Tests & QA' | 'Docs & Config';
  readonly files: readonly {
    readonly path: string;
    readonly insertions: number;
    readonly deletions: number;
  }[];
  readonly totalInsertions: number;
  readonly totalDeletions: number;
}

export interface StructuredPrWalkthrough {
  readonly branch: string;
  readonly totalFiles: number;
  readonly totalInsertions: number;
  readonly totalDeletions: number;
  readonly groups: readonly WalkthroughLayerGroup[];
  readonly riskCallouts: readonly string[];
  readonly markdown: string;
}

function autopilotFilePath(repoRoot: string): string {
  return resolve(repoRoot, '.taksal', 'autopilot.json');
}

export function loadPrAutopilotState(repoRoot: string): PrAutopilotStateFile {
  const filePath = autopilotFilePath(repoRoot);
  if (!existsSync(filePath)) {
    return { version: 1, updatedAt: new Date().toISOString(), rules: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PrAutopilotStateFile>;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      rules: Array.isArray(parsed.rules) ? parsed.rules : [],
    };
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), rules: [] };
  }
}

export function savePrAutopilotState(repoRoot: string, rules: readonly PrAutopilotRule[]): PrAutopilotStateFile {
  const dir = resolve(repoRoot, '.taksal');
  mkdirSync(dir, { recursive: true });
  const next: PrAutopilotStateFile = {
    version: 1,
    updatedAt: new Date().toISOString(),
    rules,
  };
  writeFileSync(autopilotFilePath(repoRoot), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export function upsertPrAutopilotRule(
  repoRoot: string,
  input: {
    readonly prNumber: number;
    readonly repoSlug: string;
    readonly branch: string;
    readonly enabled: boolean;
    readonly watchCi?: boolean;
    readonly watchReviewThreads?: boolean;
    readonly sandboxMode?: AutopilotSandboxMode;
    readonly maxAutoFixAttempts?: number;
  },
): PrAutopilotStateFile {
  const cur = loadPrAutopilotState(repoRoot);
  const existing = cur.rules.find((r) => r.prNumber === input.prNumber && r.repoSlug === input.repoSlug);
  const updatedRule: PrAutopilotRule = {
    prNumber: input.prNumber,
    repoSlug: input.repoSlug,
    branch: input.branch,
    enabled: input.enabled,
    watchCi: input.watchCi ?? existing?.watchCi ?? true,
    watchReviewThreads: input.watchReviewThreads ?? existing?.watchReviewThreads ?? true,
    sandboxMode: input.sandboxMode ?? existing?.sandboxMode ?? 'host',
    maxAutoFixAttempts: Math.max(1, Math.min(10, input.maxAutoFixAttempts ?? existing?.maxAutoFixAttempts ?? 3)),
    attemptsUsed: existing?.attemptsUsed ?? 0,
    lastStatus: existing?.lastStatus ?? 'idle',
    lastCheckedAt: existing?.lastCheckedAt ?? null,
    lastSummary: existing?.lastSummary ?? null,
  };
  const rest = cur.rules.filter((r) => !(r.prNumber === input.prNumber && r.repoSlug === input.repoSlug));
  return savePrAutopilotState(repoRoot, [updatedRule, ...rest]);
}

/** Evaluate one self-healing autopilot tick for a PR against CI checks, threads, and spend caps. */
export function evaluatePrAutopilotTick(params: {
  readonly rule: PrAutopilotRule;
  readonly ciStatus: string;
  readonly failingChecks?: readonly string[];
  readonly ciLogExcerpt?: string;
  readonly threads?: readonly PrReviewThreadInput[];
  readonly currentSpendUsd?: number;
  readonly dailyUsdCap?: number;
}): PrAutopilotEvaluation {
  const { rule } = params;
  const failingChecks = (params.failingChecks ?? []).filter((c) => c.trim().length > 0);
  const ciFailing = rule.watchCi && (params.ciStatus === 'failing' || failingChecks.length > 0);
  const threadPlan = rule.watchReviewThreads
    ? buildPrAutoFixPlan({
        prNumber: rule.prNumber,
        repoSlug: rule.repoSlug,
        threads: params.threads ?? [],
      })
    : null;
  const hasThreads = Boolean(threadPlan && threadPlan.actionableCount > 0);

  if (!ciFailing && !hasThreads) {
    return {
      prNumber: rule.prNumber,
      repoSlug: rule.repoSlug,
      action: 'ready',
      sandboxMode: rule.sandboxMode,
      actionableThreads: 0,
      failingChecks: [],
      summary: `PR #${rule.prNumber} is clean — CI passing and 0 actionable review threads.`,
      scopedPrompt: null,
      draftReplyMarkdown: null,
    };
  }

  if (
    typeof params.dailyUsdCap === 'number' &&
    params.dailyUsdCap > 0 &&
    typeof params.currentSpendUsd === 'number' &&
    params.currentSpendUsd >= params.dailyUsdCap
  ) {
    return {
      prNumber: rule.prNumber,
      repoSlug: rule.repoSlug,
      action: 'blocked_spend_cap',
      sandboxMode: rule.sandboxMode,
      actionableThreads: threadPlan?.actionableCount ?? 0,
      failingChecks,
      summary: `Autopilot paused for PR #${rule.prNumber}: daily spend $${params.currentSpendUsd.toFixed(2)} reached cap $${params.dailyUsdCap.toFixed(2)}.`,
      scopedPrompt: null,
      draftReplyMarkdown: null,
    };
  }

  if (rule.attemptsUsed >= rule.maxAutoFixAttempts) {
    return {
      prNumber: rule.prNumber,
      repoSlug: rule.repoSlug,
      action: 'max_attempts',
      sandboxMode: rule.sandboxMode,
      actionableThreads: threadPlan?.actionableCount ?? 0,
      failingChecks,
      summary: `Autopilot reached max auto-fix attempts (${rule.attemptsUsed}/${rule.maxAutoFixAttempts}) for PR #${rule.prNumber} — human review required.`,
      scopedPrompt: null,
      draftReplyMarkdown: null,
    };
  }

  const action = ciFailing && hasThreads ? 'fix_both' : ciFailing ? 'fix_ci' : 'fix_threads';
  const promptParts: string[] = [
    `Self-Healing PR Autopilot run for PR #${rule.prNumber} (${rule.repoSlug} · branch \`${rule.branch}\`, sandbox: \`${rule.sandboxMode}\`):`,
  ];

  if (ciFailing) {
    promptParts.push(
      '',
      `### Failing CI Checks (${failingChecks.length || 1})`,
      failingChecks.length > 0 ? failingChecks.map((c) => `- ${c}`).join('\n') : '- CI workflow reported failing status',
    );
    if (params.ciLogExcerpt?.trim()) {
      promptParts.push('', '```', params.ciLogExcerpt.trim().slice(0, 1200), '```');
    }
  }

  if (hasThreads && threadPlan) {
    promptParts.push('', '### Actionable Review Threads', threadPlan.scopedPrompt);
  }

  promptParts.push(
    '',
    'Requirements:',
    '- Respect `.taksal/permissions.json` and `.taksal/hooks.json` guardrails.',
    `- Verify fixes cleanly in \`${rule.sandboxMode}\` sandbox before staging a commit.`,
    '- Summarize exact changed files and test output for the PR proof reply.',
  );

  const summaryText =
    action === 'fix_both'
      ? `Addressed ${failingChecks.length || 1} failing CI check(s) and ${threadPlan?.actionableCount ?? 0} review thread(s) via Taksal PR Autopilot.`
      : action === 'fix_ci'
        ? `Fixed failing CI check(s) (${failingChecks.join(', ') || 'CI'}) and re-verified locally.`
        : `Addressed ${threadPlan?.actionableCount ?? 0} actionable review thread(s) via Taksal PR Autopilot.`;
  const draftReplyMarkdown = [
    summaryText,
    '',
    `- **Commit:** \`pending-commit\``,
    `- **Verification:** Verified in ${rule.sandboxMode} sandbox`,
  ].join('\n');

  return {
    prNumber: rule.prNumber,
    repoSlug: rule.repoSlug,
    action,
    sandboxMode: rule.sandboxMode,
    actionableThreads: threadPlan?.actionableCount ?? 0,
    failingChecks,
    summary:
      action === 'fix_both'
        ? `PR #${rule.prNumber}: queued self-healing plan for CI (${failingChecks.length || 1}) + ${threadPlan?.actionableCount ?? 0} review thread(s).`
        : action === 'fix_ci'
          ? `PR #${rule.prNumber}: queued CI auto-fix plan (${failingChecks.length || 1} failing check).`
          : `PR #${rule.prNumber}: queued review auto-fix plan (${threadPlan?.actionableCount ?? 0} actionable thread(s)).`,
    scopedPrompt: promptParts.join('\n'),
    draftReplyMarkdown,
  };
}

/** Build topological parent -> child Stacked PR graph nodes with depth and gating status. */
export function buildStackedPrGraph(prs: readonly StackPrInput[]): readonly StackedPrNode[] {
  const byHead = new Map<string, StackPrInput>();
  for (const pr of prs) {
    byHead.set(`${pr.repo_slug}::${pr.head_branch}`, pr);
  }

  const depthCache = new Map<number, number>();
  const visiting = new Set<number>();

  const computeDepth = (pr: StackPrInput): number => {
    const cached = depthCache.get(pr.id);
    if (cached !== undefined) return cached;
    if (visiting.has(pr.id)) return 0;
    visiting.add(pr.id);
    const parent = byHead.get(`${pr.repo_slug}::${pr.base_branch}`);
    const d = parent && parent.id !== pr.id ? computeDepth(parent) + 1 : 0;
    visiting.delete(pr.id);
    depthCache.set(pr.id, d);
    return d;
  };

  const nodes: StackedPrNode[] = prs.map((pr) => {
    const parent = byHead.get(`${pr.repo_slug}::${pr.base_branch}`);
    const parentPrNumber = parent && parent.id !== pr.id ? parent.pr_number : null;
    const depth = computeDepth(pr);
    let blockedReason: string | null = null;
    if (pr.draft) blockedReason = 'Draft PR';
    else if (pr.ci_status === 'failing') blockedReason = 'CI failing';
    else if (pr.review_status === 'changes_requested') blockedReason = 'Changes requested';
    else if (pr.unresolved_comments > 0) blockedReason = `${pr.unresolved_comments} unresolved thread(s)`;
    else if (parent && parent.id !== pr.id && (parent.ci_status !== 'passing' || parent.draft)) {
      blockedReason = `Waiting on parent #${parent.pr_number}`;
    }

    return {
      pr,
      parentPrNumber,
      depth,
      ready: blockedReason === null && pr.ci_status === 'passing',
      blockedReason,
    };
  });

  return nodes.sort((a, b) => a.depth - b.depth || a.pr.pr_number - b.pr.pr_number);
}

function classifyWalkthroughLayer(filePath: string): WalkthroughLayerGroup['layer'] {
  const low = filePath.toLowerCase();
  if (low.includes('test') || low.includes('.spec.') || low.includes('qa-e2e')) return 'Tests & QA';
  if (low.endsWith('.sql') || low.includes('migration') || low.includes('schema') || low.includes('resources.ts')) {
    return 'Schema & DB';
  }
  if (
    low.endsWith('.md') ||
    low.endsWith('.json') ||
    low.endsWith('.yml') ||
    low.endsWith('.yaml') ||
    low.startsWith('docs/')
  ) {
    return 'Docs & Config';
  }
  if (low.startsWith('pages/') || low.endsWith('.tsx') || low.endsWith('.css')) return 'Workbench UI';
  return 'Backend & API';
}

/** Group changed worktree files into a structured architectural Pre-PR walkthrough + Markdown body. */
export function buildStructuredPrWalkthrough(params: {
  readonly branch: string;
  readonly files: readonly { readonly path: string; readonly insertions: number; readonly deletions: number }[];
  readonly testSummary?: string | null;
}): StructuredPrWalkthrough {
  const order: readonly WalkthroughLayerGroup['layer'][] = [
    'Backend & API',
    'Workbench UI',
    'Schema & DB',
    'Tests & QA',
    'Docs & Config',
  ];
  const buckets = new Map<
    WalkthroughLayerGroup['layer'],
    { path: string; insertions: number; deletions: number }[]
  >();
  for (const layer of order) buckets.set(layer, []);

  let totalInsertions = 0;
  let totalDeletions = 0;
  for (const f of params.files) {
    totalInsertions += f.insertions;
    totalDeletions += f.deletions;
    buckets.get(classifyWalkthroughLayer(f.path))!.push({
      path: f.path,
      insertions: f.insertions,
      deletions: f.deletions,
    });
  }

  const groups: WalkthroughLayerGroup[] = [];
  for (const layer of order) {
    const list = buckets.get(layer)!;
    if (list.length === 0) continue;
    groups.push({
      layer,
      files: list,
      totalInsertions: list.reduce((acc, item) => acc + item.insertions, 0),
      totalDeletions: list.reduce((acc, item) => acc + item.deletions, 0),
    });
  }

  const riskCallouts: string[] = [];
  const hasBackendOrSchema = groups.some((g) => g.layer === 'Backend & API' || g.layer === 'Schema & DB');
  const hasTests = groups.some((g) => g.layer === 'Tests & QA');
  if (hasBackendOrSchema && !hasTests) {
    riskCallouts.push('Backend/Schema files changed with no test file updates in this diff.');
  }
  if (totalInsertions + totalDeletions > 600) {
    riskCallouts.push(`Large diff (+${totalInsertions} -${totalDeletions}) — consider splitting into stacked PRs.`);
  }

  const md: string[] = [
    `## Architectural Walkthrough (\`${params.branch}\`)`,
    '',
    `Changed **${params.files.length} file(s)** (\`+${totalInsertions}\` / \`-${totalDeletions}\`).`,
    '',
  ];
  for (const g of groups) {
    md.push(`### ${g.layer} (${g.files.length} · +${g.totalInsertions} -${g.totalDeletions})`);
    for (const f of g.files) {
      md.push(`- \`${f.path}\` (+${f.insertions} / -${f.deletions})`);
    }
    md.push('');
  }
  if (riskCallouts.length > 0) {
    md.push('### Review Callouts');
    for (const r of riskCallouts) md.push(`- ${r}`);
    md.push('');
  }
  if (params.testSummary?.trim()) {
    md.push(`### Verification`, `- ${params.testSummary.trim()}`, '');
  }

  return {
    branch: params.branch,
    totalFiles: params.files.length,
    totalInsertions,
    totalDeletions,
    groups,
    riskCallouts,
    markdown: md.join('\n').trim(),
  };
}
