/**
 * Pure daily-driver workflow helpers (`pages/workbench/dailyWorkflowHelpers.ts`).
 *
 * Zero `server/*` imports — shared between browser UI components and Node unit tests:
 *  - Keyboard-first hunk navigation & review progress calculation
 *  - Cross-session file overlap detection
 *  - Per-session composer draft persistence helpers
 *  - 1-click PR Review & CI-Fix prompt builders
 */

export interface FlatHunkEntry {
  readonly fileKey: string;
  readonly workspaceId: number;
  readonly filePath: string;
  readonly hunkIndex: number;
  readonly totalInFile: number;
  readonly newStart: number;
  readonly header: string;
  readonly patch: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface FilePatchHunkInput {
  readonly key: string;
  readonly workspaceId: number;
  readonly path: string;
  readonly patch: string;
}

export interface ParsedHunkSlice {
  readonly index: number;
  readonly newStart: number;
  readonly header: string;
  readonly patch: string;
  readonly additions: number;
  readonly deletions: number;
}

export function flattenFileHunks(
  files: readonly FilePatchHunkInput[],
  splitFn: (patch: string) => readonly ParsedHunkSlice[],
): FlatHunkEntry[] {
  const flat: FlatHunkEntry[] = [];
  for (const file of files) {
    const hunks = splitFn(file.patch);
    for (const hk of hunks) {
      flat.push({
        fileKey: file.key,
        workspaceId: file.workspaceId,
        filePath: file.path,
        hunkIndex: hk.index,
        totalInFile: hunks.length,
        newStart: hk.newStart,
        header: hk.header,
        patch: hk.patch,
        additions: hk.additions,
        deletions: hk.deletions,
      });
    }
  }
  return flat;
}

export function stepHunkCursor(
  flatHunks: readonly FlatHunkEntry[],
  current: { readonly fileKey: string; readonly hunkIndex: number } | null,
  direction: 1 | -1,
): FlatHunkEntry | null {
  if (flatHunks.length === 0) return null;
  if (!current) {
    return direction === 1 ? flatHunks[0]! : flatHunks[flatHunks.length - 1]!;
  }
  const idx = flatHunks.findIndex(
    (h) => h.fileKey === current.fileKey && h.hunkIndex === current.hunkIndex,
  );
  if (idx < 0) {
    return direction === 1 ? flatHunks[0]! : flatHunks[flatHunks.length - 1]!;
  }
  const nextIdx = (idx + direction + flatHunks.length) % flatHunks.length;
  return flatHunks[nextIdx] ?? null;
}

export function computeReviewProgress(
  fileKeys: readonly string[],
  viewedMap: Readonly<Record<string, boolean>>,
): { readonly viewed: number; readonly total: number; readonly pct: number } {
  const total = fileKeys.length;
  if (total === 0) return { viewed: 0, total: 0, pct: 0 };
  let viewed = 0;
  for (const k of fileKeys) {
    if (viewedMap[k]) viewed += 1;
  }
  return { viewed, total, pct: Math.round((viewed / total) * 100) };
}

export interface SessionWorkspaceOverlapInput {
  readonly sessionId: number;
  readonly sessionTitle: string;
  readonly sessionStatus: string;
  readonly repositoryId: number;
  readonly workspaceId: number;
  readonly branch: string;
  readonly changedPaths: readonly string[];
}

export interface FileOverlapHit {
  readonly repositoryId: number;
  readonly filePath: string;
  readonly otherSessions: readonly {
    readonly sessionId: number;
    readonly sessionTitle: string;
    readonly sessionStatus: string;
    readonly workspaceId: number;
    readonly branch: string;
  }[];
}

/**
 * Finds files currently edited by `activeSessionId` that are ALSO modified in
 * another active session on the same repository (potential merge/edit conflict).
 */
export function computeFileOverlaps(
  activeSessionId: number | null,
  entries: readonly SessionWorkspaceOverlapInput[],
): Record<string, FileOverlapHit> {
  if (activeSessionId == null) return {};
  const byRepoAndPath = new Map<
    string,
    {
      repositoryId: number;
      filePath: string;
      holders: Map<
        number,
        {
          sessionId: number;
          sessionTitle: string;
          sessionStatus: string;
          workspaceId: number;
          branch: string;
        }
      >;
    }
  >();

  for (const entry of entries) {
    for (const rawPath of entry.changedPaths) {
      const filePath = rawPath.trim();
      if (!filePath) continue;
      const key = `${entry.repositoryId}:${filePath}`;
      let bucket = byRepoAndPath.get(key);
      if (!bucket) {
        bucket = { repositoryId: entry.repositoryId, filePath, holders: new Map() };
        byRepoAndPath.set(key, bucket);
      }
      if (!bucket.holders.has(entry.sessionId)) {
        bucket.holders.set(entry.sessionId, {
          sessionId: entry.sessionId,
          sessionTitle: entry.sessionTitle,
          sessionStatus: entry.sessionStatus,
          workspaceId: entry.workspaceId,
          branch: entry.branch,
        });
      }
    }
  }

  const overlaps: Record<string, FileOverlapHit> = {};
  for (const [key, bucket] of byRepoAndPath.entries()) {
    if (!bucket.holders.has(activeSessionId) || bucket.holders.size < 2) continue;
    // Every session in one checkout inherits the same Git patch. That
    // shared snapshot alone is not evidence of competing edits.
    const current = bucket.holders.get(activeSessionId)!;
    const otherSessions = [...bucket.holders.values()].filter(
      h => h.sessionId !== activeSessionId && h.workspaceId !== current.workspaceId,
    );
    if (otherSessions.length > 0) {
      overlaps[key] = {
        repositoryId: bucket.repositoryId,
        filePath: bucket.filePath,
        otherSessions,
      };
    }
  }
  return overlaps;
}

export function extractChangedPathsFromPatch(diffPatch: string | null | undefined): string[] {
  if (!diffPatch) return [];
  const paths = new Set<string>();
  const lines = diffPatch.split('\n');
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      if (m?.[2]) paths.add(m[2].trim());
    } else if (line.startsWith('+++ b/')) {
      const p = line.slice(6).trim();
      if (p && p !== '/dev/null') paths.add(p);
    }
  }
  return [...paths];
}

export const DRAFT_STORAGE_KEY = 'taksal.drafts.v1';

export function parseDraftMap(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function updateDraftMap(
  prev: Readonly<Record<string, string>>,
  sessionId: number,
  text: string,
): Record<string, string> {
  const key = String(sessionId);
  const next: Record<string, string> = { ...prev };
  if (text.trim().length === 0) {
    delete next[key];
    return next;
  }
  next[key] = text;
  return next;
}

export function buildPrReviewAgentPrompt(pr: {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly title: string;
  readonly headBranch: string;
  readonly baseBranch: string;
  readonly unresolvedComments?: number | null;
  readonly ciStatus?: string | null;
}): string {
  return [
    `Review GitHub PR #${pr.prNumber} (${pr.repoSlug}: ${pr.headBranch} -> ${pr.baseBranch}): "${pr.title}".`,
    `Inspect the worktree diff against ${pr.baseBranch}, verify edge cases, regressions, security/typing bugs, and missing tests.`,
    pr.unresolvedComments && pr.unresolvedComments > 0
      ? `Also check the ${pr.unresolvedComments} unresolved review thread(s) and confirm whether each is addressed.`
      : null,
    pr.ciStatus && pr.ciStatus !== 'passing'
      ? `Current CI status is ${pr.ciStatus} — note any root cause visible in the diff.`
      : null,
    `Respond with concise, actionable findings anchored to exact file:line references and a clear Approve / Request Changes recommendation.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildPrFixCiAgentPrompt(pr: {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly title: string;
  readonly headBranch: string;
  readonly baseBranch: string;
  readonly ciLogExcerpt?: string | null;
}): string {
  const lines = [
    `Fix failing CI checks on GitHub PR #${pr.prNumber} (${pr.repoSlug}: ${pr.headBranch} -> ${pr.baseBranch}): "${pr.title}".`,
    `1. Inspect the failing check logs and reproduce the failure locally in this worktree.`,
    `2. Apply the minimal, clean fix without unrelated refactors.`,
    `3. Re-run the failing test/build command to verify it passes and summarize the fix.`,
  ];
  if (pr.ciLogExcerpt && pr.ciLogExcerpt.trim()) {
    lines.push('', '### Failing CI Log Excerpt', '```', pr.ciLogExcerpt.trim().slice(0, 2600), '```');
  }
  return lines.join('\n');
}

export interface ParsedTracebackFrame {
  readonly path: string;
  readonly line: number;
  readonly column?: number;
  readonly label: string;
}

/**
 * Extracts deduplicated repo-relative `file:line` references from pasted JS/TS/Node,
 * Python, Go, or Rust stack traces (ignoring node_modules, stdlib, and system paths).
 */
export function extractTracebackFrames(text: string, maxFrames = 6): ParsedTracebackFrame[] {
  if (!text || text.length < 6) return [];
  const frames: ParsedTracebackFrame[] = [];
  const seen = new Set<string>();

  const pushFrame = (rawPath: string, rawLine: string, rawCol?: string) => {
    if (frames.length >= maxFrames) return;
    let p = rawPath.trim().replace(/^file:\/\//, '').replace(/\\/g, '/');
    p = p.replace(/^\.\//, '');
    if (!p || p.startsWith('node:') || p.includes('node_modules/') || p.startsWith('/usr/') || p.startsWith('/lib/') || p.startsWith('/opt/')) {
      return;
    }
    // Strip leading absolute workspace prefix if present (e.g. /home/user/repo/src/a.ts -> keep relative if contains /src/ or /pages/ etc.)
    if (p.startsWith('/')) {
      const relMatch = p.match(/\/((?:src|pages|server|app|lib|packages|components|tests|scripts|routes|db)\/[^\s:()"']+)$/);
      if (!relMatch?.[1]) return;
      p = relMatch[1];
    }
    if (!/\.[a-zA-Z0-9]{1,8}$/.test(p)) return;
    const line = Number(rawLine);
    if (!Number.isFinite(line) || line <= 0) return;
    const column = rawCol && Number.isFinite(Number(rawCol)) ? Number(rawCol) : undefined;
    const key = `${p}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    frames.push({
      path: p,
      line,
      column,
      label: `${p}:${line}`,
    });
  };

  // 1. Python: File "app/main.py", line 42
  for (const m of text.matchAll(/File\s+"([^"\n]+)",\s*line\s+(\d+)/g)) {
    if (m[1] && m[2]) pushFrame(m[1], m[2]);
  }
  // 2. JS/TS/Node/Go/Rust: (path/file.ts:42:10) or path/file.go:91
  for (const m of text.matchAll(/(?:^|[\s(])([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php|css|html|json|sql)):(\d+)(?::(\d+))?/gm)) {
    if (m[1] && m[2]) pushFrame(m[1], m[2], m[3]);
  }

  return frames;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function buildAutoVerifyFixPrompt(opts: {
  readonly summary: string;
  readonly diagnosticsExcerpt: string;
  readonly attempt: number;
  readonly maxAttempts: number;
}): string {
  return [
    `Auto-Verify self-heal pass (${opts.attempt}/${opts.maxAttempts}): ${opts.summary}`,
    `Fix the errors below minimally without unrelated refactors, then confirm checks pass:`,
    '```',
    opts.diagnosticsExcerpt.trim().slice(0, 2600),
    '```',
  ].join('\n');
}

export interface TurnDiffBadge {
  readonly checkpointId: string;
  readonly filesChanged: number;
  readonly label: string;
}

/**
 * Correlates completed assistant messages with captured worktree checkpoints so each
 * turn displays a crisp clickable diff/checkpoint badge when files were changed.
 */
export function buildTurnDiffLookup(
  checkpoints: readonly {
    readonly id: string;
    readonly createdAt: string;
    readonly filesChanged: number;
    readonly label: string;
  }[],
  messages: readonly {
    readonly id: string | number;
    readonly role: string;
    readonly createdAt?: string;
  }[],
): Record<string, TurnDiffBadge> {
  if (checkpoints.length === 0 || messages.length === 0) return {};
  const assistantMsgs = messages.filter((m) => m.role === 'assistant');
  if (assistantMsgs.length === 0) return {};

  const sortedCps = [...checkpoints]
    .filter((c) => c.filesChanged > 0)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const out: Record<string, TurnDiffBadge> = {};

  for (const cp of sortedCps) {
    const cpMs = Date.parse(cp.createdAt);
    let bestMsg: (typeof assistantMsgs)[number] | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const msg of assistantMsgs) {
      const msgMs = msg.createdAt ? Date.parse(msg.createdAt) : Number.NaN;
      if (Number.isFinite(cpMs) && Number.isFinite(msgMs)) {
        const delta = Math.abs(cpMs - msgMs);
        if (delta < 120_000 && delta < bestDelta) {
          bestDelta = delta;
          bestMsg = msg;
        }
      }
    }
    if (!bestMsg && assistantMsgs.length > 0) {
      bestMsg = assistantMsgs[assistantMsgs.length - 1]!;
    }
    if (bestMsg) {
      out[String(bestMsg.id)] = {
        checkpointId: cp.id,
        filesChanged: cp.filesChanged,
        label: cp.label,
      };
    }
  }
  return out;
}

export interface PromptTemplateUiItem {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly source: 'builtin' | 'workspace' | 'user';
  readonly filePath?: string;
}

/** Client-safe variable expansion for prompt templates (`{{file}}`, `{{branch}}`, `{{repo}}`). */
export function expandPromptTemplateClient(
  body: string,
  vars: { readonly file?: string | null; readonly branch?: string | null; readonly repo?: string | null },
): string {
  const fileVal = vars.file?.trim() || 'the active changes';
  const branchVal = vars.branch?.trim() || 'current branch';
  const repoVal = vars.repo?.trim() || 'this repository';
  return body
    .replace(/\{\{\s*file\s*\}\}/gi, fileVal)
    .replace(/\{\{\s*branch\s*\}\}/gi, branchVal)
    .replace(/\{\{\s*repo\s*\}\}/gi, repoVal);
}

export interface MultiAgentFileOverlapRow {
  readonly file: string;
  readonly sessionIds: readonly number[];
  readonly contested: boolean;
}

/** Build a sorted file-overlap heatmap across racing/parallel candidate sessions (contested files first). */
export function buildMultiAgentOverlapMatrix(
  filesBySession: Readonly<Record<number, readonly string[]>>,
): MultiAgentFileOverlapRow[] {
  const byFile = new Map<string, Set<number>>();
  for (const [sidStr, files] of Object.entries(filesBySession)) {
    const sid = Number(sidStr);
    if (!Number.isFinite(sid)) continue;
    for (const rawFile of files) {
      const f = rawFile.trim();
      if (!f) continue;
      let set = byFile.get(f);
      if (!set) {
        set = new Set<number>();
        byFile.set(f, set);
      }
      set.add(sid);
    }
  }
  return [...byFile.entries()]
    .map(([file, set]) => {
      const sessionIds = [...set].sort((a, b) => a - b);
      return { file, sessionIds, contested: sessionIds.length >= 2 };
    })
    .sort((a, b) => Number(b.contested) - Number(a.contested) || b.sessionIds.length - a.sessionIds.length || a.file.localeCompare(b.file));
}

export interface SpendCapPolicyClient {
  readonly dailyWarnUsd: number;
  readonly dailyHardCapUsd: number;
  readonly repoWarnUsd: number;
  readonly hardPauseEnabled: boolean;
}

export const SPEND_CAP_STORAGE_KEY = 'taksal.spend_cap.v1';

export const DEFAULT_SPEND_CAP_CLIENT: SpendCapPolicyClient = {
  dailyWarnUsd: 5,
  dailyHardCapUsd: 20,
  repoWarnUsd: 3,
  hardPauseEnabled: false,
};

export function loadSpendCapPolicy(): SpendCapPolicyClient {
  if (typeof window === 'undefined') return DEFAULT_SPEND_CAP_CLIENT;
  try {
    const raw = window.localStorage.getItem(SPEND_CAP_STORAGE_KEY);
    if (!raw) return DEFAULT_SPEND_CAP_CLIENT;
    const parsed = JSON.parse(raw) as Partial<SpendCapPolicyClient>;
    const dailyWarnUsd = Number.isFinite(Number(parsed.dailyWarnUsd)) ? Math.max(0.25, Number(parsed.dailyWarnUsd)) : 5;
    const dailyHardCapUsd = Number.isFinite(Number(parsed.dailyHardCapUsd))
      ? Math.max(dailyWarnUsd, Number(parsed.dailyHardCapUsd))
      : 20;
    const repoWarnUsd = Number.isFinite(Number(parsed.repoWarnUsd)) ? Math.max(0.25, Number(parsed.repoWarnUsd)) : 3;
    return {
      dailyWarnUsd,
      dailyHardCapUsd,
      repoWarnUsd,
      hardPauseEnabled: Boolean(parsed.hardPauseEnabled),
    };
  } catch {
    return DEFAULT_SPEND_CAP_CLIENT;
  }
}

export function saveSpendCapPolicy(policy: SpendCapPolicyClient): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPEND_CAP_STORAGE_KEY, JSON.stringify(policy));
  } catch {
    // ignore storage quota errors
  }
}

export function evaluateSpendBudgetClient(opts: {
  readonly policy: SpendCapPolicyClient;
  readonly sessions: readonly {
    readonly repositoryId?: number | null;
    readonly estimatedCostUsd?: number | null;
    readonly updatedAt?: string | null;
    readonly createdAt?: string | null;
  }[];
  readonly activeRepoId?: number | null;
}): {
  readonly todaySpendUsd: number;
  readonly repoSpendUsd: number;
  readonly status: 'ok' | 'warn' | 'exceeded';
  readonly shouldBlockLaunch: boolean;
  readonly headline: string;
} {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  let todaySpendUsd = 0;
  let repoSpendUsd = 0;
  for (const s of opts.sessions) {
    const c = Number(s.estimatedCostUsd ?? 0);
    if (!Number.isFinite(c) || c <= 0) continue;
    const stamp = String(s.updatedAt ?? s.createdAt ?? '');
    if (!stamp || stamp.startsWith(todayPrefix)) todaySpendUsd += c;
    if (opts.activeRepoId != null && s.repositoryId === opts.activeRepoId) repoSpendUsd += c;
  }
  todaySpendUsd = Math.round(todaySpendUsd * 10_000) / 10_000;
  repoSpendUsd = Math.round(repoSpendUsd * 10_000) / 10_000;
  const exceeded = todaySpendUsd >= opts.policy.dailyHardCapUsd;
  const warnDaily = todaySpendUsd >= opts.policy.dailyWarnUsd;
  const warnRepo = repoSpendUsd >= opts.policy.repoWarnUsd;
  const status = exceeded ? 'exceeded' : warnDaily || warnRepo ? 'warn' : 'ok';
  const shouldBlockLaunch = exceeded && opts.policy.hardPauseEnabled;
  const headline = exceeded
    ? `Daily spend cap reached ($${todaySpendUsd.toFixed(2)} / $${opts.policy.dailyHardCapUsd.toFixed(2)})${opts.policy.hardPauseEnabled ? ' · Race/DAG launches paused' : ''}`
    : warnDaily
      ? `Daily spend alert: $${todaySpendUsd.toFixed(2)} today (warn at $${opts.policy.dailyWarnUsd.toFixed(2)})`
      : warnRepo
        ? `Repo spend alert: $${repoSpendUsd.toFixed(2)} on active repo (warn at $${opts.policy.repoWarnUsd.toFixed(2)})`
        : `Spend: $${todaySpendUsd.toFixed(2)} today / $${opts.policy.dailyHardCapUsd.toFixed(2)} cap`;
  return { todaySpendUsd, repoSpendUsd, status, shouldBlockLaunch, headline };
}

/** Wave 44.2 — Build a focused, hunk-scoped Explain or Add Test prompt. */
export function buildHunkAiPrompt(
  kind: 'explain' | 'test',
  input: {
    readonly file: string;
    readonly startLine: number;
    readonly header: string;
    readonly patch: string;
  },
): string {
  const snippet = input.patch.trim().slice(0, 2200);
  if (kind === 'explain') {
    return [
      `Explain this specific hunk in \`${input.file}:${input.startLine}\` (${input.header}):`,
      'Summarize intent, subtle edge cases, and whether any invariant could break. Keep it concise.',
      '```diff',
      snippet,
      '```',
    ].join('\n');
  }
  return [
    `Write a focused unit test covering this exact hunk in \`${input.file}:${input.startLine}\` (${input.header}):`,
    'Cover the happy path plus the main edge case, then run the test file to verify it passes.',
    '```diff',
    snippet,
    '```',
  ].join('\n');
}

/** Wave 44.3 — Resolve direct local imports referenced by an active source file against known worktree files. */
export function extractRelatedImportPaths(
  fileContent: string,
  currentFilePath: string,
  worktreeFiles: readonly string[],
  limit = 4,
): string[] {
  if (!fileContent || !currentFilePath || worktreeFiles.length === 0) return [];
  const fileSet = new Set(worktreeFiles);
  const currentDir = currentFilePath.includes('/')
    ? currentFilePath.slice(0, currentFilePath.lastIndexOf('/'))
    : '';

  const normalizeRel = (baseDir: string, spec: string): string => {
    const parts = (baseDir ? `${baseDir}/${spec}` : spec).split('/');
    const stack: string[] = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') stack.pop();
      else stack.push(p);
    }
    return stack.join('/');
  };

  const specs: string[] = [];
  for (const m of fileContent.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
    if (m[1]) specs.push(m[1]);
  }
  for (const m of fileContent.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    if (m[1]) specs.push(m[1]);
  }

  const out: string[] = [];
  const seen = new Set<string>([currentFilePath]);
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
  for (const rawSpec of specs) {
    if (out.length >= limit) break;
    const base = normalizeRel(currentDir, rawSpec);
    const stem = base.replace(/\.(?:js|mjs|cjs)$/, '');
    for (const candidate of [base, ...exts.map((e) => `${stem}${e}`)]) {
      if (fileSet.has(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        out.push(candidate);
        break;
      }
    }
  }
  return out;
}

export const PALETTE_FRECENCY_KEY = 'taksal.palette_frecency.v1';

export function loadPaletteFrecency(): Record<string, { readonly count: number; readonly lastMs: number }> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PALETTE_FRECENCY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { count?: number; lastMs?: number }>;
    const out: Record<string, { readonly count: number; readonly lastMs: number }> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.count === 'number' && typeof v.lastMs === 'number') {
        out[k] = { count: v.count, lastMs: v.lastMs };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordPaletteFrecency(
  current: Readonly<Record<string, { readonly count: number; readonly lastMs: number }>>,
  id: string,
  nowMs = Date.now(),
): Record<string, { readonly count: number; readonly lastMs: number }> {
  const prev = current[id];
  const next = {
    ...current,
    [id]: { count: (prev?.count ?? 0) + 1, lastMs: nowMs },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PALETTE_FRECENCY_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function rankPaletteItems<T extends { readonly id: string }>(
  items: readonly T[],
  frecency: Readonly<Record<string, { readonly count: number; readonly lastMs: number }>>,
  nowMs = Date.now(),
): T[] {
  const scoreOf = (id: string): number => {
    const entry = frecency[id];
    if (!entry) return 0;
    const ageHours = Math.max(0, (nowMs - entry.lastMs) / 3_600_000);
    const decay = 1 / (1 + ageHours / 24);
    return entry.count * 10 * decay;
  };
  return [...items].sort((a, b) => scoreOf(b.id) - scoreOf(a.id));
}

export interface ParsedGithubUrlRef {
  readonly kind: 'pull' | 'issues';
  readonly owner: string;
  readonly repo: string;
  readonly repoSlug: string;
  readonly number: number;
  readonly url: string;
  readonly label: string;
}

/** Extract unique GitHub PR or Issue URLs pasted into the composer or palette. */
export function extractGithubUrlRefs(text: string, maxItems = 3): ParsedGithubUrlRef[] {
  if (!text || !text.includes('github.com/')) return [];
  const re = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(pull|issues)\/(\d+)\b/g;
  const seen = new Set<string>();
  const out: ParsedGithubUrlRef[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null && out.length < maxItems) {
    const owner = m[1]!;
    const repo = m[2]!;
    const kind = m[3] as 'pull' | 'issues';
    const num = Number(m[4]);
    const key = `${owner}/${repo}/${kind}/${num}`;
    if (seen.has(key) || !Number.isInteger(num) || num <= 0) continue;
    seen.add(key);
    out.push({
      kind,
      owner,
      repo,
      repoSlug: `${owner}/${repo}`,
      number: num,
      url: m[0]!,
      label: kind === 'pull' ? `${owner}/${repo}#${num} (PR)` : `${owner}/${repo}#${num} (Issue)`,
    });
  }
  return out;
}

export function buildGithubUrlPrompt(ref: ParsedGithubUrlRef): string {
  if (ref.kind === 'pull') {
    return [
      `Review GitHub PR ${ref.repoSlug}#${ref.number} (${ref.url}):`,
      `1. Inspect the PR diff, CI check status, and unresolved review threads.`,
      `2. Highlight any correctness, security, or missing-test issues with exact file:line references.`,
      `3. Propose minimal, targeted fixes ready to verify in this worktree.`,
    ].join('\n');
  }
  return [
    `Implement GitHub Issue ${ref.repoSlug}#${ref.number} (${ref.url}):`,
    `1. Read the issue requirements and inspect affected files in the current worktree.`,
    `2. Propose a minimal plan, implement the change cleanly, and add regression tests.`,
    `3. Run verification checks and summarize the diff.`,
  ].join('\n');
}

export interface ReviewThreadPromptItem {
  readonly file_path: string;
  readonly line_number: number;
  readonly body: string;
}

/** Wave 122.2 — Build a single structured prompt to address multiple selected diff/PR review threads in one pass. */
export function buildBatchReviewThreadsPrompt(threads: readonly ReviewThreadPromptItem[]): string {
  if (threads.length === 0) return '';
  const items = threads.slice(0, 20).map((t, idx) => {
    const cleanBody = t.body.trim().replace(/\s+/g, ' ').slice(0, 400);
    return `${idx + 1}. \`${t.file_path}:${t.line_number}\` — ${cleanBody}`;
  });
  return [
    `Address the following ${items.length} review thread${items.length === 1 ? '' : 's'} in this worktree in a single cohesive pass:`,
    '',
    ...items,
    '',
    `For each thread:`,
    `- Apply the minimal, clean fix at the referenced location without unrelated refactors.`,
    `- Run relevant checks/tests to confirm nothing regresses.`,
    `- Summarize how each numbered thread was addressed.`,
  ].join('\n');
}

export interface ZenLayoutSnapshot {
  readonly sidebarMode: 'wide' | 'thin' | 'hidden';
  readonly filesRailOpen: boolean;
  readonly bottomCollapsed: boolean;
}

/** Wave 123.3 — Pure toggle helper for Zen / Focus Mode (`⌘\`) that saves & restores panel layout cleanly. */
export function computeZenModeToggle(
  currentlyZen: boolean,
  currentLayout: ZenLayoutSnapshot,
  savedSnapshot: ZenLayoutSnapshot | null,
): {
  readonly nextZen: boolean;
  readonly nextLayout: ZenLayoutSnapshot;
  readonly nextSaved: ZenLayoutSnapshot | null;
} {
  if (!currentlyZen) {
    return {
      nextZen: true,
      nextLayout: {
        sidebarMode: 'hidden',
        filesRailOpen: false,
        bottomCollapsed: true,
      },
      nextSaved: { ...currentLayout },
    };
  }
  return {
    nextZen: false,
    nextLayout: savedSnapshot ?? {
      sidebarMode: 'wide',
      filesRailOpen: true,
      bottomCollapsed: true,
    },
    nextSaved: null,
  };
}
