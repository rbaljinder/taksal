/**
 * Wave 102: Extracted Keyboard-First Diff & Hunk Review Hook
 * (`pages/workbench/useWorkbenchDiffKeyboard.ts`).
 *
 * Handles `j/k` (cycle files), `[/]` (step hunks), `a` (accept/stage hunk or file),
 * `x` (revert hunk), `c` (inline comment), `v` (mark viewed), `s` (stage/unstage file),
 * and `r` (Pre-PR AI diff review).
 */
import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { stepHunkCursor, type FlatHunkEntry } from './dailyWorkflowHelpers.ts';
import type { MainTab, MultiRepoFilePatch, ReviewPane } from './uiPrimitives.tsx';

export interface WorkbenchDiffKeyboardArgs {
  readonly mainTab: MainTab;
  readonly showDiffPane: boolean;
  readonly reviewPane: ReviewPane;
  readonly modalOpen: boolean;
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly flatDiffHunks: readonly FlatHunkEntry[];
  readonly activeHunkCursor: { readonly fileKey: string; readonly hunkIndex: number } | null;
  readonly selectedDiffFile: string | null | undefined;
  readonly stagedFilesByWs: Readonly<Record<number, readonly string[]>>;
  readonly busy: boolean;
  readonly runningAiReview: boolean;
  readonly focusedWorkspaceId: number | undefined;
  readonly setSelectedDiffFile: Dispatch<SetStateAction<string | undefined>>;
  readonly setActiveHunkCursor: Dispatch<SetStateAction<{ readonly fileKey: string; readonly hunkIndex: number } | null>>;
  readonly setCollapsedDiffFiles: Dispatch<SetStateAction<Record<string, boolean>>>;
  readonly setExpandedHunksByFile: Dispatch<SetStateAction<Record<string, boolean>>>;
  readonly setPendingComment: Dispatch<
    SetStateAction<{ readonly workspaceId: number; readonly file: string; readonly line: number; readonly code: string } | null>
  >;
  readonly setCommentBody: Dispatch<SetStateAction<string>>;
  readonly toggleViewedFile: (fileKey: string) => void;
  readonly handleGitHunkOp: (
    workspaceId: number,
    op: 'stage_hunk' | 'revert_hunk',
    patch: string,
  ) => Promise<{ readonly ok?: boolean } | null | undefined>;
  readonly handleGitWorktreeOp: (
    workspaceId: number,
    op: 'stage' | 'unstage',
    opts: { readonly filePath: string },
  ) => Promise<void>;
  readonly handleRunAiDiffReview: () => Promise<void>;
  readonly notify: (tone: 'good' | 'bad' | 'info', message: string) => void;
}

export function useWorkbenchDiffKeyboard(args: WorkbenchDiffKeyboardArgs) {
  const {
    mainTab,
    showDiffPane,
    reviewPane,
    modalOpen,
    multiRepoFilePatches,
    flatDiffHunks,
    activeHunkCursor,
    selectedDiffFile,
    stagedFilesByWs,
    busy,
    runningAiReview,
    focusedWorkspaceId,
    setSelectedDiffFile,
    setActiveHunkCursor,
    setCollapsedDiffFiles,
    setExpandedHunksByFile,
    setPendingComment,
    setCommentBody,
    toggleViewedFile,
    handleGitHunkOp,
    handleGitWorktreeOp,
    handleRunAiDiffReview,
    notify,
  } = args;

  useEffect(() => {
    const onDiffKey = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (mainTab !== 'workspace' || !showDiffPane || reviewPane !== 'diff') return;
      if (modalOpen) return;
      const el = ev.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      const key = ev.key.toLowerCase();
      if (key === 'j' || key === 'k') {
        if (multiRepoFilePatches.length === 0) return;
        ev.preventDefault();
        const curIdx = multiRepoFilePatches.findIndex(
          (f) => f.key === selectedDiffFile || f.path === selectedDiffFile,
        );
        const nextIdx =
          key === 'j'
            ? curIdx < 0 || curIdx >= multiRepoFilePatches.length - 1
              ? 0
              : curIdx + 1
            : curIdx <= 0
              ? multiRepoFilePatches.length - 1
              : curIdx - 1;
        const target = multiRepoFilePatches[nextIdx];
        if (target) {
          setSelectedDiffFile(target.key);
          setActiveHunkCursor(null);
          const cardEl = document.getElementById(`tk-diff-file-${target.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
          cardEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      } else if (ev.key === ']' || ev.key === '[') {
        if (flatDiffHunks.length === 0) return;
        ev.preventDefault();
        const nextHunk = stepHunkCursor(flatDiffHunks, activeHunkCursor, ev.key === ']' ? 1 : -1);
        if (nextHunk) {
          setSelectedDiffFile(nextHunk.fileKey);
          setActiveHunkCursor({ fileKey: nextHunk.fileKey, hunkIndex: nextHunk.hunkIndex });
          setCollapsedDiffFiles((prev) => ({ ...prev, [nextHunk.fileKey]: false }));
          setExpandedHunksByFile((prev) => ({ ...prev, [nextHunk.fileKey]: true }));
          const domId = `tk-hunk-${nextHunk.fileKey.replace(/[^a-zA-Z0-9_-]/g, '_')}-${nextHunk.hunkIndex}`;
          setTimeout(() => {
            document.getElementById(domId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 30);
        }
      } else if (key === 'a' && !busy) {
        const activeHunk = activeHunkCursor
          ? flatDiffHunks.find(
              (h) => h.fileKey === activeHunkCursor.fileKey && h.hunkIndex === activeHunkCursor.hunkIndex,
            )
          : undefined;
        if (activeHunk) {
          ev.preventDefault();
          void handleGitHunkOp(activeHunk.workspaceId, 'stage_hunk', activeHunk.patch).then((out) => {
            if (out?.ok) notify('good', `Accepted hunk ${activeHunk.hunkIndex + 1} in ${activeHunk.filePath}`);
          });
        } else {
          const cur =
            multiRepoFilePatches.find((f) => f.key === selectedDiffFile || f.path === selectedDiffFile) ??
            multiRepoFilePatches[0];
          if (cur) {
            ev.preventDefault();
            void handleGitWorktreeOp(cur.workspaceId, 'stage', { filePath: cur.path });
          }
        }
      } else if (key === 'x' && !busy) {
        const activeHunk = activeHunkCursor
          ? flatDiffHunks.find(
              (h) => h.fileKey === activeHunkCursor.fileKey && h.hunkIndex === activeHunkCursor.hunkIndex,
            )
          : undefined;
        if (activeHunk) {
          ev.preventDefault();
          const ok = typeof window === 'undefined' || window.confirm(`Revert hunk ${activeHunk.hunkIndex + 1} in ${activeHunk.filePath}?`);
          if (ok) {
            void handleGitHunkOp(activeHunk.workspaceId, 'revert_hunk', activeHunk.patch).then((out) => {
              if (out?.ok) notify('info', `Reverted hunk ${activeHunk.hunkIndex + 1} in ${activeHunk.filePath}`);
            });
          }
        }
      } else if (key === 'c') {
        const activeHunk = activeHunkCursor
          ? flatDiffHunks.find(
              (h) => h.fileKey === activeHunkCursor.fileKey && h.hunkIndex === activeHunkCursor.hunkIndex,
            )
          : undefined;
        if (activeHunk) {
          ev.preventDefault();
          setPendingComment({
            workspaceId: activeHunk.workspaceId,
            file: activeHunk.filePath,
            line: activeHunk.newStart,
            code: activeHunk.header,
          });
          setCommentBody('');
        } else {
          const cur =
            multiRepoFilePatches.find((f) => f.key === selectedDiffFile || f.path === selectedDiffFile) ??
            multiRepoFilePatches[0];
          if (cur) {
            ev.preventDefault();
            setPendingComment({ workspaceId: cur.workspaceId, file: cur.path, line: 1, code: '' });
            setCommentBody('');
          }
        }
      } else if (key === 'v') {
        const cur =
          multiRepoFilePatches.find((f) => f.key === selectedDiffFile || f.path === selectedDiffFile) ??
          multiRepoFilePatches[0];
        if (cur) {
          ev.preventDefault();
          toggleViewedFile(cur.key);
        }
      } else if (key === 's' && !busy) {
        const cur =
          multiRepoFilePatches.find((f) => f.key === selectedDiffFile || f.path === selectedDiffFile) ??
          multiRepoFilePatches[0];
        if (cur) {
          ev.preventDefault();
          const isStaged = (stagedFilesByWs[cur.workspaceId] ?? []).includes(cur.path);
          void handleGitWorktreeOp(cur.workspaceId, isStaged ? 'unstage' : 'stage', { filePath: cur.path });
        }
      } else if (key === 'r' && !busy && !runningAiReview && focusedWorkspaceId) {
        ev.preventDefault();
        void handleRunAiDiffReview();
      }
    };
    window.addEventListener('keydown', onDiffKey);
    return () => window.removeEventListener('keydown', onDiffKey);
  }, [
    mainTab,
    showDiffPane,
    reviewPane,
    modalOpen,
    multiRepoFilePatches,
    flatDiffHunks,
    activeHunkCursor,
    selectedDiffFile,
    stagedFilesByWs,
    busy,
    runningAiReview,
    focusedWorkspaceId,
  ]);
}
