/**
 * Workbench Diagnostics, Analytics, Auto-Repair, GitHub PR Sync, Code Surface & Mention Actions
 * (`pages/workbench/useWorkbenchDiagnosticsAndOps.ts`).
 *
 * Extracted cleanly in Wave 117 from `pages/workbench.page.tsx` to keep the main page lean
 * while preserving full type safety and zero behavioral change.
 */
import type { Dispatch, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, SetStateAction } from 'react';
import type { CodeSelectionSnippet, ComposerAttachment } from '@mistriwork/agent-ui';
import { extractFileRefFromCodeSpan } from '../workbenchHelpers.ts';
import type {
  RoutingPresetView,
  SmartRoutingPolicyView,
  WorkspaceAnalyticsView,
} from './AnalyticsModal.tsx';
import type { ComposerMentionCandidate } from './ComposerDock.tsx';
import type { DiagnosticItemView, DiagnosticsReportView } from './DiagnosticsStrip.tsx';
import type { RemoteCompanionInfoUi } from './RemoteCompanionSection.tsx';
import type { SearchScopeMode, SemanticHitUi } from './UnifiedSearchView.tsx';
import type { ParsedTracebackFrame, PromptTemplateUiItem } from './dailyWorkflowHelpers.ts';
import { extractClickedIdentifierFromMouseEvent } from './editorIntelHelpers.ts';
import type {
  FileBrowserTab,
  GithubPrUiState,
  LoadedFileState,
  MainTab,
  MultiRepoFilePatch,
  ReviewPane,
} from './uiPrimitives.tsx';

interface CommandRunner {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (target: any, input: any, opts?: any) => Promise<any>;
}

export interface UseWorkbenchDiagnosticsAndOpsArgs {
  readonly activeSession: { readonly id: number; readonly title: string } | undefined;
  readonly focusedWorkspace: { readonly id: number; readonly name: string; readonly branch: string; readonly repository_id: number } | undefined;
  readonly focusedRepo: { readonly id: number; readonly slug: string } | undefined;
  readonly fallbackRepoId: number | undefined;
  readonly loadedFile: LoadedFileState | null;
  readonly editingFile: boolean;
  readonly inlineCompletion: { readonly insertText: string } | null;
  readonly composerText: string;
  readonly analyticsDays: number;
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly prByWorkspace: Readonly<Record<number, GithubPrUiState>>;
  readonly sessionProcessList: readonly { readonly id: number; readonly command?: string | null; readonly log_tail?: string | null }[];
  readonly livingSpecGoal: string | undefined;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly loadWorkspaceFile: (workspaceId: number, filePath?: string) => Promise<void>;
  readonly handleRunTestSuite: (targetFile?: string) => Promise<void>;
  readonly handleSearchCode: (query: string, scope?: SearchScopeMode) => Promise<void>;
  readonly handleInspectSymbolDefinition: (sym: string) => Promise<void>;
  readonly handleRequestInlineComplete: (opts?: { readonly silent?: boolean }) => Promise<void>;
  readonly handleUpsertContext: (item: { readonly kind: 'file' | 'spec' | 'note' | 'skill'; readonly ref: string; readonly title: string; readonly enabled: boolean }) => Promise<void>;
  readonly handleLivingSpecSteering: (payload: { readonly action: 'snapshot' }, opts?: { readonly silent?: boolean }) => Promise<void>;
  readonly setAutoRepairRunning: Dispatch<SetStateAction<boolean>>;
  readonly setAutoRepairDigest: Dispatch<SetStateAction<string | null>>;
  readonly setRemoteCompanionLoading: Dispatch<SetStateAction<boolean>>;
  readonly setRemoteCompanionInfo: Dispatch<SetStateAction<RemoteCompanionInfoUi | null>>;
  readonly setDiagnosticsByWs: Dispatch<SetStateAction<Record<number, DiagnosticsReportView>>>;
  readonly setAnalyticsLoading: Dispatch<SetStateAction<boolean>>;
  readonly setAnalyticsReport: Dispatch<SetStateAction<WorkspaceAnalyticsView | null>>;
  readonly setRoutingPolicy: Dispatch<SetStateAction<SmartRoutingPolicyView | null>>;
  readonly setSavingRoutingPolicy: Dispatch<SetStateAction<boolean>>;
  readonly setSyncingPr: Dispatch<SetStateAction<boolean>>;
  readonly setPrByWorkspace: Dispatch<SetStateAction<Record<number, GithubPrUiState>>>;
  readonly setBusy: Dispatch<SetStateAction<boolean>>;
  readonly setComposerText: Dispatch<SetStateAction<string>>;
  readonly setMainTab: Dispatch<SetStateAction<MainTab>>;
  readonly setShowChatPane: Dispatch<SetStateAction<boolean>>;
  readonly setShowDiffPane: Dispatch<SetStateAction<boolean>>;
  readonly setReviewPane: Dispatch<SetStateAction<ReviewPane>>;
  readonly setFilesRailOpen: Dispatch<SetStateAction<boolean>>;
  readonly setFileBrowserTab: Dispatch<SetStateAction<FileBrowserTab>>;
  readonly setScopedWorkspaceId: Dispatch<SetStateAction<number | 'all'>>;
  readonly setSelectedDiffFile: Dispatch<SetStateAction<string | undefined>>;
  readonly setDiffShowAllStacked: Dispatch<SetStateAction<boolean>>;
  readonly setCollapsedDiffFiles: Dispatch<SetStateAction<Record<string, boolean>>>;
  readonly setMessageOrigin: Dispatch<SetStateAction<HTMLElement | null>>;
  readonly setLineTarget: Dispatch<SetStateAction<{ key: string; line: number } | undefined>>;
  readonly setAttachments: Dispatch<SetStateAction<ComposerAttachment[]>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly setInlineEditState: Dispatch<SetStateAction<any>>;
  readonly setDraftFileContent: Dispatch<SetStateAction<string>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly setInlineCompletion: Dispatch<SetStateAction<any>>;
  readonly setSearchQuery: Dispatch<SetStateAction<string>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly setRenamePreview: Dispatch<SetStateAction<any>>;
  readonly setPromptTemplates: Dispatch<SetStateAction<readonly PromptTemplateUiItem[]>>;
  readonly commands: {
    readonly cmdRunAutoRepairLoop: CommandRunner;
    readonly cmdApplyVerifiedChatPatch: CommandRunner;
    readonly cmdRefreshDiff: CommandRunner;
    readonly cmdInspectRemoteCompanion: CommandRunner;
    readonly cmdInspectDiagnostics: CommandRunner;
    readonly cmdInspectAnalytics: CommandRunner;
    readonly cmdUpdateRoutingPolicy: CommandRunner;
    readonly cmdSyncGithubPr: CommandRunner;
    readonly cmdFetchFailedCi: CommandRunner;
    readonly cmdSavePromptTemplate: CommandRunner;
    readonly cmdQueryCodeIntelligence: CommandRunner;
  };
}

export function useWorkbenchDiagnosticsAndOps(args: UseWorkbenchDiagnosticsAndOpsArgs) {
  const {
    activeSession,
    focusedWorkspace,
    focusedRepo,
    fallbackRepoId,
    loadedFile,
    editingFile,
    inlineCompletion,
    composerText,
    analyticsDays,
    multiRepoFilePatches,
    prByWorkspace,
    sessionProcessList,
    livingSpecGoal,
    notify,
    runAction,
    loadWorkspaceFile,
    handleRunTestSuite,
    handleSearchCode,
    handleInspectSymbolDefinition,
    handleRequestInlineComplete,
    handleUpsertContext,
    handleLivingSpecSteering,
    setAutoRepairRunning,
    setAutoRepairDigest,
    setRemoteCompanionLoading,
    setRemoteCompanionInfo,
    setDiagnosticsByWs,
    setAnalyticsLoading,
    setAnalyticsReport,
    setRoutingPolicy,
    setSavingRoutingPolicy,
    setSyncingPr,
    setPrByWorkspace,
    setBusy,
    setComposerText,
    setMainTab,
    setShowChatPane,
    setShowDiffPane,
    setReviewPane,
    setFilesRailOpen,
    setFileBrowserTab,
    setScopedWorkspaceId,
    setSelectedDiffFile,
    setDiffShowAllStacked,
    setCollapsedDiffFiles,
    setMessageOrigin,
    setLineTarget,
    setAttachments,
    setInlineEditState,
    setDraftFileContent,
    setInlineCompletion,
    setSearchQuery,
    setRenamePreview,
    setPromptTemplates,
    commands,
  } = args;

  async function handleRunAutoRepairLoop(targetFile?: string) {
    if (!activeSession) return;
    setAutoRepairRunning(true);
    setAutoRepairDigest(null);
    try {
      const out = await commands.cmdRunAutoRepairLoop.run(
        { id: activeSession.id },
        {
          ...(targetFile ? { target_file: targetFile } : {}),
          max_attempts: 3,
          auto_rollback: true,
        },
        { quiet: true },
      );
      if (out.status === 'applied' && out.output) {
        setAutoRepairDigest(out.output.digest);
        notify(out.output.status === 'passed' ? 'good' : 'info', out.output.digest);
        void handleRunTestSuite(targetFile);
      } else {
        notify('bad', out.status === 'refused' ? out.message : 'Auto-Repair loop failed.');
      }
    } finally {
      setAutoRepairRunning(false);
    }
  }

  async function handleApplyVerifiedChatPatch(block: {
    readonly filePath: string;
    readonly content: string;
    readonly snippetFingerprint: string;
  }): Promise<boolean> {
    if (!focusedWorkspace) return false;
    const out = await commands.cmdApplyVerifiedChatPatch.run(
      { id: focusedWorkspace.id },
      {
        file_path: block.filePath,
        new_content: block.content,
        ...(activeSession ? { session_id: activeSession.id } : {}),
      },
      { quiet: true },
    );
    if (out.status === 'applied' && out.output) {
      notify('good', out.output.message);
      void commands.cmdRefreshDiff.run({ id: focusedWorkspace.id }, {}, { quiet: true });
      if (loadedFile?.path === block.filePath) {
        void loadWorkspaceFile(focusedWorkspace.id, block.filePath);
      }
      return true;
    }
    notify('bad', out.status === 'refused' ? out.message : `Failed to apply patch to ${block.filePath}.`);
    return false;
  }

  function handleRefreshRemoteCompanion() {
    setRemoteCompanionLoading(true);
    const activePort =
      typeof window !== 'undefined' && window.location.port ? Number(window.location.port) || 4111 : 4111;
    void commands.cmdInspectRemoteCompanion
      .run({}, { port: activePort }, { quiet: true })
      .then((out) => {
        if (out.status === 'applied' && out.output?.info_json) {
          setRemoteCompanionInfo(JSON.parse(out.output.info_json) as RemoteCompanionInfoUi);
        }
      })
      .finally(() => setRemoteCompanionLoading(false));
  }

  const handleRunDiagnostics = async (workspaceId: number, diagOpts?: { readonly silent?: boolean }) => {
    const execDiag = async () => {
      const out = await commands.cmdInspectDiagnostics.run({ id: workspaceId }, {});
      if (out.status === 'applied' && out.output) {
        let items: DiagnosticItemView[] = [];
        try {
          const parsed = JSON.parse(out.output.items_json || '[]') as unknown;
          if (Array.isArray(parsed)) items = parsed as DiagnosticItemView[];
        } catch {
          items = [];
        }
        setDiagnosticsByWs((prev) => ({
          ...prev,
          [workspaceId]: {
            ok: Boolean(out.output.ok),
            command: out.output.command,
            exitCode: out.output.exit_code,
            durationMs: out.output.duration_ms,
            errorCount: out.output.error_count,
            warningCount: out.output.warning_count,
            items,
            summary: out.output.summary,
          },
        }));
        if (!diagOpts?.silent) {
          notify(out.output.ok ? 'good' : 'bad', out.output.summary);
        }
      }
      return out;
    };
    if (diagOpts?.silent) {
      await execDiag().catch(() => undefined);
      return;
    }
    await runAction(execDiag);
  };

  const loadWorkspaceAnalytics = async (daysOverride?: number) => {
    const targetRepoId = focusedRepo?.id ?? fallbackRepoId;
    if (!targetRepoId) return;
    const d = daysOverride ?? analyticsDays;
    setAnalyticsLoading(true);
    try {
      const res = await commands.cmdInspectAnalytics.run({ id: targetRepoId }, { days: d });
      if (res.status === 'applied' && res.output) {
        try {
          setAnalyticsReport(JSON.parse(res.output.report_json) as WorkspaceAnalyticsView);
        } catch {
          // ignore
        }
        try {
          setRoutingPolicy(JSON.parse(res.output.policy_json) as SmartRoutingPolicyView);
        } catch {
          // ignore
        }
      }
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const handleSaveRoutingPolicy = async (patch: {
    preset: RoutingPresetView;
    dailyUsdCap: number;
    budgetStepDownPct: number;
  }) => {
    const targetRepoId = focusedRepo?.id ?? fallbackRepoId;
    if (!targetRepoId) return;
    setSavingRoutingPolicy(true);
    try {
      const res = await commands.cmdUpdateRoutingPolicy.run(
        { id: targetRepoId },
        {
          preset: patch.preset,
          daily_usd_cap: patch.dailyUsdCap,
          budget_step_down_pct: patch.budgetStepDownPct,
        },
      );
      if (res.status === 'applied' && res.output) {
        try {
          setRoutingPolicy(JSON.parse(res.output.policy_json) as SmartRoutingPolicyView);
        } catch {
          // ignore
        }
        notify('good', res.output.message);
      }
    } finally {
      setSavingRoutingPolicy(false);
    }
  };

  function handleOpenThreadFileRef(filePath: string, line?: number, workspaceId?: number) {
    const normalized = filePath.replace(/^\.\//, '');
    const matches = multiRepoFilePatches.filter(
      (p) =>
        (!workspaceId || workspaceId === p.workspaceId) &&
        (p.path === normalized || p.path.endsWith(`/${normalized}`)),
    );
    if (matches.length > 1) {
      notify('info', 'Multiple matches. Choose the repository and file in Changed files.');
      setShowDiffPane(true);
      setReviewPane('diff');
      setFilesRailOpen(true);
      return;
    }
    const matchedPatch = matches[0];
    setMainTab('workspace');
    setShowDiffPane(true);
    if (matchedPatch) {
      setCollapsedDiffFiles((prev) => ({ ...prev, [matchedPatch.key]: false }));
      setLineTarget({ key: matchedPatch.key, line: line ?? 0 });
      setScopedWorkspaceId(matchedPatch.workspaceId);
      setReviewPane('diff');
      setSelectedDiffFile(matchedPatch.key);
      setDiffShowAllStacked(false);
      notify('info', `Focused ${matchedPatch.path} in Diff`);
      return;
    }
    const targetWsId = workspaceId ?? focusedWorkspace?.id;
    const resolvedPath = normalized;
    if (targetWsId) {
      setScopedWorkspaceId(targetWsId);
      setFileBrowserTab('all');
      setReviewPane('code');
      void loadWorkspaceFile(targetWsId, resolvedPath);
      notify('info', `Opened ${resolvedPath}${line ? `:${line}` : ''} in Code`);
    }
  }

  function handleOpenThreadRawFileRef(rawRef: string) {
    setMessageOrigin(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const parsed = extractFileRefFromCodeSpan(rawRef);
    if (parsed) {
      handleOpenThreadFileRef(parsed.path, parsed.line);
      return;
    }
    handleOpenThreadFileRef(rawRef);
  }

  async function handleSyncGithubPr(wsId = focusedWorkspace?.id) {
    if (!wsId) return;
    setSyncingPr(true);
    try {
      const outcome = await commands.cmdSyncGithubPr.run({ id: wsId }, { import_comments: true });
      if (outcome.status === 'applied' && outcome.output) {
        const out = outcome.output;
        setPrByWorkspace((prev) => ({
          ...prev,
          [wsId]: {
            prNumber: out.pr_number,
            prUrl: out.pr_url,
            prState: out.pr_state,
            reviewDecision: out.review_decision,
            ciOverall: out.ci_overall,
            ciPassed: out.ci_passed,
            ciFailed: out.ci_failed,
            ciPending: out.ci_pending,
            ahead: out.ahead,
            behind: out.behind,
            checks: out.checks,
            note: out.message,
          },
        }));
        notify('info', out.message);
      } else if (outcome.status === 'refused') {
        notify('bad', outcome.message);
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingPr(false);
    }
  }

  async function handleAskAgentToFixCi() {
    if (!focusedWorkspace || !activeSession) return;
    const prState = prByWorkspace[focusedWorkspace.id];
    const failingNames = (prState?.checks ?? [])
      .filter((c) => ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED'].includes(c.conclusion.toUpperCase()))
      .map((c) => c.name);
    setBusy(true);
    try {
      const logOutcome = await commands.cmdFetchFailedCi.run({ id: focusedWorkspace.id }, {});
      const excerpt =
        logOutcome.status === 'applied' && logOutcome.output?.excerpt ? logOutcome.output.excerpt : '';
      const prompt = [
        `Fix the failing GitHub CI checks on branch \`${focusedWorkspace.branch}\` (${focusedRepo?.slug ?? focusedWorkspace.name}).`,
        failingNames.length > 0 ? `Failing checks: ${failingNames.join(', ')}` : '',
        excerpt ? `\nFailed CI log tail:\n\`\`\`\n${excerpt.slice(0, 2600)}\n\`\`\`` : '',
        '\nInspect the failure, apply the minimal fix, and re-run tests to verify.',
      ]
        .filter(Boolean)
        .join('\n');
      setComposerText(prompt);
      setMainTab('workspace');
      setShowChatPane(true);
      notify('info', 'Loaded failing CI logs into composer — review and press Send.');
    } finally {
      setBusy(false);
    }
  }

  function handleAddToChat(snippet: CodeSelectionSnippet) {
    const range = snippet.startLine === snippet.endLine ? `L${snippet.startLine}` : `L${snippet.startLine}-${snippet.endLine}`;
    const label = `${snippet.path}:${range}`;
    setAttachments((prev) => {
      if (prev.some((a) => a.label === label)) return prev;
      return [
        ...prev,
        {
          id: `${label}-${Date.now()}`,
          label,
          path: snippet.path,
          range,
          text: snippet.text.slice(0, 220),
        },
      ];
    });
    setShowChatPane(true);
    notify('info', `Attached ${label} to chat composer.`);
  }

  function handleCodeSurfaceKeyDown(ev: ReactKeyboardEvent<HTMLDivElement>) {
    if (ev.nativeEvent.isComposing) return;
    if (!ev.shiftKey && !ev.altKey && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'i') {
      ev.preventDefault();
      ev.stopPropagation();
      setInlineEditState((prev: unknown) => (prev ? null : { startLine: 1 }));
      return;
    }
    if (!editingFile) return;
    if (ev.key === 'Tab' && inlineCompletion?.insertText && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey) {
      ev.preventDefault();
      ev.stopPropagation();
      const snippet = inlineCompletion.insertText;
      setDraftFileContent((prev) => `${prev}${snippet}`);
      setInlineCompletion(null);
      return;
    }
    if (ev.key === 'Escape' && inlineCompletion) {
      ev.preventDefault();
      ev.stopPropagation();
      setInlineCompletion(null);
      return;
    }
    if (ev.altKey && (ev.key === '\\' || ev.code === 'Backslash')) {
      ev.preventDefault();
      void handleRequestInlineComplete();
    }
  }

  function handleCodeSurfaceClick(ev: ReactMouseEvent<HTMLDivElement>) {
    if (!ev.metaKey && !ev.ctrlKey) return;
    const sym = extractClickedIdentifierFromMouseEvent(ev);
    if (!sym) return;
    ev.preventDefault();
    if (ev.shiftKey) {
      setSearchQuery(sym);
      setMainTab('search');
      void handleSearchCode(sym, 'attached');
      notify('info', `Finding references for ${sym}…`);
      return;
    }
    setRenamePreview(null);
    void handleInspectSymbolDefinition(sym);
  }

  const handlePinTracebackFrames = (frames: readonly ParsedTracebackFrame[]) => {
    if (frames.length === 0) return;
    setAttachments((prev) => {
      const existing = new Set(prev.map((a) => a.label));
      const additions: ComposerAttachment[] = [];
      for (const fr of frames) {
        const label = `${fr.path}:L${fr.line}`;
        if (existing.has(label)) continue;
        existing.add(label);
        additions.push({
          id: `tb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label,
          path: fr.path,
          range: `L${fr.line}`,
          text: `Traceback reference: ${fr.path}:${fr.line}${fr.column ? `:${fr.column}` : ''}`,
        });
      }
      return [...prev, ...additions].slice(-12);
    });
    notify('good', `Pinned ${frames.length} traceback file reference(s) to composer context.`);
  };

  async function handleSavePromptTemplate(input: { readonly name: string; readonly description: string; readonly body: string }) {
    const targetRepoId = focusedWorkspace?.repository_id ?? focusedRepo?.id ?? fallbackRepoId;
    if (!targetRepoId) return;
    const res = await commands.cmdSavePromptTemplate.run(
      { id: targetRepoId },
      {
        name: input.name,
        description: input.description,
        body: input.body,
      },
    );
    if (res.status === 'applied' && res.output) {
      try {
        const parsed = JSON.parse(res.output.templates_json) as PromptTemplateUiItem[];
        if (Array.isArray(parsed)) setPromptTemplates(parsed);
      } catch {
        // ignore
      }
      notify(res.output.ok ? 'good' : 'bad', res.output.message);
    }
  }

  function handlePickMention(cand: ComposerMentionCandidate) {
    if (!activeSession) return;
    if (cand.kind === 'codebase') {
      const repoId = focusedRepo?.id ?? fallbackRepoId;
      const seedQuery = composerText.replace(/@\S*/g, '').trim() || activeSession.title || 'worktree commands';
      if (repoId) {
        void commands.cmdQueryCodeIntelligence
          .run({ id: repoId }, { action: 'semantic_search', query: seedQuery, limit: 3 })
          .then((out) => {
            if (out.status === 'applied' && out.output) {
              try {
                const hits = JSON.parse(out.output.results_json) as readonly SemanticHitUi[];
                const summary = hits.map((h) => `${h.path}:${h.line} (BM25 ${h.score.toFixed(1)})`).join(', ');
                for (const h of hits.slice(0, 3)) {
                  void handleUpsertContext({
                    kind: h.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
                    ref: `${h.path}:${Math.max(1, h.line - 15)}-${h.line + 45}`,
                    title: `${h.path}:L${h.line}`,
                    enabled: true,
                  });
                }
                setAttachments((prev) =>
                  prev.some((a) => a.id === cand.id)
                    ? prev
                    : [...prev, { id: cand.id, label: '@codebase', text: summary || 'Semantic index synced' }],
                );
                notify('good', hits.length > 0 ? `Pinned ${hits.length} semantic @codebase file(s): ${summary}` : 'Semantic index queried.');
              } catch {
                // ignore
              }
            }
          });
      }
      return;
    }
    if (cand.kind === 'spec') {
      void handleLivingSpecSteering({ action: 'snapshot' }, { silent: true });
      setAttachments((prev) =>
        prev.some((a) => a.id === cand.id)
          ? prev
          : [
              ...prev,
              {
                id: cand.id,
                label: '@spec',
                path: '.taksal/spec.md',
                text: livingSpecGoal || 'Active .taksal/spec.md contracts & acceptance checklist',
              },
            ],
      );
      return;
    }
    if (cand.kind === 'file' && cand.ref) {
      void handleUpsertContext({
        kind: cand.ref.toLowerCase().endsWith('.md') ? 'spec' : 'file',
        ref: cand.ref,
        title: cand.ref,
        enabled: true,
      });
      setAttachments((prev) =>
        prev.some((a) => a.id === cand.id)
          ? prev
          : [...prev, { id: cand.id, label: cand.token, path: cand.ref, text: `Live-pinned ${cand.ref}` }],
      );
    } else if (cand.kind === 'process' && cand.ref) {
      const proc = sessionProcessList.find((p) => String(p.id) === cand.ref);
      setAttachments((prev) =>
        prev.some((a) => a.id === cand.id)
          ? prev
          : [...prev, { id: cand.id, label: cand.token, text: (proc?.log_tail || proc?.command || '').slice(-300) }],
      );
    } else {
      setAttachments((prev) =>
        prev.some((a) => a.id === cand.id)
          ? prev
          : [...prev, { id: cand.id, label: cand.token, text: cand.detail }],
      );
    }
  }

  return {
    handleRunAutoRepairLoop,
    handleApplyVerifiedChatPatch,
    handleRefreshRemoteCompanion,
    handleRunDiagnostics,
    loadWorkspaceAnalytics,
    handleSaveRoutingPolicy,
    handleOpenThreadFileRef,
    handleOpenThreadRawFileRef,
    handleSyncGithubPr,
    handleAskAgentToFixCi,
    handleAddToChat,
    handleCodeSurfaceKeyDown,
    handleCodeSurfaceClick,
    handlePinTracebackFrames,
    handleSavePromptTemplate,
    handlePickMention,
  };
}
