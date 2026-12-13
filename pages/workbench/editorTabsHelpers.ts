/**
 * Pure Multi-Tab Code Editor, Inline Edit (`⌘I`) Diff & LSP Quick-Fix Helpers
 * (`pages/workbench/editorTabsHelpers.ts`).
 *
 * Wave 78:
 * - Manages open pinned editor tabs (LRU cap, dirty indicators, close fallback, line preservation).
 * - Replaces 1-indexed line slices and produces compact unified diffs for Inline Edit preview/apply.
 * - Steps cleanly across active-file LSP diagnostics (`Prev` / `Next`).
 */

export interface OpenEditorTab {
  readonly workspaceId: number;
  readonly path: string;
  readonly dirty?: boolean;
  readonly lastLine?: number;
}

const MAX_EDITOR_TABS = 8;

export function editorTabKey(workspaceId: number, path: string): string {
  return `${workspaceId}::${path}`;
}

export function upsertOpenEditorTab(
  tabs: readonly OpenEditorTab[],
  incoming: OpenEditorTab,
): readonly OpenEditorTab[] {
  const key = editorTabKey(incoming.workspaceId, incoming.path);
  const existingIdx = tabs.findIndex((t) => editorTabKey(t.workspaceId, t.path) === key);
  if (existingIdx >= 0) {
    return tabs.map((t, i) =>
      i === existingIdx
        ? {
            ...t,
            dirty: incoming.dirty ?? t.dirty,
            lastLine: incoming.lastLine ?? t.lastLine,
          }
        : t,
    );
  }
  const next = [...tabs, incoming];
  if (next.length <= MAX_EDITOR_TABS) return next;
  // Evict oldest clean tab first, otherwise oldest tab
  const cleanIdx = next.findIndex((t) => !t.dirty);
  if (cleanIdx >= 0) {
    return [...next.slice(0, cleanIdx), ...next.slice(cleanIdx + 1)];
  }
  return next.slice(next.length - MAX_EDITOR_TABS);
}

export function closeOpenEditorTab(
  tabs: readonly OpenEditorTab[],
  targetWorkspaceId: number,
  targetPath: string,
): { readonly nextTabs: readonly OpenEditorTab[]; readonly nextActive: OpenEditorTab | null } {
  const key = editorTabKey(targetWorkspaceId, targetPath);
  const idx = tabs.findIndex((t) => editorTabKey(t.workspaceId, t.path) === key);
  if (idx < 0) {
    return { nextTabs: tabs, nextActive: tabs[tabs.length - 1] ?? null };
  }
  const nextTabs = [...tabs.slice(0, idx), ...tabs.slice(idx + 1)];
  const nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
  return { nextTabs, nextActive };
}

/** Replace a 1-indexed inclusive line range `[startLine, endLine]` inside `content`. */
export function applyLineRangeReplacement(
  content: string,
  startLine: number,
  endLine: number,
  replacement: string,
): { readonly nextContent: string; readonly removedLines: readonly string[]; readonly addedLines: readonly string[] } {
  const lines = content.split('\n');
  const safeStart = Math.max(1, Math.min(lines.length || 1, Math.floor(startLine)));
  const safeEnd = Math.max(safeStart, Math.min(lines.length || 1, Math.floor(endLine)));
  const removedLines = lines.slice(safeStart - 1, safeEnd);
  const addedLines = replacement.length === 0 ? [] : replacement.split('\n');
  const nextLines = [...lines.slice(0, safeStart - 1), ...addedLines, ...lines.slice(safeEnd)];
  return {
    nextContent: nextLines.join('\n'),
    removedLines,
    addedLines,
  };
}

/** Build a compact unified diff snippet for Inline Edit (`⌘I`) review before accepting. */
export function buildInlineEditUnifiedDiff(params: {
  readonly path: string;
  readonly startLine: number;
  readonly removedLines: readonly string[];
  readonly addedLines: readonly string[];
}): string {
  const header = [
    `--- a/${params.path}`,
    `+++ b/${params.path}`,
    `@@ -${params.startLine},${params.removedLines.length} +${params.startLine},${params.addedLines.length} @@`,
  ];
  const del = params.removedLines.map((l) => `-${l}`);
  const add = params.addedLines.map((l) => `+${l}`);
  return [...header, ...del, ...add].join('\n');
}

export function stepDiagnosticCursor(
  count: number,
  currentIndex: number,
  direction: 'prev' | 'next',
): number {
  if (count <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= count) return direction === 'prev' ? count - 1 : 0;
  return direction === 'next' ? (currentIndex + 1) % count : (currentIndex - 1 + count) % count;
}
