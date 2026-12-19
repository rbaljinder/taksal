/**
 * Wave 90: Preview, Services, Verification, Skills, MCP, Eval & Context Hygiene Hook
 * (`pages/workbench/useWorkbenchPreviewAndContext.ts`).
 * Extracted cleanly from `pages/workbench.page.tsx`.
 */
import type { Dispatch, SetStateAction } from 'react';
import type { PreviewSnapshotState } from './AppPreviewPane.tsx';
import type {
  DiscoveredPluginEntry,
  DiscoveredSkillEntry,
  ExternalMcpProbeView,
  SessionEvalReportView,
} from './ContextSkillsModal.tsx';
import { preferredPreview, type Service } from './previewServices.ts';

interface GenericCommandOutcome<T = Record<string, unknown>> {
  readonly status?: string;
  readonly output?: T;
  readonly message?: string;
}

interface CommandHandle<TInput = Record<string, unknown>, TOutput = Record<string, unknown>> {
  readonly run: (target: { id: number }, input: TInput) => Promise<GenericCommandOutcome<TOutput>>;
}

export interface UseWorkbenchPreviewAndContextArgs {
  readonly activeSession?: { readonly id: number; readonly token_budget?: number | null };
  readonly focusedWorkspaceId?: number;
  readonly previewPath: string;
  readonly lookMode: string;
  readonly sessionProcessList: readonly Service[];
  readonly selectedProcessId: number | undefined;
  readonly probingMcp: boolean;
  readonly runningEval: boolean;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly focusSession: (id: number, opts?: { openChat?: boolean; compose?: boolean }) => void;
  readonly setPreviewLoading: Dispatch<SetStateAction<boolean>>;
  readonly setPreviewSnapshot: Dispatch<SetStateAction<PreviewSnapshotState | null>>;
  readonly setSelectedProcessId: Dispatch<SetStateAction<number | undefined>>;
  readonly setSelectedLogProcId: Dispatch<SetStateAction<number | undefined>>;
  readonly setMainTab: (tab: 'workspace') => void;
  readonly setShowDiffPane: Dispatch<SetStateAction<boolean>>;
  readonly setReviewPane: (pane: 'preview') => void;
  readonly setBottomTab: (tab: 'verify') => void;
  readonly setBottomCollapsed: Dispatch<SetStateAction<boolean>>;
  readonly setDiscoveredSkills: Dispatch<SetStateAction<readonly DiscoveredSkillEntry[]>>;
  readonly setDiscoveredPlugins: Dispatch<SetStateAction<readonly DiscoveredPluginEntry[]>>;
  readonly setDiscoveredContextPacks: Dispatch<
    SetStateAction<
      readonly {
        readonly slug: string;
        readonly name: string;
        readonly description: string;
        readonly files: readonly string[];
        readonly filePath: string;
      }[]
    >
  >;
  readonly setProbingMcp: Dispatch<SetStateAction<boolean>>;
  readonly setExternalMcpProbes: Dispatch<SetStateAction<readonly ExternalMcpProbeView[] | null>>;
  readonly setRunningEval: Dispatch<SetStateAction<boolean>>;
  readonly setEvalReport: Dispatch<SetStateAction<SessionEvalReportView | null>>;
  readonly setContextModalTab: Dispatch<SetStateAction<'context' | 'skills' | 'plugins'>>;
  readonly setModal: (m: 'context' | null) => void;
  readonly commands: {
    readonly cmdInspectPreview: CommandHandle<
      { url: string; path: string; capture_screenshot: boolean; viewport_width?: number },
      {
        readonly url: string;
        readonly ok: boolean;
        readonly status_code: number;
        readonly title: string;
        readonly html: string;
        readonly elapsed_ms: number;
        readonly console_errors: readonly string[];
        readonly failed_requests: readonly string[];
        readonly screenshot_data_url?: string | null;
        readonly error?: string | null;
      }
    >;
    readonly cmdStartService: CommandHandle<
      { workspace_id?: number; name: string; command: string; port?: number; process_id?: number },
      { readonly process_id: number; readonly preview_url?: string | null }
    >;
    readonly cmdStopService: CommandHandle<Record<string, never>>;
    readonly cmdSyncServices: CommandHandle<Record<string, never>>;
    readonly cmdCaptureViewports: CommandHandle<{
      url?: string;
      path: string;
      viewports: string;
      color_scheme: 'light' | 'dark';
      process_id?: number;
    }>;
    readonly cmdRunVerification: CommandHandle<{
      spec_path: string;
      seed_plan: boolean;
      color_scheme: 'light' | 'dark';
    }>;
    readonly cmdSyncSkills: CommandHandle<
      Record<string, never>,
      {
        readonly skills_json: string;
        readonly plugins_json: string;
        readonly packs_json?: string;
        readonly message: string;
      }
    >;
    readonly cmdProbeExternalMcp: CommandHandle<
      Record<string, never>,
      { readonly probes_json: string; readonly message: string }
    >;
    readonly cmdRunEvalBenchmark: CommandHandle<
      { trials: number; max_cost_usd: number; save_baseline?: boolean },
      { readonly report_json: string; readonly passed: number; readonly total: number; readonly message: string }
    >;
    readonly cmdUpsertContext: CommandHandle<{
      kind: string;
      ref: string;
      title: string;
      content?: string;
      enabled?: boolean;
      remove?: boolean;
    }>;
    readonly cmdCompactContext: CommandHandle<Record<string, never>>;
    readonly cmdCompactAndContinue: CommandHandle<
      { drop_stale_pins: boolean },
      { readonly new_session_id: number; readonly message: string }
    >;
  };
}

export function useWorkbenchPreviewAndContext(args: UseWorkbenchPreviewAndContextArgs) {
  const {
    activeSession,
    focusedWorkspaceId,
    previewPath,
    lookMode,
    sessionProcessList,
    selectedProcessId,
    probingMcp,
    runningEval,
    notify,
    runAction,
    focusSession,
    setPreviewLoading,
    setPreviewSnapshot,
    setSelectedProcessId,
    setSelectedLogProcId,
    setMainTab,
    setShowDiffPane,
    setReviewPane,
    setBottomTab,
    setBottomCollapsed,
    setDiscoveredSkills,
    setDiscoveredPlugins,
    setDiscoveredContextPacks,
    setProbingMcp,
    setExternalMcpProbes,
    setRunningEval,
    setEvalReport,
    setContextModalTab,
    setModal,
    commands,
  } = args;

  async function handleInspectPreview(
    url: string,
    opts?: { path?: string; captureScreenshot?: boolean; viewportWidth?: number },
  ) {
    if (!activeSession || !url.trim()) return;
    setPreviewLoading(true);
    try {
      const res = await commands.cmdInspectPreview.run(
        { id: activeSession.id },
        {
          url: url.trim(),
          path: opts?.path ?? previewPath,
          capture_screenshot: Boolean(opts?.captureScreenshot),
          viewport_width: opts?.viewportWidth,
        },
      );
      if (res.status === 'applied' && res.output) {
        const o = res.output;
        setPreviewSnapshot({
          url: o.url,
          ok: o.ok,
          statusCode: o.status_code,
          title: o.title,
          html: o.html,
          elapsedMs: o.elapsed_ms,
          consoleErrors: o.console_errors,
          failedRequests: o.failed_requests,
          screenshotDataUrl: o.screenshot_data_url || null,
          error: o.error || undefined,
        });
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not inspect preview.');
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleStartService(opts: {
    name: string;
    command: string;
    port?: number;
    processId?: number;
    openPreview?: boolean;
  }) {
    if (!activeSession || !opts.name.trim() || !opts.command.trim()) return;
    const outcome = await runAction(() =>
      commands.cmdStartService.run(
        { id: activeSession.id },
        {
          workspace_id: focusedWorkspaceId,
          name: opts.name.trim(),
          command: opts.command.trim(),
          port: opts.port,
          process_id: opts.processId,
        },
      ),
    );
    if (outcome?.status === 'applied' && outcome.output) {
      setSelectedProcessId(outcome.output.process_id);
      setSelectedLogProcId(outcome.output.process_id);
      if (opts.openPreview && outcome.output.preview_url) {
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('preview');
        void handleInspectPreview(outcome.output.preview_url, { path: previewPath });
      }
    }
  }

  async function handleStopService(processId: number) {
    await runAction(() => commands.cmdStopService.run({ id: processId }, {}));
  }

  async function handleSyncServices() {
    if (!activeSession) return;
    await runAction(() => commands.cmdSyncServices.run({ id: activeSession.id }, {}));
  }

  async function handleCaptureViewports() {
    if (!activeSession) return;
    const match = preferredPreview(sessionProcessList, selectedProcessId);
    const resolvedUrl = match?.preview_url || (match?.port ? `http://127.0.0.1:${match.port}` : '');
    await runAction(() =>
      commands.cmdCaptureViewports.run(
        { id: activeSession.id },
        {
          ...(resolvedUrl ? { url: resolvedUrl } : {}),
          path: previewPath || '/',
          viewports: 'desktop,tablet,mobile',
          color_scheme: lookMode === 'light' ? 'light' : 'dark',
          ...(match?.id != null ? { process_id: match.id } : {}),
        },
      ),
    );
  }

  async function handleRunVerification(seedPlan = false) {
    if (!activeSession) return;
    setBottomTab('verify');
    setBottomCollapsed(false);
    await runAction(() =>
      commands.cmdRunVerification.run(
        { id: activeSession.id },
        {
          spec_path: 'SPEC.md',
          seed_plan: seedPlan,
          color_scheme: lookMode === 'light' ? 'light' : 'dark',
        },
      ),
    );
  }

  async function handleSyncSkills() {
    if (!activeSession) return;
    const res = await commands.cmdSyncSkills.run({ id: activeSession.id }, {});
    if (res.status === 'applied' && res.output) {
      try {
        const parsedSkills = JSON.parse(res.output.skills_json) as DiscoveredSkillEntry[];
        const parsedPlugins = JSON.parse(res.output.plugins_json) as DiscoveredPluginEntry[];
        if (Array.isArray(parsedSkills) && parsedSkills.length > 0) setDiscoveredSkills(parsedSkills);
        if (Array.isArray(parsedPlugins) && parsedPlugins.length > 0) setDiscoveredPlugins(parsedPlugins);
        if (res.output.packs_json) {
          setDiscoveredContextPacks(JSON.parse(res.output.packs_json) as never);
        }
        notify('good', res.output.message);
      } catch {
        // ignore JSON parse issues
      }
    }
  }

  async function handleProbeExternalMcp() {
    if (!activeSession || probingMcp) return;
    setProbingMcp(true);
    try {
      const res = await commands.cmdProbeExternalMcp.run({ id: activeSession.id }, {});
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.probes_json) as ExternalMcpProbeView[];
          setExternalMcpProbes(Array.isArray(parsed) ? parsed : []);
        } catch {
          setExternalMcpProbes([]);
        }
        notify('good', res.output.message);
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not probe external MCP servers.');
      }
    } finally {
      setProbingMcp(false);
    }
  }

  async function handleRunEvalBenchmark(trials = 1, saveBaseline = false) {
    if (!activeSession || runningEval) return;
    setRunningEval(true);
    try {
      const maxCostUsd = Math.max(0.5, Number(((activeSession.token_budget ?? 250_000) / 100_000).toFixed(2)));
      const res = await commands.cmdRunEvalBenchmark.run(
        { id: activeSession.id },
        { trials, max_cost_usd: maxCostUsd, ...(saveBaseline ? { save_baseline: true } : {}) },
      );
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.report_json) as SessionEvalReportView;
          setEvalReport(parsed);
        } catch {
          // ignore parse issue
        }
        notify(res.output.passed === res.output.total ? 'good' : 'bad', res.output.message);
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Eval benchmark failed.');
      }
    } finally {
      setRunningEval(false);
    }
  }

  async function handleOpenContextSkills(tab: 'context' | 'skills' | 'plugins' = 'context') {
    setContextModalTab(tab);
    setModal('context');
    if (activeSession) {
      const res = await commands.cmdSyncSkills.run({ id: activeSession.id }, {});
      if (res.status === 'applied' && res.output) {
        try {
          const parsedSkills = JSON.parse(res.output.skills_json) as DiscoveredSkillEntry[];
          const parsedPlugins = JSON.parse(res.output.plugins_json) as DiscoveredPluginEntry[];
          if (Array.isArray(parsedSkills) && parsedSkills.length > 0) setDiscoveredSkills(parsedSkills);
          if (Array.isArray(parsedPlugins) && parsedPlugins.length > 0) setDiscoveredPlugins(parsedPlugins);
          if (res.output.packs_json) {
            setDiscoveredContextPacks(JSON.parse(res.output.packs_json) as never);
          }
        } catch {
          // keep defaults
        }
      }
    }
  }

  async function handleUpsertContext(input: {
    kind: string;
    ref: string;
    title: string;
    content?: string;
    enabled?: boolean;
    remove?: boolean;
  }) {
    if (!activeSession) return;
    await runAction(() => commands.cmdUpsertContext.run({ id: activeSession.id }, input));
  }

  async function handleCompactHistory() {
    if (!activeSession) return;
    await runAction(() => commands.cmdCompactContext.run({ id: activeSession.id }, {}));
  }

  async function handleCompactAndContinue() {
    if (!activeSession) return;
    const out = await runAction(() =>
      commands.cmdCompactAndContinue.run({ id: activeSession.id }, { drop_stale_pins: true }),
    );
    if (out?.status === 'applied' && out.output?.new_session_id) {
      focusSession(out.output.new_session_id, { openChat: true, compose: true });
      setModal(null);
    }
  }

  return {
    handleInspectPreview,
    handleStartService,
    handleStopService,
    handleSyncServices,
    handleCaptureViewports,
    handleRunVerification,
    handleSyncSkills,
    handleProbeExternalMcp,
    handleRunEvalBenchmark,
    handleOpenContextSkills,
    handleUpsertContext,
    handleCompactHistory,
    handleCompactAndContinue,
  };
}
