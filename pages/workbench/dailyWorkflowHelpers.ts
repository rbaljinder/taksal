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
    const otherSessions = [...bucket.holders.values()].filter(
      (h) => h.sessionId !== activeSessionId,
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
const MAX_SAVED_DRAFTS = 40;

export function parseDraftMap(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        out[k] = v.slice(0, 12_000);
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
  next[key] = text.slice(0, 12_000);
  const keys = Object.keys(next);
  if (keys.length > MAX_SAVED_DRAFTS) {
    for (const oldKey of keys.slice(0, keys.length - MAX_SAVED_DRAFTS)) {
      if (oldKey !== key) delete next[oldKey];
    }
  }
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
