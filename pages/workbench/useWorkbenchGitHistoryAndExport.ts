/**
 * Wave 90: Git Commit History, Blame, Hunk Ops & Replay/Patch Export Hook
 * (`pages/workbench/useWorkbenchGitHistoryAndExport.ts`).
 * Extracted cleanly from `pages/workbench.page.tsx`.
 */
import type { Dispatch, SetStateAction } from 'react';
import { triggerTextDownload } from './useWorkbenchPwaAndResize.ts';

interface GenericOutcome<T = Record<string, unknown>> {
  readonly status?: string;
  readonly output?: T;
  readonly message?: string;
}

interface CommandRunnerLike<TInput = Record<string, unknown>, TOutput = Record<string, unknown>> {
  readonly run: (
    target: { id: number },
    input: TInput,
    opts?: { quiet?: boolean },
  ) => Promise<GenericOutcome<TOutput>>;
}

export interface CommitHistoryItem {
  readonly sha: string;
  readonly shortSha: string;
  readonly subject: string;
  readonly author: string;
  readonly relativeDate: string;
}

export interface SelectedCommitDiffItem {
  readonly sha: string;
  readonly subject: string;
  readonly stat: string;
  readonly patch: string;
}

export interface BlameLineItem {
  readonly line: number;
  readonly shortSha: string;
  readonly author: string;
  readonly date: string;
  readonly summary: string;
}

export interface UseWorkbenchGitHistoryAndExportArgs {
  readonly activeSessionId?: number;
  readonly focusedWorkspace?: { readonly id: number; readonly branch?: string | null };
  readonly loadedFile: { readonly workspaceId: number; readonly path: string } | null;
  readonly blameOpen: boolean;
  readonly multiRepoFilePatches: readonly { readonly patch: string }[];
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly setCommitHistoryOpen: Dispatch<SetStateAction<boolean>>;
  readonly setCommitHistoryLoading: Dispatch<SetStateAction<boolean>>;
  readonly setCommitHistoryList: Dispatch<SetStateAction<readonly CommitHistoryItem[]>>;
  readonly setSelectedCommitDiff: Dispatch<SetStateAction<SelectedCommitDiffItem | null>>;
  readonly setBlameOpen: Dispatch<SetStateAction<boolean>>;
  readonly setBlameLoading: Dispatch<SetStateAction<boolean>>;
  readonly setBlameLines: Dispatch<SetStateAction<readonly BlameLineItem[]>>;
  readonly setStagedFilesByWs: Dispatch<SetStateAction<Record<number, readonly string[]>>>;
  readonly commands: {
    readonly cmdInspectCommitHistory: CommandRunnerLike<{ limit: number }, { readonly commits_json?: string }>;
    readonly cmdInspectCommitDiff: CommandRunnerLike<
      { sha: string },
      { readonly ok: boolean; readonly sha: string; readonly subject: string; readonly stat: string; readonly patch: string; readonly error?: string }
    >;
    readonly cmdRunCommitOp: CommandRunnerLike<
      { op: 'cherry_pick' | 'squash_last'; sha?: string; count?: number },
      { readonly ok: boolean; readonly message: string; readonly commits_json?: string }
    >;
    readonly cmdBlameFile: CommandRunnerLike<
      { path: string },
      { readonly ok: boolean; readonly lines_json?: string; readonly error?: string }
    >;
    readonly cmdGitHunkOp: CommandRunnerLike<
      { op: 'stage_hunk' | 'unstage_hunk' | 'revert_hunk' | 'check_patch' | 'apply_patch'; patch_text: string },
      { readonly ok: boolean; readonly op: string; readonly message: string; readonly staged_files_json: string }
    >;
    readonly cmdExportSessionReplay: CommandRunnerLike<
      { format: 'md' | 'html'; offset: number },
      {
        readonly digest: string;
        readonly content: string;
        readonly next_offset?: number;
        readonly filename: string;
        readonly mime_type: string;
        readonly summary: string;
      }
    >;
  };
}

export function useWorkbenchGitHistoryAndExport(args: UseWorkbenchGitHistoryAndExportArgs) {
  const {
    activeSessionId,
    focusedWorkspace,
    loadedFile,
    blameOpen,
    multiRepoFilePatches,
    notify,
    runAction,
    setCommitHistoryOpen,
    setCommitHistoryLoading,
    setCommitHistoryList,
    setSelectedCommitDiff,
    setBlameOpen,
    setBlameLoading,
    setBlameLines,
    setStagedFilesByWs,
    commands,
  } = args;

  async function handleLoadCommitHistory() {
    if (!focusedWorkspace) return;
    setCommitHistoryOpen(true);
    setCommitHistoryLoading(true);
    try {
      const res = await commands.cmdInspectCommitHistory.run({ id: focusedWorkspace.id }, { limit: 20 });
      if (res.status === 'applied' && res.output) {
        const parsed = JSON.parse(res.output.commits_json || '[]') as CommitHistoryItem[];
        setCommitHistoryList(Array.isArray(parsed) ? parsed : []);
      }
    } catch {
      notify('bad', 'Unable to load commit history.');
    } finally {
      setCommitHistoryLoading(false);
    }
  }

  async function handleInspectCommit(sha: string) {
    if (!focusedWorkspace) return;
    setCommitHistoryLoading(true);
    try {
      const res = await commands.cmdInspectCommitDiff.run({ id: focusedWorkspace.id }, { sha });
      if (res.status === 'applied' && res.output) {
        if (res.output.ok) {
          setSelectedCommitDiff({
            sha: res.output.sha,
            subject: res.output.subject,
            stat: res.output.stat,
            patch: res.output.patch,
          });
        } else {
          notify('bad', res.output.error || 'Could not inspect commit diff.');
        }
      }
    } finally {
      setCommitHistoryLoading(false);
    }
  }

  async function handleRunCommitOp(op: 'cherry_pick' | 'squash_last', sha?: string, count = 2) {
    if (!focusedWorkspace) return;
    setCommitHistoryLoading(true);
    try {
      const res = await commands.cmdRunCommitOp.run(
        { id: focusedWorkspace.id },
        { op, ...(sha ? { sha } : {}), ...(op === 'squash_last' ? { count } : {}) },
      );
      if (res.status === 'applied' && res.output) {
        notify(res.output.ok ? 'good' : 'bad', res.output.message);
        try {
          const parsed = JSON.parse(res.output.commits_json || '[]') as CommitHistoryItem[];
          if (Array.isArray(parsed)) setCommitHistoryList(parsed);
        } catch {
          // ignore
        }
      }
    } finally {
      setCommitHistoryLoading(false);
    }
  }

  async function handleToggleBlame() {
    if (blameOpen) {
      setBlameOpen(false);
      return;
    }
    if (!loadedFile) return;
    setBlameOpen(true);
    setBlameLoading(true);
    try {
      const res = await commands.cmdBlameFile.run({ id: loadedFile.workspaceId }, { path: loadedFile.path });
      if (res.status === 'applied' && res.output) {
        if (res.output.ok) {
          const parsed = JSON.parse(res.output.lines_json || '[]') as BlameLineItem[];
          setBlameLines(Array.isArray(parsed) ? parsed : []);
        } else {
          setBlameLines([]);
          notify('info', res.output.error || 'No git blame history for this file yet.');
        }
      }
    } finally {
      setBlameLoading(false);
    }
  }

  async function handleGitHunkOp(
    workspaceId: number,
    op: 'stage_hunk' | 'unstage_hunk' | 'revert_hunk' | 'check_patch' | 'apply_patch',
    patchText: string,
  ) {
    if (!patchText.trim()) return null;
    let output: { ok: boolean; op: string; message: string; staged_files_json: string } | null = null;
    await runAction(async () => {
      const outcome = await commands.cmdGitHunkOp.run({ id: workspaceId }, { op, patch_text: patchText });
      if (outcome.status === 'applied' && outcome.output) {
        output = outcome.output;
        try {
          const staged = JSON.parse(outcome.output.staged_files_json || '[]') as string[];
          if (Array.isArray(staged)) {
            setStagedFilesByWs((prev) => ({ ...prev, [workspaceId]: staged }));
          }
        } catch {
          // ignore parse error
        }
      }
      return outcome;
    });
    return output as { ok: boolean; op: string; message: string; staged_files_json: string } | null;
  }

  function handleExportSession(format: 'md' | 'html') {
    if (activeSessionId == null) return;
    const id = activeSessionId;
    void runAction(async () => {
      let offset = 0;
      let digest: string | undefined;
      const parts: string[] = [];
      for (;;) {
        const result = await commands.cmdExportSessionReplay.run({ id }, { format, offset }, { quiet: true });
        if (result.status !== 'applied' || !result.output) return result;
        const part = result.output;
        if (digest && digest !== part.digest) throw Error('The session changed during export. Please export again.');
        digest = part.digest;
        parts.push(part.content);
        if (!part.next_offset) {
          triggerTextDownload(part.filename, parts.join(''), part.mime_type);
          notify('good', part.summary);
          return result;
        }
        offset = part.next_offset;
      }
    });
  }

  function handleDownloadPatch() {
    if (!focusedWorkspace) return;
    const rawPatch = multiRepoFilePatches.map((f) => f.patch).join('\n');
    if (!rawPatch.trim()) {
      notify('info', 'No changed hunks to export.');
      return;
    }
    const slug = (focusedWorkspace.branch || 'worktree').replace(/[^a-zA-Z0-9._-]+/g, '-');
    triggerTextDownload(`${slug}.patch`, rawPatch, 'text/x-diff;charset=utf-8');
    notify('good', `Downloaded ${slug}.patch (${multiRepoFilePatches.length} file(s)).`);
  }

  return {
    handleLoadCommitHistory,
    handleInspectCommit,
    handleRunCommitOp,
    handleToggleBlame,
    handleGitHunkOp,
    handleExportSession,
    handleDownloadPatch,
  };
}
