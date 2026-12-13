/**
 * Browser-safe PR Autopilot, Stacked-PR Graph & Pre-PR Walkthrough Helpers
 * (`pages/workbench/prAutopilotClient.ts`).
 *
 * Wave 76:
 * - Zero Node.js imports so the workbench bundle stays browser-safe.
 * - Computes topological parent -> child PR stack nodes for visual cascade rebase & merge trains.
 * - Groups changed files into structured architectural walkthroughs for Pre-PR Review & GitHub PR bodies.
 * - Persists per-PR Autopilot toggle preferences in `localStorage` and synthesizes self-healing prompts.
 */

export interface ClientStackPrItem {
  readonly id: number;
  readonly pr_number: number;
  readonly repo_slug: string;
  readonly title: string;
  readonly head_branch: string;
  readonly base_branch: string;
  readonly ci_status: string;
  readonly review_status?: string | null;
  readonly unresolved_comments: number | null;
  readonly state: string;
}

export interface ClientStackedPrNode {
  readonly pr: ClientStackPrItem;
  readonly parentPrNumber: number | null;
  readonly depth: number;
  readonly ready: boolean;
  readonly blockedReason: string | null;
}

export interface ClientWalkthroughGroup {
  readonly layer: 'Backend & API' | 'Workbench UI' | 'Schema & DB' | 'Tests & QA' | 'Docs & Config';
  readonly files: readonly { readonly path: string; readonly insertions: number; readonly deletions: number }[];
  readonly totalInsertions: number;
  readonly totalDeletions: number;
}

export interface ClientPrWalkthrough {
  readonly branch: string;
  readonly totalFiles: number;
  readonly totalInsertions: number;
  readonly totalDeletions: number;
  readonly groups: readonly ClientWalkthroughGroup[];
  readonly riskCallouts: readonly string[];
  readonly markdown: string;
}

const AUTOPILOT_STORAGE_KEY = 'taksal:pr-autopilot-v1';

export function loadAutopilotPrMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(AUTOPILOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function saveAutopilotPrMap(map: Readonly<Record<string, boolean>>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTOPILOT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function buildClientStackedPrGraph(prs: readonly ClientStackPrItem[]): readonly ClientStackedPrNode[] {
  const byHead = new Map<string, ClientStackPrItem>();
  for (const pr of prs) {
    byHead.set(`${pr.repo_slug}::${pr.head_branch}`, pr);
  }

  const depthCache = new Map<number, number>();
  const visiting = new Set<number>();

  const computeDepth = (pr: ClientStackPrItem): number => {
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

  return prs
    .map((pr) => {
      const parent = byHead.get(`${pr.repo_slug}::${pr.base_branch}`);
      const parentPrNumber = parent && parent.id !== pr.id ? parent.pr_number : null;
      const depth = computeDepth(pr);
      let blockedReason: string | null = null;
      if (pr.state === 'draft') blockedReason = 'Draft';
      else if (pr.ci_status === 'failing') blockedReason = 'CI failing';
      else if (pr.review_status === 'changes_requested') blockedReason = 'Changes requested';
      else if ((pr.unresolved_comments ?? 0) > 0) blockedReason = `${pr.unresolved_comments} unresolved`;
      else if (parent && parent.id !== pr.id && (parent.ci_status !== 'passing' || parent.state === 'draft')) {
        blockedReason = `Parent #${parent.pr_number}`;
      }
      return {
        pr,
        parentPrNumber,
        depth,
        ready: blockedReason === null && pr.ci_status === 'passing',
        blockedReason,
      };
    })
    .sort((a, b) => a.depth - b.depth || a.pr.pr_number - b.pr.pr_number);
}

function classifyClientLayer(filePath: string): ClientWalkthroughGroup['layer'] {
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

export function buildClientPrWalkthrough(
  branch: string,
  files: readonly { readonly path: string; readonly insertions: number; readonly deletions: number }[],
): ClientPrWalkthrough {
  const order: readonly ClientWalkthroughGroup['layer'][] = [
    'Backend & API',
    'Workbench UI',
    'Schema & DB',
    'Tests & QA',
    'Docs & Config',
  ];
  const buckets = new Map<
    ClientWalkthroughGroup['layer'],
    { path: string; insertions: number; deletions: number }[]
  >();
  for (const layer of order) buckets.set(layer, []);

  let totalInsertions = 0;
  let totalDeletions = 0;
  for (const f of files) {
    totalInsertions += f.insertions;
    totalDeletions += f.deletions;
    buckets.get(classifyClientLayer(f.path))!.push({
      path: f.path,
      insertions: f.insertions,
      deletions: f.deletions,
    });
  }

  const groups: ClientWalkthroughGroup[] = [];
  for (const layer of order) {
    const list = buckets.get(layer)!;
    if (list.length === 0) continue;
    groups.push({
      layer,
      files: list,
      totalInsertions: list.reduce((s, item) => s + item.insertions, 0),
      totalDeletions: list.reduce((s, item) => s + item.deletions, 0),
    });
  }

  const riskCallouts: string[] = [];
  const hasCore = groups.some((g) => g.layer === 'Backend & API' || g.layer === 'Schema & DB');
  const hasTests = groups.some((g) => g.layer === 'Tests & QA');
  if (hasCore && !hasTests) {
    riskCallouts.push('Backend/Schema files changed with no test updates in this diff.');
  }
  if (totalInsertions + totalDeletions > 600) {
    riskCallouts.push(`Large diff (+${totalInsertions} -${totalDeletions}) — consider splitting into stacked PRs.`);
  }

  const md = [
    `## Architectural Walkthrough (\`${branch}\`)`,
    '',
    `Changed **${files.length} file(s)** (\`+${totalInsertions}\` / \`-${totalDeletions}\`).`,
    '',
    ...groups.flatMap((g) => [
      `### ${g.layer} (${g.files.length} · +${g.totalInsertions} -${g.totalDeletions})`,
      ...g.files.map((f) => `- \`${f.path}\` (+${f.insertions} / -${f.deletions})`),
      '',
    ]),
    ...(riskCallouts.length > 0 ? ['### Review Callouts', ...riskCallouts.map((r) => `- ${r}`), ''] : []),
  ];

  return {
    branch,
    totalFiles: files.length,
    totalInsertions,
    totalDeletions,
    groups,
    riskCallouts,
    markdown: md.join('\n').trim(),
  };
}

export function buildAutopilotHealingPrompt(pr: ClientStackPrItem): string {
  const parts = [
    `Run Self-Healing PR Autopilot for PR #${pr.pr_number} (${pr.repo_slug} · \`${pr.head_branch}\` → \`${pr.base_branch}\`):`,
  ];
  if (pr.ci_status === 'failing') {
    parts.push('- Diagnose and fix failing CI checks on this branch, then verify locally with `npm test` & `npm run check:all`.');
  }
  if ((pr.unresolved_comments ?? 0) > 0) {
    parts.push(`- Inspect and resolve all ${pr.unresolved_comments} actionable unresolved review thread(s) with minimal scoped diffs.`);
  }
  parts.push(
    '- Respect `.taksal/permissions.json` & `.taksal/hooks.json` guardrails.',
    '- Output a concise commit message and PR proof reply citing exact test output.',
  );
  return parts.join('\n');
}
