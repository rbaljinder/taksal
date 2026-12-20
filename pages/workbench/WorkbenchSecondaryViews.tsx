/**
 * Memoized Secondary Tab Host (`pages/workbench/WorkbenchSecondaryViews.tsx`).
 *
 * Extracted in Wave 75 out of `pages/workbench.page.tsx` (-725 lines):
 * - Tab 2: Live Cluster Studio (`ClusterStudioTab`)
 * - Tab 3: Cross-Repo Ripgrep & Semantic Search (`UnifiedSearchView`)
 * - Tab 4: Parallel Race Compare (`RaceArenaView`)
 * - Tab 5: Worktree Routines & Workflow DAGs (`RoutinesView`)
 * - Tab 6: GitHub PR & Review Cockpit (`GithubCockpitView`)
 * - Tab 7: Unified Connectors Hub (`ConnectorsView`)
 *
 * Mounted lazily only when `mainTab !== 'workspace'` so coding/chatting on Tab 1
 * incurs zero secondary-tab render or allocation cost.
 */
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { CodeSelectionSnippet, RaceCandidate } from '@mistriwork/agent-ui';
import { extractPatchFromDiffSummary } from '../workbenchHelpers.ts';
import type { AutonomyControlSnapshotUi } from './AutonomyControlRoom.tsx';
import type { ModelShootoutReportUi, ShootoutModelOption } from './ModelShootoutPanel.tsx';
import type { DurableWorkflowSnapshotUi, SwarmExecutionReportUi } from './SwarmConductorPanel.tsx';
import type { ClusterMeshState, LivingSpecUiState } from './ClusterMeshPanel.tsx';
import type {
  ClusterStudioApprovalItem,
  ClusterStudioAttachedWorkspace,
  ClusterStudioMessageItem,
  ClusterStudioProcessItem,
  ClusterStudioSessionItem,
  ClusterStudioToolItem,
  ObserveViewMode,
} from './ClusterStudioTab.tsx';
import type { ConnectorRow, ExternalItemRow } from './ConnectorsView.tsx';
import type {
  ActionRunDetailViewData,
  DiscoveredGithubRepoEntry,
  GithubCockpitViewProps,
  GithubExternalNotifRow,
  GithubPrRow,
  GithubRepoRow,
  PrDetailViewData,
  WorkflowRunViewItem,
} from './GithubCockpitView.tsx';
import type { RoutineRow, RoutineRunRow, RoutinesViewProps } from './RoutinesView.tsx';
import type {
  SearchScopeMode,
  SemanticHitUi,
  SemanticIndexStatsUi,
  UnifiedHistoryHit,
} from './UnifiedSearchView.tsx';
import type { DagNodeOutcomeView, DagRunSnapshotView } from './WorkflowDagPanel.tsx';
import { extractChangedPathsFromPatch } from './dailyWorkflowHelpers.ts';
import type { LiveStreamSnapshot, MainTab, SearchHit } from './uiPrimitives.tsx';

export function preloadSecondaryTabs(): void {
  void import('./ClusterStudioTab.tsx').catch(() => {});
  void import('./GithubCockpitView.tsx').catch(() => {});
  void import('./ConnectorsView.tsx').catch(() => {});
  void import('./RoutinesView.tsx').catch(() => {});
  void import('./UnifiedSearchView.tsx').catch(() => {});
}

const ClusterStudioTab = lazy(() => import('./ClusterStudioTab.tsx').then((m) => ({ default: m.ClusterStudioTab })));
const ConnectorsView = lazy(() => import('./ConnectorsView.tsx').then((m) => ({ default: m.ConnectorsView })));
const GithubCockpitView = lazy(() => import('./GithubCockpitView.tsx').then((m) => ({ default: m.GithubCockpitView })));
const RaceArenaView = lazy(() => import('./RaceArenaView.tsx').then((m) => ({ default: m.RaceArenaView })));
const RoutinesView = lazy(() => import('./RoutinesView.tsx').then((m) => ({ default: m.RoutinesView })));
const UnifiedSearchView = lazy(() => import('./UnifiedSearchView.tsx').then((m) => ({ default: m.UnifiedSearchView })));

export type SecondaryTab = Exclude<MainTab, 'workspace'>;

interface CommandRunner<TTarget, TInput, TOutput = unknown> {
  run: (
    target: TTarget,
    input: TInput,
  ) => Promise<{
    readonly status: string;
    readonly output?: TOutput;
    readonly message?: string;
  }>;
}

export interface SecondarySessionItem extends ClusterStudioSessionItem {
  readonly race_group?: string | null;
  readonly workspace_id: number;
  readonly input_tokens?: number | null;
  readonly cached_tokens?: number | null;
}

export interface SecondaryWorkspaceItem {
  readonly id: number;
  readonly name?: string;
  readonly branch: string;
  readonly diff_summary?: string | null;
  readonly insertions?: number | null;
  readonly deletions?: number | null;
  readonly files_changed?: number | null;
}

export interface SecondaryVerificationItem {
  readonly status: string;
  readonly passed_checks?: number | null;
  readonly total_checks?: number | null;
  readonly console_errors?: number | null;
  readonly viewports_captured?: number | null;
  readonly summary?: string | null;
}

export interface WorkbenchSecondaryViewsProps {
  readonly mainTab: SecondaryTab;
  readonly themeMode: 'dark' | 'light';
  readonly busy: boolean;
  readonly activeSessionId: number | undefined;
  readonly focusedWorkspace: SecondaryWorkspaceItem | undefined;
  readonly focusedRepo: { readonly id: number; readonly name: string } | undefined;
  readonly repoList: readonly GithubRepoRow[];
  readonly workspaceList: readonly SecondaryWorkspaceItem[];
  readonly workspaceById: ReadonlyMap<number, SecondaryWorkspaceItem>;
  readonly sessionList: readonly SecondarySessionItem[];
  readonly activeAttachedCount: number;
  readonly isMultiRepoAllScope: boolean;
  readonly spendBudget: { readonly shouldBlockLaunch: boolean; readonly headline: string };
  readonly latestVerificationBySession: ReadonlyMap<number, SecondaryVerificationItem>;
  readonly latestVerificationStatus: string | null;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string) => Promise<T | undefined>;
  readonly onFocusSession: (sessionId: number, opts?: { openChat?: boolean; openDiff?: boolean }) => void;
  readonly onBackToWorkspace: () => void;
  readonly onOpenWorkspaceFile: (workspaceId: number, filePath: string) => void;
  readonly onLoadComposerAndFocusChat: (text: string, toastMessage?: string, tone?: 'good' | 'info') => void;
  readonly onOpenSettings: () => void;
  readonly onOpenDoctor: () => void;
  readonly onOpenMergeWorkspaceId: (workspaceId: number | undefined) => void;
  readonly onLaunchRaceModal: () => void;
  readonly onOpenRenameModal: (target: { id: number; title: string; agent_role: string }) => void;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onUpsertContext: (payload: {
    kind: 'file' | 'spec' | 'note' | 'url';
    ref: string;
    title: string;
    content?: string;
    enabled?: boolean;
  }) => Promise<void>;

  // Tab 2: Cluster Studio
  readonly observeViewMode: ObserveViewMode;
  readonly onChangeObserveViewMode: (mode: ObserveViewMode) => void;
  readonly observedSessions: readonly SecondarySessionItem[];
  readonly observedStreamsStatus: string;
  readonly observedStreamsMap: Readonly<Record<string, LiveStreamSnapshot | undefined>>;
  readonly attachedBySession: ReadonlyMap<number, readonly ClusterStudioAttachedWorkspace[]>;
  readonly messagesBySession: ReadonlyMap<number, readonly ClusterStudioMessageItem[]>;
  readonly toolsBySession: ReadonlyMap<number, readonly ClusterStudioToolItem[]>;
  readonly latestToolBySession: ReadonlyMap<number, ClusterStudioToolItem>;
  readonly pendingApprovalList: readonly ClusterStudioApprovalItem[];
  readonly processesBySession: ReadonlyMap<number, readonly ClusterStudioProcessItem[]>;
  readonly onToggleWatchSession: (sessionId: number) => void;
  readonly meshState: ClusterMeshState;
  readonly onRunAgentMesh: (payload: {
    action: string;
    file_path?: string;
    session_id?: number;
    to_session_id?: number | string;
    agent_label?: string;
    branch?: string;
    base_branch?: string;
    reason?: string;
    kind?: string;
    subject?: string;
    body?: string;
    merge_id?: string;
    run_tests?: boolean;
    dry_run?: boolean;
  }) => Promise<void>;
  readonly livingSpecState: LivingSpecUiState | null;
  readonly onLivingSpecSteering: (payload: {
    action: string;
    title?: string;
    goal?: string;
    item_text?: string;
    item_id?: string;
    done?: boolean;
  }) => Promise<void>;

  // Tab 3: Search
  readonly searchQuery: string;
  readonly searchGlob: string;
  readonly searchRegex: boolean;
  readonly searchCaseSensitive: boolean;
  readonly searchScope: SearchScopeMode;
  readonly searchLoading: boolean;
  readonly searchMeta: { readonly total: number; readonly label: string; readonly truncated: boolean } | null;
  readonly readPreview: (hit: SearchHit) => Promise<string | undefined>;
  readonly searchHits: readonly SearchHit[];
  readonly historyHits: readonly UnifiedHistoryHit[];
  readonly semanticHits: readonly SemanticHitUi[];
  readonly semanticStats: SemanticIndexStatsUi | null;
  readonly onSearchQueryChange: (val: string) => void;
  readonly onSearchGlobChange: (val: string) => void;
  readonly onToggleRegex: () => void;
  readonly onToggleCaseSensitive: () => void;
  readonly onSelectScope: (scope: SearchScopeMode) => void;
  readonly onSubmitSearch: (query: string, scopeOverride?: SearchScopeMode) => void;

  // Tab 4: Race Compare
  readonly raceGroupName: string | null;
  readonly raceWinnerId: string | undefined;
  readonly raceCandidates: readonly RaceCandidate[];

  // Tab 5: Routines & DAGs
  readonly routineList: readonly RoutineRow[];
  readonly routineRunList: readonly RoutineRunRow[];
  readonly workflowTemplates: NonNullable<RoutinesViewProps['workflowTemplates']>;
  readonly setWorkflowTemplates: Dispatch<SetStateAction<NonNullable<RoutinesViewProps['workflowTemplates']>>>;
  readonly dagRunning: boolean;
  readonly setDagRunning: Dispatch<SetStateAction<boolean>>;
  readonly latestDagRun: DagRunSnapshotView | null;
  readonly setLatestDagRun: Dispatch<SetStateAction<DagRunSnapshotView | null>>;

  // Tab 6: GitHub Cockpit
  readonly githubPrList: readonly GithubPrRow[];
  readonly githubNotifications: readonly GithubExternalNotifRow[];
  readonly discoveredGithubRepos: readonly DiscoveredGithubRepoEntry[];
  readonly setDiscoveredGithubRepos: Dispatch<SetStateAction<readonly DiscoveredGithubRepoEntry[]>>;
  readonly prDetailById: Readonly<Record<number, PrDetailViewData>>;
  readonly actionsRuns: readonly WorkflowRunViewItem[];
  readonly activeActionDetail: ActionRunDetailViewData | null;
  readonly workflowDispatches: GithubCockpitViewProps['workflowDispatches'];
  readonly activeActionArtifacts: GithubCockpitViewProps['activeActionArtifacts'];
  readonly syncingCockpit: boolean;
  readonly setSyncingCockpit: Dispatch<SetStateAction<boolean>>;
  readonly onInspectPr: (prId: number) => Promise<void>;
  readonly onSyncPrProof: (prId: number) => Promise<void>;
  readonly onPlanPrAutoFix: (pr: GithubPrRow) => Promise<void>;
  readonly onListActionsRuns: (repoId: number, slug?: string, branch?: string) => Promise<void>;
  readonly onInspectActionJob: (repoId: number, slug: string, runId: number, jobId?: number) => Promise<void>;

  // Tab 7: Connectors
  readonly connectorList: readonly ConnectorRow[];
  readonly externalItemList: readonly ExternalItemRow[];
  readonly providerModels?: readonly ShootoutModelOption[];

  // Secondary-tab commands
  readonly commands: {
    readonly cmdApprove: CommandRunner<{ id: number }, { decision_note?: string }>;
    readonly cmdDeny: CommandRunner<{ id: number }, { decision_note?: string }>;
    readonly cmdSteerSession: CommandRunner<{ id: number }, { directive: string }>;
    readonly cmdStopSession: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdAttachWorkspace: CommandRunner<{ id: number }, { repository_id: number; added_by: string }>;
    readonly cmdRunVerification: CommandRunner<{ id: number }, { spec_path: string; color_scheme: 'light' | 'dark' }>;
    readonly cmdPickRaceWinner: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdRunModelShootout: CommandRunner<
      { id: number },
      { prompt_override?: string; provider_ids_csv?: string },
      { readonly report_json?: string; readonly html_report?: string; readonly summary?: string }
    >;
    readonly cmdRunSwarmConductor: CommandRunner<
      { id: number },
      { goal: string; parallel_coders?: number; enqueue_merge?: boolean; mode?: string; parent_session_id?: number },
      { readonly report_json?: string; readonly summary?: string }
    >;
    readonly cmdInspectDurableWorkflows: CommandRunner<
      Record<string, never>,
      { limit?: number; maintenance_action?: string; target_id?: string; older_than_days?: number },
      { readonly snapshot_json?: string; readonly maintenance_summary?: string }
    >;
    readonly cmdRunRoutineNow: CommandRunner<{ id: number }, { trigger_source: string }>;
    readonly cmdToggleRoutine: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdManageAutonomyPolicy: CommandRunner<
      Record<string, never>,
      {
        action: string;
        paused?: boolean;
        daily_spend_cap_usd?: number;
        auto_execute_routines?: boolean;
        auto_fix_failing_prs?: boolean;
        max_concurrent_autonomous?: number;
      },
      { readonly status_json?: string; readonly summary?: string }
    >;
    readonly cmdRunBackgroundRoutineSweep: CommandRunner<
      Record<string, never>,
      { lookback_minutes?: number; max_per_tick?: number },
      { readonly summary?: string }
    >;
    readonly cmdRunPrAutopilotSweep: CommandRunner<
      Record<string, never>,
      { max_per_tick?: number },
      { readonly summary?: string }
    >;
    readonly cmdRunConnectorSyncSweep: CommandRunner<
      Record<string, never>,
      { min_interval_minutes?: number },
      { readonly summary?: string }
    >;
    readonly cmdCreateRoutine: CommandRunner<
      { id: number },
      {
        name: string;
        kind: 'visual_qa' | 'ci_triage' | 'security_audit' | 'cleanup' | 'custom';
        trigger_kind: 'schedule' | 'on_ci_fail' | 'on_pr_comment' | 'manual';
        cron_expr: string;
        prompt: string;
        permission_mode: 'plan' | 'ask';
        token_budget: number;
      }
    >;
    readonly cmdRunWorkflowDag: CommandRunner<
      { id: number },
      { template_slug: string },
      { readonly ok: boolean; readonly summary: string; readonly waves_count?: number; readonly outcomes_json?: string }
    >;
    readonly cmdSaveWorkflowTemplate: CommandRunner<
      { id: number },
      { name: string; description: string; nodes_json: string },
      { readonly templates_json?: string; readonly message: string }
    >;
    readonly cmdDispatchGithubWorkflow: CommandRunner<
      { id: number },
      { repo_slug: string; workflow_file: string; ref: string; inputs_json: string }
    >;
    readonly cmdMergePrTrain: CommandRunner<{ id: number }, { strategy: string; pr_ids_csv: string; expected_heads: string }>;
    readonly cmdCascadeRebasePrStack: CommandRunner<
      { id: number },
      { pr_ids_json: string; dry_run: boolean },
      { readonly ok: boolean; readonly summary: string }
    >;
    readonly cmdSyncGithubCockpit: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdToggleWatchRepo: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdDiscoverGithubRepos: CommandRunner<{ id: number }, { owner?: string }, { readonly repos_json?: string }>;
    readonly cmdRegisterGithubRepo: CommandRunner<
      { id: number },
      { slug: string; name?: string; default_branch?: string; remote_url?: string }
    >;
    readonly cmdOpenPrInWorkbench: CommandRunner<
      { id: number },
      { intent: 'open' | 'review' | 'fix_ci' },
      { readonly session_id?: number; readonly suggested_prompt?: string | null }
    >;
    readonly cmdSendPrompt: CommandRunner<{ id: number }, { prompt: string }>;
    readonly cmdSubmitPrReview: CommandRunner<{ id: number }, { event: string; body?: string }>;
    readonly cmdMergeGithubPr: CommandRunner<{ id: number }, { method: string; expected_head: string }>;
    readonly cmdRerunGithubChecks: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdTogglePrDraft: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdReplyGithubPr: CommandRunner<{ id: number }, { body: string; file?: string; line?: number }>;
    readonly cmdSubmitBatchedPrReview: CommandRunner<
      { id: number },
      { event: string; body?: string; comments_json: string }
    >;
    readonly cmdResolveGithubThread: CommandRunner<{ id: number }, { resolve: boolean; thread_id?: string }>;
    readonly cmdUpdatePrBranchFromBase: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdFixAllPrThreads: CommandRunner<{ id: number }, Record<string, never>, { readonly prompt?: string }>;
    readonly cmdCancelGithubActionRun: CommandRunner<{ id: number }, { repo_slug: string; run_id: number }>;
    readonly cmdStartSessionFromExternalItem: CommandRunner<
      { id: number },
      { repository_id: number },
      { readonly session_id?: number }
    >;
    readonly cmdPinExternalItemToSession: CommandRunner<{ id: number }, { session_id: number }>;
    readonly cmdSyncConnector: CommandRunner<{ id: number }, Record<string, never>>;
    readonly cmdSendConnectorTestAlert: CommandRunner<
      { id: number },
      { event_kind: string; title: string; body: string }
    >;
    readonly cmdUpsertConnector: CommandRunner<
      { id: number },
      {
        provider: 'github' | 'jira' | 'confluence' | 'slack' | 'teams';
        name: string;
        credential_env: string;
        base_url?: string;
        channel_or_project?: string;
        notify_approvals: boolean;
        notify_routines: boolean;
        notify_prs: boolean;
        enabled: boolean;
      }
    >;
  };
}

const WorkbenchSecondaryViewsInner = memo(function WorkbenchSecondaryViewsInner(
  props: WorkbenchSecondaryViewsProps,
) {
  const {
    mainTab,
    themeMode,
    busy,
    activeSessionId,
    focusedWorkspace,
    focusedRepo,
    repoList,
    workspaceList,
    workspaceById,
    sessionList,
    activeAttachedCount,
    isMultiRepoAllScope,
    spendBudget,
    latestVerificationBySession,
    latestVerificationStatus,
    notify,
    runAction,
    onFocusSession,
    onBackToWorkspace,
    onOpenWorkspaceFile,
    onLoadComposerAndFocusChat,
    onOpenSettings,
    onOpenDoctor,
    onOpenMergeWorkspaceId,
    onLaunchRaceModal,
    onOpenRenameModal,
    onAddToChat,
    onUpsertContext,
    observeViewMode,
    onChangeObserveViewMode,
    observedSessions,
    observedStreamsStatus,
    observedStreamsMap,
    attachedBySession,
    messagesBySession,
    toolsBySession,
    latestToolBySession,
    pendingApprovalList,
    processesBySession,
    onToggleWatchSession,
    meshState,
    onRunAgentMesh,
    livingSpecState,
    onLivingSpecSteering,
    searchQuery,
    searchGlob,
    searchRegex,
    searchCaseSensitive,
    searchScope,
    searchLoading,
    searchMeta,
    readPreview,
    searchHits,
    historyHits,
    semanticHits,
    semanticStats,
    onSearchQueryChange,
    onSearchGlobChange,
    onToggleRegex,
    onToggleCaseSensitive,
    onSelectScope,
    onSubmitSearch,
    raceGroupName,
    raceWinnerId,
    raceCandidates,
    routineList,
    routineRunList,
    workflowTemplates,
    setWorkflowTemplates,
    dagRunning,
    setDagRunning,
    latestDagRun,
    setLatestDagRun,
    githubPrList,
    githubNotifications,
    discoveredGithubRepos,
    setDiscoveredGithubRepos,
    prDetailById,
    actionsRuns,
    activeActionDetail,
    workflowDispatches,
    activeActionArtifacts,
    syncingCockpit,
    setSyncingCockpit,
    onInspectPr,
    onSyncPrProof,
    onPlanPrAutoFix,
    onListActionsRuns,
    onInspectActionJob,
    connectorList,
    externalItemList,
    providerModels = [],
    commands,
  } = props;

  const [autonomySnapshot, setAutonomySnapshot] = useState<AutonomyControlSnapshotUi | null>(null);
  const [shootoutReport, setShootoutReport] = useState<ModelShootoutReportUi | null>(null);
  const [shootoutHtml, setShootoutHtml] = useState<string | null>(null);
  const [shootoutRunning, setShootoutRunning] = useState(false);
  const [swarmReport, setSwarmReport] = useState<SwarmExecutionReportUi | null>(null);
  const [swarmRunning, setSwarmRunning] = useState(false);
  const [workflowsSnapshot, setWorkflowsSnapshot] = useState<DurableWorkflowSnapshotUi | null>(null);
  const [workflowsLoading, setWorkflowsLoading] = useState(false);

  const refreshAutonomy = useCallback(async () => {
    try {
      const out = await commands.cmdManageAutonomyPolicy.run({}, { action: 'get' });
      if (out.status === 'applied' && out.output?.status_json) {
        setAutonomySnapshot(JSON.parse(out.output.status_json) as AutonomyControlSnapshotUi);
      }
    } catch {
      // ignore transient poll failures
    }
  }, [commands.cmdManageAutonomyPolicy]);

  const refreshWorkflows = useCallback(async () => {
    setWorkflowsLoading(true);
    try {
      const out = await commands.cmdInspectDurableWorkflows.run({}, { limit: 20 });
      if (out.status === 'applied' && out.output?.snapshot_json) {
        setWorkflowsSnapshot(JSON.parse(out.output.snapshot_json) as DurableWorkflowSnapshotUi);
      }
    } catch {
      // ignore transient poll failures
    } finally {
      setWorkflowsLoading(false);
    }
  }, [commands.cmdInspectDurableWorkflows]);

  useEffect(() => {
    if (mainTab === 'routines') {
      void refreshAutonomy();
    }
    if (mainTab === 'observe') {
      void refreshWorkflows();
    }
  }, [mainTab, refreshAutonomy, refreshWorkflows]);

  const raceFilesBySession = useMemo(() => {
    const map: Record<number, readonly string[]> = {};
    if (mainTab !== 'race' || !raceGroupName) return map;
    for (const racer of sessionList) {
      if (racer.race_group !== raceGroupName) continue;
      const ws = workspaceById.get(racer.workspace_id);
      map[racer.id] = extractChangedPathsFromPatch(extractPatchFromDiffSummary(ws?.diff_summary ?? null));
    }
    return map;
  }, [mainTab, raceGroupName, sessionList, workspaceById]);

  const raceScorecards = useMemo(() => {
    if (mainTab !== 'race' || !raceGroupName) return [];
    return sessionList
      .filter((s) => s.race_group === raceGroupName)
      .map((racer) => {
        const vr = latestVerificationBySession.get(racer.id);
        const ws = workspaceById.get(racer.workspace_id);
        return {
          sessionId: racer.id,
          workspaceId: racer.workspace_id,
          title: racer.title,
          insertions: ws?.insertions ?? 0,
          deletions: ws?.deletions ?? 0,
          filesChanged: ws?.files_changed ?? 0,
          estimatedCostUsd: racer.estimated_cost_usd ?? 0,
          cacheHitPct:
            racer.input_tokens && racer.input_tokens > 0
              ? Math.min(100, Math.round(((racer.cached_tokens ?? 0) / racer.input_tokens) * 100))
              : 0,
          verification: vr
            ? {
                status: vr.status,
                passedChecks: vr.passed_checks ?? 0,
                totalChecks: vr.total_checks ?? 0,
                consoleErrors: vr.console_errors ?? 0,
                viewportsCaptured: vr.viewports_captured ?? 0,
                summary: vr.summary ?? null,
              }
            : undefined,
        };
      });
  }, [mainTab, raceGroupName, sessionList, latestVerificationBySession, workspaceById]);

  const simpleRepoOptions = useMemo(
    () => repoList.map((r) => ({ id: r.id, name: r.name, slug: r.slug })),
    [repoList],
  );

  if (mainTab === 'observe') {
    return (
      <ClusterStudioTab
        observeViewMode={observeViewMode}
        onChangeViewMode={onChangeObserveViewMode}
        themeMode={themeMode}
        busy={busy}
        sessionList={sessionList}
        observedSessions={observedSessions}
        observedStreamsStatus={observedStreamsStatus}
        observedStreamsMap={observedStreamsMap}
        attachedBySession={attachedBySession}
        messagesBySession={messagesBySession}
        toolsBySession={toolsBySession}
        latestToolBySession={latestToolBySession}
        pendingApprovalList={pendingApprovalList}
        processesBySession={processesBySession}
        onToggleWatchSession={onToggleWatchSession}
        onApprove={(id, note) => void runAction(() => commands.cmdApprove.run({ id }, { decision_note: note }))}
        onDeny={(id, note) => void runAction(() => commands.cmdDeny.run({ id }, { decision_note: note }))}
        onSteer={async (sessionId, directive) => {
          await runAction(() => commands.cmdSteerSession.run({ id: sessionId }, { directive }));
        }}
        onOpenDiff={(sessionId) => onFocusSession(sessionId, { openDiff: true })}
        onOpenChat={(sessionId) => onFocusSession(sessionId, { openChat: true })}
        onFocusSession={(sessionId) => onFocusSession(sessionId)}
        onRenameSession={(obs) => onOpenRenameModal(obs)}
        onStopSession={(sessionId) => void runAction(() => commands.cmdStopSession.run({ id: sessionId }, {}))}
        repoName={focusedRepo?.name ?? repoList[0]?.name ?? 'Repository'}
        mesh={meshState}
        onRefreshMesh={() => void onRunAgentMesh({ action: 'snapshot' })}
        onClaimLease={(input) =>
          void onRunAgentMesh({
            action: 'claim_lease',
            file_path: input.filePath,
            session_id: input.sessionId,
            agent_label: input.agentLabel,
            branch: input.branch,
            reason: input.reason,
          })
        }
        onReleaseLease={(filePath) => void onRunAgentMesh({ action: 'release_lease', file_path: filePath })}
        onSendMeshMessage={(input) =>
          void onRunAgentMesh({
            action: 'send_message',
            session_id: input.fromSessionId,
            to_session_id: input.toSessionId,
            kind: input.kind,
            subject: input.subject,
            body: input.body,
            file_path: input.filesCsv,
          })
        }
        onEnqueueMerge={(input) =>
          void onRunAgentMesh({
            action: 'enqueue_merge',
            branch: input.branch,
            base_branch: input.baseBranch,
            run_tests: input.runTests,
          })
        }
        onRemoveMerge={(mergeId) => void onRunAgentMesh({ action: 'remove_merge', merge_id: mergeId })}
        onRunMergeQueue={(dryRun) => void onRunAgentMesh({ action: 'run_merge_queue', dry_run: dryRun })}
        livingSpec={livingSpecState}
        onSaveLivingSpec={(input) =>
          void onLivingSpecSteering({ action: 'save_spec', title: input.title, goal: input.goal })
        }
        onAddSpecContract={(contract) => void onLivingSpecSteering({ action: 'add_contract', item_text: contract })}
        onAddSpecCheck={(text) => void onLivingSpecSteering({ action: 'add_check', item_text: text })}
        onToggleSpecCheck={(itemId, done) =>
          void onLivingSpecSteering({ action: 'toggle_check', item_id: itemId, done })
        }
        swarmReport={swarmReport}
        swarmRunning={swarmRunning}
        workflowsSnapshot={workflowsSnapshot}
        workflowsLoading={workflowsLoading}
        onRefreshWorkflows={() => void refreshWorkflows()}
        onWorkflowMaintenance={({ action, targetId, olderThanDays }) => {
          void runAction(async () => {
            setWorkflowsLoading(true);
            try {
              const out = await commands.cmdInspectDurableWorkflows.run(
                {},
                {
                  limit: 20,
                  maintenance_action: action,
                  ...(targetId ? { target_id: targetId } : {}),
                  ...(olderThanDays != null ? { older_than_days: olderThanDays } : {}),
                },
              );
              if (out.status === 'applied' && out.output?.snapshot_json) {
                setWorkflowsSnapshot(JSON.parse(out.output.snapshot_json) as DurableWorkflowSnapshotUi);
                if (out.output.maintenance_summary) notify('good', out.output.maintenance_summary);
              }
              return out;
            } finally {
              setWorkflowsLoading(false);
            }
          });
        }}
        onLaunchSwarm={({ goal, parallelCoders, mode, dispatchTurns }) => {
          const repoId = focusedRepo?.id ?? repoList[0]?.id;
          if (!repoId) {
            notify('info', 'Attach a repository first to launch a Swarm DAG.');
            return;
          }
          void runAction(async () => {
            setSwarmRunning(true);
            try {
              const out = await commands.cmdRunSwarmConductor.run(
                { id: repoId },
                {
                  goal,
                  parallel_coders: parallelCoders,
                  enqueue_merge: true,
                  mode,
                  ...(dispatchTurns ? { dispatch_turns: true } : {}),
                  parent_session_id: activeSessionId ?? undefined,
                },
              );
              if (out.status === 'applied' && out.output?.report_json) {
                setSwarmReport(JSON.parse(out.output.report_json) as SwarmExecutionReportUi);
                if (out.output.summary) notify('good', out.output.summary);
                void onRunAgentMesh({ action: 'snapshot' });
                void refreshWorkflows();
              }
              return out;
            } finally {
              setSwarmRunning(false);
            }
          });
        }}
      />
    );
  }

  if (mainTab === 'search') {
    return (
      <UnifiedSearchView
        searchQuery={searchQuery}
        searchGlob={searchGlob}
        searchRegex={searchRegex}
        searchCaseSensitive={searchCaseSensitive}
        searchScope={searchScope}
        searchLoading={searchLoading}
        searchMeta={searchMeta}
        readPreview={readPreview}
        searchHits={searchHits}
        historyHits={historyHits}
        semanticHits={semanticHits}
        semanticStats={semanticStats}
        repoCount={repoList.length}
        attachedCount={activeAttachedCount}
        isMultiRepoAllScope={isMultiRepoAllScope}
        focusedBranch={focusedWorkspace?.branch ?? 'worktree'}
        hasActiveSession={activeSessionId != null}
        busy={busy}
        onSearchQueryChange={onSearchQueryChange}
        onSearchGlobChange={onSearchGlobChange}
        onToggleRegex={onToggleRegex}
        onToggleCaseSensitive={onToggleCaseSensitive}
        onSelectScope={onSelectScope}
        onSubmitSearch={onSubmitSearch}
        onOpenSession={(sessionId) => onFocusSession(sessionId, { openChat: true })}
        onOpenCodeHit={(hit) => {
          if (hit.attached !== false && hit.workspaceId > 0) {
            onOpenWorkspaceFile(hit.workspaceId, hit.path);
          } else {
            notify('info', `Attach ${hit.repoAlias} first to open ${hit.path} in the editor.`);
          }
        }}
        onAttachRepo={(repoId) => {
          if (activeSessionId == null) return;
          void runAction(() =>
            commands.cmdAttachWorkspace.run({ id: activeSessionId }, { repository_id: repoId, added_by: 'user' }),
          );
        }}
        onPinCodeHit={(hit) =>
          void onUpsertContext({
            kind: hit.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
            ref: `${hit.path}:${Math.max(1, hit.line - 15)}-${hit.line + 35}`,
            title: `${hit.path}:L${hit.line}`,
            enabled: true,
          })
        }
        onAddHitToChat={(hit) =>
          onAddToChat({
            path: `${hit.repoAlias}/${hit.path}`,
            startLine: hit.line,
            endLine: hit.line,
            text: hit.preview,
          })
        }
        onOpenSemanticHit={(hit) => {
          if (!focusedWorkspace) return;
          onOpenWorkspaceFile(focusedWorkspace.id, hit.path);
        }}
        onPinSemanticHit={(hit) =>
          void onUpsertContext({
            kind: hit.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
            ref: `${hit.path}:${Math.max(1, hit.line - 15)}-${hit.line + 45}`,
            title: `${hit.path}:L${hit.line}`,
            enabled: true,
          })
        }
        onAddSemanticHitToChat={(hit) =>
          onAddToChat({
            path: hit.path,
            startLine: hit.line,
            endLine: hit.line,
            text: hit.snippet,
          })
        }
      />
    );
  }

  if (mainTab === 'race') {
    const activeSessRow = sessionList.find((s) => s.id === activeSessionId);
    const activeMsgs = activeSessionId != null ? messagesBySession.get(activeSessionId) ?? [] : [];
    const firstUserPrompt = activeMsgs.find((m) => m.role === 'user')?.content ?? '';
    return (
      <RaceArenaView
        raceGroupName={raceGroupName}
        raceWinnerId={raceWinnerId}
        candidates={raceCandidates}
        filesBySession={raceFilesBySession}
        scorecards={raceScorecards}
        busy={busy}
        shootout={{
          activeSessionId,
          activeSessionTitle: activeSessRow?.title,
          defaultPrompt: firstUserPrompt,
          models: providerModels,
          report: shootoutReport,
          htmlReport: shootoutHtml,
          running: shootoutRunning,
          onRunShootout: ({ promptOverride, providerIds }) => {
            if (activeSessionId == null) {
              notify('info', 'Select a session first to run a Model Shootout.');
              return;
            }
            void runAction(async () => {
              setShootoutRunning(true);
              try {
                const out = await commands.cmdRunModelShootout.run(
                  { id: activeSessionId },
                  {
                    ...(promptOverride ? { prompt_override: promptOverride } : {}),
                    provider_ids_csv: providerIds.join(','),
                  },
                );
                if (out.status === 'applied' && out.output?.report_json) {
                  setShootoutReport(JSON.parse(out.output.report_json) as ModelShootoutReportUi);
                  setShootoutHtml(out.output.html_report ?? null);
                  if (out.output.summary) notify('good', out.output.summary);
                }
                return out;
              } finally {
                setShootoutRunning(false);
              }
            });
          },
        }}
        onMergeWinner={() => {
          const winnerWs = workspaceList.find((w) => String(w.id) === raceWinnerId);
          onOpenMergeWorkspaceId(winnerWs?.id ?? focusedWorkspace?.id);
        }}
        onLaunchRace={onLaunchRaceModal}
        onInspectSessionDiff={(sessionId) => onFocusSession(sessionId, { openDiff: true })}
        onReverifySession={(sessionId) =>
          void runAction(() =>
            commands.cmdRunVerification.run(
              { id: sessionId },
              { spec_path: 'SPEC.md', color_scheme: themeMode },
            ),
          )
        }
        onPickWinner={(wsId) => void runAction(() => commands.cmdPickRaceWinner.run({ id: Number(wsId) }, {}))}
        onInspectCandidateWorkspace={(wsId) => {
          const match = sessionList.find((s) => String(s.workspace_id) === wsId);
          if (match) onFocusSession(match.id);
        }}
      />
    );
  }

  if (mainTab === 'routines') {
    return (
      <RoutinesView
        routines={routineList}
        runs={routineRunList}
        repositories={simpleRepoOptions}
        busy={busy}
        onBackToWorkspace={onBackToWorkspace}
        autonomyControl={{
          snapshot: autonomySnapshot,
          onRefresh: () => void refreshAutonomy(),
          onTogglePause: () =>
            void runAction(async () => {
              const out = await commands.cmdManageAutonomyPolicy.run({}, { action: 'toggle_pause' });
              if (out.status === 'applied' && out.output?.status_json) {
                setAutonomySnapshot(JSON.parse(out.output.status_json) as AutonomyControlSnapshotUi);
                if (out.output.summary) notify('good', out.output.summary);
              }
              return out;
            }),
          onUpdatePolicy: (patch) =>
            void runAction(async () => {
              const out = await commands.cmdManageAutonomyPolicy.run(
                {},
                {
                  action: 'update',
                  ...(typeof patch.dailySpendCapUsd === 'number'
                    ? { daily_spend_cap_usd: patch.dailySpendCapUsd }
                    : {}),
                  ...(typeof patch.autoExecuteRoutines === 'boolean'
                    ? { auto_execute_routines: patch.autoExecuteRoutines }
                    : {}),
                  ...(typeof patch.autoFixFailingPrs === 'boolean'
                    ? { auto_fix_failing_prs: patch.autoFixFailingPrs }
                    : {}),
                },
              );
              if (out.status === 'applied' && out.output?.status_json) {
                setAutonomySnapshot(JSON.parse(out.output.status_json) as AutonomyControlSnapshotUi);
                if (out.output.summary) notify('good', out.output.summary);
              }
              return out;
            }),
          onTriggerSweep: (jobName) =>
            void runAction(async () => {
              const out =
                jobName === 'routine_sweep'
                  ? await commands.cmdRunBackgroundRoutineSweep.run({}, { lookback_minutes: 60, max_per_tick: 4 })
                  : jobName === 'pr_autopilot_sweep'
                    ? await commands.cmdRunPrAutopilotSweep.run({}, { max_per_tick: 10 })
                    : await commands.cmdRunConnectorSyncSweep.run({}, { min_interval_minutes: 1 });
              if (out.status === 'applied' && out.output?.summary) {
                notify('good', out.output.summary);
              }
              await refreshAutonomy();
              return out;
            }),
        }}
        onRunRoutineNow={(routineId) =>
          void runAction(() => commands.cmdRunRoutineNow.run({ id: routineId }, { trigger_source: 'manual' }))
        }
        onToggleRoutine={(routineId) =>
          void runAction(() => commands.cmdToggleRoutine.run({ id: routineId }, {}))
        }
        onCreateRoutine={(payload) =>
          void runAction(() =>
            commands.cmdCreateRoutine.run(
              { id: payload.repositoryId },
              {
                name: payload.name,
                kind: payload.kind,
                trigger_kind: payload.triggerKind,
                cron_expr: payload.cronExpr,
                prompt: payload.prompt,
                permission_mode: payload.permissionMode,
                token_budget: payload.tokenBudget,
              },
            ),
          )
        }
        onInspectSessionDiff={(sessId) => onFocusSession(sessId, { openDiff: true })}
        workflowTemplates={workflowTemplates}
        activeSessionId={activeSessionId}
        dagRunning={dagRunning}
        latestDagRun={latestDagRun}
        onCloseDagRun={() => setLatestDagRun(null)}
        onSendDagSummaryToThread={(summaryText) =>
          onLoadComposerAndFocusChat(summaryText, 'Loaded DAG Mission Control summary into composer.', 'good')
        }
        onRunWorkflowTemplate={(slug) => {
          if (activeSessionId == null) {
            notify('info', 'Select or start a session first to run a Workflow DAG.');
            return;
          }
          void runAction(async () => {
            setDagRunning(true);
            try {
              if (spendBudget.shouldBlockLaunch) {
                notify('bad', spendBudget.headline);
                onOpenSettings();
                return;
              }
              const out = await commands.cmdRunWorkflowDag.run(
                { id: activeSessionId },
                { template_slug: slug },
              );
              if (out.status === 'applied' && out.output) {
                let outcomes: DagNodeOutcomeView[] = [];
                try {
                  const parsed = JSON.parse(out.output.outcomes_json || '[]') as unknown;
                  if (Array.isArray(parsed)) outcomes = parsed as DagNodeOutcomeView[];
                } catch {
                  // ignore parse error
                }
                const tpl = workflowTemplates.find((w) => w.slug === slug);
                setLatestDagRun({
                  label: tpl?.name ?? slug,
                  ok: Boolean(out.output.ok),
                  summary: out.output.summary,
                  wavesCount: out.output.waves_count ?? 1,
                  outcomes,
                  ranAt: new Date().toISOString(),
                });
                notify(out.output.ok ? 'good' : 'bad', out.output.summary);
              }
              return out;
            } finally {
              setDagRunning(false);
            }
          });
        }}
        onSaveWorkflowTemplate={(payload) => {
          const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
          if (!targetRepoId) {
            notify('info', 'Attach a repository first to save workflow templates.');
            return;
          }
          void runAction(async () => {
            const out = await commands.cmdSaveWorkflowTemplate.run(
              { id: targetRepoId },
              {
                name: payload.name,
                description: payload.description,
                nodes_json: JSON.stringify(payload.nodes),
              },
            );
            if (out.status === 'applied' && out.output) {
              try {
                const parsed = JSON.parse(out.output.templates_json || '[]') as typeof workflowTemplates;
                if (Array.isArray(parsed) && parsed.length > 0) setWorkflowTemplates(parsed);
              } catch {
                // ignore
              }
              notify('good', out.output.message);
            }
            return out;
          });
        }}
      />
    );
  }

  if (mainTab === 'github') {
    return (
      <GithubCockpitView
        prs={githubPrList}
        repositories={repoList}
        notifications={githubNotifications}
        discoveredRepos={discoveredGithubRepos}
        prDetailById={prDetailById}
        actionsRuns={actionsRuns}
        activeActionDetail={activeActionDetail}
        workflowDispatches={workflowDispatches}
        activeActionArtifacts={activeActionArtifacts}
        activeSessionId={activeSessionId ?? null}
        onDispatchWorkflow={(repoId, slug, workflowFile, ref, inputs) =>
          void runAction(async () => {
            const out = await commands.cmdDispatchGithubWorkflow.run(
              { id: repoId },
              {
                repo_slug: slug,
                workflow_file: workflowFile,
                ref,
                inputs_json: JSON.stringify(inputs),
              },
            );
            if (out.status === 'applied') void onListActionsRuns(repoId, slug);
            return out;
          })
        }
        onMergePrTrain={(repoId, prIds, heads) =>
          void runAction(() =>
            commands.cmdMergePrTrain.run(
              { id: repoId },
              { strategy: 'squash', pr_ids_csv: prIds.join(','), expected_heads: heads },
            ),
          )
        }
        onCascadeRebasePrStack={(repoId, prIds, dryRun) =>
          void runAction(async () => {
            const out = await commands.cmdCascadeRebasePrStack.run(
              { id: repoId },
              { pr_ids_json: JSON.stringify(prIds), dry_run: dryRun },
            );
            if (out.status === 'applied' && out.output) {
              notify(out.output.ok ? 'good' : 'bad', out.output.summary);
            }
            return out;
          })
        }
        onSyncPrProof={(prId) => void onSyncPrProof(prId)}
        busy={busy}
        syncing={syncingCockpit}
        onSyncCockpit={() => {
          const targetRepoId = repoList[0]?.id;
          if (!targetRepoId) return;
          setSyncingCockpit(true);
          void runAction(() => commands.cmdSyncGithubCockpit.run({ id: targetRepoId }, {})).finally(() =>
            setSyncingCockpit(false),
          );
        }}
        onToggleWatchRepo={(repoId) =>
          void runAction(() => commands.cmdToggleWatchRepo.run({ id: repoId }, {}))
        }
        onDiscoverRepos={(owner) => {
          const targetRepoId = repoList[0]?.id;
          if (!targetRepoId) return;
          void runAction(async () => {
            const out = await commands.cmdDiscoverGithubRepos.run(
              { id: targetRepoId },
              owner ? { owner } : {},
            );
            if (out.status === 'applied' && out.output?.repos_json) {
              try {
                const parsed = JSON.parse(out.output.repos_json) as DiscoveredGithubRepoEntry[];
                if (Array.isArray(parsed)) setDiscoveredGithubRepos(parsed);
              } catch {
                // Ignore malformed JSON
              }
            }
            return out;
          });
        }}
        onRegisterRepo={(payload) => {
          const targetRepoId = repoList[0]?.id;
          if (!targetRepoId) return;
          const input: {
            slug: string;
            name?: string;
            default_branch?: string;
            remote_url?: string;
          } = { slug: payload.slug };
          if (payload.name) input.name = payload.name;
          if (payload.defaultBranch) input.default_branch = payload.defaultBranch;
          if (payload.remoteUrl) input.remote_url = payload.remoteUrl;
          void runAction(() => commands.cmdRegisterGithubRepo.run({ id: targetRepoId }, input));
        }}
        onOpenPrInWorkbench={(prId, intent = 'open') => {
          void runAction(async () => {
            const out = await commands.cmdOpenPrInWorkbench.run({ id: prId }, { intent });
            if (out.status === 'applied' && out.output?.session_id) {
              const targetSessionId = out.output.session_id;
              onFocusSession(targetSessionId, { openChat: true, openDiff: true });
              if (
                (intent === 'review' || intent === 'fix_ci') &&
                out.output.suggested_prompt?.trim()
              ) {
                notify(
                  'good',
                  intent === 'fix_ci'
                    ? 'PR worktree & CI logs ready — launching CI fix turn…'
                    : 'PR worktree ready — starting grounded agent review…',
                );
                await commands.cmdSendPrompt.run(
                  { id: targetSessionId },
                  {
                    prompt: out.output.suggested_prompt.trim(),
                  },
                );
              }
            }
            return out;
          });
        }}
        onInspectPr={(prId) => void onInspectPr(prId)}
        onOpenDoctor={onOpenDoctor}
        onSubmitPrReview={(prId, event, body) =>
          void runAction(() =>
            commands.cmdSubmitPrReview.run({ id: prId }, body ? { event, body } : { event }),
          )
        }
        onMergePr={(prId, method, head) =>
          void runAction(() => commands.cmdMergeGithubPr.run({ id: prId }, { method, expected_head: head }))
        }
        onRerunChecks={(prId) =>
          void runAction(() => commands.cmdRerunGithubChecks.run({ id: prId }, {}))
        }
        onTogglePrDraft={(prId) =>
          void runAction(async () => {
            const out = await commands.cmdTogglePrDraft.run({ id: prId }, {});
            if (out.status === 'applied') void onInspectPr(prId);
            return out;
          })
        }
        onReplyPrThread={(prId, body, file, line) => {
          const payload: { body: string; file?: string; line?: number } = { body };
          if (file) payload.file = file;
          if (typeof line === 'number' && line > 0) payload.line = line;
          void runAction(async () => {
            const out = await commands.cmdReplyGithubPr.run({ id: prId }, payload);
            if (out.status === 'applied') void onInspectPr(prId);
            return out;
          });
        }}
        latestVerifyStatus={latestVerificationStatus}
        onSubmitBatchedReview={(prId, event, body, comments) =>
          void runAction(async () => {
            const out = await commands.cmdSubmitBatchedPrReview.run(
              { id: prId },
              { event, ...(body ? { body } : {}), comments_json: JSON.stringify(comments) },
            );
            if (out.status === 'applied') void onInspectPr(prId);
            return out;
          })
        }
        onResolvePrThread={(prId, resolve, threadId) =>
          void runAction(async () => {
            const payload: { resolve: boolean; thread_id?: string } = { resolve };
            if (threadId) payload.thread_id = threadId;
            const out = await commands.cmdResolveGithubThread.run({ id: prId }, payload);
            if (out.status === 'applied') void onInspectPr(prId);
            return out;
          })
        }
        onUpdatePrBranch={(prId) =>
          void runAction(() => commands.cmdUpdatePrBranchFromBase.run({ id: prId }, {}))
        }
        onPlanPrAutoFix={(pr) => void onPlanPrAutoFix(pr)}
        onFixAllPrThreads={(prId) => {
          void runAction(async () => {
            const out = await commands.cmdFixAllPrThreads.run({ id: prId }, {});
            if (out.status === 'applied' && out.output?.prompt) {
              onLoadComposerAndFocusChat(out.output.prompt);
            }
            return out;
          });
        }}
        onListActionsRuns={(repoId, slug, branch) => void onListActionsRuns(repoId, slug, branch)}
        onInspectActionJob={(repoId, slug, runId, jobId) => void onInspectActionJob(repoId, slug, runId, jobId)}
        onCancelActionRun={(repoId, slug, runId) =>
          void runAction(async () => {
            const out = await commands.cmdCancelGithubActionRun.run(
              { id: repoId },
              { repo_slug: slug, run_id: runId },
            );
            if (out.status === 'applied') void onListActionsRuns(repoId, slug);
            return out;
          })
        }
        onSendCiLogToAgent={(summary) =>
          onLoadComposerAndFocusChat(
            summary,
            'Loaded failing CI log details into chat composer — review and press Send.',
            'info',
          )
        }
        onJumpToCodeFile={(filePath) => {
          if (!focusedWorkspace) return;
          onOpenWorkspaceFile(focusedWorkspace.id, filePath);
        }}
        onStartSessionFromNotif={(itemId, repositoryId) => {
          void runAction(async () => {
            const out = await commands.cmdStartSessionFromExternalItem.run(
              { id: itemId },
              { repository_id: repositoryId },
            );
            if (out.status === 'applied' && out.output?.session_id) {
              onFocusSession(out.output.session_id, { openChat: true });
            }
            return out;
          });
        }}
        onPinNotifToSession={(itemId, sessionId) =>
          void runAction(() =>
            commands.cmdPinExternalItemToSession.run({ id: itemId }, { session_id: sessionId }),
          )
        }
        onJumpToSession={(sessId) => onFocusSession(sessId, { openChat: true })}
      />
    );
  }

  return (
    <ConnectorsView
      connectors={connectorList}
      externalItems={externalItemList}
      repositories={simpleRepoOptions}
      activeSessionId={activeSessionId ?? null}
      themeMode={themeMode}
      busy={busy}
      onSyncConnector={(connectorId) =>
        void runAction(() => commands.cmdSyncConnector.run({ id: connectorId }, {}))
      }
      onSendTestAlert={(connectorId, providerName) =>
        void runAction(() =>
          commands.cmdSendConnectorTestAlert.run(
            { id: connectorId },
            {
              event_kind: 'approval',
              title: `Taksal ${providerName.toUpperCase()} Connector Test Alert`,
              body: 'End-to-end alert routing verified from Taksal Connectors Hub (approval + PR + routine alerts enabled).',
            },
          ),
        )
      }
      onUpsertConnector={(payload) => {
        const targetRepoId = repoList[0]?.id;
        if (!targetRepoId) return;
        const input: {
          provider: 'github' | 'jira' | 'confluence' | 'slack' | 'teams';
          name: string;
          credential_env: string;
          base_url?: string;
          channel_or_project?: string;
          notify_approvals: boolean;
          notify_routines: boolean;
          notify_prs: boolean;
          enabled: boolean;
        } = {
          provider: payload.provider,
          name: payload.name,
          credential_env: payload.credentialEnv,
          notify_approvals: payload.notifyApprovals,
          notify_routines: payload.notifyRoutines,
          notify_prs: payload.notifyPrs,
          enabled: true,
        };
        if (payload.baseUrl) input.base_url = payload.baseUrl;
        if (payload.channelOrProject) input.channel_or_project = payload.channelOrProject;
        void runAction(() => commands.cmdUpsertConnector.run({ id: targetRepoId }, input));
      }}
      onStartSessionFromItem={(itemId, repositoryId) => {
        void runAction(async () => {
          const out = await commands.cmdStartSessionFromExternalItem.run(
            { id: itemId },
            { repository_id: repositoryId },
          );
          if (out.status === 'applied' && out.output?.session_id) {
            onFocusSession(out.output.session_id, { openChat: true });
          }
          return out;
        });
      }}
      onPinItemToSession={(itemId, sessionId) =>
        void runAction(() =>
          commands.cmdPinExternalItemToSession.run({ id: itemId }, { session_id: sessionId }),
        )
      }
      onJumpToSession={(sessId) => onFocusSession(sessId, { openChat: true })}
    />
  );
});

export const WorkbenchSecondaryViews = memo(function WorkbenchSecondaryViews(
  props: WorkbenchSecondaryViewsProps,
) {
  return (
    <Suspense fallback={<div className="tk-lazy-loading">Loading view…</div>}>
      <WorkbenchSecondaryViewsInner {...props} />
    </Suspense>
  );
});
