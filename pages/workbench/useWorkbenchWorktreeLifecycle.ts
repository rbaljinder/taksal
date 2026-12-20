/**
 * Wave 94: Worktree Lifecycle, Checkpoints, Hygiene, Diff Scope, Test Suite & AI Diff Review Hook
 * (`pages/workbench/useWorkbenchWorktreeLifecycle.ts`).
 * Extracted cleanly from `pages/workbench.page.tsx`.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { WorktreeHygieneReportView } from './EnvironmentDoctorModal.tsx';
import type { TestRunReportView } from './TestRunnerPanel.tsx';
import { triggerTextDownload } from './useWorkbenchPwaAndResize.ts';

interface GenericCommandRes<T = Record<string, unknown>> {
  readonly status?: string;
  readonly output?: T;
  readonly message?: string;
}

interface CommandLike<TInput = Record<string, unknown>, TOutput = Record<string, unknown>> {
  readonly run: (target: { id: number }, input: TInput) => Promise<GenericCommandRes<TOutput>>;
}

export interface UseWorkbenchWorktreeLifecycleArgs<TAiReview = unknown> {
  readonly focusedWorkspace?: { readonly id: number; readonly repository_id?: number; readonly branch?: string | null };
  readonly focusedRepoId?: number;
  readonly fallbackRepoId?: number;
  readonly activeSessionId?: number;
  readonly isMultiRepoSession: boolean;
  readonly shippingPr: boolean;
  readonly runningAiReview: boolean;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly openPrModal: (multiRepo: boolean) => void;
  readonly setPrBody: Dispatch<SetStateAction<string>>;
  readonly setPrAutoCommit: Dispatch<SetStateAction<boolean>>;
  readonly setShippingPr: Dispatch<SetStateAction<boolean>>;
  readonly setHygieneLoading: Dispatch<SetStateAction<boolean>>;
  readonly setHygieneSweeping: Dispatch<SetStateAction<boolean>>;
  readonly setWorktreeHygiene: Dispatch<SetStateAction<WorktreeHygieneReportView | null>>;
  readonly setDiffScope: Dispatch<SetStateAction<'working' | 'staged' | 'branch_base'>>;
  readonly setScopedDiffOverride: Dispatch<
    SetStateAction<{ readonly workspaceId: number; readonly scope: 'staged' | 'branch_base'; readonly patch: string } | null>
  >;
  readonly setTestRunning: Dispatch<SetStateAction<boolean>>;
  readonly setTestRunReport: Dispatch<SetStateAction<TestRunReportView | null>>;
  readonly setRunningAiReview: Dispatch<SetStateAction<boolean>>;
  readonly setAiReviewByWs: Dispatch<SetStateAction<Record<number, TAiReview>>>;
  readonly setMainTab: (tab: 'workspace') => void;
  readonly setShowDiffPane: Dispatch<SetStateAction<boolean>>;
  readonly setReviewPane: (pane: 'diff') => void;
  readonly onWorktreeDiskChange?: (workspaceId: number) => void;
  readonly commands: {
    readonly cmdOpenInExternalEditor: CommandLike<
      { editor: 'vscode' | 'cursor' | 'zed' | 'terminal'; file_path?: string; line?: number },
      { readonly ok: boolean; readonly message: string }
    >;
    readonly cmdDraftPrProofBody: CommandLike<Record<string, never>, { readonly markdown?: string }>;
    readonly cmdInspectAndSweepWorktrees: CommandLike<
      { sweep: boolean },
      { readonly report_json: string; readonly message: string }
    >;
    readonly cmdInspectScopedDiff: CommandLike<
      { scope: 'working' | 'staged' | 'branch_base' },
      { readonly unified_diff: string; readonly message: string }
    >;
    readonly cmdRunWorktreeTests: CommandLike<
      { target_file?: string },
      {
        readonly ok: boolean;
        readonly framework: string;
        readonly command: string;
        readonly passed_count: number;
        readonly failed_count: number;
        readonly skipped_count: number;
        readonly duration_ms: number;
        readonly cases_json: string;
        readonly failure_excerpt: string;
        readonly fix_prompt: string;
        readonly summary: string;
      }
    >;
    readonly cmdGenerateDigest: CommandLike<
      { window_days: number },
      { readonly markdown: string; readonly message: string }
    >;
    readonly cmdRunAiDiffReview: CommandLike<
      { session_id?: number; pin_comments: boolean; mode: 'fast' | 'deep' },
      { readonly report_json: string; readonly high_count: number; readonly message: string }
    >;
  };
}

export function useWorkbenchWorktreeLifecycle<TAiReview>(args: UseWorkbenchWorktreeLifecycleArgs<TAiReview>) {
  const {
    focusedWorkspace,
    focusedRepoId,
    fallbackRepoId,
    activeSessionId,
    isMultiRepoSession,
    shippingPr,
    runningAiReview,
    notify,
    runAction,
    openPrModal,
    setPrBody,
    setPrAutoCommit,
    setShippingPr,
    setHygieneLoading,
    setHygieneSweeping,
    setWorktreeHygiene,
    setDiffScope,
    setScopedDiffOverride,
    setTestRunning,
    setTestRunReport,
    setRunningAiReview,
    setAiReviewByWs,
    setMainTab,
    setShowDiffPane,
    setReviewPane,
    onWorktreeDiskChange,
    commands,
  } = args;

  const [watchConnected, setWatchConnected] = useState(false);
  const [watchPaused, setWatchPaused] = useState(false);
  const [lastWatchChangeAt, setLastWatchChangeAt] = useState<number | null>(null);
  const toggleWatchPaused = useCallback(() => setWatchPaused((p) => !p), []);

  const lastWatchRefreshRef = useRef(0);
  const inspectDiffRef = useRef(commands.cmdInspectScopedDiff);
  inspectDiffRef.current = commands.cmdInspectScopedDiff;
  const onDiskChangeRef = useRef(onWorktreeDiskChange);
  onDiskChangeRef.current = onWorktreeDiskChange;

  useEffect(() => {
    const wsId = focusedWorkspace?.id;
    if (!wsId || watchPaused || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      setWatchConnected(false);
      return;
    }
    const basePrefix = window.location.pathname.startsWith('/taksal/') ? '/taksal' : '';
    let es: EventSource | null = null;
    let disposed = false;

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
      setWatchConnected(false);
    };

    const onChanged = () => {
      const now = Date.now();
      if (now - lastWatchRefreshRef.current < 1500) return;
      lastWatchRefreshRef.current = now;
      setLastWatchChangeAt(now);
      void inspectDiffRef.current.run({ id: wsId }, { scope: 'working' }).catch(() => undefined);
      onDiskChangeRef.current?.(wsId);
    };

    const openStream = () => {
      if (disposed || es || (typeof document !== 'undefined' && document.hidden)) return;
      es = new EventSource(`${basePrefix}/worktree-watch?workspaceId=${wsId}`);
      es.addEventListener('open', () => {
        if (!disposed) setWatchConnected(true);
      });
      es.addEventListener('error', () => {
        if (!disposed) setWatchConnected(false);
      });
      es.addEventListener('worktree_changed', onChanged);
    };

    const onVisibility = () => {
      if (document.hidden) closeStream();
      else openStream();
    };

    const startTimer = window.setTimeout(openStream, 800);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', closeStream);
    window.addEventListener('beforeunload', closeStream);

    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', closeStream);
      window.removeEventListener('beforeunload', closeStream);
      closeStream();
    };
  }, [focusedWorkspace?.id, watchPaused]);

  async function handleOpenInExternalEditor(
    editor: 'vscode' | 'cursor' | 'zed' | 'terminal',
    filePath?: string,
    line?: number,
  ) {
    if (!focusedWorkspace) {
      notify('info', 'No active worktree selected.');
      return;
    }
    await runAction(async () => {
      const payload: { editor: 'vscode' | 'cursor' | 'zed' | 'terminal'; file_path?: string; line?: number } = {
        editor,
      };
      if (filePath) payload.file_path = filePath;
      if (typeof line === 'number' && line > 0) payload.line = line;
      const out = await commands.cmdOpenInExternalEditor.run({ id: focusedWorkspace.id }, payload);
      if (out.status === 'applied' && out.output) {
        notify(out.output.ok ? 'good' : 'info', out.output.message);
      }
      return out;
    });
  }

  async function handleShipPr() {
    if (!focusedWorkspace || shippingPr) return;
    setShippingPr(true);
    try {
      const proofRes = await commands.cmdDraftPrProofBody.run({ id: focusedWorkspace.id }, {});
      if (proofRes.status === 'applied' && proofRes.output?.markdown) {
        setPrBody(proofRes.output.markdown);
      }
      setPrAutoCommit(true);
      openPrModal(isMultiRepoSession);
      notify('good', 'PR proof bundle & auto-commit prepared — review and click Push & Open PR.');
    } finally {
      setShippingPr(false);
    }
  }

  async function handleScanWorktrees() {
    const targetRepoId = focusedRepoId ?? fallbackRepoId;
    if (!targetRepoId) return;
    setHygieneLoading(true);
    try {
      const res = await commands.cmdInspectAndSweepWorktrees.run({ id: targetRepoId }, { sweep: false });
      if (res.status === 'applied' && res.output) {
        try {
          setWorktreeHygiene(JSON.parse(res.output.report_json) as WorktreeHygieneReportView);
        } catch {
          // ignore parse error
        }
        notify('info', res.output.message);
      }
    } finally {
      setHygieneLoading(false);
    }
  }

  async function handleSweepSafeWorktrees() {
    const targetRepoId = focusedRepoId ?? fallbackRepoId;
    if (!targetRepoId) return;
    setHygieneSweeping(true);
    try {
      const res = await commands.cmdInspectAndSweepWorktrees.run({ id: targetRepoId }, { sweep: true });
      if (res.status === 'applied' && res.output) {
        try {
          setWorktreeHygiene(JSON.parse(res.output.report_json) as WorktreeHygieneReportView);
        } catch {
          // ignore parse error
        }
        notify('good', res.output.message);
      }
    } finally {
      setHygieneSweeping(false);
    }
  }

  async function handleSwitchDiffScope(scope: 'working' | 'staged' | 'branch_base') {
    setDiffScope(scope);
    if (!focusedWorkspace) return;
    if (scope === 'working') {
      setScopedDiffOverride(null);
      return;
    }
    const out = await commands.cmdInspectScopedDiff.run({ id: focusedWorkspace.id }, { scope });
    if (out.status === 'applied' && out.output) {
      setScopedDiffOverride({
        workspaceId: focusedWorkspace.id,
        scope,
        patch: out.output.unified_diff,
      });
      notify('info', out.output.message);
    }
  }

  async function handleRunTestSuite(targetFile?: string) {
    if (!focusedWorkspace) return;
    setTestRunning(true);
    try {
      await runAction(async () => {
        const out = await commands.cmdRunWorktreeTests.run(
          { id: focusedWorkspace.id },
          targetFile ? { target_file: targetFile } : {},
        );
        if (out.status === 'applied' && out.output) {
          let cases: TestRunReportView['cases'] = [];
          try {
            cases = JSON.parse(out.output.cases_json || '[]') as TestRunReportView['cases'];
          } catch {
            cases = [];
          }
          setTestRunReport({
            ok: out.output.ok,
            framework: out.output.framework,
            command: out.output.command,
            passedCount: out.output.passed_count,
            failedCount: out.output.failed_count,
            skippedCount: out.output.skipped_count,
            durationMs: out.output.duration_ms,
            cases,
            failureExcerpt: out.output.failure_excerpt,
            fixPrompt: out.output.fix_prompt,
            summary: out.output.summary,
          });
          notify(out.output.ok ? 'good' : 'bad', out.output.summary);
        }
        return out;
      });
    } finally {
      setTestRunning(false);
    }
  }

  async function handleDownloadDigest(windowDays: number) {
    const repoId = focusedRepoId ?? fallbackRepoId;
    if (!repoId) return;
    await runAction(async () => {
      const out = await commands.cmdGenerateDigest.run({ id: repoId }, { window_days: windowDays });
      if (out.status === 'applied' && out.output) {
        triggerTextDownload(`taksal-digest-${windowDays}d.md`, out.output.markdown, 'text/markdown;charset=utf-8');
        notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleRunAiDiffReview(mode: 'fast' | 'deep' = 'fast') {
    if (!focusedWorkspace || runningAiReview) return;
    const wsId = focusedWorkspace.id;
    setRunningAiReview(true);
    try {
      const res = await commands.cmdRunAiDiffReview.run(
        { id: wsId },
        { session_id: activeSessionId, pin_comments: true, mode },
      );
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.report_json) as TAiReview;
          setAiReviewByWs((prev) => ({ ...prev, [wsId]: parsed }));
        } catch {
          // ignore parse error
        }
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('diff');
        notify(res.output.high_count > 0 ? 'bad' : 'good', res.output.message);
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Pre-PR Diff Review failed.');
      }
    } finally {
      setRunningAiReview(false);
    }
  }

  return {
    watchConnected,
    watchPaused,
    lastWatchChangeAt,
    toggleWatchPaused,
    handleOpenInExternalEditor,
    handleShipPr,
    handleScanWorktrees,
    handleSweepSafeWorktrees,
    handleSwitchDiffScope,
    handleRunTestSuite,
    handleDownloadDigest,
    handleRunAiDiffReview,
  };
}
