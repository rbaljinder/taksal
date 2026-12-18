import { useTaskDrafts } from './workbench/useTaskDrafts.tsx';
import { TaskFinder } from './workbench/TaskFinder.tsx';
import { readLocal, saveLocal, mergeById, useTaskUpdates, useSavedQueues, useInterruptedPrompts } from './workbench/continuity.ts';
import type { TaskActivity } from './workbench/SessionActivity.tsx';
import { providerCheck, runtimeForProvider } from '../shared/providerRuntime.ts';
import type { CheckoutStatus } from '../shared/checkout.ts';
import { composePrompt, promptError, useSessionValue } from './workbench/sessionWorkflow.ts';
import { preferredPreview } from './workbench/previewServices.ts';
import { fitDesktop, BUILD_RATIO, clamp } from './workbench/desktopLayout.ts';
import { resizeKeys, useWindowSize } from './workbench/desktopControls.tsx';
/**
 * Taksal — Focused Code/Diff, GitHub PR & Multi-Repo Multi-Agent Coding IDE (`pages/workbench.page.tsx`).
 *
 * Built natively on Mistri 1.7.0 (`layout: 'bare'`, `useLook`, `useBlocker`, `page.useRows`, `page.useCommand`,
 * `page.useAgentStream`, `page.useAgentStreams`), `@mistriwork/agent-ui`, and `@mistriwork/agent-ui/pierre`
 * backed by `@pierre/diffs@1.7.2` + `@pierre/diffs/edit`.
 */
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import * as pierreDiffs from '@pierre/diffs/react';
import { Editor as PierreEditor } from '@pierre/diffs/edit';
import {
  AgentUiProvider,
  CommandPalette,
  RaceCompare,
  TabStrip,
  mergeStreamingTurn,
  streamStateToApprovals,
  streamStateToToolCalls,
  type AgentThreadMessage,
  type ApprovalQueueItem,
  type CodeAnnotation,
  type CodeSelectionSnippet,
  type CommandPaletteItem,
  type ComposerAttachment,
  type DiffAnnotation,
  type FileTreeEntry,
  type FileTreeRoot,
  type ModelOption,
  type PlanStep,
  type PlanStepStatus,
  type RaceCandidate,
  type ToolCallRecord,
} from '@mistriwork/agent-ui';
import { createPierreSurfaces } from '@mistriwork/agent-ui/pierre';
import {
  Checkbox,
  definePage,
  Select,
  TextArea,
  TextField,
  useBlocker,
  useBulkCommand,
  useLookControls,
  useNavigate,
  useViewer,
  usePersistedParam,
} from '@mistriwork/mistri/page';
import {
  buildCompactReviewTree,
  detectRichPreviewKind,
  extractFileRefFromCodeSpan,
  extractGitStatusMap,
  extractPatchFromDiffSummary,
  extractPrNumber,
  shortRepoLabel,
  splitFilePatchIntoHunks,
  splitUnifiedPatchByFile,
  summarizeApprovalPreview,
} from './workbenchHelpers.ts';
import {
  AppPreviewPane,
  type PreviewSnapshotState,
  type SessionProcessRow,
  type VisualSnapshotRow,
} from './workbench/AppPreviewPane.tsx';
import {
  type TurnCheckpointDiffView,
  type WorktreeCheckpointView,
} from './workbench/CheckpointsModal.tsx';
import {
  extractClickedIdentifierFromMouseEvent,
  filterDiagnosticsForFile,
  mergeDiagnosticsIntoAnnotations,
} from './workbench/editorIntelHelpers.ts';
import {
  closeOpenEditorTab,
  upsertOpenEditorTab,
  type OpenEditorTab,
} from './workbench/editorTabsHelpers.ts';
import {
  type ComposerImageAttachment,
  type ComposerMentionCandidate,
  type QueuedFollowupItem,
} from './workbench/ComposerDock.tsx';
import { ConflictResolverPanel, type ConflictedFileView } from './workbench/ConflictResolverPanel.tsx';
import {
  type AgentPersonaView,
  type ContextBudgetView,
  type DiscoveredPluginEntry,
  type DiscoveredSkillEntry,
  type ExternalMcpProbeView,
  type PromptInspectorViewData,
  type RepoMemoryEntryView,
  type SessionContextItemRow,
  type SessionEvalReportView,
} from './workbench/ContextSkillsModal.tsx';
import { DiffReviewHeaderBar } from './workbench/DiffReviewHeaderBar.tsx';
import { MobileWorkspaceNav } from './workbench/MobileWorkspaceNav.tsx';
import type { KnowledgeCitationUiItem, KnowledgeDocUiItem } from './workbench/KnowledgeBasePanel.tsx';
import { useWorkbenchCommandPalette } from './workbench/useWorkbenchCommandPalette.ts';
import { useWorkbenchIntelligenceState } from './workbench/useWorkbenchIntelligence.ts';
import { useWorkbenchCodeIntelActions } from './workbench/useWorkbenchCodeIntelActions.ts';
import { useWorkbenchGovernanceActions } from './workbench/useWorkbenchGovernanceActions.ts';
import { WorkbenchBottomDrawer } from './workbench/WorkbenchBottomDrawer.tsx';
import { PierreDiffReviewList } from './workbench/PierreDiffReviewList.tsx';
import { WorkspaceCodeEditorPane } from './workbench/WorkspaceCodeEditorPane.tsx';
import { WorkspaceChatPane } from './workbench/WorkspaceChatPane.tsx';

const LazyWorkbenchSecondaryViews = lazy(() =>
  import('./workbench/WorkbenchSecondaryViews.tsx').then((m) => ({ default: m.WorkbenchSecondaryViews })),
);
const LazyWorkbenchModalHost = lazy(() =>
  import('./workbench/WorkbenchModalHost.tsx').then((m) => ({ default: m.WorkbenchModalHost })),
);
import {
  type AccentPalettePref,
  type DensityPref,
  type ThemeModePref,
} from './workbench/SettingsModal.tsx';
import { TopNavBar } from './workbench/TopNavBar.tsx';
import {
  type SearchScopeMode,
  type SemanticHitUi,
} from './workbench/UnifiedSearchView.tsx';
import type { ParsedTerminalLocation } from './workbench/TerminalPanel.tsx';
import { CommitHistoryPanel } from './workbench/CommitHistoryPanel.tsx';
import {
  type ConnectorRow,
  type ExternalItemRow,
} from './workbench/ConnectorsView.tsx';
import {
  type RoutingPresetView,
  type SmartRoutingPolicyView,
  type WorkspaceAnalyticsView,
} from './workbench/AnalyticsModal.tsx';
import {
  type EnvironmentDoctorViewReport,
  type WorktreeHygieneReportView,
} from './workbench/EnvironmentDoctorModal.tsx';
import {
  type ActionRunDetailViewData,
  type DiscoveredGithubRepoEntry,
  type GithubPrRow,
  type PrDetailViewData,
  type WorkflowRunViewItem,
} from './workbench/GithubCockpitView.tsx';
import {
  NotificationInbox,
  type InboxApprovalEntry,
  type InboxCiAlert,
  type InboxCommentAlert,
  type InboxExternalAlert,
  type InboxProviderAlert,
  type InboxSessionAlert,
} from './workbench/NotificationInbox.tsx';
import { ObservedSessionCard } from './workbench/ObservedSessionCard.tsx';
import { PrePrReviewCard } from './workbench/PrePrReviewCard.tsx';
import { ReviewFileTree } from './workbench/ReviewFileTree.tsx';
import { type RoutineRow, type RoutineRunRow } from './workbench/RoutinesView.tsx';
import { type DagRunSnapshotView } from './workbench/WorkflowDagPanel.tsx';
import { type VisualDiffStatusView } from './workbench/VerifyDrawerPanel.tsx';
import {
  DiagnosticsStrip,
  type DiagnosticItemView,
  type DiagnosticsReportView,
} from './workbench/DiagnosticsStrip.tsx';
import { SessionTreeSidebar } from './workbench/SessionTreeSidebar.tsx';
import {
  type WorktreeBranchStashSnapshot,
} from './workbench/GitBranchStashModal.tsx';
import { type TestRunReportView } from './workbench/TestRunnerPanel.tsx';
import { type WorklistTaskUiItem } from './workbench/WorklistModal.tsx';
import { useLiveSessionPresence } from './workbench/useLiveSessionPresence.ts';
import { useWorkbenchInboxAlerts } from './workbench/useWorkbenchInboxAlerts.ts';
import { useWorkbenchShortcuts } from './workbench/useWorkbenchShortcuts.ts';
import {
  fireDesktopTurnAlert,
  loadNotifyChimePref,
  playTurnCompleteChime,
  saveNotifyChimePref,
  type NotifyChimePref,
} from './workbench/audioChime.ts';
import {
  buildAutoVerifyFixPrompt,
  buildTurnDiffLookup,
  computeFileOverlaps,
  computeReviewProgress,
  evaluateSpendBudgetClient,
  extractChangedPathsFromPatch,
  extractRelatedImportPaths,
  flattenFileHunks,
  loadPaletteFrecency,
  loadSpendCapPolicy,
  saveSpendCapPolicy,
  stepHunkCursor,
  type ParsedTracebackFrame,
  type PromptTemplateUiItem,
  type SpendCapPolicyClient,
} from './workbench/dailyWorkflowHelpers.ts';
import {
  ciToneColor,
  EMPTY_LIVE_STREAM_SNAPSHOT,
  PaneIcon,
  statusDotColor,
  TAKSAL_CSS,
  UiIcon,
  type AttachedWorkspaceItem,
  type BottomTab,
  type ChatSubTab,
  type DiffStyleMode,
  type FileBrowserTab,
  type GithubPrUiState,
  type LoadedFileState,
  type MainTab,
  type ModalKind,
  type MultiRepoFilePatch,
  type PendingLineComment,
  type ReasoningEffort,
  type ReviewPane,
  type SearchHit,
  type SidebarMode,
} from './workbench/uiPrimitives.tsx';

const page = definePage({
  label: 'Taksal',
  description:
    'Focused code/diff viewer, GitHub PR & review cockpit, Jira/Confluence/Slack/Teams connectors, built-in browser preview & multi-viewport visual gallery, repo-native verification & Race scorecards, token efficiency & metrics, scheduled/event routines, skills/plugins & context management, session processes & Docker tracker, and multi-repo coding IDE on Mistri 1.6.0 + @pierre/diffs@1.7.2.',
  icon: 'terminal',
  layout: 'bare',
  nav: { position: 1 },
  roles: ['viewer', 'operator', 'owner', 'admin'],
  reads: [
    'repository',
    'session',
    'session_workspace',
    'session_process',
    'session_context_item',
    'visual_snapshot',
    'verification_run',
    'routine',
    'routine_run',
    'github_pr',
    'connector',
    'external_item',
    'workspace',
    'message',
    'approval',
    'diff_comment',
    'provider_account',
    'plan_step',
    'tool_call',
    'terminal_log',
  ],
  commands: [
    'createWorkspace',
    'launchRace',
    'pickRaceWinner',
    'sendPrompt',
    'steerSession',
    'switchModel',
    'spawnSubagent',
    'stopSession',
    'approveRequest',
    'denyRequest',
    'refreshDiff',
    'commitWorkspace',
    'addDiffComment',
    'sendCommentToAgent',
    'startSession',
    'browseLocalFolders',
    'startFolderSession',
    'readWorktreeFile',
    'saveWorktreeFile',
    'runTerminalCommand',
    'searchWorktree',
    'revertWorktreeFile',
    'mergeWorkspace',
    'forkSession',
    'createPullRequest',
    'syncGithubPr',
    'fetchFailedCi',
    'renameSession',
    'togglePinSession',
    'archiveSession',
    'searchSessions',
    'attachWorkspaceToSession',
    'detachWorkspaceFromSession',
    'searchSessionWorkspaces',
    'createMultiRepoPRs',
    'startSessionService',
    'stopSessionService',
    'syncSessionServices',
    'inspectPreviewApp',
    'captureSessionViewports',
    'runSessionVerification',
    'syncSessionSkills',
    'upsertSessionContext',
    'compactSessionContext',
    'compactAndContinueSession',
    'updateSessionBudget',
    'createRoutine',
    'toggleRoutine',
    'runRoutineNow',
    'discoverGithubRepos',
    'toggleWatchRepository',
    'registerGithubRepo',
    'syncGithubCockpit',
    'openPrInWorkbench',
    'submitPrReview',
    'mergeGithubPullRequest',
    'rerunGithubChecks',
    'upsertConnector',
    'syncConnector',
    'sendConnectorTestAlert',
    'startSessionFromExternalItem',
    'pinExternalItemToSession',
    'writeMcpConfigToRepo',
    'inspectGithubPr',
    'listGithubActionsRuns',
    'inspectGithubActionJob',
    'cancelGithubActionRun',
    'togglePrDraft',
    'replyGithubPr',
    'searchSymbolsAndFiles',
    'discoverSessionServices',
    'interactPreviewApp',
    'openDesktopAppWindow',
    'submitBatchedPrReview',
    'resolveGithubThread',
    'updatePrBranchFromBase',
    'fixAllPrThreads',
    'inspectSessionPrompt',
    'searchUnifiedHistory',
    'dispatchGithubWorkflowCmd',
    'mergePrTrain',
    'saveSessionContextPack',
    'applySessionContextPack',
    'runWorktreeDbHook',
    'adoptDiscoveredPort',
    'inspectEnvironmentDoctor',
    'cancelActiveSessionTurn',
    'launchCliSignIn',
    'runGitWorktreeOp',
    'probeExternalMcpServers',
    'runSessionEvalBenchmark',
    'listSessionCheckpoints',
    'rewindWorktreeCheckpoint',
    'runAiDiffReview',
    'runGitHunkOp',
    'cancelTerminalCommand',
    'inspectCommitHistory',
    'inspectCommitDiff',
    'runCommitOp',
    'blameWorkspaceFile',
    'cascadeRebasePrStack',
    'draftPrProofBody',
    'listWorkflowTemplates',
    'runWorkflowDag',
    'saveWorkflowTemplateCmd',
    'manageRepoMemory',
    'manageRepoPersonas',
    'inspectWorktreeConflicts',
    'resolveWorktreeConflictCmd',
    'compareVisualBaselineCmd',
    'exportSessionReplayCmd',
    'inspectWorkspaceAnalytics',
    'updateRoutingPolicyCmd',
    'inspectWorktreeDiagnosticsCmd',
    'openInExternalEditor',
    'inspectAndSweepWorktrees',
    'inspectCheckpointDiff',
    'listPromptTemplates',
    'savePromptTemplate',
    'runWorktreeBranchStashCmd',
    'handoffSession',
    'syncPrProofBody',
    'runMultiRepoGitSync',
    'manageRepoPermissions',
    'manageWorklistTasks',
    'manageKnowledgeBase',
    'manageRepoHooks',
    'importExternalSetup',
    'manageAgentMesh',
    'queryCodeIntelligence',
    'manageLspIntelligence',
    'manageAutoFixAndRunners',
    'manageLivingSpecAndSteering',
    'inspectScopedWorktreeDiff',
    'runWorktreeTestSuite',
    'findSymbolReferencesCmd',
    'generateEngineeringDigest',
  ],
  params: { session: 'id' },
  component: TaksalIDE,
});
export default page;

const createPierreEditor = (opts: ConstructorParameters<typeof PierreEditor>[0]) => new PierreEditor(opts);

interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function TaksalIDE() {
  const navigate = useNavigate();
  const look = useLookControls();
  const [sessionParam, setSessionParam] = page.useParam('session');

  const viewer = useViewer();
  const scope = 'taksal.history.v1.' + encodeURIComponent(viewer.account || 'local') + '.';
  const [lastTask] = useState(() => Number(readLocal(scope + 'last')) || undefined);
  const requestedId = Number(sessionParam) || lastTask;
  const sessions = page.useRows('session', { sort: 'updated_at desc', limit: 120 });
  const outside = requestedId && sessions.data && !sessions.data.some(s => s.id === requestedId) ? requestedId : undefined;
  const selectedTask = page.useRecord('session', outside);
  const extraTask = selectedTask.data?.id === outside ? selectedTask.data : null;
  const [visited, setVisited] = useState<number[]>([]);
  const older = visited.filter(id => id !== outside && !sessions.data?.some(s => s.id === id));
  const previousTasks = page.useRows('session', {
    query: older.map(id => 'id = ' + id).join(' or ') || 'id = -1', enabled: !!older.length, limit: 12,
  });
  const sessionList = useMemo(() => {
    const past = (previousTasks.data ?? []).filter(s => s.id !== outside && !sessions.data?.some(r => r.id === s.id));
    return mergeById(sessions.data, extraTask ? [...past, extraTask] : past);
  }, [sessions.data, extraTask, previousTasks.data, outside]);
  const requested = sessionList.find(s => s.id === requestedId);
  const lastValid = sessionList.find(s => s.id === visited[0]);
  const activeSession = requested ?? lastValid ?? (outside && selectedTask.isPending ? undefined :
    sessionList.find(s => !s.archived && s.pinned) ??
    sessionList.find(s => !s.archived && s.status === 'awaiting_approval') ??
    sessionList.find(s => !s.archived && s.parent_session_id == null) ?? sessionList[0]);

  const sid = activeSession?.id ?? 0;
  useEffect(() => {
    if (!sid) return;
    saveLocal(scope + 'last', String(sid));
    setVisited(ids => [sid, ...ids.filter(id => id !== sid)].slice(0, 12));
  }, [sid, scope]);
  const previousSession = visited.map(id => sessionList.find(s => s.id === id && !s.archived && id !== sid)).find(Boolean);
  const readingKey = scope + 'position.' + sid;
  // Standalone app / PWA detection + install prompt handle.
  const [isStandaloneApp, setIsStandaloneApp] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEventLike | null>(null);

  // Load saved ergonomic layout prefs safely from localStorage.
  const savedLayout = useMemo(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('taksal.layout.v4') : null;
      if (!raw) return null;
      return JSON.parse(raw) as Partial<{
        sidebarMode: SidebarMode;
        sidebarWidth: number;
        showChatPane: boolean;
        showDiffPane: boolean;
        chatRatio: number;
        chatPosition: 'center' | 'right';
        filesRailOpen: boolean;
        filesRailWidth: number;
        reasoningEffort: ReasoningEffort;
        diffStyle: DiffStyleMode;
      }>;
    } catch {
      return null;
    }
  }, []);

  // First-class appearance & chat ergonomics preferences (persisted in localStorage;
  // theme mode & density are managed natively by Mistri 1.8.1 `useLookControls()`).
  const savedPrefs = useMemo(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('taksal.prefs.v1') : null;
      if (!raw) return null;
      return JSON.parse(raw) as Partial<{
        accentPalette: AccentPalettePref;
        compactChatMeta: boolean;
        expandReasoningByDefault: boolean;
      }>;
    } catch {
      return null;
    }
  }, []);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accentPalette, setAccentPalette] = useState<AccentPalettePref>(savedPrefs?.accentPalette ?? 'cobalt');
  const [compactChatMeta, setCompactChatMeta] = useState<boolean>(savedPrefs?.compactChatMeta ?? true);
  const [expandReasoningByDefault, setExpandReasoningByDefault] = useState<boolean>(
    savedPrefs?.expandReasoningByDefault ?? false,
  );

  const themePref: ThemeModePref = look.mode;
  const setThemePref = (next: ThemeModePref) => look.setMode(next);
  const densityPref: DensityPref = look.density;
  const setDensityPref = (next: DensityPref) => look.setDensity(next);
  const resolvedTheme: 'dark' | 'light' = look.resolvedMode;

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const root = document.documentElement;
    if (accentPalette === 'cobalt') root.removeAttribute('data-tk-accent');
    else root.setAttribute('data-tk-accent', accentPalette);

    try {
      window.localStorage.setItem(
        'taksal.prefs.v1',
        JSON.stringify({
          accentPalette,
          compactChatMeta,
          expandReasoningByDefault,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [accentPalette, compactChatMeta, expandReasoningByDefault]);

  const handleToggleTheme = () => {
    look.toggleMode();
  };

  // Auto-thin sidebar on narrower screens (< 1360px) when no saved preference exists.
  const viewport = useWindowSize();
  const defaultSidebarMode: SidebarMode =
    savedLayout?.sidebarMode ??
    (typeof window !== 'undefined' && window.innerWidth < 1360 ? 'thin' : 'wide');

  // Navigation & Assistant-First drag-resizable pane state (URL-synced via Mistri 1.7.0 usePersistedParam).
  const [rawViewParam, setRawViewParam] = usePersistedParam('view', {
    storageKey: 'taksal:view',
    defaultValue: 'workspace',
    omitDefault: true,
  });
  const VALID_MAIN_TABS: readonly MainTab[] = ['workspace', 'observe', 'search', 'race', 'routines', 'github', 'connectors'];
  const mainTab: MainTab = VALID_MAIN_TABS.includes(rawViewParam as MainTab)
    ? (rawViewParam as MainTab)
    : 'workspace';
  const setMainTab = (next: MainTab | ((prev: MainTab) => MainTab)) => {
    const resolved = typeof next === 'function' ? next(mainTab) : next;
    setRawViewParam(resolved);
  };
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(defaultSidebarMode);
  const [sidebarWidth, setSidebarWidth] = useState(savedLayout?.sidebarWidth ?? clamp(Math.round(viewport.width * 0.14), 232, 292));
  const [showChatPane, setShowChatPane] = useSessionValue(sid, savedLayout?.showChatPane ?? true);
  const [showDiffPane, setShowDiffPane] = useSessionValue(sid, savedLayout?.showDiffPane ?? false);
  const autoDiffInitializedRef = useRef(savedLayout?.showDiffPane !== undefined);
  const [chatRatio, setChatRatio] = useSessionValue(sid, savedLayout?.chatRatio ?? BUILD_RATIO);
  const [chatPosition, setChatPosition] = useSessionValue<'center' | 'right'>(sid, savedLayout?.chatPosition ?? 'center');
  const [filesRailOpen, setFilesRailOpen] = useSessionValue(sid, savedLayout?.filesRailOpen ?? true);
  const [filesRailWidth, setFilesRailWidth] = useState(savedLayout?.filesRailWidth ?? clamp(Math.round(viewport.width * 0.11), 196, 288));
  const fit = fitDesktop(viewport.width, sidebarMode, sidebarWidth, filesRailWidth, filesRailOpen,
    mainTab === 'workspace' && showChatPane && showDiffPane, chatRatio);
  const [pickerOpen, setPickerOpen] = useState(false);
  const floatingTree = !fit.dockable && pickerOpen;
  useEffect(() => {
    if (!floatingTree) return;
    const dismiss = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.tk-file-picker, [data-file-picker-trigger]')) setPickerOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [floatingTree]);
  const [fileBrowserTab, setFileBrowserTab] = useSessionValue<FileBrowserTab>(sid, 'changed');
  const [collapsedReviewDirs, setCollapsedReviewDirs] = useState<Record<string, boolean>>({});
  const [rawPaneParam, setRawPaneParam] = usePersistedParam('pane', {
    storageKey: 'taksal:pane',
    defaultValue: 'diff',
    omitDefault: true,
  });
  const VALID_REVIEW_PANES: readonly ReviewPane[] = ['diff', 'code', 'preview'];
  const reviewPane: ReviewPane = VALID_REVIEW_PANES.includes(rawPaneParam as ReviewPane)
    ? (rawPaneParam as ReviewPane)
    : 'diff';
  const treeVisible = reviewPane !== 'preview' && (fit.tree || floatingTree);
  const setReviewPane = (next: ReviewPane | ((prev: ReviewPane) => ReviewPane)) => {
    const resolved = typeof next === 'function' ? next(reviewPane) : next;
    setRawPaneParam(resolved);
  };
  const sessionPanes = useRef(new Map<number, ReviewPane>());
  useEffect(() => {
    if (!sid) return;
    const restored = sessionPanes.current.get(sid);
    if (restored && restored !== reviewPane) setReviewPane(restored);
  }, [sid]);
  useEffect(() => { if (sid) sessionPanes.current.set(sid, reviewPane); }, [sid, reviewPane]);
  const [chatSubTab, setChatSubTab] = useSessionValue<ChatSubTab>(sid, 'chat');
  const [bottomTab, setBottomTab] = useSessionValue<BottomTab>(sid, 'approvals');
  const [bottomCollapsed, setBottomCollapsed] = useSessionValue(sid, true);
  // Apply navigation requests only once the destination session has loaded.
  type SessionFocus = { openChat?: boolean; openDiff?: boolean; compose?: boolean };
  const [focusRequest, setFocusRequest] = useState<SessionFocus & { id: number }>();
  const focusSession = (id: number, options: SessionFocus = { openChat: true }) => {
    setSessionParam(id);
    setMainTab('workspace');
    setFocusRequest({ id, ...options });
  };
  const intent = useRef(0);
  useEffect(() => {
    const cancel = () => { intent.current++; setFocusRequest(undefined); };
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('keydown', cancel, true);
    return () => {
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('keydown', cancel, true);
    };
  }, []);
  const [bottomHeight, setBottomHeight] = useState(240);
  const [draggingPane, setDraggingPane] = useState<'sidebar' | 'files' | 'split' | 'bottom' | null>(null);
  const workspaceStageRef = useRef<HTMLDivElement | null>(null);
  const [taskQuery, setTaskQuery] = useState<string>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    if (!paletteOpen) return;
    const origin = document.activeElement;
    const palette = document.querySelector<HTMLElement>('.aui-palette');
    const input = palette?.querySelector('input');
    input?.focus();
    function searchHistory(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.isComposing || event.target !== input || !input) return;
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      setPaletteOpen(false);
      setTaskQuery(input.value.trim());
    }
    input?.addEventListener('keydown', searchHistory, true);
    function wrap(event: KeyboardEvent) {
      if (event.key !== 'Tab' || !palette || !input) return;
      const items = palette.querySelectorAll<HTMLButtonElement>('button:enabled');
      const last = items[items.length - 1] ?? input;
      if (document.activeElement === (event.shiftKey ? input : last)) {
        event.preventDefault();
        (event.shiftKey ? last : input).focus();
      }
    }
    palette?.addEventListener('keydown', wrap);
    return () => {
      palette?.removeEventListener('keydown', wrap);
      input?.removeEventListener('keydown', searchHistory, true);
      if (document.activeElement === document.body && origin instanceof HTMLElement) origin.focus();
    };
  }, [paletteOpen]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);

  // Multi-session sidebar search, collapsible tree, inline rename & live observation state.
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [collapsedTreeNodes, setCollapsedTreeNodes] = useState<Record<string, boolean>>({
    'section:archived': true,
  });
  // Switching via the palette or back button should reveal a previously folded folder.
  useEffect(() => {
    if (!activeSession) return;
    const key = `folder:${activeSession.workspace_id}`;
    setCollapsedTreeNodes(prev => prev[key] ? { ...prev, [key]: false } : prev);
  }, [sid, activeSession?.workspace_id]);
  const [inlineRenameId, setInlineRenameId] = useState<number | null>(null);
  const [inlineRenameText, setInlineRenameText] = useState('');
  const [watchedSessionIds, setWatchedSessionIds] = useState<number[]>([]);
  const [observerDrawerOpen, setObserverDrawerOpen] = useState(false);

  // Multi-repo scope state (`'all'` or a specific workspaceId) + sidebar project filter.
  const [scopedWorkspaceId, setScopedWorkspaceId] = useSessionValue<number | 'all'>(sid, 'all');
  const [selectedProjectId, setSelectedProjectId] = useState<number | 'all'>('all');

  // Composer, per-session draft persistence, reasoning effort & attachments state.
  const { draftsBySession, composerText, setComposerText, draftNotice, conflict: draftConflict } = useTaskDrafts(scope, sid);
  const [reasoningEffort, setReasoningEffort] = useState<'off' | 'low' | 'medium' | 'high'>(
    savedLayout?.reasoningEffort ?? 'medium',
  );
  const [attachments, setAttachments] = useSessionValue<ComposerAttachment[]>(sid, []);
  const [imageAttachments, setImageAttachments] = useSessionValue<ComposerImageAttachment[]>(sid, []);
  const [dagRunning, setDagRunning] = useState(false);

  // Browser online/offline resilience state is owned by livePresence.isOnline (single listener).

  // Diff review & Pierre code viewer/editor state.
  const [diffStyle, setDiffStyle] = useSessionValue<DiffStyleMode>(sid, savedLayout?.diffStyle ?? 'unified');
  const [selectedDiffFile, setSelectedDiffFile] = useSessionValue<string | undefined>(sid, undefined);
  const [activeHunkCursor, setActiveHunkCursor] = useSessionValue<{ fileKey: string; hunkIndex: number } | null>(sid, null);
  const [diffShowAllStacked, setDiffShowAllStacked] = useSessionValue(sid, true);
  const [viewedFiles, setViewedFiles] = useSessionValue<Record<string, boolean>>(sid, {});
  const [collapsedDiffFiles, setCollapsedDiffFiles] = useSessionValue<Record<string, boolean>>(sid, {});
  const [pendingComment, setPendingComment] = useSessionValue<PendingLineComment | null>(sid, null);
  const [commentBody, setCommentBody] = useSessionValue(sid, '');
  const [loadedFile, setLoadedFile] = useSessionValue<LoadedFileState | null>(sid, null);
  const [openEditorTabs, setOpenEditorTabs] = useSessionValue<readonly OpenEditorTab[]>(sid, []);
  const [inlineEditState, setInlineEditState] = useSessionValue<{
    readonly startLine: number;
    readonly endLine?: number;
    readonly instruction?: string;
  } | null>(sid, null);
  const [workspaceFilesCache, setWorkspaceFilesCache] = useState<Record<number, readonly string[]>>({});
  const [fileLoading, setFileLoading] = useSessionValue(sid, false);
  const [editingFile, setEditingFile] = useSessionValue(sid, false);
  const [autoInlineSuggest, setAutoInlineSuggest] = useState(true);
  const [codeViewMode, setCodeViewMode] = useSessionValue<'preview' | 'split' | 'source'>(sid, 'preview');
  const [draftFileContent, setDraftFileContent] = useSessionValue(sid, '');
  const hasUnsavedEditorChanges = editingFile && loadedFile != null && draftFileContent !== loadedFile.content;
  useBlocker(hasUnsavedEditorChanges, {
    message: 'You have unsaved edits in the code editor. Leave without saving?',
  });

  // GitHub PR & CI state keyed by workspaceId.
  const [prByWorkspace, setPrByWorkspace] = useState<Record<number, GithubPrUiState>>({});
  const [checksExpanded, setChecksExpanded] = useState(false);
  const [syncingPr, setSyncingPr] = useState(false);

  // Cross-repo code search state (⌘⇧F) & Quick-Open (⌘P).
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchGlob, setSearchGlob] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScopeMode>('attached');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchHits, setSearchHits] = useState<readonly SearchHit[]>([]);
  const [historyHits, setHistoryHits] = useState<
    readonly { kind: string; id: number; sessionId: number | null; title: string; snippet: string; createdAt: string }[]
  >([]);
  const [searchMeta, setSearchMeta] = useState<{ total: number; truncated: boolean; label: string } | null>(null);

  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState('');
  const [quickOpenFiles, setQuickOpenFiles] = useState<readonly { workspaceId: number; repoAlias: string; path: string }[]>([]);
  const [quickOpenSymbols, setQuickOpenSymbols] = useState<
    readonly { workspaceId: number; repoAlias: string; name: string; kind: string; path: string; line: number; signature: string }[]
  >([]);

  // Live Prompt & Cache Inspector state (Wave 6).
  const [promptInspector, setPromptInspector] = useState<PromptInspectorViewData | null>(null);

  // GitHub PR Inspector & Actions/Logs viewer state.
  const [prDetailById, setPrDetailById] = useState<Record<number, PrDetailViewData>>({});
  const [actionsRuns, setActionsRuns] = useState<readonly WorkflowRunViewItem[]>([]);
  const [activeActionDetail, setActiveActionDetail] = useState<ActionRunDetailViewData | null>(null);

  // Discovered repo-native service presets (package.json, docker-compose, Makefile, .taksal/services.json).
  const [servicePresets, setServicePresets] = useState<
    readonly { workspaceId: number; repoAlias: string; name: string; command: string; kind: string; source: string; defaultPort?: number; port?: number }[]
  >([]);
  const [processScope, setProcessScope] = useState<'session' | 'fleet'>('session');

  // Terminal, session processes & built-in browser preview state.
  const [termCommand, setTermCommand] = useState('');
  const [selectedProcessId, setSelectedProcessId] = useState<number | undefined>(undefined);
  const [previewPath, setPreviewPath] = useState('/');
  const [previewSnapshot, setPreviewSnapshot] = useState<PreviewSnapshotState | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [serviceNameInput, setServiceNameInput] = useState('web-app');
  const [serviceCmdInput, setServiceCmdInput] = useState('');
  const [selectedLogProcId, setSelectedLogProcId] = useState<number | undefined>(undefined);
  const [toast, setToast] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useSessionValue(sid, false);

  // Modal form state (Mistri form primitives only).
  const [wtName, setWtName] = useState('');
  const [wtBranch, setWtBranch] = useState('');
  const [wtRepoId, setWtRepoId] = useState('');
  const [sessTitle, setSessTitle] = useState('');
  const [sessWsId, setSessWsId] = useState('');
  const [sessRole, setSessRole] = useState('lead');
  const [sessMode, setSessMode] = useState('ask');
  const [sessProviderId, setSessProviderId] = useState('');
  const [sessExtraRepoIds, setSessExtraRepoIds] = useState<number[]>([]);
  const [raceTitle, setRaceTitle] = useState('');
  const [racePrompt, setRacePrompt] = useState('');
  const [subTitle, setSubTitle] = useState('');
  const [subRole, setSubRole] = useState('reviewer');
  const [subPrompt, setSubPrompt] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [forkTitle, setForkTitle] = useState('');
  const [forkCreateWorktree, setForkCreateWorktree] = useState(false);
  const [forkBranch, setForkBranch] = useState('');
  const [forkRuntime, setForkRuntime] = useState('native');
  const [forkMode, setForkMode] = useState('auto');
  const [forkProviderId, setForkProviderId] = useState('');
  const [mergeTargetBranch, setMergeTargetBranch] = useState('');
  const [mergeCommitMsg, setMergeCommitMsg] = useState('');
  const [mergeWorkspaceId, setMergeWorkspaceId] = useState<number | null>(null);
  const [prTitle, setPrTitle] = useState('');
  const [prBody, setPrBody] = useState('');
  const [prBaseBranch, setPrBaseBranch] = useState('');
  const [prDraft, setPrDraft] = useState(false);
  const [prAutoCommit, setPrAutoCommit] = useState(true);
  const [prMultiRepo, setPrMultiRepo] = useState(false);
  const [renameTargetId, setRenameTargetId] = useState<number | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameRole, setRenameRole] = useState('lead');
  const [attachRepoId, setAttachRepoId] = useState('');
  const [attachWorkspaceId, setAttachWorkspaceId] = useState('');
  const [attachBranch, setAttachBranch] = useState('');
  const [attachAlias, setAttachAlias] = useState('');

  // Live-synced Mistri rows.
  const repos = page.useRows('repository', { sort: 'id desc', limit: 100 });
  const workspaces = page.useRows('workspace', { sort: 'created_at desc', limit: 80 });
  const sessionWorkspaces = page.useRows('session_workspace', { limit: 240 });
  const providers = page.useRows('provider_account', { sort: 'priority asc', limit: 30 });
  const pendingApprovals = page.useRows('approval', { query: 'status = pending', sort: 'id desc', limit: 80 });
  const taskApprovals = page.useRows('approval', {
    query: 'session_id = ' + sid + ' and status = pending', sort: 'id desc', limit: 80, enabled: !!sid,
  });
  const diffComments = page.useRows('diff_comment', { sort: 'created_at desc', limit: 100 });

  // Resolve the actual task and bindings independently of the recent lists.
  const bindings = page.useRows('session_workspace', { query: 'session_id = ' + sid, enabled: !!sid, limit: 100 });
  const swList = useMemo(() => mergeById(sessionWorkspaces.data, bindings.data), [sessionWorkspaces.data, bindings.data]);
  const needed = new Set(swList.filter(b => b.session_id === sid).map(b => b.workspace_id));
  if (activeSession) needed.add(activeSession.workspace_id);
  const displaySpaces = new Set([...needed, ...(previousTasks.data ?? []).map(s => s.workspace_id)]);
  const missing = [...displaySpaces].filter(id => !workspaces.data?.some(w => w.id === id));
  const extraSpaces = page.useRows('workspace', {
    query: missing.map(id => 'id = ' + id).join(' or ') || 'id = -1', enabled: !!missing.length, limit: 100,
  });
  const spaceRows = useMemo(() => mergeById(workspaces.data, extraSpaces.data), [workspaces.data, extraSpaces.data]);
  const missingRepos = [...new Set(spaceRows.filter(w => displaySpaces.has(w.id) && !repos.data?.some(r => r.id === w.repository_id)).map(w => w.repository_id))];
  const extraRepos = page.useRows('repository', {
    query: missingRepos.map(id => 'id = ' + id).join(' or ') || 'id = -1', enabled: !!missingRepos.length, limit: 100,
  });
  const providerList = providers.data ?? [];
  const repoList = useMemo(() => mergeById(repos.data, extraRepos.data), [repos.data, extraRepos.data]);
  const pendingApprovalList = useMemo(() => mergeById(pendingApprovals.data,
    taskApprovals.data?.filter(a => a.session_id === sid)).filter(a => a.status === 'pending'),
    [pendingApprovals.data, taskApprovals.data, sid]);
  const diffCommentList = diffComments.data ?? [];

  const repoById = useMemo(() => new Map(repoList.map((r) => [r.id, r])), [repoList]);
  // The database branch key may have a uniqueness suffix for a second checkout of the same branch.
  const workspaceList = useMemo(() => spaceRows.map(w =>
    w.worktree_path === repoById.get(w.repository_id)?.local_path
      ? { ...w, branch: w.base_branch || 'Local folder' } : w
  ), [spaceRows, repoById]);
  const workspaceById = useMemo(() => new Map(workspaceList.map((w) => [w.id, w])), [workspaceList]);

  // Build attached workspaces list for any session via `session_workspace` + primary fallback.
  const attachedBySession = useMemo(() => {
    const map = new Map<number, AttachedWorkspaceItem[]>();
    for (const s of sessionList) {
      const items: AttachedWorkspaceItem[] = [];
      const seen = new Set<number>();
      const bindings = swList.filter((b) => b.session_id === s.id);
      const primaryWs = workspaceById.get(s.workspace_id);
      if (primaryWs) {
        const primaryRepo = repoById.get(primaryWs.repository_id);
        const primaryBinding = bindings.find((b) => b.workspace_id === primaryWs.id);
        const alias = primaryBinding?.alias ?? primaryRepo?.slug ?? primaryWs.name;
        items.push({
          workspaceId: primaryWs.id,
          repositoryId: primaryWs.repository_id,
          alias,
          shortLabel: shortRepoLabel(alias),
          role: 'primary',
          addedBy: primaryBinding?.added_by ?? 'auto',
          name: primaryWs.name,
          folderName: primaryRepo?.name ?? primaryWs.name,
          path: primaryWs.worktree_path,
          branch: primaryWs.branch,
          baseBranch: primaryWs.base_branch,
          status: primaryWs.status,
          filesChanged: primaryWs.files_changed ?? 0,
          insertions: primaryWs.insertions ?? 0,
          deletions: primaryWs.deletions ?? 0,
          diffSummary: primaryWs.diff_summary ?? null,
          prUrl: primaryWs.pr_url ?? null,
        });
        seen.add(primaryWs.id);
      }
      for (const b of bindings) {
        if (seen.has(b.workspace_id)) continue;
        const w = workspaceById.get(b.workspace_id);
        if (!w || w.status === 'archived') continue;
        items.push({
          workspaceId: w.id,
          repositoryId: w.repository_id,
          alias: b.alias,
          shortLabel: shortRepoLabel(b.alias),
          role: b.role === 'primary' ? 'primary' : 'secondary',
          addedBy: b.added_by,
          name: w.name,
          branch: w.branch,
          baseBranch: w.base_branch,
          status: w.status,
          filesChanged: w.files_changed ?? 0,
          insertions: w.insertions ?? 0,
          deletions: w.deletions ?? 0,
          diffSummary: w.diff_summary ?? null,
          prUrl: w.pr_url ?? null,
        });
        seen.add(w.id);
      }
      map.set(s.id, items);
    }
    return map;
  }, [sessionList, swList, workspaceById, repoById]);

  const activeAttached = useMemo(
    () => (activeSession ? attachedBySession.get(activeSession.id) ?? [] : []),
    [activeSession, attachedBySession],
  );
  const isMultiRepoSession = activeAttached.length > 1;

  // Resolve the currently focused workspace (specific pill OR primary workspace when 'all' is selected).
  const focusedWorkspace = useMemo(() => {
    if (scopedWorkspaceId !== 'all') {
      const found = workspaceById.get(scopedWorkspaceId);
      if (found && activeAttached.some((a) => a.workspaceId === found.id)) return found;
    }
    return activeSession ? workspaceById.get(activeSession.workspace_id) : workspaceList[0];
  }, [scopedWorkspaceId, workspaceById, activeAttached, activeSession?.workspace_id, workspaceList]);

  const focusedRepo = focusedWorkspace ? repoById.get(focusedWorkspace.repository_id) : undefined;
  const taskLoading = !!activeSession && (!focusedWorkspace || !focusedRepo || bindings.isPending ||
    [...needed].some(id => !repoById.has(workspaceById.get(id)?.repository_id ?? -1)));
  useEffect(() => {
    if (!outside || selectedTask.isPending || extraTask) return;
    notify('info', 'This task is unavailable. Your current conversation is still open.');
    setFocusRequest(undefined);
    if (sid) setSessionParam(sid);
  }, [outside, selectedTask.isPending, extraTask, sid]);

  useEffect(() => {
    if (focusRequest?.id !== sid || taskLoading || (outside && selectedTask.isPending)) return;
    if (focusRequest.openChat) setShowChatPane(true);
    if (focusRequest.openDiff) {
      setShowDiffPane(true);
      setReviewPane('diff');
    }
    if (focusRequest.compose) {
      setChatSubTab('chat');
      if (!showChatPane || chatSubTab !== 'chat') return;
    }
    if (showChatPane && chatSubTab === 'chat' && !focusRequest.openDiff && !activeSession?.archived) {
      // The workspace and its enabled composer can mount in separate commits.
      // Keep following replacement nodes until the first deliberate interaction.
      const selector = '.tk-chat-dock[data-task-id="' + sid + '"] .tk-composer-card textarea:enabled';
      const focus = () => {
        const input = document.querySelector<HTMLTextAreaElement>(selector);
        if (input && !document.querySelector('dialog[open]') &&
            (document.activeElement === document.body || !focused)) {
          input.focus({ preventScroll: true });
          focused = document.activeElement === input;
        }
      };
      let focused = false;
      const observer = new MutationObserver(focus);
      observer.observe(workspaceStageRef.current ?? document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
      focus();
      return () => observer.disconnect();
    }
    setFocusRequest(undefined);
  }, [sid, focusRequest, showChatPane, chatSubTab, taskLoading, outside, selectedTask.isPending]);

  // Reset workspace scope when switching sessions if previous scope isn't attached.
  useEffect(() => {
    if (!activeSession) return;
    if (scopedWorkspaceId !== 'all' && !activeAttached.some((a) => a.workspaceId === scopedWorkspaceId)) {
      setScopedWorkspaceId(activeAttached.length > 1 ? 'all' : activeSession.workspace_id);
    }
  }, [activeSession?.id, activeAttached.length]);

  // Message IDs are append-only and unique even when timestamps tie.
  const messages = page.useRows('message', {
    query: 'session_id = ' + sid, sort: 'id desc', limit: 60, enabled: !!sid,
  });
  const planSteps = page.useRows('plan_step', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'position asc',
    limit: 40,
  });
  const toolCalls = page.useRows('tool_call', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'created_at desc',
    limit: 80,
  });
  const terminalLogs = page.useRows('terminal_log', {
    query: focusedWorkspace ? `workspace_id = ${focusedWorkspace.id}` : 'workspace_id = -1',
    sort: 'created_at asc',
    limit: 40,
  });
  const sessionProcesses = page.useRows('session_process', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'started_at desc',
    limit: 30,
  });
  const sessionContextItems = page.useRows('session_context_item', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'created_at desc',
    limit: 40,
  });
  const visualSnapshots = page.useRows('visual_snapshot', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'created_at desc',
    limit: 24,
  });
  const fleetActive = mainTab === 'observe' || mainTab === 'race' || observerDrawerOpen;
  const fleetVerifications = page.useRows('verification_run', { sort: 'created_at desc', limit: 60 });
  const routinesQuery = page.useRows('routine', { sort: 'name asc', limit: 40 });
  const routineRunsQuery = page.useRows('routine_run', {
    sort: 'created_at desc',
    limit: 60,
    enabled: mainTab === 'routines',
  });
  const githubPrsQuery = page.useRows('github_pr', { sort: 'updated_at desc', limit: 80 });
  const connectorsQuery = page.useRows('connector', {
    sort: 'provider asc',
    limit: 30,
    enabled: mainTab === 'connectors',
  });
  const externalItemsQuery = page.useRows('external_item', { sort: 'updated_at desc', limit: 80 });
  const fleetMessages = page.useRows('message', {
    sort: 'created_at desc',
    limit: 200,
    enabled: fleetActive,
  });
  const fleetTools = page.useRows('tool_call', {
    sort: 'created_at desc',
    limit: 120,
    enabled: fleetActive,
  });
  const fleetProcesses = page.useRows('session_process', {
    limit: 60,
    enabled: fleetActive || (!bottomCollapsed && bottomTab === 'processes'),
  });
  const [observeViewMode, setObserveViewMode] = useState<'split' | 'forge' | 'stream' | 'cards' | 'mesh'>('split');

  const messageList = useMemo(() => mergeById(messages.data).filter(m => m.session_id === sid)
    .sort((a, b) => a.id - b.id), [messages.data, sid]);
  const planStepList = planSteps.data ?? [];
  const toolCallList = toolCalls.data ?? [];
  const terminalLogList = terminalLogs.data ?? [];
  const sessionProcessList: readonly SessionProcessRow[] = sessionProcesses.data ?? [];
  const sessionContextList: readonly SessionContextItemRow[] = sessionContextItems.data ?? [];
  const visualSnapshotList: readonly VisualSnapshotRow[] = visualSnapshots.data ?? [];
  const routineList: readonly RoutineRow[] = routinesQuery.data ?? [];
  const routineRunList: readonly RoutineRunRow[] = routineRunsQuery.data ?? [];
  const githubPrList: readonly GithubPrRow[] = githubPrsQuery.data ?? [];
  const connectorList: readonly ConnectorRow[] = connectorsQuery.data ?? [];
  const externalItemList: readonly ExternalItemRow[] = externalItemsQuery.data ?? [];
  const githubNotifications = useMemo(
    () => externalItemList.filter((i) => i.provider === 'github'),
    [externalItemList],
  );
  const inboundOpenReviewCount = useMemo(
    () => githubPrList.filter((p) => p.direction === 'inbound' && p.state === 'open').length,
    [githubPrList],
  );
  const [discoveredGithubRepos, setDiscoveredGithubRepos] = useState<readonly DiscoveredGithubRepoEntry[]>([]);
  const [syncingCockpit, setSyncingCockpit] = useState(false);
  const flaggedRoutineCount = routineList.filter((r) => r.last_status === 'failed' || r.last_status === 'warning').length;
  const allVerificationList = fleetVerifications.data ?? [];
  const sessionVerificationList = useMemo(
    () => (activeSession ? allVerificationList.filter((v) => v.session_id === activeSession.id) : []),
    [allVerificationList, activeSession?.id],
  );
  const latestVerification = sessionVerificationList[0] ?? null;
  const latestVerificationBySession = useMemo(() => {
    const map = new Map<number, (typeof allVerificationList)[number]>();
    for (const v of allVerificationList) {
      if (!map.has(v.session_id)) map.set(v.session_id, v);
    }
    return map;
  }, [allVerificationList]);

  const [contextModalTab, setContextModalTab] = useState<'context' | 'skills' | 'plugins'>('context');
  const [discoveredSkills, setDiscoveredSkills] = useState<readonly DiscoveredSkillEntry[]>([
    { id: 'code-review', name: 'code-review', description: 'Audit a worktree diff for bugs, security issues, and missing tests.', source: 'builtin', path: 'builtin://code-review', tokensEst: 62 },
    { id: 'bug-triage', name: 'bug-triage', description: 'Reproduce a bug, isolate root cause, write a regression test, and fix cleanly.', source: 'builtin', path: 'builtin://bug-triage', tokensEst: 58 },
    { id: 'pr-prep', name: 'pr-prep', description: 'Prepare a clean commit and pull request summary from the worktree diff.', source: 'builtin', path: 'builtin://pr-prep', tokensEst: 52 },
    { id: 'visual-qa', name: 'visual-qa', description: 'Capture Desktop (1280), Tablet (768), and Mobile (390) screenshots and verify zero console/network errors.', source: 'repo', path: '.taksal/skills/visual-qa/SKILL.md', tokensEst: 76 },
  ]);
  const [discoveredPlugins, setDiscoveredPlugins] = useState<readonly DiscoveredPluginEntry[]>([
    { id: 'worktree-sandbox', name: 'Worktree Sandbox & Diff', kind: 'builtin', description: 'Root-contained file read/write/search, Git worktree diffs, revert & merge tools.', transport: 'native', status: 'ready' },
    { id: 'visual-preview', name: 'Multi-Viewport Browser & Verify', kind: 'builtin', description: 'Headless Chromium screenshots (1280/768/390), console/network telemetry, and spec verification.', transport: 'native', status: 'ready' },
    { id: 'process-docker', name: 'Session Processes & Docker', kind: 'builtin', description: 'Deterministic per-worktree port allocation, isolated Compose projects, and process-tree cleanup.', transport: 'native', status: 'ready' },
    { id: 'github-pr', name: 'GitHub PR & CI Sync', kind: 'builtin', description: 'Branch push, linked multi-repo PRs, CI status checks, and failing job log inspection.', transport: 'native', status: 'ready' },
    { id: 'taksal-self-mcp', name: 'Taksal Self-MCP Control Plane', kind: 'mcp', description: 'Control Taksal from Taksal (and Claude Code / Cursor / Codex / Gemini CLI) via Streamable HTTP (/api/apps/taksal/v1/$mcp) or stdio (`npx taksal mcp`).', transport: 'mcp', status: 'ready' },
  ]);

  const contextBudget = useMemo<ContextBudgetView>(() => {
    const model = (activeSession?.model_override ?? 'claude-sonnet-4-6').toLowerCase();
    const limitTokens = model.includes('gemini-2.5') || model.includes('gemini-3') ? 1_000_000 : model.includes('gpt-4') ? 128_000 : 200_000;
    const systemTokens = 850;
    const disabledSkills = new Set(
      sessionContextList.filter((c) => c.kind === 'skill' && !c.enabled).map((c) => c.ref.toLowerCase()),
    );
    const activeSkills = discoveredSkills.filter((s) => !disabledSkills.has(s.id.toLowerCase()));
    const skillsTokens = activeSkills.reduce((sum, s) => sum + s.tokensEst, 0);
    let pinnedFilesTokens = 0;
    let compactedTokens = 0;
    for (const item of sessionContextList) {
      if (!item.enabled) continue;
      if (item.kind === 'compaction') compactedTokens += item.tokens_est ?? 0;
      else if (item.kind === 'file' || item.kind === 'spec' || item.kind === 'note') {
        pinnedFilesTokens += item.tokens_est ?? 120;
      }
    }
    const activeMsgs = compactedTokens > 0 ? messageList.slice(-4) : messageList;
    const historyTokens = activeMsgs.reduce(
      (sum, m) => sum + Math.ceil(((m.content?.length ?? 0) + (m.reasoning?.length ?? 0)) / 4),
      0,
    );
    const totalTokens = systemTokens + skillsTokens + pinnedFilesTokens + historyTokens + compactedTokens;
    const utilizationPct = Math.min(100, Math.round((totalTokens / Math.max(1, limitTokens)) * 1000) / 10);
    const status: ContextBudgetView['status'] = utilizationPct >= 80 ? 'critical' : utilizationPct >= 55 ? 'warn' : 'healthy';
    return {
      limitTokens,
      systemTokens,
      skillsTokens,
      pinnedFilesTokens,
      historyTokens,
      compactedTokens,
      totalTokens,
      utilizationPct,
      status,
    };
  }, [activeSession?.model_override, sessionContextList, discoveredSkills, messageList]);

  const activeSkillsCount = useMemo(() => {
    const disabledSkills = new Set(
      sessionContextList.filter((c) => c.kind === 'skill' && !c.enabled).map((c) => c.ref.toLowerCase()),
    );
    return discoveredSkills.filter((s) => !disabledSkills.has(s.id.toLowerCase())).length;
  }, [sessionContextList, discoveredSkills]);

  const activePinnedCount = useMemo(
    () => sessionContextList.filter((c) => Boolean(c.enabled) && c.kind !== 'skill' && c.kind !== 'plugin').length,
    [sessionContextList],
  );

  const activeProcessCount = sessionProcessList.filter(
    (p) => p.status === 'healthy' || p.status === 'running' || p.status === 'starting',
  ).length;

  const messagesBySession = useMemo(() => {
    const map = new Map<number, typeof messageList>();
    const rows = [...(fleetMessages.data ?? [])].reverse();
    for (const m of rows) {
      const arr = map.get(m.session_id) ?? [];
      arr.push(m);
      map.set(m.session_id, arr);
    }
    return map;
  }, [fleetMessages.data]);

  const latestToolBySession = useMemo(() => {
    const map = new Map<number, (typeof toolCallList)[number]>();
    for (const t of fleetTools.data ?? []) {
      if (!map.has(t.session_id)) map.set(t.session_id, t);
    }
    return map;
  }, [fleetTools.data]);

  const toolsBySession = useMemo(() => {
    const map = new Map<number, (typeof toolCallList)[number][]>();
    for (const t of fleetTools.data ?? []) {
      const arr = map.get(t.session_id) ?? [];
      arr.push(t);
      map.set(t.session_id, arr);
    }
    return map;
  }, [fleetTools.data]);

  const processesBySession = useMemo(() => {
    const map = new Map<number, NonNullable<typeof fleetProcesses.data>[number][]>();
    for (const p of fleetProcesses.data ?? []) {
      const arr = map.get(p.session_id) ?? [];
      arr.push(p);
      map.set(p.session_id, arr);
    }
    return map;
  }, [fleetProcesses.data]);

  // Live SSE agent stream for the active session (Mistri 1.5.1 rAF-batched + bounded event ring buffer).
  const stream = page.useAgentStream(activeSession ? String(activeSession.id) : null, { maxEvents: 500 });

  // Mistri 1.5.1 native `@pierre/diffs@1.7.2` + `@pierre/diffs/edit` surfaces synced with `useLook().mode`.
  const pierreSurfaces = useMemo(
    () =>
      createPierreSurfaces({
        diffs: pierreDiffs,
        createEditor: createPierreEditor,
        themeMode: resolvedTheme,
        diffStyle: 'unified',
        unsafeCSS: '[data-diffs-header] { display: none !important; }',
      }),
    [resolvedTheme],
  );

  // Typed Mistri command handles.
  const cmdCreateWorkspace = page.useCommand('createWorkspace');
  const cmdLaunchRace = page.useCommand('launchRace');
  const cmdPickRaceWinner = page.useCommand('pickRaceWinner');
  const cmdSendPrompt = page.useCommand('sendPrompt');
  const cmdSteerSession = page.useCommand('steerSession');
  const cmdSwitchModel = page.useCommand('switchModel');
  const cmdSpawnSubagent = page.useCommand('spawnSubagent');
  const cmdStopSession = page.useCommand('stopSession');
  const cmdApprove = page.useCommand('approveRequest');
  const cmdDeny = page.useCommand('denyRequest');
  const cmdRefreshDiff = page.useCommand('refreshDiff');
  const cmdCommit = page.useCommand('commitWorkspace');
  const cmdAddDiffComment = page.useCommand('addDiffComment');
  const cmdSendComment = page.useCommand('sendCommentToAgent');
  const cmdStartSession = page.useCommand('startSession');
  const cmdBrowseFolders = page.useCommand('browseLocalFolders');
  const cmdFolderSession = page.useCommand('startFolderSession');
  const canOpenFolder = cmdFolderSession.granted && cmdBrowseFolders.granted;
  const cmdReadFile = page.useCommand('readWorktreeFile');
  const cmdSaveFile = page.useCommand('saveWorktreeFile');
  const cmdRunTerminal = page.useCommand('runTerminalCommand');
  const cmdSearchWorktree = page.useCommand('searchWorktree');
  const cmdRevertFile = page.useCommand('revertWorktreeFile');
  const cmdMergeWorkspace = page.useCommand('mergeWorkspace');
  const cmdForkSession = page.useCommand('forkSession');
  const cmdCreatePr = page.useCommand('createPullRequest');
  const cmdSyncGithubPr = page.useCommand('syncGithubPr');
  const cmdFetchFailedCi = page.useCommand('fetchFailedCi');
  const cmdRenameSession = page.useCommand('renameSession');
  const cmdTogglePin = page.useCommand('togglePinSession');
  const cmdArchiveSession = page.useCommand('archiveSession');
  const cmdSearchSessions = page.useCommand('searchSessions');
  const cmdAttachWorkspace = page.useCommand('attachWorkspaceToSession');
  const cmdDetachWorkspace = page.useCommand('detachWorkspaceFromSession');
  const cmdSearchSessionWorkspaces = page.useCommand('searchSessionWorkspaces');
  const cmdCreateMultiRepoPRs = page.useCommand('createMultiRepoPRs');
  const cmdStartService = page.useCommand('startSessionService');
  const cmdStopService = page.useCommand('stopSessionService');
  const cmdSyncServices = page.useCommand('syncSessionServices');
  const cmdInspectPreview = page.useCommand('inspectPreviewApp');
  const cmdCaptureViewports = page.useCommand('captureSessionViewports');
  const cmdRunVerification = page.useCommand('runSessionVerification');
  const cmdSyncSkills = page.useCommand('syncSessionSkills');
  const cmdUpsertContext = page.useCommand('upsertSessionContext');
  const cmdCompactContext = page.useCommand('compactSessionContext');
  const cmdCompactAndContinue = page.useCommand('compactAndContinueSession');
  const cmdUpdateBudget = page.useCommand('updateSessionBudget');
  const cmdCreateRoutine = page.useCommand('createRoutine');
  const cmdToggleRoutine = page.useCommand('toggleRoutine');
  const cmdRunRoutineNow = page.useCommand('runRoutineNow');
  const cmdDiscoverGithubRepos = page.useCommand('discoverGithubRepos');
  const cmdToggleWatchRepo = page.useCommand('toggleWatchRepository');
  const cmdRegisterGithubRepo = page.useCommand('registerGithubRepo');
  const cmdSyncGithubCockpit = page.useCommand('syncGithubCockpit');
  const cmdOpenPrInWorkbench = page.useCommand('openPrInWorkbench');
  const cmdSubmitPrReview = page.useCommand('submitPrReview');
  const cmdMergeGithubPr = page.useCommand('mergeGithubPullRequest');
  const cmdRerunGithubChecks = page.useCommand('rerunGithubChecks');
  const cmdUpsertConnector = page.useCommand('upsertConnector');
  const cmdSyncConnector = page.useCommand('syncConnector');
  const cmdSendConnectorTestAlert = page.useCommand('sendConnectorTestAlert');
  const cmdStartSessionFromExternalItem = page.useCommand('startSessionFromExternalItem');
  const cmdPinExternalItemToSession = page.useCommand('pinExternalItemToSession');
  const cmdWriteMcpConfigToRepo = page.useCommand('writeMcpConfigToRepo');
  const cmdInspectGithubPr = page.useCommand('inspectGithubPr');
  const cmdListGithubActionsRuns = page.useCommand('listGithubActionsRuns');
  const cmdInspectGithubActionJob = page.useCommand('inspectGithubActionJob');
  const cmdCancelGithubActionRun = page.useCommand('cancelGithubActionRun');
  const cmdTogglePrDraft = page.useCommand('togglePrDraft');
  const cmdReplyGithubPr = page.useCommand('replyGithubPr');
  const cmdSearchSymbolsAndFiles = page.useCommand('searchSymbolsAndFiles');
  const cmdDiscoverSessionServices = page.useCommand('discoverSessionServices');
  const cmdInteractPreviewApp = page.useCommand('interactPreviewApp');
  const cmdOpenDesktopApp = page.useCommand('openDesktopAppWindow');
  const cmdSubmitBatchedPrReview = page.useCommand('submitBatchedPrReview');
  const cmdResolveGithubThread = page.useCommand('resolveGithubThread');
  const cmdUpdatePrBranchFromBase = page.useCommand('updatePrBranchFromBase');
  const cmdFixAllPrThreads = page.useCommand('fixAllPrThreads');
  const cmdInspectSessionPrompt = page.useCommand('inspectSessionPrompt');
  const cmdSearchUnifiedHistory = page.useCommand('searchUnifiedHistory');
  const cmdDispatchGithubWorkflow = page.useCommand('dispatchGithubWorkflowCmd');
  const cmdMergePrTrain = page.useCommand('mergePrTrain');
  const cmdSaveSessionContextPack = page.useCommand('saveSessionContextPack');
  const cmdApplySessionContextPack = page.useCommand('applySessionContextPack');
  const cmdRunWorktreeDbHook = page.useCommand('runWorktreeDbHook');
  const cmdAdoptDiscoveredPort = page.useCommand('adoptDiscoveredPort');
  const cmdInspectEnvironmentDoctor = page.useCommand('inspectEnvironmentDoctor');
  const cmdCancelTurn = page.useCommand('cancelActiveSessionTurn');
  const cmdLaunchSignIn = page.useCommand('launchCliSignIn');
  const cmdRunGitOp = page.useCommand('runGitWorktreeOp');
  const cmdProbeExternalMcp = page.useCommand('probeExternalMcpServers');
  const cmdRunEvalBenchmark = page.useCommand('runSessionEvalBenchmark');
  const cmdListCheckpoints = page.useCommand('listSessionCheckpoints');
  const cmdRewindCheckpoint = page.useCommand('rewindWorktreeCheckpoint');
  const cmdRunAiDiffReview = page.useCommand('runAiDiffReview');
  const cmdGitHunkOp = page.useCommand('runGitHunkOp');
  const cmdCancelTerminal = page.useCommand('cancelTerminalCommand');
  const cmdInspectCommitHistory = page.useCommand('inspectCommitHistory');
  const cmdInspectCommitDiff = page.useCommand('inspectCommitDiff');
  const cmdRunCommitOp = page.useCommand('runCommitOp');
  const cmdBlameFile = page.useCommand('blameWorkspaceFile');
  const cmdCascadeRebasePrStack = page.useCommand('cascadeRebasePrStack');
  const cmdDraftPrProofBody = page.useCommand('draftPrProofBody');
  const cmdListWorkflowTemplates = page.useCommand('listWorkflowTemplates');
  const cmdRunWorkflowDag = page.useCommand('runWorkflowDag');
  const cmdSaveWorkflowTemplate = page.useCommand('saveWorkflowTemplateCmd');
  const cmdManageRepoMemory = page.useCommand('manageRepoMemory');
  const cmdManageRepoPersonas = page.useCommand('manageRepoPersonas');
  const cmdInspectConflicts = page.useCommand('inspectWorktreeConflicts');
  const cmdResolveConflict = page.useCommand('resolveWorktreeConflictCmd');
  const cmdCompareVisualBaseline = page.useCommand('compareVisualBaselineCmd');
  const cmdExportSessionReplay = page.useCommand('exportSessionReplayCmd');
  const cmdInspectAnalytics = page.useCommand('inspectWorkspaceAnalytics');
  const cmdUpdateRoutingPolicy = page.useCommand('updateRoutingPolicyCmd');
  const cmdInspectDiagnostics = page.useCommand('inspectWorktreeDiagnosticsCmd');
  const cmdOpenInExternalEditor = page.useCommand('openInExternalEditor');
  const cmdInspectAndSweepWorktrees = page.useCommand('inspectAndSweepWorktrees');
  const cmdInspectCheckpointDiff = page.useCommand('inspectCheckpointDiff');
  const cmdListPromptTemplates = page.useCommand('listPromptTemplates');
  const cmdSavePromptTemplate = page.useCommand('savePromptTemplate');
  const cmdWorktreeBranchStash = page.useCommand('runWorktreeBranchStashCmd');
  const cmdHandoffSession = page.useCommand('handoffSession');
  const cmdSyncPrProofBody = page.useCommand('syncPrProofBody');
  const cmdMultiRepoGitSync = page.useCommand('runMultiRepoGitSync');
  const cmdManageRepoPermissions = page.useCommand('manageRepoPermissions');
  const cmdManageWorklistTasks = page.useCommand('manageWorklistTasks');
  const cmdManageKnowledgeBase = page.useCommand('manageKnowledgeBase');
  const cmdManageRepoHooks = page.useCommand('manageRepoHooks');
  const cmdImportExternalSetup = page.useCommand('importExternalSetup');
  const cmdManageAgentMesh = page.useCommand('manageAgentMesh');
  const cmdQueryCodeIntelligence = page.useCommand('queryCodeIntelligence');
  const cmdManageLspIntelligence = page.useCommand('manageLspIntelligence');
  const cmdManageAutoFixAndRunners = page.useCommand('manageAutoFixAndRunners');
  const cmdManageLivingSpec = page.useCommand('manageLivingSpecAndSteering');
  const {
    semanticHits,
    setSemanticHits,
    semanticStats,
    setSemanticStats,
    inspectedSymbol,
    setInspectedSymbol,
    inspectSymbolLoading,
    setInspectSymbolLoading,
    renamePreview,
    setRenamePreview,
    inlineCompletion,
    setInlineCompletion,
    remoteRunnersState,
    setRemoteRunnersState,
    livingSpecState,
    setLivingSpecState,
    steeringNotesState,
    setSteeringNotesState,
    meshState,
    setMeshState,
  } = useWorkbenchIntelligenceState();
  const cmdInspectScopedDiff = page.useCommand('inspectScopedWorktreeDiff');
  const cmdRunWorktreeTests = page.useCommand('runWorktreeTestSuite');
  const cmdGenerateDigest = page.useCommand('generateEngineeringDigest');
  const [knowledgeDocs, setKnowledgeDocs] = useState<readonly KnowledgeDocUiItem[]>([]);
  const [knowledgeCitations, setKnowledgeCitations] = useState<readonly KnowledgeCitationUiItem[]>([]);
  const [diffScope, setDiffScope] = useSessionValue<'working' | 'staged' | 'branch_base'>(sid, 'working');
  const [scopedDiffOverride, setScopedDiffOverride] = useSessionValue<{
    readonly workspaceId: number;
    readonly scope: 'staged' | 'branch_base';
    readonly patch: string;
  } | null>(sid, null);
  const [testRunReport, setTestRunReport] = useState<TestRunReportView | null>(null);
  const [testTargetFile, setTestTargetFile] = useState('');
  const [testRunning, setTestRunning] = useState(false);
  const [notifyChimePref, setNotifyChimePref] = useState<NotifyChimePref>(() => loadNotifyChimePref());
  const [paletteFrecency, setPaletteFrecency] = useState<Record<string, { readonly count: number; readonly lastMs: number }>>(() =>
    loadPaletteFrecency(),
  );
  const [selectedCheckpointId, setSelectedCheckpointId] = useState<string | null>(null);
  const [checkpointDiff, setCheckpointDiff] = useState<TurnCheckpointDiffView | null>(null);
  const [loadingCheckpointDiff, setLoadingCheckpointDiff] = useState(false);
  const [promptTemplates, setPromptTemplates] = useState<readonly PromptTemplateUiItem[]>([]);
  const [branchDrawerOpen, setBranchDrawerOpen] = useState(false);
  const [branchSnapshotByWs, setBranchSnapshotByWs] = useState<Record<number, WorktreeBranchStashSnapshot>>({});
  const [branchDrawerLoading, setBranchDrawerLoading] = useState(false);
  const [branchBusyOp, setBranchBusyOp] = useState<string | null>(null);
  const [previewStashRef, setPreviewStashRef] = useState<string | null>(null);
  const [previewStashDiff, setPreviewStashDiff] = useState('');
  const [prDraftComments, setPrDraftComments] = useState<
    readonly { readonly id: string; readonly file: string; readonly line: number; readonly body: string }[]
  >([]);
  const [prDraftEvent, setPrDraftEvent] = useState<'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'>('COMMENT');
  const [prDraftSummary, setPrDraftSummary] = useState('');
  const [submittingPrDraft, setSubmittingPrDraft] = useState(false);
  const [spendCapPolicy, setSpendCapPolicy] = useState<SpendCapPolicyClient>(() => loadSpendCapPolicy());
  const [queuedPromptsBySession, setQueuedPromptsBySession] = useSavedQueues(scope);
  const [interrupted, dismissInterrupted] = useInterruptedPrompts(scope);
  const [setupAccount, setSetupAccount] = useSessionValue<number | null>(sid, null);
  const [autoVerifyBySession, setAutoVerifyBySession] = useState<Record<number, boolean>>({});
  const [autoVerifyRunning, setAutoVerifyRunning] = useState(false);
  const autoVerifyAttemptsRef = useRef<Record<number, number>>({});
  const queuePaused = useRef(new Set<number>());
  const prevRunningStateRef = useRef<Record<number, boolean>>({});
  const [worktreeHygiene, setWorktreeHygiene] = useState<WorktreeHygieneReportView | null>(null);
  const [hygieneLoading, setHygieneLoading] = useState(false);
  const [hygieneSweeping, setHygieneSweeping] = useState(false);
  const [shippingPr, setShippingPr] = useState(false);
  const [diagnosticsByWs, setDiagnosticsByWs] = useState<Record<number, DiagnosticsReportView>>({});
  const handleRunDiagnostics = async (workspaceId: number, diagOpts?: { readonly silent?: boolean }) => {
    const execDiag = async () => {
      const out = await cmdInspectDiagnostics.run({ id: workspaceId }, {});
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
  const [repoMemoryEntries, setRepoMemoryEntries] = useState<readonly RepoMemoryEntryView[]>([]);
  const [repoPersonas, setRepoPersonas] = useState<readonly AgentPersonaView[]>([]);
  const [worktreeConflicts, setWorktreeConflicts] = useState<readonly ConflictedFileView[]>([]);
  const [conflictsPanelOpen, setConflictsPanelOpen] = useState(false);
  const [latestDagRun, setLatestDagRun] = useState<DagRunSnapshotView | null>(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [analyticsDays, setAnalyticsDays] = useState(7);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [savingRoutingPolicy, setSavingRoutingPolicy] = useState(false);
  const [analyticsReport, setAnalyticsReport] = useState<WorkspaceAnalyticsView | null>(null);
  const [routingPolicy, setRoutingPolicy] = useState<SmartRoutingPolicyView | null>(null);
  const loadWorkspaceAnalytics = async (daysOverride?: number) => {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    const d = daysOverride ?? analyticsDays;
    setAnalyticsLoading(true);
    try {
      const res = await cmdInspectAnalytics.run({ id: targetRepoId }, { days: d });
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
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setSavingRoutingPolicy(true);
    try {
      const res = await cmdUpdateRoutingPolicy.run(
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
  const [visualDiffStatus, setVisualDiffStatus] = useState<VisualDiffStatusView | null>(null);
  const [workflowTemplates, setWorkflowTemplates] = useState<
    readonly {
      readonly slug: string;
      readonly name: string;
      readonly description: string;
      readonly source: 'builtin' | 'repo';
      readonly nodes: readonly { readonly id: string; readonly title: string; readonly role: string }[];
    }[]
  >([
    {
      slug: 'fix-ci-and-pr',
      name: 'Fix CI & Open PR',
      description: 'Diagnose failing CI logs, apply minimal fix in worktree, run tests, and review diff.',
      source: 'builtin',
      nodes: [
        { id: 'triage', title: 'Triage CI logs', role: 'researcher' },
        { id: 'patch', title: 'Implement minimal fix', role: 'coder' },
        { id: 'audit', title: 'Grounded Pre-PR Review', role: 'reviewer' },
      ],
    },
    {
      slug: 'feature-parallel-swarm',
      name: 'Feature Spec → Parallel Code & Review',
      description: 'Research first, run parallel backend + UI coders on disjoint files, then run unified review.',
      source: 'builtin',
      nodes: [
        { id: 'spec', title: 'Map architecture', role: 'researcher' },
        { id: 'backend', title: 'Server logic & tests', role: 'coder' },
        { id: 'frontend', title: 'UI & E2E polish', role: 'coder' },
        { id: 'review', title: 'Cross-cutting review', role: 'reviewer' },
      ],
    },
  ]);
  useEffect(() => {
    if (mainTab !== 'routines') return;
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    let active = true;
    void cmdListWorkflowTemplates.run({ id: targetRepoId }, {}).then((res) => {
      if (!active || res.status !== 'applied' || !res.output) return;
      try {
        const parsed = JSON.parse(res.output.templates_json || '[]') as typeof workflowTemplates;
        if (Array.isArray(parsed) && parsed.length > 0) setWorkflowTemplates(parsed);
      } catch {
        // ignore parse error
      }
    });
    return () => {
      active = false;
    };
  }, [mainTab, focusedRepo?.id, repoList[0]?.id]);
  const bulkArchiveSession = useBulkCommand<{ readonly id: number }>('archiveSession');
  const bulkApproveRequest = useBulkCommand<{ readonly id: number }>('approveRequest');
  const bulkDenyRequest = useBulkCommand<{ readonly id: number }>('denyRequest');
  const bulkGitOp = useBulkCommand<{ readonly id: number; readonly path: string }>('runGitWorktreeOp');
  const [bulkSessionMode, setBulkSessionMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<number[]>([]);
  const [bulkFileMode, setBulkFileMode] = useState(false);
  const [selectedFileKeys, setSelectedFileKeys] = useState<string[]>([]);
  const [commitHistoryOpen, setCommitHistoryOpen] = useState(false);
  const [commitHistoryLoading, setCommitHistoryLoading] = useState(false);
  const [commitHistoryList, setCommitHistoryList] = useState<
    readonly {
      readonly sha: string;
      readonly shortSha: string;
      readonly subject: string;
      readonly author: string;
      readonly relativeDate: string;
    }[]
  >([]);
  const [selectedCommitDiff, setSelectedCommitDiff] = useState<{
    readonly sha: string;
    readonly subject: string;
    readonly stat: string;
    readonly patch: string;
  } | null>(null);
  const [blameOpen, setBlameOpen] = useState(false);
  const [blameLoading, setBlameLoading] = useState(false);
  const [blameLines, setBlameLines] = useState<
    readonly { readonly line: number; readonly shortSha: string; readonly author: string; readonly date: string; readonly summary: string }[]
  >([]);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [expandedHunksByFile, setExpandedHunksByFile] = useState<Record<string, boolean>>({});
  const [patchPasteText, setPatchPasteText] = useState('');
  const [patchCheckNote, setPatchCheckNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [interruptedStepBySession, setInterruptedStepBySession] = useState<
    Record<
      number,
      {
        readonly prompt: string;
        readonly stepNumber: number;
        readonly lastTool: string | null;
        readonly reason: string;
      } | null
    >
  >({});
  const [aiReviewByWs, setAiReviewByWs] = useState<
    Record<
      number,
      {
        readonly summary: string;
        readonly highCount: number;
        readonly mediumCount: number;
        readonly lowCount: number;
        readonly findings: readonly {
          readonly file: string;
          readonly line: number;
          readonly severity: 'high' | 'medium' | 'low';
          readonly category: string;
          readonly title: string;
          readonly detail: string;
          readonly suggestedFix: string;
        }[];
      }
    >
  >({});
  const [runningAiReview, setRunningAiReview] = useState(false);
  const [externalMcpProbes, setExternalMcpProbes] = useState<readonly ExternalMcpProbeView[] | null>(null);
  const [probingMcp, setProbingMcp] = useState(false);
  const [evalReport, setEvalReport] = useState<SessionEvalReportView | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const [checkpointsList, setCheckpointsList] = useState<readonly WorktreeCheckpointView[]>([]);
  const [checkpointsLoading, setCheckpointsLoading] = useState(false);
  const [rewindingCheckpointId, setRewindingCheckpointId] = useState<string | null>(null);
  const [termCwdByWs, setTermCwdByWs] = useState<Record<number, string>>({});
  const [termLocationsByWs, setTermLocationsByWs] = useState<Record<number, readonly ParsedTerminalLocation[]>>({});
  const lastMidTurnDiffRefreshRef = useRef<{ count: number; ts: number }>({ count: 0, ts: 0 });
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [doctorLoading, setDoctorLoading] = useState(false);
  const [signingInTarget, setSigningInTarget] = useState<string | null>(null);
  const [doctorReport, setDoctorReport] = useState<EnvironmentDoctorViewReport | null>(null);
  const [optimisticTurn, setOptimisticTurn, submittedTurns] = useSessionValue<{
    readonly sessionId: number;
    readonly prompt: string;
    readonly modelLabel: string;
    readonly startedAt: number;
  } | null>(sid, null);
  // An answer is seen only in its own chat. A selection in Review or
  // another view must not silently acknowledge a background completion.
  const visibleChatId = mainTab === 'workspace' && showChatPane && chatSubTab === 'chat' ? sid : 0;
  const visibleChat = useRef(visibleChatId);
  const [updates, markUpdate] = useTaskUpdates(scope);
  useEffect(() => { visibleChat.current = visibleChatId; }, [visibleChatId]);
  useEffect(() => {
    const status = updates[visibleChatId];
    if (!visibleChatId || !status || taskLoading || messages.isPending || messages.isFetching) return;
    const thread = document.querySelector('.tk-thread-scroll');
    const acknowledge = () => {
      if (document.hidden) return;
      if (status === 'Ready' && (!thread || thread.scrollHeight - thread.scrollTop - thread.clientHeight >= 72)) return;
      markUpdate(visibleChatId);
    };
    const frame = requestAnimationFrame(acknowledge);
    thread?.addEventListener('scroll', acknowledge);
    document.addEventListener('visibilitychange', acknowledge);
    return () => {
      cancelAnimationFrame(frame);
      thread?.removeEventListener('scroll', acknowledge);
      document.removeEventListener('visibilitychange', acknowledge);
    };
  }, [visibleChatId, updates, taskLoading, messages.isPending, messages.isFetching, messageList, markUpdate]);
  const [stagedFilesByWs, setStagedFilesByWs] = useState<Record<number, readonly string[]>>({});
  const [stashCountByWs, setStashCountByWs] = useState<Record<number, number>>({});
  const [autoWatchDiff, setAutoWatchDiff] = useState(false);
  const [chatMoreOpen, setChatMoreOpen] = useState(false);
  const [diffMoreOpen, setDiffMoreOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useEffect(() => {
    if (!chatMoreOpen && !diffMoreOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setChatMoreOpen(false);
        setDiffMoreOpen(false);
      }
    };
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && target.closest('.tk-popover-wrap')) return;
      setChatMoreOpen(false);
      setDiffMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [chatMoreOpen, diffMoreOpen]);
  const doctorAutoCheckedRef = useRef(false);

  const [workflowDispatches, setWorkflowDispatches] = useState<
    readonly {
      readonly file: string;
      readonly name: string;
      readonly source: string;
      readonly inputs: readonly {
        readonly name: string;
        readonly description: string;
        readonly defaultValue: string;
        readonly type: string;
      }[];
    }[]
  >([]);
  const [activeActionArtifacts, setActiveActionArtifacts] = useState<
    readonly {
      readonly id: number;
      readonly name: string;
      readonly sizeBytes: number;
      readonly expired: boolean;
      readonly downloadUrl: string;
    }[]
  >([]);
  const [discoveredContextPacks, setDiscoveredContextPacks] = useState<
    readonly {
      readonly slug: string;
      readonly name: string;
      readonly description: string;
      readonly files: readonly string[];
      readonly filePath: string;
    }[]
  >([]);
  const [discoveredDbHooks, setDiscoveredDbHooks] = useState<
    readonly {
      readonly workspaceId: number;
      readonly repoAlias: string;
      readonly name: string;
      readonly kind: string;
      readonly command: string;
      readonly source: string;
    }[]
  >([]);
  const [discoveredPorts, setDiscoveredPorts] = useState<
    readonly {
      readonly port: number;
      readonly pid: number | null;
      readonly processName: string;
      readonly previewUrl: string;
    }[]
  >([]);
  const [procTelemetry, setProcTelemetry] = useState<
    Record<number, { readonly pid: number; readonly cpuPct: number; readonly memMb: number }>
  >({});

  // Inject installable Web App Manifest + SVG icon and detect standalone app window / PWA install prompt.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: minimal-ui)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsStandaloneApp(standalone);

    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      setDeferredInstallPrompt(ev as BeforeInstallPromptEventLike);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandaloneApp(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  async function handleOpenAsApp() {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        setDeferredInstallPrompt(null);
        if (choice.outcome === 'accepted') {
          notify('good', 'Taksal installed as a standalone desktop app!');
          return;
        }
      } catch {
        // Fall through to native Chrome/Brave/Edge --app= window launch
      }
    }
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    const targetUrl = typeof window !== 'undefined' ? window.location.href : 'http://localhost:4111/';
    if (!repoId) {
      notify('info', 'Run `npx taksal --app` (or Chrome ⋮ → Cast, save, and share → Install page as app) to open as a standalone window.');
      return;
    }
    await runAction(() => cmdOpenDesktopApp.run({ id: repoId }, { url: targetUrl }));
  }

  const toastTimerRef = useRef<number | null>(null);
  const notify = (tone: 'good' | 'bad' | 'info', text: string) => {
    setToast({ tone, text });
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    const delayMs = tone === 'bad' ? 6000 : 3600;
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, delayMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setToast((cur) => (cur && cur.tone !== 'bad' ? null : cur));
  }, [mainTab]);

  async function runAction<T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number): Promise<T | undefined> {
    setBusy(true);
    try {
      const outcome = (await fn()) as
        | { status?: 'applied' | 'refused' | 'closed' | 'unknown'; output?: { message?: string }; message?: string }
        | undefined;
      if (outcome?.status === 'refused') {
        notify('bad', outcome.message || 'Command refused.');
        return undefined;
      }
      if (outcome?.status === 'closed') return undefined;
      if (outcome?.status === 'unknown') {
        notify('info', outcome.message || 'Could not confirm the result. Check the session before retrying.');
        return undefined;
      }
      const msg = outcome?.output?.message || outcome?.message || fallbackOk;
      if (msg && (!turnId || visibleChat.current === turnId)) notify('good', msg);
      return outcome as T;
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  // Quick pane toggles (guaranteed never to leave both Chat and Code/Diff blank).
  const cycleSidebarMode = () => {
    setSidebarMode((prev) => (prev === 'wide' ? 'thin' : prev === 'thin' ? 'hidden' : 'wide'));
  };

  const toggleDiffPane = () => {
    if (mainTab !== 'workspace') {
      setMainTab('workspace');
      setShowDiffPane(true);
      return;
    }
    if (showDiffPane) {
      if (!showChatPane) setShowChatPane(true);
      setShowDiffPane(false);
    } else {
      setShowDiffPane(true);
    }
  };

  const toggleChatPane = () => {
    if (mainTab !== 'workspace') {
      setMainTab('workspace');
      setShowChatPane(true);
      return;
    }
    if (showChatPane) {
      if (!showDiffPane) setShowDiffPane(true);
      setShowChatPane(false);
      setDiffStyle('split');
    } else {
      setShowChatPane(true);
      setDiffStyle('unified');
    }
  };

  const toggleFileTreeBrowser = () => {
    if (mainTab !== 'workspace') {
      setMainTab('workspace');
      setShowDiffPane(true);
      setFilesRailOpen(true);
      return;
    }
    if (!showDiffPane) {
      setShowDiffPane(true);
      setFilesRailOpen(true);
      return;
    }
    if (reviewPane === 'preview') { setReviewPane('diff'); setFilesRailOpen(true); return; }
    if (!fit.dockable) setPickerOpen((v) => !v);
    else setFilesRailOpen((v) => !v);
  };

  const setSessionAccess = async (mode: 'plan' | 'ask' | 'auto' | 'full') => {
    if (!activeSession || busy) return;
    if (mode === 'full' && !window.confirm(`Enable Full Access for “${activeSession.title}”? The agent can execute without approval pauses.`)) return;
    const result = await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, {
      permission_mode: mode === 'full' ? 'auto' : mode,
      full_access: mode === 'full',
    }));
    return result?.status === 'applied';
  };
  const togglePlanMode = () => setSessionAccess(activeSession?.permission_mode === 'plan' ? 'ask' : 'plan');
  const toggleFullAccess = () => setSessionAccess(activeSession?.full_access ? 'ask' : 'full');

  // Pointer-captured drag resizers for Sidebar, File Tree Browser, Code/Diff <-> Chat split, and Bottom Drawer.
  const startResizeDrag =
    (which: 'sidebar' | 'files' | 'split' | 'bottom') => (ev: ReactPointerEvent<HTMLDivElement>) => {
      if (!ev.isPrimary) return;
      ev.preventDefault();
      const target = ev.currentTarget;
      const pointerId = ev.pointerId;
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Ignore if element is detached or synthetic event lacks an active pointer.
      }
      setDraggingPane(which);
      const startX = ev.clientX;
      const startY = ev.clientY;
      const startSidebarW = fit.sidebarWidth;
      const startFilesW = filesRailWidth;
      const startBottomH = bottomHeight;
      const startStageW = workspaceStageRef.current?.offsetWidth ?? 0;
      const startChatR = fit.ratio;

      const onMove = (moveEv: PointerEvent) => {
        if (moveEv.pointerId !== pointerId) return;
        if (which === 'sidebar') {
          const nextW = Math.min(400, Math.max(196, startSidebarW + (moveEv.clientX - startX)));
          setSidebarWidth(Math.round(nextW));
        } else if (which === 'files') {
          const nextW = Math.min(340, Math.max(156, startFilesW + (moveEv.clientX - startX)));
          setFilesRailWidth(Math.round(nextW));
        } else if (which === 'split' && startStageW > 300) {
          const deltaRatio = (moveEv.clientX - startX) / startStageW;
          const raw = chatPosition === 'center' ? startChatR + deltaRatio : startChatR - deltaRatio;
          const nextRatio = clamp(raw, fit.min / fit.available, fit.max / fit.available);
          setChatRatio(Number(nextRatio.toFixed(3)));
        } else if (which === 'bottom') {
          const nextH = clamp(startBottomH + startY - moveEv.clientY, 140, 520);
          setBottomHeight(Math.round(nextH));
        }
      };

      const onEnd = (endEv: PointerEvent) => {
        if (endEv.pointerId !== pointerId) return;
        setDraggingPane(null);
        try {
          if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
        } catch {
          // Ignore release errors.
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

  // Smart first-load default: keep clean repos serene (Assistant front & center); open Diff on right if active workspace already has diffs.
  useEffect(() => {
    if (autoDiffInitializedRef.current) return;
    if (activeAttached.length === 0) return;
    autoDiffInitializedRef.current = true;
    const totalChanged = activeAttached.reduce((sum, a) => sum + (a.filesChanged ?? 0), 0);
    if (totalChanged > 0 && window.innerWidth > 900) {
      setShowDiffPane(true);
    }
  }, [activeAttached]);

  // Persist ergonomic layout preferences locally across reloads.
  useEffect(() => {
    try {
      window.localStorage.setItem(
        'taksal.layout.v4',
        JSON.stringify({
          sidebarMode,
          sidebarWidth,
          showChatPane,
          showDiffPane,
          chatRatio,
          chatPosition,
          filesRailOpen,
          filesRailWidth,
          reasoningEffort,
          diffStyle,
        }),
      );
    } catch {
      // ignore private-browsing storage errors
    }
  }, [sidebarMode, sidebarWidth, showChatPane, showDiffPane, chatRatio, chatPosition, filesRailOpen, filesRailWidth, reasoningEffort, diffStyle]);

  const applyLayoutPreset = (preset: 'build' | 'review' | 'chat') => {
    setMainTab('workspace');
    setPickerOpen(false);
    if (preset !== 'chat') {
      setReviewPane('diff');
      setFileBrowserTab('changed');
    }
    if (preset === 'build') {
      setSidebarMode('wide');
      setFilesRailOpen(true);
      setShowDiffPane(true);
      setShowChatPane(true);
      setDiffStyle('unified');
      // The preset changes pane visibility. Keep the saved divider position.
    } else if (preset === 'review') {
      setSidebarMode('thin');
      setFilesRailOpen(true);
      setShowDiffPane(true);
      setShowChatPane(false);
      setDiffStyle('split');
    } else {
      setSidebarMode('wide');
      setShowDiffPane(false);
      setShowChatPane(true);
    }
  };

  // Global IDE keyboard shortcuts (extracted to pages/workbench/useWorkbenchShortcuts.ts).
  useWorkbenchShortcuts({
    settingsOpen,
    shortcutsOpen,
    doctorOpen,
    quickOpenOpen,
    inboxOpen,
    paletteOpen,
    hasModal: Boolean(modal) || taskQuery !== undefined,
    onCloseSettings: () => setSettingsOpen(false),
    onCloseShortcuts: () => setShortcutsOpen(false),
    onCloseDoctor: () => setDoctorOpen(false),
    onCloseQuickOpen: () => setQuickOpenOpen(false),
    onCloseInbox: () => setInboxOpen(false),
    onCloseModal: () => setModal(null),
    onPreviousSession: previousSession ? () => resumeSession(previousSession.id) : undefined,
    onToggleShortcuts: () => setShortcutsOpen((v) => !v),
    onToggleSettings: () => setSettingsOpen((v) => !v),
    onTogglePalette: () => setPaletteOpen((v) => !v),
    onToggleQuickOpen: () =>
      setQuickOpenOpen((v) => {
        const next = !v;
        if (next) void handleOpenQuickOpen('');
        return next;
      }),
    onToggleInbox: () => setInboxOpen((v) => !v),
    onApplyLayoutPreset: applyLayoutPreset,
    onOpenBranchDrawer: () => void handleOpenBranchDrawer(),
    onCycleSidebar: cycleSidebarMode,
    onToggleFileTree: toggleFileTreeBrowser,
    onToggleDiffPane: toggleDiffPane,
    onToggleChatPane: toggleChatPane,
    onToggleBottomDrawer: () => setBottomCollapsed((v) => !v),
    onToggleSearchTab: () => setMainTab((t) => (t === 'search' ? 'workspace' : 'search')),
    onToggleObserveTab: () => setMainTab((t) => (t === 'observe' ? 'workspace' : 'observe')),
  });

  function resumeSession(id: number, fresh = false) {
    setSidebarQuery('');
    setSelectedProjectId('all');
    setCollapsedTreeNodes(prev => ({ ...prev, 'section:sessions': false }));
    focusSession(id, fresh ? { openChat: true, compose: true } : {});
  }

  function showCreatedSession(id: number) {
    resumeSession(id, true);
  }

  function defaultProvider() {
    const current = modelOptions.find(m => m.id === String(activeSession?.provider_account_id) && !m.disabled);
    return current?.tier === 'ready' ? current : modelOptions.find(m => m.tier === 'ready') ?? current ?? modelOptions.find(m => !m.disabled);
  }

  // Never silently substitute the first loaded workspace for a missing or filtered checkout.
  const sessionWorkspace = activeSession && !workspaceById.has(activeSession.workspace_id) ? undefined
    : selectedProjectId === 'all' || selectedProjectId === focusedWorkspace?.repository_id ? focusedWorkspace
    : workspaceList.find(w => w.repository_id === selectedProjectId && w.status !== 'archived');

  const [starting, setStarting] = useState(false);
  async function startHere(workspaceId?: number) {
    const target = workspaceId == null ? sessionWorkspace : workspaceById.get(workspaceId);
    const provider = defaultProvider();
    if (starting) return;
    if (!target || target.status === 'archived' || !provider ||
        (workspaceId == null && target.id !== focusedWorkspace?.id)) {
      openNewSession();
      if (workspaceId != null) setSessWsId(target?.status === 'archived' ? '' : String(workspaceId));
      return;
    }
    setStarting(true);
    const startIntent = intent.current;
    try {
      const result = await runAction(() => cmdStartSession.run({ id: target.id }, {
        title: 'New session', agent_role: 'lead', permission_mode: 'ask',
        runtime_kind: runtimeForProvider(providerList.find(p => String(p.id) === provider.id)?.provider),
        provider_account_id: Number(provider.id),
      }));
      if (result?.status === 'applied' && result.output?.session_id) {
        if (startIntent === intent.current) showCreatedSession(result.output.session_id);
        else notify('info', 'New session created. Open it from the sidebar.');
      }
    } finally {
      setStarting(false);
    }
  }

  function openNewSession(destination?: 'folder') {
    setSessWsId(destination === 'folder' ? 'folder' : String(sessionWorkspace?.id ?? ''));
    setSessTitle('');
    setSessRole('lead');
    setSessExtraRepoIds([]);
    setSessProviderId(defaultProvider()?.id ?? '');
    setSessMode('ask');
    setModal('session');
  }

  // Seed default modal selections.
  useEffect(() => {
    if (!wtRepoId && repoList[0]) setWtRepoId(String(repoList[0].id));
    if (!sessProviderId && providerList.length) {
      setSessProviderId(defaultProvider()?.id ?? '');
    }
  }, [repoList, focusedWorkspace, providerList, wtRepoId, sessWsId, sessProviderId]);

  async function loadWorkspaceFile(workspaceId: number, filePath?: string) {
    setFileLoading(true);
    try {
      const outcome = await cmdReadFile.run({ id: workspaceId }, filePath ? { file_path: filePath } : {});
      if (outcome.status === 'applied' && outcome.output) {
        const out = outcome.output;
        const attached = activeAttached.find((a) => a.workspaceId === workspaceId);
        setLoadedFile({
          workspaceId,
          repoAlias: attached?.shortLabel ?? focusedRepo?.name ?? 'repo',
          path: out.path,
          content: out.content,
          language: out.language,
          files: out.files,
          rootMode: out.root_mode,
        });
        setWorkspaceFilesCache((prev) => ({ ...prev, [workspaceId]: out.files }));
        setDraftFileContent(out.content);
        setEditingFile(false);
        setCodeViewMode(detectRichPreviewKind(out.path, out.language) ? 'preview' : 'source');
      } else if (outcome.status === 'refused') {
        notify('bad', outcome.message);
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      setFileLoading(false);
    }
  }

  useEffect(() => {
    if (
      mainTab === 'workspace' &&
      showDiffPane &&
      (reviewPane === 'code' || (filesRailOpen && fileBrowserTab === 'all')) &&
      focusedWorkspace &&
      loadedFile?.workspaceId !== focusedWorkspace.id
    ) {
      void loadWorkspaceFile(focusedWorkspace.id);
    }
  }, [mainTab, showDiffPane, reviewPane, filesRailOpen, fileBrowserTab, focusedWorkspace?.id]);

  // Aggregate per-file unified patches across either the scoped workspace OR all attached repos!
  const scopedWorkspacesForDiff = useMemo<AttachedWorkspaceItem[]>(() => {
    if (activeAttached.length === 0) return [];
    if (scopedWorkspaceId === 'all') return activeAttached;
    const one = activeAttached.find((a) => a.workspaceId === scopedWorkspaceId);
    return one ? [one] : [activeAttached[0]!];
  }, [activeAttached, scopedWorkspaceId]);

  const multiRepoFilePatches = useMemo<MultiRepoFilePatch[]>(() => {
    const out: MultiRepoFilePatch[] = [];
    for (const item of scopedWorkspacesForDiff) {
      const raw =
        scopedDiffOverride && scopedDiffOverride.workspaceId === item.workspaceId && diffScope !== 'working'
          ? scopedDiffOverride.patch
          : extractPatchFromDiffSummary(item.diffSummary);
      const sliced = splitUnifiedPatchByFile(raw);
      for (const f of sliced) {
        out.push({
          ...f,
          workspaceId: item.workspaceId,
          repoAlias: item.alias,
          shortRepo: item.shortLabel,
          key: `${item.workspaceId}:${f.path}`,
        });
      }
    }
    return out;
  }, [scopedWorkspacesForDiff, scopedDiffOverride, diffScope]);

  const reviewFileTree = useMemo(
    () => buildCompactReviewTree(multiRepoFilePatches),
    [multiRepoFilePatches],
  );

  const totalDiffStats = useMemo(() => {
    let files = 0;
    let insertions = 0;
    let deletions = 0;
    for (const item of scopedWorkspacesForDiff) {
      files += item.filesChanged;
      insertions += item.insertions;
      deletions += item.deletions;
    }
    return { files, insertions, deletions };
  }, [scopedWorkspacesForDiff]);

  const activeDiffSelection =
    multiRepoFilePatches.find((f) => f.key === selectedDiffFile || f.path === selectedDiffFile) ??
    multiRepoFilePatches[0];

  const flatDiffHunks = useMemo(
    () => flattenFileHunks(multiRepoFilePatches, splitFilePatchIntoHunks),
    [multiRepoFilePatches],
  );

  const reviewProgress = useMemo(
    () =>
      computeReviewProgress(
        multiRepoFilePatches.map((f) => f.key),
        viewedFiles,
      ),
    [multiRepoFilePatches, viewedFiles],
  );

  const fileOverlapsByKey = useMemo(() => {
    if (!activeSession) return {} as Record<string, { otherSessions: readonly { sessionId: number; sessionTitle: string; sessionStatus: string; workspaceId: number; branch: string }[] }>;
    const inputs: {
      sessionId: number;
      sessionTitle: string;
      sessionStatus: string;
      repositoryId: number;
      workspaceId: number;
      branch: string;
      changedPaths: string[];
    }[] = [];
    for (const sess of sessionList) {
      if (sess.archived) continue;
      const att = attachedBySession.get(sess.id) ?? [];
      for (const item of att) {
        const ws = workspaceById.get(item.workspaceId);
        if (!ws) continue;
        const patchText = extractPatchFromDiffSummary(item.diffSummary);
        const changedPaths = extractChangedPathsFromPatch(patchText);
        if (changedPaths.length === 0) continue;
        inputs.push({
          sessionId: sess.id,
          sessionTitle: sess.title,
          sessionStatus: sess.status,
          repositoryId: ws.repository_id,
          workspaceId: ws.id,
          branch: ws.branch,
          changedPaths,
        });
      }
    }
    const rawOverlaps = computeFileOverlaps(activeSession.id, inputs);
    const byFileKey: Record<
      string,
      { otherSessions: readonly { sessionId: number; sessionTitle: string; sessionStatus: string; workspaceId: number; branch: string }[] }
    > = {};
    for (const fileItem of multiRepoFilePatches) {
      const ws = workspaceById.get(fileItem.workspaceId);
      if (!ws) continue;
      const hit = rawOverlaps[`${ws.repository_id}:${fileItem.path}`];
      if (hit) byFileKey[fileItem.key] = { otherSessions: hit.otherSessions };
    }
    return byFileKey;
  }, [activeSession?.id, sessionList, attachedBySession, workspaceById, multiRepoFilePatches]);

  const overlapCount = Object.keys(fileOverlapsByKey).length;

  function sessionLabel(session: { id: number; title: string }) {
    const draft = submittedTurns[session.id]?.prompt.trim() || draftsBySession[session.id]?.trim();
    return session.title === 'New session' && draft ? draft.split('\n')[0]!.slice(0, 80) : session.title;
  }

  const draftSessionIds = useMemo(() => {
    const ids = new Set<number>();
    for (const [k, v] of Object.entries(draftsBySession)) {
      const n = Number(k);
      if (Number.isFinite(n) && v.trim().length > 0) ids.add(n);
    }
    return ids;
  }, [draftsBySession]);

  // Build file tree entries for focused workspace.
  const fileTreeEntries = useMemo<FileTreeEntry[]>(() => {
    const focusedPatchFiles = multiRepoFilePatches.filter((f) => f.workspaceId === focusedWorkspace?.id);
    const statusMap = extractGitStatusMap(focusedWorkspace?.diff_summary, focusedPatchFiles);
    const cachedPaths = focusedWorkspace ? workspaceFilesCache[focusedWorkspace.id] ?? [] : [];
    const paths = new Set<string>(
      cachedPaths.length > 0
        ? cachedPaths
        : loadedFile && focusedWorkspace && loadedFile.workspaceId === focusedWorkspace.id
          ? loadedFile.files
          : [],
    );
    for (const pf of focusedPatchFiles) paths.add(pf.path);
    return Array.from(paths)
      .sort((a, b) => a.localeCompare(b))
      .map((path) => ({
        path,
        gitStatus: statusMap.get(path),
      }));
  }, [loadedFile, focusedWorkspace, workspaceFilesCache, multiRepoFilePatches]);

  // Build native Mistri 1.5.1 multi-root `FileTreeRoot[]` across all attached repositories.
  const fileTreeRoots = useMemo<FileTreeRoot[]>(() => {
    if (activeAttached.length <= 1) return [];
    return activeAttached.map((att) => {
      const ws = workspaceList.find((w) => w.id === att.workspaceId);
      const repoPatches = multiRepoFilePatches.filter((f) => f.workspaceId === att.workspaceId);
      const statusMap = extractGitStatusMap(ws?.diff_summary, repoPatches);
      const paths = new Set<string>(workspaceFilesCache[att.workspaceId] ?? []);
      if (loadedFile && loadedFile.workspaceId === att.workspaceId) {
        for (const p of loadedFile.files) paths.add(p);
      }
      for (const pf of repoPatches) paths.add(pf.path);
      const entries: FileTreeEntry[] = Array.from(paths)
        .sort((a, b) => a.localeCompare(b))
        .map((path) => ({
          path,
          gitStatus: statusMap.get(path),
        }));
      return {
        id: String(att.workspaceId),
        label: att.shortLabel,
        badge: att.filesChanged > 0 ? String(att.filesChanged) : undefined,
        entries,
      };
    });
  }, [activeAttached, workspaceList, workspaceFilesCache, loadedFile, multiRepoFilePatches]);

  const activeFileDiagnostics = useMemo(() => {
    if (!loadedFile) return [];
    const wsDiag = diagnosticsByWs[loadedFile.workspaceId];
    if (!wsDiag || wsDiag.items.length === 0) return [];
    return filterDiagnosticsForFile(wsDiag.items, loadedFile.path);
  }, [diagnosticsByWs, loadedFile]);

  const activeFileAnnotations = useMemo<CodeAnnotation[]>(() => {
    if (!loadedFile) return [];
    const comments: CodeAnnotation[] = diffCommentList
      .filter((c) => c.workspace_id === loadedFile.workspaceId && c.file_path === loadedFile.path)
      .map((c) => ({
        id: String(c.id),
        line: c.line_number,
        author: c.body.startsWith('[GH @') ? 'GitHub' : c.status,
        body: c.body,
      }));
    return mergeDiagnosticsIntoAnnotations(comments, activeFileDiagnostics, loadedFile.path);
  }, [diffCommentList, loadedFile, activeFileDiagnostics]);

  const scopedComments = useMemo(() => {
    const allowedWsIds = new Set(scopedWorkspacesForDiff.map((w) => w.workspaceId));
    return diffCommentList.filter((c) => allowedWsIds.has(c.workspace_id));
  }, [diffCommentList, scopedWorkspacesForDiff]);

  function annotationsForPatchFile(workspaceId: number, filePath: string): DiffAnnotation[] {
    return diffCommentList
      .filter((c) => c.workspace_id === workspaceId && c.file_path === filePath)
      .map((c) => ({
        id: String(c.id),
        side: 'additions' as const,
        line: Math.max(1, c.line_number),
        author: c.body.startsWith('[GH @') ? 'GitHub' : c.status,
        body: `[${c.status}] ${c.body}`,
      }));
  }

  // Approval queue items (live stream + DB).
  const approvalItems = useMemo<ApprovalQueueItem[]>(() => {
    const fromDb: ApprovalQueueItem[] = pendingApprovalList.map((a) => {
      const s = sessionList.find((x) => x.id === a.session_id);
      const parsed = summarizeApprovalPreview(a.tool_name, a.command_preview);
      return {
        id: String(a.id),
        tool: a.tool_name,
        summary: parsed.summary,
        risk: a.risk_level as 'low' | 'medium' | 'high',
        sessionId: String(a.session_id),
        agentLabel: [s?.title, workspaces.data?.find(w => w.id === a.workspace_id)?.branch].filter(Boolean).join(' · '),
        input: parsed.input ?? { preview: a.command_preview },
        createdAt: String(a.created_at),
      };
    });
    const fromStream = streamStateToApprovals(stream, {
      sessionId: activeSession ? String(activeSession.id) : undefined,
      agentLabel: activeSession?.title,
    });
    const seen = new Set(fromDb.map((x) => x.id));
    return [...fromDb, ...fromStream.filter((x) => !seen.has(x.id))];
  }, [pendingApprovalList, sessionList, workspaces.data, stream, activeSession?.id, activeSession?.title]);

  const activeSessionApprovals = useMemo(
    () =>
      pendingApprovalList
        .filter((a) => a.session_id === activeSession?.id)
        .map((a) => ({
          id: String(a.id),
          tool: a.tool_name,
          summary: summarizeApprovalPreview(a.tool_name, a.command_preview).summary,
          input: summarizeApprovalPreview(a.tool_name, a.command_preview).input ?? a.command_preview,
          risk: a.risk_level as 'low' | 'medium' | 'high',
          status: a.status as 'pending' | 'approved' | 'denied',
        })),
    [pendingApprovalList, activeSession?.id],
  );

  // Thread messages merged with live SSE stream (active approvals are owned by the pinned ComposerDock banner).
  const [showInlineTools, setShowInlineTools] = useState(true);

  const persistedThreadMessages = useMemo<AgentThreadMessage[]>(() => {
    const primaryModel = activeSession?.model_override || 'claude-sonnet-4-6';
    return messageList.map((m) => {
      const isUserOrSteer = m.role === 'user' || m.role === 'steer';
      const role: AgentThreadMessage['role'] =
        m.role === 'steer' ? 'steer' : m.role === 'user' ? 'user' : m.role === 'system' ? 'system' : 'assistant';
      const showModel = !isUserOrSteer && Boolean(m.model_used) && m.model_used !== primaryModel;
      let timestamp: string | undefined;
      if (m.created_at) {
        const d = new Date(String(m.created_at));
        if (!Number.isNaN(d.getTime())) {
          timestamp = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
      }
      return {
        id: String(m.id),
        role,
        content: m.content,
        reasoning: !isUserOrSteer && m.reasoning ? m.reasoning : undefined,
        model: showModel ? m.model_used || undefined : undefined,
        timestamp,
        toolCalls:
          showInlineTools && !isUserOrSteer && m.tool_name
            ? m.tool_name
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean)
                .map((tool, tIdx) => ({
                  id: `${m.id}-t-${tIdx}`,
                  name: tool,
                  status: 'completed' as const,
                }))
            : undefined,
      };
    });
  }, [messageList, activeSession?.model_override, showInlineTools]);

  const threadMessages = useMemo(() => {
    const hasOptimistic = Boolean(optimisticTurn && activeSession && optimisticTurn.sessionId === activeSession.id);
    const baseMessages = hasOptimistic
      ? [
          ...persistedThreadMessages,
          {
            id: `optimistic-user-${optimisticTurn!.sessionId}`,
            role: 'user' as const,
            content: optimisticTurn!.prompt,
          },
        ]
      : persistedThreadMessages;
    const hasLiveTurn =
      activeSession?.status === 'running' ||
      stream.turnStatus === 'streaming' ||
      (stream.status === 'streaming' &&
        (Boolean(stream.text) || Boolean(stream.reasoning) || stream.toolCalls.length > 0));
    if (!hasLiveTurn) {
      if (hasOptimistic) {
        return [
          ...baseMessages,
          {
            id: `optimistic-assistant-${optimisticTurn!.sessionId}`,
            role: 'assistant' as const,
            content: '',
            streaming: true,
          },
        ];
      }
      return baseMessages;
    }
    const merged = mergeStreamingTurn(baseMessages, stream, {
      id: activeSession ? `stream-${activeSession.id}` : 'stream',
      model: activeSession?.model_override || undefined,
    });
    const last = merged[merged.length - 1];
    if (last && last.role === 'assistant') {
      return [...merged.slice(0, -1), { ...last, streaming: true }];
    }
    return [
      ...merged,
      {
        id: activeSession ? `stream-${activeSession.id}` : 'stream',
        role: 'assistant' as const,
        content: '',
        streaming: true,
      },
    ];
  }, [persistedThreadMessages, optimisticTurn, stream, activeSession?.id, activeSession?.status, activeSession?.model_override]);

  const [messageOrigin, setMessageOrigin] = useState<HTMLElement | null>(null);
  const [lineTarget, setLineTarget] = useState<{ key: string; line: number }>();
  useEffect(() => { setMessageOrigin(null); setLineTarget(undefined); }, [activeSession?.id]);

  function handleOpenThreadRawFileRef(rawRef: string) {
    setMessageOrigin(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const parsed = extractFileRefFromCodeSpan(rawRef);
    if (parsed) {
      handleOpenThreadFileRef(parsed.path, parsed.line);
      return;
    }
    handleOpenThreadFileRef(rawRef);
  }

  function handleOpenThreadFileRef(filePath: string, line?: number, workspaceId?: number) {
    const normalized = filePath.replace(/^\.\//, '');
    const matches = multiRepoFilePatches.filter(p =>
      (!workspaceId || workspaceId === p.workspaceId) && (p.path === normalized || p.path.endsWith(`/${normalized}`)));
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
      setCollapsedDiffFiles(prev => ({ ...prev, [matchedPatch.key]: false }));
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

  const planViewSteps = useMemo<PlanStep[]>(
    () =>
      planStepList.map((step) => ({
        id: String(step.id),
        title: step.title,
        status: step.status as PlanStepStatus,
        detail: step.detail || undefined,
      })),
    [planStepList],
  );

  const toolCallItems = useMemo<ToolCallRecord[]>(() => {
    const fromDb: ToolCallRecord[] = toolCallList.map((t) => {
      let parsedInput: Readonly<Record<string, unknown>> | undefined;
      if (t.input_json) {
        try {
          const raw = JSON.parse(t.input_json) as unknown;
          parsedInput =
            raw && typeof raw === 'object' && !Array.isArray(raw)
              ? (raw as Record<string, unknown>)
              : { value: raw };
        } catch {
          parsedInput = { raw: t.input_json };
        }
      }
      return {
        id: String(t.id),
        name: t.tool_name,
        label: t.label || undefined,
        status: t.status as ToolCallRecord['status'],
        input: parsedInput,
        output: t.output_preview || undefined,
        durationMs: t.duration_ms ?? undefined,
        startedAt: String(t.created_at),
      };
    });
    const live = streamStateToToolCalls(stream);
    return [...live, ...fromDb];
  }, [toolCallList, stream]);

  const modelOptions = useMemo<ModelOption[]>(() => {
    const doctorByKey = new Map((doctorReport?.items ?? []).map((c) => [c.id, c.connection === 'unverified' ? 'unverified' : c.status]));
    return providerList.map((p) => {
      const prov = p.provider.toLowerCase();
      let readiness = p.status === 'rate_limited' ? 'cooling' : p.status;
      if (p.status === 'ready') {
        const check = doctorByKey.get(providerCheck(prov, p.api_key_env));
        readiness = !doctorReport ? 'checking' : check === 'ready' ? 'ready' : check && check !== 'unverified' ? 'setup needed' : 'unverified';
      }
      return {
        id: String(p.id),
        label: p.name.replace(/\s*\([^)]*\)\s*/g, '').trim() || p.name,
        tier: readiness,
        disabled: p.status === 'disabled',
      };
    });
  }, [providerList, doctorReport]);

  const [checkout, setCheckout] = useState<{ id: number; status: CheckoutStatus | null }>();
  const checkoutId = focusedWorkspace?.id;
  const [checkoutRevision, setCheckoutRevision] = useState(0);
  useEffect(() => {
    if (!checkoutId || !activeSession || activeSession.turns_count || focusedWorkspace?.status === 'archived') return;
    let live = true;
    const inspect = async () => {
      try {
        const result = await cmdRunGitOp.run({ id: checkoutId }, { op: 'inspect' });
        if (!live) return;
        if (result.status === 'applied' && result.output) {
          const status: CheckoutStatus | null = JSON.parse(result.output.checkout_json);
          setCheckout({ id: checkoutId, status });
          // The command caps the path list. A truncated list must not hide valid counts.
          if (result.output.staged_json.endsWith(']')) {
            const staged: string[] = JSON.parse(result.output.staged_json);
            setStagedFilesByWs(prev => ({ ...prev, [checkoutId]: staged }));
          }
          return;
        }
      } catch { /* A missing worktree must never look clean. */ }
      if (live) setCheckout({ id: checkoutId, status: null });
    };
    void inspect();
    return () => { live = false; };
  }, [checkoutId, sid, checkoutRevision, focusedWorkspace?.files_changed, focusedWorkspace?.status, activeSession?.turns_count]);

  // Race candidates.
  const raceGroupName = useMemo(() => {
    if (activeSession?.race_group) return activeSession.race_group;
    return sessionList.find((s) => Boolean(s.race_group))?.race_group ?? null;
  }, [activeSession?.race_group, sessionList]);

  const raceCandidates = useMemo<RaceCandidate[]>(() => {
    if (!raceGroupName) return [];
    const racers = sessionList.filter((s) => s.race_group === raceGroupName);
    return racers.map((r) => {
      const ws = workspaceById.get(r.workspace_id);
      const acct = providerList.find((p) => p.id === r.provider_account_id);
      const summary = ws?.diff_summary?.split('\n').slice(0, 4).join('\n') || 'Isolated worktree ready for inspection.';
      const status: RaceCandidate['status'] =
        r.status === 'failed' ? 'failed' : r.status === 'running' ? 'running' : 'completed';
      return {
        id: String(ws?.id ?? r.id),
        label: r.title,
        model: r.model_override || acct?.model_id || 'taksal-local',
        branch: ws?.branch,
        status,
        summary,
        filesChanged: ws?.files_changed ?? 0,
        insertions: ws?.insertions ?? 0,
        deletions: ws?.deletions ?? 0,
        tokens: r.tokens_used ?? 0,
        checks: [
          { label: 'Worktree', passed: Boolean(ws) },
          {
            label: 'Approvals',
            passed: r.status !== 'awaiting_approval' && r.status !== 'failed',
          },
        ],
      };
    });
  }, [raceGroupName, sessionList, workspaceById, providerList]);

  const raceWinnerId = useMemo(() => {
    const winner = workspaceList.find((w) => Boolean(w.is_race_winner));
    return winner ? String(winner.id) : undefined;
  }, [workspaceList]);

  const toggleTreeNode = (key: string) => {
    setCollapsedTreeNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Single unified sidebar session tree (no filter tabs — search filters live across the whole tree).
  const matchedSessions = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();

    const matches = (s: (typeof sessionList)[number]): boolean => {
      if (selectedProjectId !== 'all') {
        const attached = attachedBySession.get(s.id) ?? [];
        const matchesRepo = attached.some((a) => {
          const ws = workspaceById.get(a.workspaceId);
          return ws?.repository_id === selectedProjectId;
        });
        if (!matchesRepo) return false;
      }
      if (!q) return true;
      const attached = attachedBySession.get(s.id) ?? [];
      const repoText = attached.map((a) => `${a.alias} ${a.branch}`).join(' ').toLowerCase();
      return (
        sessionLabel(s).toLowerCase().includes(q) ||
        workspaceById.get(s.workspace_id)?.worktree_path?.toLowerCase().includes(q) ||
        s.agent_role.toLowerCase().includes(q) ||
        (s.race_group ?? '').toLowerCase().includes(q) ||
        (s.model_override ?? '').toLowerCase().includes(q) ||
        repoText.includes(q)
      );
    };

    const matchedIds = new Set(sessionList.filter(matches).map((s) => s.id));
    // Include parents of matched subagents so the tree hierarchy stays intact.
    for (const s of sessionList) {
      if (matchedIds.has(s.id) && s.parent_session_id) {
        matchedIds.add(s.parent_session_id);
      }
    }

    return sessionList
      .filter((s) => matchedIds.has(s.id))
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinDiff !== 0) return pinDiff;
        const statusScore = (st: string) => (st === 'awaiting_approval' ? 3 : st === 'running' ? 2 : 1);
        const sDiff = statusScore(b.status) - statusScore(a.status);
        if (sDiff !== 0) return sDiff;
        return String(b.updated_at).localeCompare(String(a.updated_at));
      });
  }, [sessionList, sidebarQuery, attachedBySession, selectedProjectId, workspaceById, draftsBySession, submittedTurns]);

  const sidebarTree = useMemo(() => {
    const visibleIds = new Set(matchedSessions.map((s) => s.id));
    const childrenByParent = new Map<number, typeof matchedSessions>();
    const roots: typeof matchedSessions = [];

    for (const s of matchedSessions) {
      if (s.parent_session_id && visibleIds.has(s.parent_session_id)) {
        const arr = childrenByParent.get(s.parent_session_id) ?? [];
        arr.push(s);
        childrenByParent.set(s.parent_session_id, arr);
      } else {
        roots.push(s);
      }
    }

    const activeRoots = roots.filter((s) => !s.archived);
    const archivedRoots = roots.filter((s) => Boolean(s.archived));
    const pinnedRoots = activeRoots.filter((s) => Boolean(s.pinned));
    const unpinnedRoots = activeRoots.filter((s) => !s.pinned);

    // Group competing sessions sharing a race_group into collapsible Race tree nodes.
    const raceBuckets = new Map<string, typeof matchedSessions>();
    for (const s of unpinnedRoots) {
      if (s.race_group) {
        const arr = raceBuckets.get(s.race_group) ?? [];
        arr.push(s);
        raceBuckets.set(s.race_group, arr);
      }
    }
    const groupedRaceNames = new Set(
      Array.from(raceBuckets.entries())
        .filter(([, arr]) => arr.length >= 2)
        .map(([name]) => name),
    );
    const raceGroups = Array.from(groupedRaceNames).map((name) => ({
      name,
      sessions: raceBuckets.get(name) ?? [],
    }));
    const regularRoots = unpinnedRoots.filter((s) => !s.race_group || !groupedRaceNames.has(s.race_group));

    return {
      pinnedRoots,
      regularRoots,
      raceGroups,
      archivedRoots,
      childrenByParent,
      totalCount: matchedSessions.length,
    };
  }, [matchedSessions]);

  // Observed sessions (explicitly watched + auto-suggested running/needs_you sessions in Observe tab).
  const observedSessions = useMemo(() => {
    const explicit = watchedSessionIds
      .map((id) => sessionList.find((s) => s.id === id))
      .filter((s): s is (typeof sessionList)[number] => Boolean(s));
    if (explicit.length > 0) return explicit.slice(0, 4);
    // In Observe tab with no manual pins yet, show up to 4 active/recent sessions automatically!
    const candidates = sessionList
      .filter((s) => !s.archived)
      .sort((a, b) => {
        const score = (x: (typeof sessionList)[number]) =>
          x.status === 'running' ? 3 : x.status === 'awaiting_approval' ? 2 : x.parent_session_id ? 1 : 0;
        return score(b) - score(a);
      });
    return candidates.slice(0, 4);
  }, [watchedSessionIds, sessionList]);

  const backgroundWatchedSessions = useMemo(
    () =>
      watchedSessionIds
        .filter((id) => id !== activeSession?.id)
        .map((id) => sessionList.find((s) => s.id === id))
        .filter((s): s is (typeof sessionList)[number] => Boolean(s)),
    [watchedSessionIds, activeSession?.id, sessionList],
  );

  // Mistri 1.5.1 multiplexed SSE subscription across all visible Live Observer / Watch Strip cards
  // (`GET /api/agent-stream?sessions=...`, single connection with rAF batching + bounded event ring buffers).
  const observedStreamIds = useMemo(() => {
    const ids = new Set<string>();
    if (mainTab === 'observe') {
      for (const s of observedSessions) ids.add(String(s.id));
    } else if (observerDrawerOpen) {
      for (const s of backgroundWatchedSessions.slice(0, 2)) ids.add(String(s.id));
    }
    return Array.from(ids);
  }, [mainTab, observedSessions, observerDrawerOpen, backgroundWatchedSessions]);

  const observedStreams = page.useAgentStreams(observedStreamIds, {
    enabled: observedStreamIds.length > 0,
    maxEvents: 400,
  });

  function toggleWatchSession(sessionId: number) {
    setWatchedSessionIds((prev) => {
      if (prev.includes(sessionId)) {
        return prev.filter((id) => id !== sessionId);
      }
      const next = [...prev, sessionId].slice(-4);
      if (sessionId !== activeSession?.id) setObserverDrawerOpen(true);
      return next;
    });
  }

  function openRenameModal(target: { id: number; title: string; agent_role: string }) {
    setRenameTargetId(target.id);
    setRenameTitle(target.title);
    setRenameRole(target.agent_role || 'lead');
    setModal('rename');
  }

  function openForkModal(target = activeSession) {
    if (!target) return;
    setForkTitle(`${target.title} (fork)`.slice(0, 120));
    setForkCreateWorktree(false);
    setForkBranch('');
    setForkRuntime(target.runtime_kind || 'native');
    setForkMode(target.permission_mode || 'ask');
    setForkProviderId(String(target.provider_account_id ?? providerList[0]?.id ?? ''));
    setModal('fork');
  }

  function openMergeModal(ws = focusedWorkspace) {
    if (!ws) return;
    setMergeWorkspaceId(ws.id);
    setMergeTargetBranch(ws.base_branch || focusedRepo?.default_branch || 'main');
    setMergeCommitMsg(`feat: merge ${ws.branch}`);
    setModal('merge');
  }

  function openPrModal(multiRepo: boolean) {
    if (!focusedWorkspace) return;
    setPrMultiRepo(multiRepo && isMultiRepoSession);
    setPrTitle(activeSession?.title || focusedWorkspace.name);
    const completedSteps = planStepList
      .filter((s) => s.status === 'completed')
      .map((s) => `- [x] ${s.title}`)
      .join('\n');
    const summaryLines = [
      '## Summary',
      multiRepo && isMultiRepoSession
        ? `Coordinated multi-repo changes across ${activeAttached.map((a) => `\`${a.alias}\``).join(', ')}.`
        : `Changes from isolated worktree \`${focusedWorkspace.branch}\` → \`${focusedWorkspace.base_branch}\` (${focusedWorkspace.files_changed ?? 0} file(s), +${focusedWorkspace.insertions ?? 0}/-${focusedWorkspace.deletions ?? 0}).`,
      completedSteps ? `\n## Completed Steps\n${completedSteps}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    setPrBody(summaryLines);
    setPrBaseBranch(focusedWorkspace.base_branch || focusedRepo?.default_branch || 'main');
    setPrDraft(false);
    setPrAutoCommit(true);
    setModal('pr');
  }

  function openAttachRepoModal() {
    const attachedRepoIds = new Set(activeAttached.map((a) => a.repositoryId));
    const firstUnattached = repoList.find((r) => !attachedRepoIds.has(r.id)) ?? repoList[0];
    setAttachRepoId(firstUnattached ? String(firstUnattached.id) : '');
    setAttachWorkspaceId('');
    setAttachBranch(focusedWorkspace ? `${focusedWorkspace.branch}` : '');
    setAttachAlias('');
    setModal('attach_repo');
  }

  async function handleSyncGithubPr(wsId = focusedWorkspace?.id) {
    if (!wsId) return;
    setSyncingPr(true);
    try {
      const outcome = await cmdSyncGithubPr.run({ id: wsId }, { import_comments: true });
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
      const logOutcome = await cmdFetchFailedCi.run({ id: focusedWorkspace.id }, {});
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

  async function searchTasks(query: string, offset: number) {
    if (!activeSession) throw Error('No session available.');
    const result = await cmdSearchSessions.run({ id: activeSession.id },
      { query: query || undefined, offset, status: 'all', include_archived: true }, { quiet: true });
    if (result.status !== 'applied' || !result.output) throw Error('Search failed.');
    return result.output;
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

  const {
    handleSearchCode,
    handleInspectSymbolDefinition,
    handleSymbolRename,
    handleRequestInlineComplete,
  } = useWorkbenchCodeIntelActions({
    activeSessionId: activeSession?.id,
    focusedRepoId: focusedRepo?.id,
    fallbackRepoId: repoList[0]?.id,
    focusedWorkspaceId: focusedWorkspace?.id,
    loadedFile,
    draftFileContent,
    searchScope,
    searchRegex,
    searchCaseSensitive,
    searchGlob,
    notify,
    loadWorkspaceFile,
    setSearchLoading,
    setSearchHits,
    setHistoryHits,
    setSemanticHits,
    setSemanticStats,
    setSearchMeta,
    setInspectedSymbol,
    setInspectSymbolLoading,
    setRenamePreview,
    setInlineCompletion,
    cmdQueryCodeIntelligence,
    cmdSearchUnifiedHistory,
    cmdSearchSessionWorkspaces,
    cmdManageLspIntelligence,
  });

  // Wave 72: Debounced live ghost-text inline Tab suggest while editing
  useEffect(() => {
    if (!editingFile || !autoInlineSuggest || !loadedFile) return;
    if (draftFileContent === loadedFile.content) return;
    const timer = window.setTimeout(() => {
      void handleRequestInlineComplete({ silent: true });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [editingFile, autoInlineSuggest, draftFileContent, loadedFile?.path]);

  // Wave 78: Keep multi-tab open file strip synced with active loadedFile & dirty state
  useEffect(() => {
    if (!loadedFile) return;
    const isDirty = editingFile && draftFileContent !== loadedFile.content;
    setOpenEditorTabs((prev) =>
      upsertOpenEditorTab(prev, {
        workspaceId: loadedFile.workspaceId,
        path: loadedFile.path,
        dirty: isDirty,
      }),
    );
  }, [loadedFile, editingFile, draftFileContent]);

  function handleCodeSurfaceKeyDown(ev: ReactKeyboardEvent<HTMLDivElement>) {
    if (ev.nativeEvent.isComposing) return;
    if (!ev.shiftKey && !ev.altKey && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'i') {
      ev.preventDefault();
      ev.stopPropagation();
      setInlineEditState((prev) => (prev ? null : { startLine: 1 }));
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

  async function handleInspectPrompt() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await cmdInspectSessionPrompt.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output?.report_json) {
        try {
          setPromptInspector(JSON.parse(out.output.report_json) as PromptInspectorViewData);
        } catch {
          // ignore malformed json
        }
      }
      return out;
    });
  }

  async function handleOpenQuickOpen(queryText: string) {
    if (!activeSession) return;
    const outcome = await cmdSearchSymbolsAndFiles.run(
      { id: activeSession.id },
      queryText.trim() ? { query: queryText.trim() } : {},
    );
    if (outcome.status === 'applied' && outcome.output) {
      try {
        setQuickOpenFiles(JSON.parse(outcome.output.files_json) as typeof quickOpenFiles);
        setQuickOpenSymbols(JSON.parse(outcome.output.symbols_json) as typeof quickOpenSymbols);
      } catch {
        // ignore malformed json
      }
    }
  }

  async function handleInspectPr(prId: number) {
    await runAction(async () => {
      const out = await cmdInspectGithubPr.run({ id: prId }, {});
      if (out.status === 'applied' && out.output?.detail_json) {
        try {
          const detail = JSON.parse(out.output.detail_json) as PrDetailViewData;
          setPrDetailById((prev) => ({ ...prev, [prId]: detail }));
        } catch {
          // ignore malformed detail
        }
      }
      return out;
    });
  }

  async function handleListActionsRuns(repoId: number, repoSlug?: string, branch?: string) {
    await runAction(async () => {
      const input: { repo_slug?: string; branch?: string; limit?: number } = { limit: 15 };
      if (repoSlug) input.repo_slug = repoSlug;
      if (branch) input.branch = branch;
      const out = await cmdListGithubActionsRuns.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output?.runs_json) {
        try {
          const runs = JSON.parse(out.output.runs_json) as WorkflowRunViewItem[];
          setActionsRuns(runs);
          if (out.output.workflows_json) {
            setWorkflowDispatches(JSON.parse(out.output.workflows_json) as typeof workflowDispatches);
          }
          if (runs[0] && repoSlug) {
            void handleInspectActionJob(repoId, repoSlug, runs[0].runId);
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleInspectActionJob(repoId: number, repoSlug: string, runId: number, jobId?: number) {
    await runAction(async () => {
      const input: { repo_slug: string; run_id: number; job_id?: number } = {
        repo_slug: repoSlug,
        run_id: runId,
      };
      if (jobId != null) input.job_id = jobId;
      const out = await cmdInspectGithubActionJob.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output?.detail_json) {
        try {
          const detail = JSON.parse(out.output.detail_json) as ActionRunDetailViewData;
          setActiveActionDetail(detail);
          if (out.output.artifacts_json) {
            setActiveActionArtifacts(JSON.parse(out.output.artifacts_json) as typeof activeActionArtifacts);
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleDiscoverServices() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await cmdDiscoverSessionServices.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output?.presets_json) {
        try {
          setServicePresets(JSON.parse(out.output.presets_json) as typeof servicePresets);
          if (out.output.db_hooks_json) {
            setDiscoveredDbHooks(JSON.parse(out.output.db_hooks_json) as typeof discoveredDbHooks);
          }
          if (out.output.discovered_ports_json) {
            setDiscoveredPorts(JSON.parse(out.output.discovered_ports_json) as typeof discoveredPorts);
          }
          if (out.output.telemetry_json) {
            setProcTelemetry(JSON.parse(out.output.telemetry_json) as typeof procTelemetry);
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleInteractPreview(opts: {
    action: 'navigate' | 'click' | 'fill' | 'scroll' | 'reload';
    x?: number;
    y?: number;
    selector?: string;
    value?: string;
    viewportWidth?: number;
  }) {
    if (!activeSession) return;
    const activeProc = preferredPreview(sessionProcessList, selectedProcessId);
    const url = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : undefined);
    setPreviewLoading(true);
    try {
      const payload: {
        url?: string;
        path?: string;
        action: string;
        x?: number;
        y?: number;
        selector?: string;
        value?: string;
        viewport_width?: number;
      } = { action: opts.action };
      if (url) payload.url = url;
      if (previewPath.trim()) payload.path = previewPath.trim();
      if (typeof opts.x === 'number') payload.x = opts.x;
      if (typeof opts.y === 'number') payload.y = opts.y;
      if (opts.selector) payload.selector = opts.selector;
      if (opts.value !== undefined) payload.value = opts.value;
      if (opts.viewportWidth) payload.viewport_width = opts.viewportWidth;

      const out = await cmdInteractPreviewApp.run({ id: activeSession.id }, payload);
      if (out.status === 'applied' && out.output) {
        let consoleEntries: { level: string; text: string }[] = [];
        let networkEntries: { method: string; url: string; status: number; failed: boolean }[] = [];
        try {
          consoleEntries = JSON.parse(out.output.console_json) as typeof consoleEntries;
        } catch {
          consoleEntries = [];
        }
        try {
          networkEntries = JSON.parse(out.output.network_json) as typeof networkEntries;
        } catch {
          networkEntries = [];
        }
        setPreviewSnapshot((prev) => ({
          url: out.output.url,
          ok: out.output.ok,
          statusCode: out.output.status_code,
          title: out.output.title,
          html: prev?.html ?? '',
          elapsedMs: out.output.elapsed_ms,
          consoleErrors: out.output.console_errors,
          failedRequests: out.output.failed_requests,
          consoleEntries,
          networkEntries,
          screenshotDataUrl: out.output.screenshot_data_url || prev?.screenshotDataUrl || null,
        }));
      } else if (out.status === 'refused') {
        notify('bad', out.message);
      }
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleRevertFile(workspaceId: number, filePath: string) {
    await runAction(async () => {
      const outcome = await cmdRevertFile.run({ id: workspaceId }, { file_path: filePath });
      if (outcome.status === 'applied' && loadedFile?.workspaceId === workspaceId && loadedFile.path === filePath) {
        void loadWorkspaceFile(workspaceId, filePath);
      }
      return outcome;
    });
  }

  async function handleCopyPatch() {
    const combined = multiRepoFilePatches.map((f) => f.patch).join('\n');
    if (!combined.trim()) {
      notify('info', 'No uncommitted diff lines to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(combined);
      notify('good', `Copied unified patch (${multiRepoFilePatches.length} file(s)) to clipboard.`);
    } catch {
      notify('info', `Patch ready (${combined.length} bytes).`);
    }
  }

  const isStreamingTurn =
    Boolean(optimisticTurn) || stream.turnStatus === 'streaming' ||
    (stream.status === 'streaming' &&
      (Boolean(stream.text) || Boolean(stream.reasoning) || stream.toolCalls.length > 0));

  const isRunning = activeSession?.status === 'running' || isStreamingTurn;

  function clearComposer() {
    setComposerText('');
    setAttachments([]);
    setImageAttachments([]);
  }

  async function handleComposerSubmit(raw: string, fromComposer = false) {
    if (draftConflict) return notify('info', 'Compare drafts before sending.');
    if (activeSession?.archived || taskLoading) return;
    if (!activeSession) {
      notify('bad', 'Select or start a session first.');
      return;
    }
    const text = raw.trim();
    if (!text && !attachments.length) return;

    // Mode commands change the session. Keep the rest of the prompt as an editable
    // draft and never send it implicitly, especially after a permission change.
    const access = /^\/(plan|ask|sandbox|auto|full-access)(?:\s+|$)/.exec(text);
    if (access) {
      const mode = access[1] === 'full-access' ? 'full' : access[1] === 'plan' ? 'plan' : access[1] === 'ask' ? 'ask' : 'auto';
      if (await setSessionAccess(mode)) {
        setComposerText(current => current.trim() === text ? text.slice(access[0].length) : current);
      }
      return;
    }
    if (text.startsWith('/steer ')) {
      const directive = text.slice('/steer '.length).trim();
      if (directive.length >= 3) {
        setComposerText('');
        await runAction(() => cmdSteerSession.run({ id: activeSession.id }, { directive }));
      }
      return;
    }
    if (text === '/fork') {
      setComposerText('');
      openForkModal(activeSession);
      return;
    }
    if (text === '/add-repo') {
      setComposerText('');
      openAttachRepoModal();
      return;
    }
    if (text === '/pr') {
      setComposerText('');
      openPrModal(isMultiRepoSession);
      return;
    }
    if (text.startsWith('/rename ')) {
      const nextTitle = text.slice('/rename '.length).trim();
      if (nextTitle) {
        setComposerText('');
        await runAction(() => cmdRenameSession.run({ id: activeSession.id }, { title: nextTitle }));
      }
      return;
    }
    if (text === '/commit') {
      setComposerText('');
      setModal('commit');
      return;
    }
    if (text === '/merge') {
      setComposerText('');
      openMergeModal(focusedWorkspace);
      return;
    }
    if (text === '/context' || text === '/skills') {
      setComposerText('');
      void handleOpenContextSkills(text === '/skills' ? 'skills' : 'context');
      return;
    }
    if (text === '/capture') {
      setComposerText('');
      setMainTab('workspace');
      setShowDiffPane(true);
      setReviewPane('preview');
      void handleCaptureViewports();
      return;
    }
    if (text === '/verify') {
      setComposerText('');
      setBottomTab('verify');
      setBottomCollapsed(false);
      void handleRunVerification();
      return;
    }
    if (text === '/routines') {
      setComposerText('');
      setMainTab('routines');
      return;
    }
    if (text === '/github') {
      setComposerText('');
      setMainTab('github');
      return;
    }
    if (text === '/connectors') {
      setComposerText('');
      setMainTab('connectors');
      return;
    }
    if (text === '/cluster' || text === '/observe') {
      setComposerText('');
      setMainTab('observe');
      return;
    }
    if (text === '/doctor' || text === '/env' || text === '/setup') {
      setComposerText('');
      setDoctorOpen(true);
      void handleRunDoctor();
      return;
    }
    if (text === '/rewind' || text === '/checkpoints') {
      setComposerText('');
      void handleOpenCheckpoints();
      return;
    }
    if (text.startsWith('/spawn ') || text.startsWith('/review ')) {
      const isReview = text.startsWith('/review ');
      const brief = text.replace(/^\/(spawn|review)\s+/, '').trim();
      setSubRole(isReview ? 'reviewer' : 'coder');
      setSubTitle(isReview ? 'Diff review sub-agent' : 'Delegated coder sub-agent');
      setSubPrompt(brief);
      setComposerText('');
      setModal('subagent');
      return;
    }

    if (activeSession.status === 'awaiting_approval' || activeSessionApprovals.length) {
      notify('info', 'Review the pending action first. Your draft is saved.');
      return;
    }
    const fullText = fromComposer ? composePrompt(text, attachments, imageAttachments) : text;
    const error = promptError(fullText, isRunning);
    if (error) return notify('bad', error);
    if (fromComposer) clearComposer();
    const accepted = await dispatchPrompt(fullText, fromComposer ? raw : undefined, !!(attachments.length || imageAttachments.length));
    if (!accepted && fromComposer) {
      // A later draft may already be in progress while the request was pending.
      setComposerText(next => [raw, next].filter(Boolean).join('\n'));
      setAttachments(next => [...attachments, ...next]);
      setImageAttachments(next => [...imageAttachments, ...next]);
    }
  }

  async function dispatchPrompt(fullText: string, draft?: string, reattach = false): Promise<boolean> {
    if (!activeSession) return false;
    const id = activeSession.id;
    if (isRunning) {
      return Boolean(await runAction(() => cmdSteerSession.run({ id }, { directive: fullText })));
    }
    queuePaused.current.delete(id);
    setSetupAccount(null);
    const pendingKey = scope + 'pending.' + id;
    if (draft !== undefined) saveLocal(pendingKey, JSON.stringify({ draft, reattach }));
    setOptimisticTurn({
      sessionId: id,
      prompt: fullText,
      modelLabel: activeSession.model_override ||
        modelOptions.find(m => Number(m.id) === activeSession.provider_account_id)?.label || 'assistant',
      startedAt: Date.now(),
    });
    try {
      const result = await runAction(async () => {
        const response = await cmdSendPrompt.run({ id }, { prompt: fullText }, { quiet: true });
        if (response.status === 'refused' && /needs sign-in|is unavailable/.test(response.message)) setSetupAccount(activeSession.provider_account_id);
        return response;
      }, undefined, id);
      // A lost response cannot authorize sending the next message.
      const confirmed = result?.status === 'applied' && typeof result.output?.awaiting_approval === 'boolean';
      if (!confirmed || result.output.awaiting_approval || result.output.cancelled) queuePaused.current.add(id);
      if (!confirmed) markUpdate(id, 'Check draft');
      else if (!result.output.awaiting_approval && !result.output.cancelled) markUpdate(id, 'Ready');
      if (result && !confirmed) notify('info', 'No turn result received. Check the conversation before resending.');
      return confirmed;
    } finally {
      if (draft !== undefined) saveLocal(pendingKey, null);
      setOptimisticTurn(null);
    }
  }

  async function handleCancelActiveTurn() {
    if (!activeSession) return;
    queuePaused.current.add(activeSession.id);
    const out = await runAction(() => cmdCancelTurn.run({ id: activeSession.id }, {}));
    if (out?.status === 'applied' && out.output?.cancelled) {
      setOptimisticTurn(null);
    }
  }

  async function handleRunDoctor(silent = false, testCodex = false) {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setDoctorLoading(true);
    try {
      const out = await cmdInspectEnvironmentDoctor.run({ id: targetRepoId }, { test_codex: testCodex });
      if (out.status === 'applied' && out.output?.report_json) {
        try {
          const report = JSON.parse(out.output.report_json) as EnvironmentDoctorViewReport;
          setDoctorReport(report);
          if (testCodex && activeSession?.runtime_kind === 'acp_codex') {
            setSetupAccount(report.items.some(item => item.connection === 'verified') ? null : activeSession.provider_account_id);
          }
          if (!silent && out.output.message) notify('info', out.output.message);
        } catch {
          // ignore malformed JSON
        }
      }
    } finally {
      setDoctorLoading(false);
    }
  }

  async function handleLaunchCliSignIn(target: 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'tool_gh') {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setSigningInTarget(target);
    try {
      const out = await cmdLaunchSignIn.run({ id: targetRepoId }, { target });
      if (out.status === 'applied' && out.output) {
        if (!out.output.launched && out.output.command) {
          void navigator.clipboard?.writeText(out.output.command);
        }
        notify('info', out.output.message);
      }
    } finally {
      setSigningInTarget(null);
    }
  }

  async function handleGitWorktreeOp(
    workspaceId: number,
    op: 'inspect' | 'stage' | 'unstage' | 'stash' | 'stash_pop' | 'amend' | 'rebase',
    opts?: { readonly filePath?: string; readonly message?: string; readonly baseBranch?: string; readonly silent?: boolean },
  ) {
    const out = await cmdRunGitOp.run(
      { id: workspaceId },
      {
        op,
        ...(opts?.filePath ? { file_path: opts.filePath } : {}),
        ...(opts?.message ? { message: opts.message } : {}),
        ...(opts?.baseBranch ? { base_branch: opts.baseBranch } : {}),
      },
    );
    if (out.status === 'applied' && out.output) {
      try {
        const parsedStaged = JSON.parse(out.output.staged_json) as string[];
        if (Array.isArray(parsedStaged)) {
          setStagedFilesByWs((prev) => ({ ...prev, [workspaceId]: parsedStaged }));
        }
      } catch {
        // ignore malformed staged_json
      }
      setStashCountByWs((prev) => ({ ...prev, [workspaceId]: out.output?.stash_count ?? 0 }));
      if (!opts?.silent && out.output.message) {
        notify(out.output.ok ? 'good' : 'bad', out.output.message);
      }
    }
  }

  useEffect(() => {
    if (!autoWatchDiff || !focusedWorkspace?.id || busy) return;
    const wsId = focusedWorkspace.id;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void cmdRefreshDiff.run({ id: wsId }, {});
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [autoWatchDiff, focusedWorkspace?.id, busy]);

  useEffect(() => {
    if (doctorAutoCheckedRef.current) return;
    if (!repoList[0]?.id) return;
    doctorAutoCheckedRef.current = true;
    void handleRunDoctor(true);
  }, [repoList[0]?.id]);

  async function handleSubmitLineComment(sendImmediately: boolean) {
    if (!pendingComment || !commentBody.trim()) return;
    const target = pendingComment;
    const body = commentBody.trim();
    setPendingComment(null);
    setCommentBody('');
    await runAction(async () => {
      const outcome = await cmdAddDiffComment.run(
        { id: target.workspaceId },
        {
          file_path: target.file,
          line_number: target.line,
          body,
          session_id: activeSession?.id,
          dispatch_immediately: sendImmediately,
        },
      );
      return outcome;
    });
  }

  async function handleRunTerminal(commandText: string) {
    if (!focusedWorkspace || !commandText.trim()) return;
    const wsId = focusedWorkspace.id;
    const currentCwd = termCwdByWs[wsId] ?? '';
    setTermCommand('');
    setTerminalRunning(true);
    try {
      await runAction(async () => {
        const outcome = await cmdRunTerminal.run(
          { id: wsId },
          { command: commandText.trim(), session_id: activeSession?.id, cwd_rel: currentCwd || undefined },
        );
        if (outcome.status === 'applied' && outcome.output) {
          setTermCwdByWs((prev) => ({ ...prev, [wsId]: outcome.output!.cwd_rel ?? '' }));
          try {
            const locs = JSON.parse(outcome.output.locations_json || '[]') as ParsedTerminalLocation[];
            setTermLocationsByWs((prev) => ({ ...prev, [wsId]: Array.isArray(locs) ? locs : [] }));
          } catch {
            setTermLocationsByWs((prev) => ({ ...prev, [wsId]: [] }));
          }
        }
        return outcome;
      });
    } finally {
      setTerminalRunning(false);
    }
  }

  async function handleStopTerminal() {
    if (!focusedWorkspace) return;
    const res = await cmdCancelTerminal.run({ id: focusedWorkspace.id }, {});
    if (res.status === 'applied' && res.output) {
      notify(res.output.cancelled ? 'info' : 'bad', res.output.message);
    }
  }

  async function handleBulkArchiveSessions() {
    if (selectedSessionIds.length === 0) return;
    const rows = selectedSessionIds.map((id) => ({ id }));
    const summary = await bulkArchiveSession.run(rows, () => ({}));
    setSelectedSessionIds([]);
    setBulkSessionMode(false);
    notify(
      summary.failed === 0 ? 'good' : 'info',
      `Archived ${summary.succeeded}/${summary.total} selected session(s).`,
    );
  }

  async function handleBulkGitStageOp(op: 'stage' | 'unstage') {
    if (selectedFileKeys.length === 0) return;
    const selectedFiles = multiRepoFilePatches.filter((f) => selectedFileKeys.includes(f.key));
    if (selectedFiles.length === 0) return;
    const rows = selectedFiles.map((f) => ({ id: f.workspaceId, path: f.path }));
    const summary = await bulkGitOp.run(rows, (row) => ({ op, file_path: row.path }));
    setSelectedFileKeys([]);
    setBulkFileMode(false);
    notify(
      summary.failed === 0 ? 'good' : 'info',
      `${op === 'stage' ? 'Staged' : 'Unstaged'} ${summary.succeeded}/${summary.total} file(s).`,
    );
  }

  async function handleLoadCommitHistory() {
    if (!focusedWorkspace) return;
    setCommitHistoryOpen(true);
    setCommitHistoryLoading(true);
    try {
      const res = await cmdInspectCommitHistory.run({ id: focusedWorkspace.id }, { limit: 20 });
      if (res.status === 'applied' && res.output) {
        const parsed = JSON.parse(res.output.commits_json || '[]') as {
          sha: string;
          shortSha: string;
          subject: string;
          author: string;
          relativeDate: string;
        }[];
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
      const res = await cmdInspectCommitDiff.run({ id: focusedWorkspace.id }, { sha });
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
      const res = await cmdRunCommitOp.run(
        { id: focusedWorkspace.id },
        { op, ...(sha ? { sha } : {}), ...(op === 'squash_last' ? { count } : {}) },
      );
      if (res.status === 'applied' && res.output) {
        notify(res.output.ok ? 'good' : 'bad', res.output.message);
        try {
          const parsed = JSON.parse(res.output.commits_json || '[]') as typeof commitHistoryList;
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
      const res = await cmdBlameFile.run({ id: loadedFile.workspaceId }, { path: loadedFile.path });
      if (res.status === 'applied' && res.output) {
        if (res.output.ok) {
          const parsed = JSON.parse(res.output.lines_json || '[]') as typeof blameLines;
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
      const outcome = await cmdGitHunkOp.run({ id: workspaceId }, { op, patch_text: patchText });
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

  function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
    if (typeof window === 'undefined') return;
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportSession(format: 'md' | 'html') {
    if (!activeSession) return;
    const id = activeSession.id;
    void runAction(async () => {
      let offset = 0;
      let digest: string | undefined;
      const parts: string[] = [];
      for (;;) {
        const result = await cmdExportSessionReplay.run({ id }, { format, offset }, { quiet: true });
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

  // Wave 14 + Daily-Driver Hunk Review: Keyboard-first Diff Review navigation
  // (j/k cycle files, [/] step hunks, a accept/stage, x revert hunk, c inline comment, v Viewed, s Stage, r Pre-PR Review).
  useEffect(() => {
    const onDiffKey = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (mainTab !== 'workspace' || !showDiffPane || reviewPane !== 'diff') return;
      if (paletteOpen || modal || doctorOpen || quickOpenOpen || shortcutsOpen || inboxOpen) return;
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
      } else if (key === 'r' && !busy && !runningAiReview && focusedWorkspace) {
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
    paletteOpen,
    modal,
    doctorOpen,
    quickOpenOpen,
    shortcutsOpen,
    inboxOpen,
    multiRepoFilePatches,
    flatDiffHunks,
    activeHunkCursor,
    selectedDiffFile,
    stagedFilesByWs,
    busy,
    runningAiReview,
    focusedWorkspace?.id,
  ]);

  async function handleEditAndForkMessage(
    messageId: number,
    editedPrompt: string,
    createWorktree: boolean,
  ) {
    if (!activeSession || !editedPrompt.trim()) return;
    await runAction(async () => {
      const outcome = await cmdForkSession.run(
        { id: activeSession.id },
        {
          title: `${activeSession.title} (fork)`.slice(0, 120),
          create_worktree: createWorktree,
          before_message_id: messageId,
          runtime_kind: (activeSession.runtime_kind || 'native') as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'acp_custom',
          permission_mode: (activeSession.permission_mode || 'ask') as 'plan' | 'ask' | 'auto',
        },
      );
      if (outcome.status === 'applied' && outcome.output?.session_id) {
        const forkedSessionId = outcome.output.session_id;
        setSessionParam(forkedSessionId);
        notify('good', `Forked session #${forkedSessionId} — running edited prompt…`);
        await cmdSendPrompt.run(
          { id: forkedSessionId },
          {
            prompt: editedPrompt.trim(),
          },
        );
      }
      return outcome;
    });
  }

  async function handleInspectConflicts() {
    if (!focusedWorkspace) return;
    const out = await cmdInspectConflicts.run({ id: focusedWorkspace.id }, {});
    if (out.status === 'applied') {
      try {
        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
      } catch {
        // ignore parse error
      }
      notify(
        out.output.hunk_count > 0 ? 'info' : 'good',
        out.output.hunk_count > 0
          ? `Found ${out.output.hunk_count} conflict hunk(s) across ${out.output.file_count} file(s).`
          : 'No merge conflict markers found in this worktree.',
      );
    }
  }

  // Wave 1: Correlate assistant turns with captured worktree checkpoints for clickable per-turn diff chips.
  const turnDiffByMessageId = useMemo(
    () =>
      buildTurnDiffLookup(
        checkpointsList.map((cp) => ({
          id: cp.id,
          createdAt: cp.createdAt,
          filesChanged: cp.filesChanged,
          label: cp.label,
        })),
        messageList.map((m) => ({
          id: m.id,
          role: m.role,
          createdAt: String(m.created_at ?? ''),
        })),
      ),
    [checkpointsList, messageList],
  );

  // Silently hydrate checkpoints on session switch so per-turn diff chips render without opening the modal.
  useEffect(() => {
    if (!activeSession) return;
    let cancelled = false;
    void cmdListCheckpoints.run({ id: activeSession.id }, {}).then((res) => {
      if (cancelled || res.status !== 'applied' || !res.output) return;
      try {
        const parsed = JSON.parse(res.output.checkpoints_json) as WorktreeCheckpointView[];
        if (Array.isArray(parsed)) setCheckpointsList(parsed);
      } catch {
        // ignore parse errors
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSession?.id, activeSession?.turns_count]);

  const activeQueuedPrompts = activeSession ? queuedPromptsBySession[activeSession.id] ?? [] : [];
  const activeAutoVerifyEnabled = activeSession ? Boolean(autoVerifyBySession[activeSession.id]) : false;

  const handleQueueFollowup = (text: string) => {
    if (draftConflict) return notify('info', 'Compare drafts before sending.');
    if (!activeSession || !text.trim()) return;
    if (activeQueuedPrompts.length >= 8) return notify('bad', 'Queue full. Remove a follow-up to add another.');
    const prompt = composePrompt(text, attachments, imageAttachments);
    const error = promptError(prompt);
    if (error) return notify('bad', error);
    const item: QueuedFollowupItem = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: prompt,
      draft: text,
      reattach: !!(attachments.length || imageAttachments.length),
    };
    setQueuedPromptsBySession((prev) => ({
      ...prev,
      [activeSession.id]: [...(prev[activeSession.id] ?? []), item],
    }));
    clearComposer();
  };

  const handleRemoveQueuedFollowup = (id: string) => {
    if (!activeSession) return;
    setQueuedPromptsBySession((prev) => ({
      ...prev,
      [activeSession.id]: (prev[activeSession.id] ?? []).filter((q) => q.id !== id),
    }));
  };

  const handleMoveQueuedFollowupUp = (id: string) => {
    if (!activeSession) return;
    setQueuedPromptsBySession((prev) => {
      const list = [...(prev[activeSession.id] ?? [])];
      const idx = list.findIndex((q) => q.id === id);
      if (idx <= 0) return prev;
      const tmp = list[idx - 1]!;
      list[idx - 1] = list[idx]!;
      list[idx] = tmp;
      return { ...prev, [activeSession.id]: list };
    });
  };

  const runQueuedFollowup = async (id: string) => {
    const target = activeQueuedPrompts.find(q => q.id === id);
    if (!activeSession || !target || taskLoading || activeSession.archived) return;
    if (target.review) {
      setComposerText(text => [text, target.text].filter(Boolean).join('\n'));
      handleRemoveQueuedFollowup(id);
      if (target.reattach) notify('info', 'Select your attachments again before sending.');
      return;
    }
    const error = promptError(target.text, isRunning);
    if (error) return notify('bad', error);
    handleRemoveQueuedFollowup(id);
    if (!await dispatchPrompt(target.text, target.draft, target.reattach)) {
      setQueuedPromptsBySession(prev => ({
        ...prev, [sid]: [target, ...(prev[sid] ?? [])],
      }));
    }
  };

  // A submitted turn may finish in one response without ever publishing 'running'.
  useEffect(() => {
    if (!activeSession) return;
    const sid = activeSession.id;
    if (isRunning) {
      prevRunningStateRef.current[sid] = true;
      return;
    }
    if (busy || !prevRunningStateRef.current[sid]) return;
    prevRunningStateRef.current[sid] = false;

    if (queuePaused.current.has(sid) && activeSession.status !== 'awaiting_approval') return;
    // Wave 44.4: Soft audio chime + optional desktop alert on turn settle / approval pause.
    const needsApproval = activeSession.status === 'awaiting_approval';
    if (notifyChimePref.audioEnabled) {
      playTurnCompleteChime(needsApproval ? 'approval' : 'done');
    }
    if (notifyChimePref.desktopEnabled) {
      fireDesktopTurnAlert(
        needsApproval ? `Needs Approval — ${activeSession.title}` : `Turn Complete — ${activeSession.title}`,
        needsApproval
          ? 'An agent action is waiting for your approval in Taksal.'
          : 'Your coding turn finished and is ready to review.',
      );
    }

    if (activeSession.status !== 'idle' || activeSession.last_error || queuePaused.current.has(sid)) return;
    const nextItem = queuedPromptsBySession[sid]?.[0];
    if (nextItem?.review) return;
    if (nextItem) {
      autoVerifyAttemptsRef.current[sid] = 0;
      void runQueuedFollowup(nextItem.id);
      return;
    }

    // 2. Bounded Auto-Verify & Self-Heal (max 2 passes per turn) if enabled for this session.
    if (autoVerifyBySession[sid] && focusedWorkspace && totalDiffStats.files > 0 && !autoVerifyRunning) {
      const attempts = autoVerifyAttemptsRef.current[sid] ?? 0;
      if (attempts >= 2) return;
      setAutoVerifyRunning(true);
      void (async () => {
        try {
          const out = await cmdInspectDiagnostics.run({ id: focusedWorkspace.id }, {});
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
              [focusedWorkspace.id]: {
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
            if (out.output.ok) {
              autoVerifyAttemptsRef.current[sid] = 0;
              notify('good', `Auto-Verify passed: ${out.output.summary}`);
            } else {
              const nextAttempt = attempts + 1;
              autoVerifyAttemptsRef.current[sid] = nextAttempt;
              const excerpt =
                items.length > 0
                  ? items
                      .slice(0, 12)
                      .map((it) => `${it.file}:${it.line} [${it.severity}] ${it.message}`)
                      .join('\n')
                  : out.output.summary;
              notify(
                'info',
                `Auto-Verify caught ${out.output.error_count} error(s) — launching self-heal pass ${nextAttempt}/2…`,
              );
              await cmdSendPrompt.run(
                { id: sid },
                {
                  prompt: buildAutoVerifyFixPrompt({
                    summary: out.output.summary,
                    diagnosticsExcerpt: excerpt,
                    attempt: nextAttempt,
                    maxAttempts: 2,
                  }),
                },
              );
            }
          }
        } finally {
          setAutoVerifyRunning(false);
        }
      })();
    }
  }, [
    activeSession?.id,
    activeSession?.status,
    busy,
    isRunning,
    queuedPromptsBySession,
    autoVerifyBySession,
    focusedWorkspace?.id,
    totalDiffStats.files,
    autoVerifyRunning,
  ]);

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
      const payload: {
        editor: 'vscode' | 'cursor' | 'zed' | 'terminal';
        file_path?: string;
        line?: number;
      } = { editor };
      if (filePath) payload.file_path = filePath;
      if (typeof line === 'number' && line > 0) payload.line = line;
      const out = await cmdOpenInExternalEditor.run({ id: focusedWorkspace.id }, payload);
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
      const proofRes = await cmdDraftPrProofBody.run({ id: focusedWorkspace.id }, {});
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
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setHygieneLoading(true);
    try {
      const res = await cmdInspectAndSweepWorktrees.run({ id: targetRepoId }, { sweep: false });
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
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setHygieneSweeping(true);
    try {
      const res = await cmdInspectAndSweepWorktrees.run({ id: targetRepoId }, { sweep: true });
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

  async function handleInspectCheckpointDiff(checkpointId: string) {
    if (!activeSession || !checkpointId) return;
    setSelectedCheckpointId(checkpointId);
    setLoadingCheckpointDiff(true);
    try {
      const res = await cmdInspectCheckpointDiff.run({ id: activeSession.id }, { checkpoint_id: checkpointId });
      if (res.status === 'applied' && res.output) {
        let files: string[] = [];
        try {
          const parsed = JSON.parse(res.output.files_json) as unknown;
          if (Array.isArray(parsed)) files = parsed.map(String);
        } catch {
          files = [];
        }
        setCheckpointDiff({
          ok: Boolean(res.output.ok),
          checkpointId: res.output.checkpoint_id,
          undoCheckpointId: res.output.undo_checkpoint_id,
          label: res.output.label,
          files,
          insertions: res.output.insertions,
          deletions: res.output.deletions,
          patch: res.output.patch,
          summary: res.output.summary,
        });
      }
    } finally {
      setLoadingCheckpointDiff(false);
    }
  }

  async function handleOpenCheckpoints(initialCheckpointId?: string) {
    if (!activeSession) return;
    setCheckpointsOpen(true);
    setCheckpointsLoading(true);
    try {
      const res = await cmdListCheckpoints.run({ id: activeSession.id }, {});
      let loadedList: WorktreeCheckpointView[] = [];
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.checkpoints_json) as WorktreeCheckpointView[];
          loadedList = Array.isArray(parsed) ? parsed : [];
          setCheckpointsList(loadedList);
        } catch {
          setCheckpointsList([]);
        }
        try {
          const rawStep = res.output.interrupted_step_json;
          const stepParsed = rawStep ? JSON.parse(rawStep) : null;
          setInterruptedStepBySession((prev) => ({
            ...prev,
            [activeSession.id]: stepParsed && typeof stepParsed.stepNumber === 'number' ? stepParsed : null,
          }));
        } catch {
          // ignore
        }
      }
      const focusId = initialCheckpointId || selectedCheckpointId || loadedList[0]?.id || null;
      if (focusId) {
        void handleInspectCheckpointDiff(focusId);
      } else {
        setSelectedCheckpointId(null);
        setCheckpointDiff(null);
      }
    } finally {
      setCheckpointsLoading(false);
    }
  }

  async function handleSavePromptTemplate(input: { readonly name: string; readonly description: string; readonly body: string }) {
    const targetRepoId = focusedWorkspace?.repository_id ?? focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    const res = await cmdSavePromptTemplate.run({ id: targetRepoId }, {
      name: input.name,
      description: input.description,
      body: input.body,
    });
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

  useEffect(() => {
    const targetRepoId = focusedWorkspace?.repository_id ?? focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    let cancelled = false;
    void cmdListPromptTemplates.run({ id: targetRepoId }, {}).then((res) => {
      if (cancelled || res.status !== 'applied' || !res.output) return;
      try {
        const parsed = JSON.parse(res.output.templates_json) as PromptTemplateUiItem[];
        if (Array.isArray(parsed)) setPromptTemplates(parsed);
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [focusedWorkspace?.repository_id, focusedRepo?.id, repoList.length]);

  const activeBranchSnapshot = focusedWorkspace ? branchSnapshotByWs[focusedWorkspace.id] ?? null : null;

  const matchingOpenPrForBranch = useMemo(() => {
    if (!focusedWorkspace) return null;
    const byBranch = githubPrList.find(
      (p) => p.state !== 'merged' && p.head_branch === focusedWorkspace.branch,
    );
    if (byBranch) return byBranch;
    if (focusedWorkspace.pr_url) {
      const byUrl = githubPrList.find((p) => p.pr_url === focusedWorkspace.pr_url);
      if (byUrl) return byUrl;
    }
    return githubPrList.find((p) => p.state === 'open') ?? null;
  }, [githubPrList, focusedWorkspace]);

  const spendBudget = useMemo(
    () =>
      evaluateSpendBudgetClient({
        policy: spendCapPolicy,
        activeRepoId: focusedRepo?.id ?? null,
        sessions: sessionList.map((s) => ({
          repositoryId: workspaceById.get(s.workspace_id)?.repository_id ?? null,
          estimatedCostUsd: s.estimated_cost_usd ?? 0,
          updatedAt: s.updated_at ?? null,
          createdAt: s.created_at ?? null,
        })),
      }),
    [spendCapPolicy, focusedRepo?.id, sessionList, workspaceById],
  );

  const livePresence = useLiveSessionPresence({
    sessionId: activeSession?.id ?? null,
    isEditing: Boolean(composerText.trim() || pendingComment),
  });

  async function handleRunBranchStashOp(
    op:
      | 'list'
      | 'checkout'
      | 'create_branch'
      | 'stash_push'
      | 'stash_pop'
      | 'stash_drop'
      | 'stash_show'
      | 'rebase_base',
    opts?: { readonly branchName?: string; readonly stashRef?: string; readonly message?: string; readonly silent?: boolean },
  ) {
    if (!focusedWorkspace) return;
    const wsId = focusedWorkspace.id;
    if (op === 'list') setBranchDrawerLoading(true);
    else setBranchBusyOp(op);
    try {
      const res = await cmdWorktreeBranchStash.run(
        { id: wsId },
        {
          op,
          ...(opts?.branchName ? { branch_name: opts.branchName } : {}),
          ...(opts?.stashRef ? { stash_ref: opts.stashRef } : {}),
          ...(opts?.message ? { message: opts.message } : {}),
        },
      );
      if (res.status === 'applied' && res.output) {
        try {
          const snap = JSON.parse(res.output.snapshot_json) as WorktreeBranchStashSnapshot;
          setBranchSnapshotByWs((prev) => ({ ...prev, [wsId]: snap }));
        } catch {
          // ignore snapshot parse error
        }
        if (op === 'stash_show') {
          setPreviewStashRef(opts?.stashRef ?? 'stash@{0}');
          setPreviewStashDiff(res.output.diff_preview || '(empty stash diff)');
        }
        if (!opts?.silent && op !== 'list' && op !== 'stash_show') {
          notify(res.output.ok ? 'good' : 'bad', res.output.message);
        }
        if (op === 'rebase_base' && !res.output.ok) {
          let conflicts: string[] = [];
          try {
            const parsed = JSON.parse(res.output.conflicts_json) as unknown;
            if (Array.isArray(parsed)) conflicts = parsed.map(String);
          } catch {
            conflicts = [];
          }
          if (conflicts.length > 0 && activeSession) {
            const conflictPrompt = `Rebase of \`${focusedWorkspace.branch}\` onto \`${focusedWorkspace.base_branch}\` hit conflicts in: ${conflicts.map((f) => `\`${f}\``).join(', ')}. Please rebase onto \`${focusedWorkspace.base_branch}\`, resolve those conflict hunks cleanly preserving both intents, and verify tests pass.`;
            setComposerText(conflictPrompt);
            notify('info', `Pre-filled rebase conflict resolution prompt for ${conflicts.length} file(s) in composer.`);
          }
        }
        if (op !== 'list' && op !== 'stash_show' && res.output.ok) {
          void cmdRefreshDiff.run({ id: wsId }, {});
        }
      }
    } finally {
      setBranchDrawerLoading(false);
      setBranchBusyOp(null);
    }
  }

  async function handleOpenBranchDrawer() {
    if (!focusedWorkspace) {
      notify('info', 'Select a worktree session first to inspect branches & stashes.');
      return;
    }
    setBranchDrawerOpen(true);
    setPreviewStashRef(null);
    setPreviewStashDiff('');
    await handleRunBranchStashOp('list', { silent: true });
  }

  async function handleHandoffSession() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await cmdHandoffSession.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output) {
        setSessionParam(out.output.new_session_id);
        notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleSyncPrProof(prId: number) {
    await runAction(async () => {
      const out = await cmdSyncPrProofBody.run({ id: prId }, {});
      if (out.status === 'applied' && out.output) {
        notify(out.output.ok ? 'good' : 'info', out.output.message);
      }
      return out;
    });
  }

  async function handleMultiRepoGitSync(
    op: 'commit_all' | 'branch_all',
    opts: { readonly commitMessage?: string; readonly branchName?: string },
  ) {
    if (!activeSession) return;
    setBranchBusyOp(op === 'commit_all' ? 'multi_commit_all' : 'multi_branch_all');
    try {
      await runAction(async () => {
        const out = await cmdMultiRepoGitSync.run(
          { id: activeSession.id },
          {
            op,
            commit_message: opts.commitMessage,
            branch_name: opts.branchName,
          },
        );
        if (out.status === 'applied' && out.output) {
          notify(out.output.ok ? 'good' : 'bad', out.output.message);
          if (focusedWorkspace) {
            void handleRunBranchStashOp('list', { silent: true });
            void cmdRefreshDiff.run({ id: focusedWorkspace.id }, {});
          }
        }
        return out;
      });
    } finally {
      setBranchBusyOp(null);
    }
  }

  const relatedImportFiles = useMemo(() => {
    if (!loadedFile?.content || !loadedFile?.path) return [];
    const available = loadedFile.files ?? [];
    if (available.length === 0) return [];
    return extractRelatedImportPaths(loadedFile.content, loadedFile.path, available, 5);
  }, [loadedFile]);

  const handlePinRelatedImport = (filePath: string) => {
    if (!activeSession) return;
    void handleUpsertContext({ kind: 'file', ref: filePath, title: filePath, enabled: true });
    notify('good', `Pinned ${filePath} into session context.`);
  };

  const {
    repoHooks,
    externalSetup,
    repoPermissions,
    worklistOpen,
    setWorklistOpen,
    worklistTasks,
    setWorklistTasks,
    worklistDigest,
    setWorklistDigest,
    handleSaveRepoPermissions,
    handleSaveRemoteRunner,
    handleRemoveRemoteRunner,
    handleProbeRemoteRunner,
    handlePlanPrAutoFix,
    handleInstallHookPreset,
    handleRemoveHook,
    handleTestHooks,
    handleImportExternalRules,
    handleImportCliSession,
    handleRunAgentMesh,
    handleLivingSpecSteering,
    handleOpenWorklist,
    handleAddWorklistTask,
    handleRemoveWorklistTask,
    handleUpdateWorklistStatus,
  } = useWorkbenchGovernanceActions({
    focusedRepoId: focusedRepo?.id,
    fallbackRepoId: repoList[0]?.id,
    activeSessionId: activeSession?.id,
    mainTab,
    observeViewMode,
    settingsOpen,
    notify,
    runAction,
    setComposerText,
    setMainTab,
    setShowChatPane,
    setRemoteRunnersState,
    setMeshState,
    setLivingSpecState,
    setSteeringNotesState,
    cmdManageRepoPermissions,
    cmdManageRepoHooks,
    cmdImportExternalSetup,
    cmdManageAutoFixAndRunners,
    cmdManageAgentMesh,
    cmdManageLivingSpec,
    cmdManageWorklistTasks,
  });

  async function handleSwitchDiffScope(scope: 'working' | 'staged' | 'branch_base') {
    setDiffScope(scope);
    if (!focusedWorkspace) return;
    if (scope === 'working') {
      setScopedDiffOverride(null);
      return;
    }
    const out = await cmdInspectScopedDiff.run({ id: focusedWorkspace.id }, { scope });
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
        const out = await cmdRunWorktreeTests.run(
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
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdGenerateDigest.run({ id: repoId }, { window_days: windowDays });
      if (out.status === 'applied' && out.output) {
        triggerTextDownload(`taksal-digest-${windowDays}d.md`, out.output.markdown, 'text/markdown;charset=utf-8');
        notify('good', out.output.message);
      }
      return out;
    });
  }

  useEffect(() => {
    if (!focusedWorkspace?.id) return;
    let cancelled = false;
    void cmdWorktreeBranchStash.run({ id: focusedWorkspace.id }, { op: 'list' }).then((res) => {
      if (cancelled || res.status !== 'applied' || !res.output) return;
      try {
        const snap = JSON.parse(res.output.snapshot_json) as WorktreeBranchStashSnapshot;
        setBranchSnapshotByWs((prev) => ({ ...prev, [focusedWorkspace.id]: snap }));
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [focusedWorkspace?.id, focusedWorkspace?.branch]);

  async function handleSubmitLocalPrReviewDraft() {
    if (prDraftComments.length === 0 || submittingPrDraft) return;
    const targetPr = matchingOpenPrForBranch;
    if (!targetPr) {
      notify('bad', 'No open GitHub PR matched this branch yet — sync GitHub Cockpit or open a PR first.');
      return;
    }
    setSubmittingPrDraft(true);
    try {
      const payloadComments = prDraftComments.map((c) => ({
        path: c.file,
        line: c.line,
        body: c.body,
      }));
      const res = await cmdSubmitBatchedPrReview.run(
        { id: targetPr.id },
        {
          event: prDraftEvent,
          ...(prDraftSummary.trim() ? { body: prDraftSummary.trim() } : {}),
          comments_json: JSON.stringify(payloadComments),
        },
      );
      if (res.status === 'applied' && res.output) {
        notify('good', res.output.message || `Submitted ${prDraftEvent} review on PR #${targetPr.pr_number}.`);
        setPrDraftComments([]);
        setPrDraftSummary('');
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not submit PR review.');
      }
    } finally {
      setSubmittingPrDraft(false);
    }
  }

  async function handleRewindCheckpoint(checkpointId: string) {
    if (!activeSession || rewindingCheckpointId) return;
    setRewindingCheckpointId(checkpointId);
    try {
      const res = await cmdRewindCheckpoint.run({ id: activeSession.id }, { checkpoint_id: checkpointId });
      if (res.status === 'applied' && res.output) {
        notify('good', res.output.message);
        await handleOpenCheckpoints();
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not rewind checkpoint.');
      }
    } finally {
      setRewindingCheckpointId(null);
    }
  }

  async function handleRunAiDiffReview(mode: 'fast' | 'deep' = 'fast') {
    if (!focusedWorkspace || runningAiReview) return;
    const wsId = focusedWorkspace.id;
    setRunningAiReview(true);
    try {
      const res = await cmdRunAiDiffReview.run(
        { id: wsId },
        { session_id: activeSession?.id, pin_comments: true, mode },
      );
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.report_json) as (typeof aiReviewByWs)[number];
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

  // Auto-refresh Pierre diff mid-turn when a mutating tool completes on the live SSE stream (debounced 2.5s).
  useEffect(() => {
    if (!focusedWorkspace) return;
    const completedMutating = stream.toolCalls.filter(
      (t) =>
        t.status === 'completed' &&
        (t.name === 'write_file' ||
          t.name === 'edit_file' ||
          t.name === 'apply_patch' ||
          t.name === 'run_shell' ||
          t.name === 'external_mcp_call'),
    ).length;
    if (completedMutating === 0) {
      lastMidTurnDiffRefreshRef.current.count = 0;
      return;
    }
    const nowMs = Date.now();
    if (
      completedMutating > lastMidTurnDiffRefreshRef.current.count &&
      nowMs - lastMidTurnDiffRefreshRef.current.ts > 2500
    ) {
      lastMidTurnDiffRefreshRef.current = { count: completedMutating, ts: nowMs };
      void cmdRefreshDiff.run({ id: focusedWorkspace.id }, {});
    }
  }, [stream.toolCalls, focusedWorkspace?.id]);

  async function handleInspectPreview(
    url: string,
    opts?: { path?: string; captureScreenshot?: boolean; viewportWidth?: number },
  ) {
    if (!activeSession || !url.trim()) return;
    setPreviewLoading(true);
    try {
      const res = await cmdInspectPreview.run(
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
        notify('bad', res.message);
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
      cmdStartService.run(
        { id: activeSession.id },
        {
          workspace_id: focusedWorkspace?.id,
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
    await runAction(() => cmdStopService.run({ id: processId }, {}));
  }

  async function handleSyncServices() {
    if (!activeSession) return;
    await runAction(() => cmdSyncServices.run({ id: activeSession.id }, {}));
  }

  async function handleCaptureViewports() {
    if (!activeSession) return;
    const match = preferredPreview(sessionProcessList, selectedProcessId);
    const resolvedUrl = match?.preview_url || (match?.port ? `http://127.0.0.1:${match.port}` : '');
    await runAction(() =>
      cmdCaptureViewports.run(
        { id: activeSession.id },
        {
          ...(resolvedUrl ? { url: resolvedUrl } : {}),
          path: previewPath || '/',
          viewports: 'desktop,tablet,mobile',
          color_scheme: look.mode === 'light' ? 'light' : 'dark',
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
      cmdRunVerification.run(
        { id: activeSession.id },
        {
          spec_path: 'SPEC.md',
          seed_plan: seedPlan,
          color_scheme: look.mode === 'light' ? 'light' : 'dark',
        },
      ),
    );
  }

  async function handleSyncSkills() {
    if (!activeSession) return;
    const res = await cmdSyncSkills.run({ id: activeSession.id }, {});
    if (res.status === 'applied' && res.output) {
      try {
        const parsedSkills = JSON.parse(res.output.skills_json) as DiscoveredSkillEntry[];
        const parsedPlugins = JSON.parse(res.output.plugins_json) as DiscoveredPluginEntry[];
        if (Array.isArray(parsedSkills) && parsedSkills.length > 0) setDiscoveredSkills(parsedSkills);
        if (Array.isArray(parsedPlugins) && parsedPlugins.length > 0) setDiscoveredPlugins(parsedPlugins);
        if (res.output.packs_json) {
          setDiscoveredContextPacks(JSON.parse(res.output.packs_json) as typeof discoveredContextPacks);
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
      const res = await cmdProbeExternalMcp.run({ id: activeSession.id }, {});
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
      const res = await cmdRunEvalBenchmark.run(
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
      const res = await cmdSyncSkills.run({ id: activeSession.id }, {});
      if (res.status === 'applied' && res.output) {
        try {
          const parsedSkills = JSON.parse(res.output.skills_json) as DiscoveredSkillEntry[];
          const parsedPlugins = JSON.parse(res.output.plugins_json) as DiscoveredPluginEntry[];
          if (Array.isArray(parsedSkills) && parsedSkills.length > 0) setDiscoveredSkills(parsedSkills);
          if (Array.isArray(parsedPlugins) && parsedPlugins.length > 0) setDiscoveredPlugins(parsedPlugins);
          if (res.output.packs_json) {
            setDiscoveredContextPacks(JSON.parse(res.output.packs_json) as typeof discoveredContextPacks);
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
    await runAction(() => cmdUpsertContext.run({ id: activeSession.id }, input));
  }

  async function handleCompactHistory() {
    if (!activeSession) return;
    await runAction(() => cmdCompactContext.run({ id: activeSession.id }, {}));
  }

  async function handleCompactAndContinue() {
    if (!activeSession) return;
    const out = await runAction(() => cmdCompactAndContinue.run({ id: activeSession.id }, { drop_stale_pins: true }));
    if (out?.status === 'applied' && out.output?.new_session_id) {
      focusSession(out.output.new_session_id, { openChat: true, compose: true });
      setModal(null);
    }
  }

  const toggleViewedFile = (fileKey: string) => {
    setViewedFiles((prev) => {
      const nextViewed = !prev[fileKey];
      setCollapsedDiffFiles((cPrev) => ({ ...cPrev, [fileKey]: nextViewed }));
      return { ...prev, [fileKey]: nextViewed };
    });
  };

  const toggleCollapsedDiffFile = (fileKey: string) => {
    setCollapsedDiffFiles((prev) => ({ ...prev, [fileKey]: !prev[fileKey] }));
  };

  const startInlineRename = (s: (typeof sessionList)[number]) => {
    setInlineRenameId(s.id);
    setInlineRenameText(s.title);
  };

  const commitInlineRename = async (s: (typeof sessionList)[number]) => {
    const nextTitle = inlineRenameText.trim();
    setInlineRenameId(null);
    if (nextTitle.length < 2 || nextTitle === s.title) return;
    await runAction(() =>
      cmdRenameSession.run({ id: s.id }, { title: nextTitle, agent_role: s.agent_role }),
    );
  };

  // Command palette (⌘K) with frecency ranking (Wave 46.1 / extracted Wave 52).
  const { paletteItems, handlePaletteSelect } = useWorkbenchCommandPalette({
    resolvedTheme,
    sidebarMode,
    filesRailOpen,
    showDiffPane,
    showChatPane,
    chatPosition,
    bottomCollapsed,
    diffStyle,
    isMultiRepoSession,
    activeAttachedCount: activeAttached.length,
    raceCandidateCount: raceCandidates.length,
    routineCount: routineList.length,
    githubPrCount: githubPrList.length,
    connectorCount: connectorList.length,
    activeSession,
    focusedWorkspace,
    focusedRepoName: focusedRepo?.name ?? null,
    activeDiffFile: selectedDiffFile ? selectedDiffFile.split(':').slice(1).join(':') : loadedFile?.path ?? null,
    doctorSummary: doctorReport ? { readyCount: doctorReport.readyCount, totalCount: doctorReport.totalCount } : null,
    promptTemplates,
    jumpSessions: sessionList
      .filter((s) => !s.archived)
      .map(s => ({ id: s.id, title: sessionLabel(s), status: s.status,
        project: attachedBySession.get(s.id)?.[0]?.shortLabel })),
    jumpWorkspaces: workspaceList
      .filter((w) => w.status !== 'archived')
      .slice(0, 10)
      .map((w) => ({ id: w.id, name: w.name, branch: w.branch })),
    jumpPrs: githubPrList.slice(0, 10).map((p) => ({
      number: p.pr_number,
      title: p.title,
      repoSlug: p.repo_slug,
    })),
    paletteFrecency,
    setPaletteFrecency,
    setPaletteOpen,
    onInsertPromptTemplate: (expanded, slug) => {
      setShowChatPane(true);
      setComposerText(expanded);
      notify('info', `Inserted /${slug} prompt template.`);
    },
    onJumpSession: id => resumeSession(id),
    onJumpWorkspace: (workspaceId) => {
      setScopedWorkspaceId(workspaceId);
      setMainTab('workspace');
      setShowDiffPane(true);
    },
    onJumpPr: () => {
      setMainTab('github');
    },
    actions: {
      openWorklist: () => void handleOpenWorklist(),
      runTests: () => {
        setBottomCollapsed(false);
        setBottomTab('tests');
        void handleRunTestSuite();
      },
      downloadDigest: () => void handleDownloadDigest(7),
      handoffSession: () => void handleHandoffSession(),
      openBranchDrawer: () => void handleOpenBranchDrawer(),
      openSettings: () => setSettingsOpen(true),
      toggleTheme: () => handleToggleTheme(),
      openDoctor: () => {
        setDoctorOpen(true);
        void handleRunDoctor();
      },
      openAsApp: () => void handleOpenAsApp(),
      openContext: () => void handleOpenContextSkills('context'),
      rewindCheckpoint: () => void handleOpenCheckpoints(),
      aiDiffReview: () => void handleRunAiDiffReview(),
      probeExternalMcp: () => {
        void handleOpenContextSkills('plugins');
        void handleProbeExternalMcp();
      },
      runEvalBenchmark: () => {
        void handleOpenContextSkills('context');
        void handleRunEvalBenchmark(1);
      },
      captureViewports: () => {
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('preview');
        void handleCaptureViewports();
      },
      verifySpec: () => void handleRunVerification(),
      openRoutines: () => setMainTab('routines'),
      openGithub: () => setMainTab('github'),
      openConnectors: () => setMainTab('connectors'),
      applyLayoutPreset,
      cycleSidebarMode,
      toggleFileTreeBrowser,
      toggleDiffPane,
      toggleChatPane,
      swapPanes: () => setChatPosition((p) => (p === 'center' ? 'right' : 'center')),
      togglePlanMode,
      toggleFullAccess,
      openNewSession,
      openFolder: canOpenFolder ? () => openNewSession('folder') : undefined,
      openShortcuts: () => setShortcutsOpen(true),
      openRenameSession: () => {
        if (activeSession) openRenameModal(activeSession);
      },
      openAttachRepo: () => openAttachRepoModal(),
      watchFleet: () => setMainTab('observe'),
      openRace: () => setMainTab('race'),
      forkSession: () => openForkModal(activeSession),
      openSpawnSubagent: () => setModal('subagent'),
      openPr: () => openPrModal(isMultiRepoSession),
      syncPr: () => {
        if (focusedWorkspace) void handleSyncGithubPr(focusedWorkspace.id);
      },
      openCommit: () => setModal('commit'),
      openMerge: () => openMergeModal(focusedWorkspace),
      toggleDiffStyle: () => setDiffStyle((m) => (m === 'unified' ? 'split' : 'unified')),
      openNewWorktree: () => setModal('worktree'),
      openLaunchRace: () => setModal('race'),
      openQuickOpen: () => {
        setQuickOpenOpen(true);
        setQuickOpenQuery('');
        void handleOpenQuickOpen('');
      },
      openSearchCode: () => setMainTab('search'),
      toggleBottomDrawer: () => setBottomCollapsed((v) => !v),
      openOverview: () => navigate.openView('overview'),
    },
  });

  const focusedPrState = focusedWorkspace ? prByWorkspace[focusedWorkspace.id] : undefined;
  const focusedPrUrl = focusedPrState?.prUrl || focusedWorkspace?.pr_url || '';
  const focusedPrNumber = focusedPrState?.prNumber || extractPrNumber(focusedPrUrl);

  const composerMentionCandidates = useMemo<ComposerMentionCandidate[]>(() => {
    const out: ComposerMentionCandidate[] = [
      {
        id: 'm-codebase',
        kind: 'codebase',
        token: '@codebase',
        label: 'Semantic Codebase',
        detail: 'BM25 + import-graph auto-pack top relevant files for this prompt',
      },
      {
        id: 'm-spec',
        kind: 'spec',
        token: '@spec',
        label: 'Living Shared Spec',
        detail: '.taksal/spec.md goal, shared contracts & open acceptance checks',
      },
      {
        id: 'm-diff',
        kind: 'diff',
        token: '@diff',
        label: 'Active Diff',
        detail: `${multiRepoFilePatches.length} modified file(s) across attached worktrees`,
      },
      {
        id: 'm-pr',
        kind: 'pr',
        token: '@pr',
        label: 'Active PR & CI',
        detail: focusedPrState ? `PR #${focusedPrState.prNumber ?? ''} (${focusedPrState.ciOverall})` : 'Current branch PR tracking',
      },
      {
        id: 'm-verify',
        kind: 'verify',
        token: '@verify',
        label: 'Latest Verification',
        detail: latestVerification
          ? `${latestVerification.status} (${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0})`
          : 'SPEC.md checks',
      },
    ];
    for (const p of sessionProcessList.slice(0, 4)) {
      out.push({
        id: `m-proc-${p.id}`,
        kind: 'process',
        token: `@process:${p.name}`,
        label: p.name,
        detail: `${p.status}${p.port ? ` :${p.port}` : ''} · attach log tail`,
        ref: String(p.id),
      });
    }
    const seenFiles = new Set<string>();
    for (const fp of multiRepoFilePatches.slice(0, 12)) {
      if (seenFiles.has(fp.path)) continue;
      seenFiles.add(fp.path);
      out.push({
        id: `m-file-${fp.key}`,
        kind: 'file',
        token: `@file:${fp.path}`,
        label: fp.path,
        detail: `${fp.repoAlias} (+${fp.additions}/-${fp.deletions})`,
        ref: fp.path,
      });
    }
    for (const cachedPath of (focusedWorkspace ? workspaceFilesCache[focusedWorkspace.id] ?? [] : []).slice(0, 18)) {
      if (seenFiles.has(cachedPath)) continue;
      seenFiles.add(cachedPath);
      out.push({
        id: `m-cfile-${cachedPath}`,
        kind: 'file',
        token: `@file:${cachedPath}`,
        label: cachedPath,
        detail: 'Pin live worktree file into context',
        ref: cachedPath,
      });
    }
    for (const sk of discoveredSkills.slice(0, 6)) {
      out.push({
        id: `m-skill-${sk.id}`,
        kind: 'skill',
        token: `@skill:${sk.id}`,
        label: sk.name,
        detail: sk.description.slice(0, 80),
        ref: sk.id,
      });
    }
    return out;
  }, [multiRepoFilePatches, focusedPrState, latestVerification, sessionProcessList, focusedWorkspace, workspaceFilesCache, discoveredSkills]);

  function handlePickMention(cand: ComposerMentionCandidate) {
    if (!activeSession) return;
    if (cand.kind === 'codebase') {
      const repoId = focusedRepo?.id ?? repoList[0]?.id;
      const seedQuery = composerText.replace(/@\S*/g, '').trim() || activeSession.title || 'worktree commands';
      if (repoId) {
        void cmdQueryCodeIntelligence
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
                text: livingSpecState?.goal || 'Active .taksal/spec.md contracts & acceptance checklist',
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

  const runningCount = sessionList.filter((s) => !s.archived && (s.status === 'running' || submittedTurns[s.id])).length;

  // Unified Notification Inbox feed (extracted Wave 52).
  const {
    inboxApprovals,
    inboxSessionAlerts,
    inboxCiAlerts,
    inboxOpenComments,
    inboxCoolingProviders,
    inboxExternalAlerts,
  } = useWorkbenchInboxAlerts({
    sessionList,
    pendingApprovalList,
    activeAttached,
    prByWorkspace,
    diffCommentList,
    providerList,
    externalItemList,
  });

  const viewedFileCount = multiRepoFilePatches.filter((f) => viewedFiles[f.key]).length;

  // Single-row sleek 40px Review Bar (extracted & memoized Wave 57).
  const renderMultiRepoAndGithubBar = () => (
    <DiffReviewHeaderBar
      floatingTree={floatingTree}
      filesRailOpen={treeVisible}
      viewedFileCount={viewedFileCount}
      totalFilePatchCount={multiRepoFilePatches.length}
      reviewProgress={reviewProgress}
      activeAttached={activeAttached}
      isMultiRepoSession={isMultiRepoSession}
      scopedWorkspaceId={scopedWorkspaceId}
      hasActiveSession={Boolean(activeSession)}
      focusedWorkspace={focusedWorkspace}
      focusedPrUrl={focusedPrUrl}
      focusedPrNumber={focusedPrNumber}
      focusedPrState={focusedPrState}
      checksExpanded={checksExpanded}
      activeBranchSnapshot={activeBranchSnapshot}
      overlapCount={overlapCount}
      reviewPane={reviewPane}
      activeProcessCount={activeProcessCount}
      diffStyle={diffStyle}
      busy={busy}
      runningAiReview={runningAiReview}
      shippingPr={shippingPr}
      syncingPr={syncingPr}
      commitHistoryOpen={commitHistoryOpen}
      diffMoreOpen={diffMoreOpen}
      autoWatchDiff={autoWatchDiff}
      onOpenFilesRail={toggleFileTreeBrowser}
      onSelectScopeWorkspace={setScopedWorkspaceId}
      onDetachWorkspace={(workspaceId) => {
        if (!activeSession) return;
        void runAction(() => cmdDetachWorkspace.run({ id: activeSession.id }, { workspace_id: workspaceId }));
      }}
      onToggleChecksExpanded={() => setChecksExpanded((v) => !v)}
      onOpenBranchDrawer={() => void handleOpenBranchDrawer()}
      onOpenConflicts={() => {
        setConflictsPanelOpen(true);
        void handleInspectConflicts();
      }}
      onTogglePreviewPane={() => {
        if (reviewPane === 'preview') {
          setReviewPane('diff');
        } else {
          setReviewPane('preview');
          const runningWeb = preferredPreview(sessionProcessList, selectedProcessId);
          if (runningWeb && ['healthy', 'running'].includes(runningWeb.status)) {
            setSelectedProcessId(runningWeb.id);
            void handleInspectPreview(runningWeb.preview_url || `http://127.0.0.1:${runningWeb.port}`);
          }
        }
      }}
      onToggleDiffStyle={() => {
        setReviewPane('diff');
        setDiffStyle((m) => (m === 'unified' ? 'split' : 'unified'));
      }}
      onAskAgentFixCi={() => void handleAskAgentToFixCi()}
      onToggleCommitHistory={() => {
        if (commitHistoryOpen) {
          setCommitHistoryOpen(false);
          setSelectedCommitDiff(null);
        } else {
          void handleLoadCommitHistory();
        }
      }}
      onRunAiDiffReview={(mode) => void handleRunAiDiffReview(mode)}
      onOpenCommitModal={() => setModal('commit')}
      onOpenPrModal={() => openPrModal(isMultiRepoSession)}
      onToggleDiffMore={() => {
        setChatMoreOpen(false);
        setDiffMoreOpen((v) => !v);
      }}
      onCloseDiffMore={() => setDiffMoreOpen(false)}
      onRunDiagnostics={(workspaceId) => void handleRunDiagnostics(workspaceId)}
      onShipPr={() => void handleShipPr()}
      onOpenExternalEditor={(ed) => void handleOpenInExternalEditor(ed, loadedFile?.path)}
      onOpenAttachRepoModal={() => openAttachRepoModal()}
      onOpenMergeModal={() => openMergeModal(focusedWorkspace)}
      onDownloadPatch={handleDownloadPatch}
      onOpenApplyPatchModal={() => {
        setPatchPasteText('');
        setPatchCheckNote(null);
        setModal('apply_patch');
      }}
      onToggleAutoWatchDiff={() => {
        const next = !autoWatchDiff;
        setAutoWatchDiff(next);
        if (next && focusedWorkspace) void handleGitWorktreeOp(focusedWorkspace.id, 'inspect', { silent: true });
      }}
      onSyncGithubPr={(workspaceId) => void handleSyncGithubPr(workspaceId)}
    />
  );

  // Reusable memoized Pierre Diff list + inline review comments panel (extracted Wave 75).
  const renderPierreDiffContent = () => (
    <PierreDiffReviewList
      focusedWorkspace={focusedWorkspace}
      focusedRepo={focusedRepo}
      activeSessionId={activeSession?.id}
      scopedWorkspaceId={scopedWorkspaceId}
      isMultiRepoSession={isMultiRepoSession}
      activeBranchSnapshot={activeBranchSnapshot}
      branchBusyOp={branchBusyOp}
      spendBudget={spendBudget}
      prDraftComments={prDraftComments}
      matchingOpenPrForBranch={matchingOpenPrForBranch}
      prDraftEvent={prDraftEvent}
      prDraftSummary={prDraftSummary}
      submittingPrDraft={submittingPrDraft}
      pendingComment={pendingComment}
      commentBody={commentBody}
      busy={busy}
      multiRepoFilePatches={multiRepoFilePatches}
      diffShowAllStacked={diffShowAllStacked}
      activeDiffSelection={activeDiffSelection}
      viewedFiles={viewedFiles}
      collapsedDiffFiles={collapsedDiffFiles}
      selectedDiffFile={selectedDiffFile}
      expandedHunksByFile={expandedHunksByFile}
      stagedFilesByWs={stagedFilesByWs}
      fileOverlapsByKey={fileOverlapsByKey}
      activeHunkCursor={activeHunkCursor}
      diffStyle={diffStyle}
      diffCommentList={diffCommentList}
      scopedComments={scopedComments}
      lineTarget={lineTarget}
      onRevealComment={c => handleOpenThreadFileRef(c.file_path, c.line_number, c.workspace_id)}
      onBackToMessage={messageOrigin ? () => {
        messageOrigin.focus({ preventScroll: true });
        messageOrigin.scrollIntoView({ block: 'center' });
        setMessageOrigin(null);
      } : undefined}
      annotationsForPatchFile={annotationsForPatchFile}
      onOpenBranchDrawer={() => void handleOpenBranchDrawer()}
      onRebaseBase={() => void handleRunBranchStashOp('rebase_base')}
      onOpenSettings={() => setSettingsOpen(true)}
      onClearPrDraft={() => setPrDraftComments([])}
      onRemovePrDraftComment={(id) => setPrDraftComments((prev) => prev.filter((item) => item.id !== id))}
      onChangePrDraftEvent={setPrDraftEvent}
      onChangePrDraftSummary={setPrDraftSummary}
      onSubmitLocalPrReviewDraft={() => void handleSubmitLocalPrReviewDraft()}
      onDismissPendingComment={() => {
        setPendingComment(null);
        setCommentBody('');
      }}
      onChangeCommentBody={setCommentBody}
      onAddPrDraftFromPending={(item) => {
        setPrDraftComments((prev) => [...prev, item]);
        setPendingComment(null);
        setCommentBody('');
        notify('good', `Added ${item.file}:${item.line} to GitHub PR Review draft.`);
      }}
      onQueuePendingCommentInComposer={(snippet, file, line) => {
        setComposerText((prev) => (prev.trim() ? `${prev.trim()}\n${snippet}` : snippet));
        setPendingComment(null);
        setCommentBody('');
        notify('good', `Queued review note for ${file}:${line} in composer.`);
      }}
      onSubmitLineComment={(sendImmediately) => void handleSubmitLineComment(sendImmediately)}
      onBrowseCode={() => {
        setMainTab('workspace');
        setShowDiffPane(true);
        setFilesRailOpen(true);
        setReviewPane('code');
        if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id);
      }}
      onWriteMcpConfig={() => {
        if (!focusedWorkspace) return;
        const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4111';
        void runAction(async () => {
          const res = await cmdWriteMcpConfigToRepo.run({ id: focusedWorkspace.id }, { base_url: origin });
          await handleSyncSkills();
          return res;
        });
      }}
      onPromptAgent={() => {
        setMainTab('workspace');
        setShowChatPane(true);
      }}
      onScanRepoGenerateSpec={() => {
        if (!activeSession) return;
        setMainTab('workspace');
        setShowChatPane(true);
        void runAction(() =>
          cmdSendPrompt.run(
            { id: activeSession.id },
            {
              prompt:
                'Scan this repository (list_files, package.json / README / key entrypoints) and propose a concise, verification-ready SPEC.md listing core architecture invariants and runnable test/lint checks.',
            },
          ),
        );
      }}
      onSyncGithubCockpit={() => {
        if (!focusedRepo) return;
        setMainTab('github');
        void runAction(() => cmdSyncGithubCockpit.run({ id: focusedRepo.id }, {}));
      }}
      onOpenConnectors={() => setMainTab('connectors')}
      onSpawnResearcher={() => {
        if (!activeSession) return;
        void runAction(() =>
          cmdSpawnSubagent.run(
            { id: activeSession.id },
            {
              title: `Codebase Map · ${focusedRepo?.name ?? 'repo'}`,
              agent_role: 'researcher',
              prompt:
                'Explore this repository read-only using list_files and read_file, then summarize the architecture, key modules, test commands, and risky areas.',
            },
          ),
        );
      }}
      onToggleCollapsedDiffFile={toggleCollapsedDiffFile}
      onOpenConflicts={() => {
        setConflictsPanelOpen(true);
        void handleInspectConflicts();
      }}
      onToggleExpandedHunks={(fileKey) =>
        setExpandedHunksByFile((prev) => ({ ...prev, [fileKey]: !prev[fileKey] }))
      }
      onStageOrUnstageFile={(workspaceId, filePath, isStaged) =>
        void handleGitWorktreeOp(workspaceId, isStaged ? 'unstage' : 'stage', { filePath })
      }
      onToggleViewedFile={toggleViewedFile}
      onStartComment={(comment) => {
        setPendingComment(comment);
        setCommentBody('');
      }}
      onOpenFileInCodeEditor={(workspaceId, filePath) => {
        setScopedWorkspaceId(workspaceId);
        setMainTab('workspace');
        setShowDiffPane(true);
        setFilesRailOpen(true);
        setReviewPane('code');
        void loadWorkspaceFile(workspaceId, filePath);
      }}
      onRevertFile={(workspaceId, filePath) => void handleRevertFile(workspaceId, filePath)}
      onSelectHunk={(fileKey, hunkIndex) => {
        setSelectedDiffFile(fileKey);
        setActiveHunkCursor({ fileKey, hunkIndex });
      }}
      onStageHunk={(workspaceId, patch) => void handleGitHunkOp(workspaceId, 'stage_hunk', patch)}
      onRevertHunk={(workspaceId, patch) => void handleGitHunkOp(workspaceId, 'revert_hunk', patch)}
      onRunHunkAiPrompt={(prompt) => {
        setShowChatPane(true);
        setComposerText(prompt);
        void handleComposerSubmit(prompt);
      }}
      onAddToChat={handleAddToChat}
      onSendSavedComment={(commentId) => void runAction(() => cmdSendComment.run({ id: commentId }, {}))}
    />
  );

  const cycleReasoningEffort = () => {
    const order: ReasoningEffort[] = ['off', 'low', 'medium', 'high'];
    const next = order[(order.indexOf(reasoningEffort) + 1) % order.length]!;
    setReasoningEffort(next);
  };

  const toggleReviewDir = (dirId: string) => {
    setCollapsedReviewDirs((prev) => ({ ...prev, [dirId]: !prev[dirId] }));
  };

  const pendingCountBySession = useMemo(() => {
    const map = new Map<number, number>();
    for (const a of pendingApprovalList) {
      map.set(a.session_id, (map.get(a.session_id) ?? 0) + 1);
    }
    return map;
  }, [pendingApprovalList]);

  // Co-primary drag-resizable IDE layout shell.
  const allNonArchivedSessions = sessionList.filter((s) => !s.archived);
  const activity = allNonArchivedSessions.flatMap<TaskActivity>(s => {
    if (visibleChatId === s.id) return [];
    const status = pendingCountBySession.has(s.id) || s.status === 'awaiting_approval' ? 'Review'
      : submittedTurns[s.id] || s.status === 'running' ? 'Running' : interrupted[s.id] ? 'Check draft' : updates[s.id];
    if (!status) return [];
    const workspace = attachedBySession.get(s.id)?.find(a => a.role === 'primary');
    return [{ id: s.id, status, title: sessionLabel(s), folder: workspace?.folderName ?? workspace?.shortLabel ?? '',
      path: workspace?.path }];
  });
  const activeContextLabel =
    activeAttached.length > 0
      ? `${activeAttached.map((a) => a.shortLabel).join(' + ')}${focusedWorkspace?.branch ? ` · ${focusedWorkspace.branch}` : ''}`
      : activeSession?.title ?? '';

  return (
    <AgentUiProvider surfaces={pierreSurfaces}>
      <style>{TAKSAL_CSS}</style>
      <div
        className="tk-shell"
        data-theme={resolvedTheme}
        data-density={densityPref}
        data-tk-accent={accentPalette !== 'cobalt' ? accentPalette : undefined}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          overflow: 'hidden',
          background: 'var(--surface)',
          color: 'var(--ink)',
          display: 'flex',
          flexDirection: 'column',
          userSelect: draggingPane ? 'none' : undefined,
        }}
      >
        {/* === TOP BAR (Calm 3-Zone Studio Header: Context · Views · Panel & Palette Controls) === */}
        <TopNavBar
          mainTab={mainTab}
          activeContextLabel={activeContextLabel}
          runningCount={runningCount}
          inboundOpenReviewCount={inboundOpenReviewCount}
          flaggedRoutineCount={flaggedRoutineCount}
          backgroundWatchedCount={backgroundWatchedSessions.length}
          observerDrawerOpen={observerDrawerOpen}
          sidebarMode={fit.mode}
          layout={showDiffPane ? showChatPane ? 'build' : 'review' : 'chat'}
          onLayout={applyLayoutPreset}
          showDiffPane={showDiffPane}
          showChatPane={showChatPane}
          filesRailOpen={treeVisible}
          bottomCollapsed={bottomCollapsed}
          themeMode={resolvedTheme}
          presencePeerCount={livePresence.peerCount}
          presencePeerEditing={livePresence.peerEditing}
          presenceServerSynced={livePresence.serverSynced}
          isOnline={livePresence.isOnline}
          onFlushOfflineQueue={livePresence.flushOfflineHint}
          onSelectTab={(tab) => setMainTab(tab)}
          onToggleTab={(tab) => setMainTab((t) => (t === tab ? 'workspace' : tab))}
          onToggleObserverDrawer={() => setObserverDrawerOpen((v) => !v)}
          onCycleSidebar={cycleSidebarMode}
          onToggleFileTree={toggleFileTreeBrowser}
          onToggleDiffPane={toggleDiffPane}
          onToggleChatPane={toggleChatPane}
          onToggleBottomDrawer={() => setBottomCollapsed((v) => !v)}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          notificationInboxSlot={
            <NotificationInbox
              open={inboxOpen}
              onOpenChange={setInboxOpen}
              approvals={inboxApprovals}
              approvalPage={{ more: pendingApprovals.page.hasMore, load: pendingApprovals.more, loading: pendingApprovals.isFetching }}
              sessionAlerts={inboxSessionAlerts}
              ciAlerts={inboxCiAlerts}
              openComments={inboxOpenComments}
              coolingProviders={inboxCoolingProviders}
              externalAlerts={inboxExternalAlerts}
              runningCount={runningCount}
              busy={busy}
              onApprove={(id) =>
                void runAction(() => cmdApprove.run({ id }, { decision_note: 'Approved from Unified Inbox' }))
              }
              onDeny={(id) =>
                void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied from Unified Inbox' }))
              }
              onApproveAll={() => {
                setInboxOpen(false);
                setBottomTab('approvals');
                setBottomCollapsed(false);
              }}
              activity={activity.filter(a => a.status !== 'Review')}
              onJumpToSession={id => resumeSession(id, true)}
              onFixCi={() => void handleAskAgentToFixCi()}
              onSendComment={(id) => void runAction(() => cmdSendComment.run({ id }, {}))}
              onOpenCommentFile={(wsId, filePath) => {
                setScopedWorkspaceId(wsId);
                setMainTab('workspace');
                setShowDiffPane(true);
                setFilesRailOpen(true);
                setFileBrowserTab('all');
                setReviewPane('code');
                void loadWorkspaceFile(wsId, filePath);
              }}
              onOpenLiveObserver={() => setMainTab('observe')}
              onOpenGithub={() => setMainTab('github')}
              onOpenConnectors={() => setMainTab('connectors')}
            />
          }
        />

        {/* === MIDDLE WORKSPACE BODY (Sidebar + Drag Resizer + Main Stage) === */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          <SessionTreeSidebar
            mode={fit.mode}
            width={fit.sidebarWidth}
            onResizeWidth={setSidebarWidth}
            dragging={draggingPane === 'sidebar'}
            activeSessionId={activeSession?.id}
            hasActiveSession={Boolean(activeSession)}
            allNonArchivedSessions={allNonArchivedSessions}
            activity={activity}
            onOpenActivity={id => resumeSession(id, true)}
            sidebarTree={sidebarTree}
            attachedBySession={attachedBySession}
            pendingCountBySession={pendingCountBySession}
            watchedSessionIds={watchedSessionIds}
            collapsedTreeNodes={collapsedTreeNodes}
            sidebarQuery={sidebarQuery}
            inlineRenameId={inlineRenameId}
            inlineRenameText={inlineRenameText}
            onSidebarQueryChange={(v) => {
              setSidebarQuery(v);
            }}
            onDeepSearchSubmit={() => setTaskQuery(sidebarQuery)}
            onSelectSession={id => focusSession(id, activity.some(a => a.id === id) ? { openChat: true, compose: true } : {})}
            onToggleTreeNode={toggleTreeNode}
            onNewSession={() => openNewSession()}
            onStartHere={workspaceId => void startHere(workspaceId)}
            startLabel={sessionWorkspace?.id === focusedWorkspace?.id ? sessionWorkspace?.name : undefined}
            starting={starting}
            sessionLabel={sessionLabel}
            previous={previousSession ? { title: sessionLabel(previousSession), onClick: () => resumeSession(previousSession.id) } : undefined}
            onNewSubagent={() => setModal('subagent')}
            onOpenRaceCompare={() => setMainTab('race')}
            onToggleWatch={toggleWatchSession}
            onOpenRenameModal={openRenameModal}
            onStartInlineRename={startInlineRename}
            onInlineRenameTextChange={setInlineRenameText}
            onCommitInlineRename={(s) => void commitInlineRename(s)}
            onCancelInlineRename={() => setInlineRenameId(null)}
            onTogglePin={(id) => void runAction(() => cmdTogglePin.run({ id }, {}))}
            onToggleArchive={(id) => void runAction(() => cmdArchiveSession.run({ id }, {}))}
            onStartResize={startResizeDrag('sidebar')}
            onResetWidth={() => setSidebarWidth(232)}
            doctorStatus={
              doctorReport
                ? {
                    ready: doctorReport.readyCount,
                    total: doctorReport.totalCount,
                    liveAi: doctorReport.canRunLiveAi,
                  }
                : null
            }
            onOpenDoctor={() => {
              setDoctorOpen(true);
              void handleRunDoctor(true);
            }}
            onOpenAnalytics={() => {
              setAnalyticsOpen(true);
              void loadWorkspaceAnalytics();
            }}
            onOpenProcesses={() => {
              setBottomCollapsed(false);
              setBottomTab('terminal');
            }}
            bulkMode={bulkSessionMode}
            selectedSessionIds={selectedSessionIds}
            bulkRunning={bulkArchiveSession.running}
            onToggleBulkMode={() => {
              setBulkSessionMode((v) => !v);
              setSelectedSessionIds([]);
            }}
            onToggleSelectSession={(id) =>
              setSelectedSessionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
            }
            onBulkArchiveSelected={() => void handleBulkArchiveSessions()}
            projects={repoList.map((r) => ({
              id: r.id,
              label: repoList.some(other => other.name === r.name && other.id !== r.id)
                ? r.local_path : r.name || r.slug.split('/').pop() || r.slug,
              slug: r.slug,
            }))}
            selectedProjectId={selectedProjectId}
            onSelectProject={(repoId) => {
              setSelectedProjectId(repoId);
              if (repoId !== 'all') {
                setWtRepoId(String(repoId));
                const matchingWs = workspaceList.find((w) => w.repository_id === repoId);
                if (matchingWs) setSessWsId(String(matchingWs.id));
              }
            }}
            onAddProject={canOpenFolder ? () => openNewSession('folder') : undefined}
            draftSessionIds={draftSessionIds}
          />

          {/* === MAIN STAGE === */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            {!livePresence.isOnline && (
              <div
                role="status"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '5px 12px',
                  borderBottom: '1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line))',
                  background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
                  color: 'var(--ink)',
                  fontSize: 11.5,
                  flexShrink: 0,
                }}
              >
                <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
                <span>
                  <strong>Offline mode</strong> — composer drafts are saved locally and will sync automatically when reconnected.
                </span>
              </div>
            )}
            {toast && (
              <div
                className="tk-toast tk-toast-float"
                role="status"
                style={{
                  borderColor:
                    toast.tone === 'bad'
                      ? 'color-mix(in srgb, var(--status-critical) 45%, var(--line))'
                      : toast.tone === 'info'
                        ? 'color-mix(in srgb, var(--status-info) 40%, var(--line))'
                        : 'color-mix(in srgb, var(--status-good) 40%, var(--line))',
                  background: 'color-mix(in srgb, var(--surface) 92%, var(--raised))',
                }}
              >
                <span
                  className="tk-dot"
                  style={{
                    background:
                      toast.tone === 'bad'
                        ? 'var(--status-critical)'
                        : toast.tone === 'info'
                          ? 'var(--status-info)'
                          : 'var(--status-good)',
                  }}
                />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{toast.text}</span>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ padding: '2px 3px' }}
                  aria-label="Dismiss notification"
                  onClick={() => setToast(null)}
                >
                  <UiIcon name="close" size={11} />
                </button>
              </div>
            )}

            {/* Background Split Watch Strip (observe another running session without leaving Workspace) */}
            {observerDrawerOpen && backgroundWatchedSessions.length > 0 && mainTab !== 'observe' && (
              <div
                style={{
                  borderBottom: '1px solid var(--line)',
                  padding: 10,
                  background: 'var(--raised)',
                  display: 'grid',
                  gridTemplateColumns:
                    backgroundWatchedSessions.length === 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
                  gap: 10,
                  flexShrink: 0,
                }}
              >
                {backgroundWatchedSessions.slice(0, 2).map((wsSess) => {
                  const att = attachedBySession.get(wsSess.id) ?? [];
                  const primary = att[0];
                  return (
                    <ObservedSessionCard
                      key={wsSess.id}
                      session={wsSess}
                      stream={observedStreams.streams[String(wsSess.id)] ?? EMPTY_LIVE_STREAM_SNAPSHOT}
                      attachedRepos={att.map((a) => a.shortLabel)}
                      workspaceBranch={primary?.branch ?? 'main'}
                      diffStats={{
                        files: att.reduce((acc, a) => acc + a.filesChanged, 0),
                        insertions: att.reduce((acc, a) => acc + a.insertions, 0),
                        deletions: att.reduce((acc, a) => acc + a.deletions, 0),
                      }}
                      recentMessages={messagesBySession.get(wsSess.id) ?? []}
                      latestTool={latestToolBySession.get(wsSess.id)}
                      pendingApprovals={pendingApprovalList.filter((a) => a.session_id === wsSess.id)}
                      busy={busy}
                      onFocus={() => setSessionParam(wsSess.id)}
                      onUnwatch={() => toggleWatchSession(wsSess.id)}
                      onRename={() => openRenameModal(wsSess)}
                      onStop={() => void runAction(() => cmdStopSession.run({ id: wsSess.id }, {}))}
                      onApprove={(id) =>
                        void runAction(() => cmdApprove.run({ id }, { decision_note: 'Approved from Live Observer' }))
                      }
                      onDeny={(id) =>
                        void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied from Live Observer' }))
                      }
                      onSteer={async (directive) => {
                        await runAction(() => cmdSteerSession.run({ id: wsSess.id }, { directive }));
                      }}
                    />
                  );
                })}
              </div>
            )}

            {/* === TAB 1: CO-PRIMARY WORKSPACE (CODE & DIFF + CHAT, SWAPPABLE) === */}
            {mainTab === 'workspace' && (
              <div ref={workspaceStageRef} style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
                {/* CO-PRIMARY PANE A: CODE & DIFF */}
                {showDiffPane && (
                  <section
                    style={{
                      flex: showChatPane ? 1 - fit.ratio : 1,
                      order: chatPosition === 'center' ? 3 : 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      minHeight: 0,
                      overflow: 'hidden',
                    }}
                  >
                    {renderMultiRepoAndGithubBar()}

                    <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden', position: 'relative' }}>
                      {treeVisible && (
                        <div className={floatingTree ? 'tk-file-picker' : 'tk-docked-tree'}
                          onClick={(e) => {
                            if (floatingTree && !bulkFileMode && (e.target as Element).closest('.tk-file-row')) setPickerOpen(false);
                          }}>
                        <ReviewFileTree
                          width={fit.fileWidth}
                          onResizeWidth={setFilesRailWidth}
                          dragging={draggingPane === 'files'}
                          fileBrowserTab={fileBrowserTab}
                          reviewPane={reviewPane}
                          multiRepoFilePatches={multiRepoFilePatches}
                          reviewFileTree={reviewFileTree}
                          activeDiffKey={activeDiffSelection?.key}
                          diffShowAllStacked={diffShowAllStacked}
                          viewedFiles={viewedFiles}
                          viewedFileCount={viewedFileCount}
                          collapsedReviewDirs={collapsedReviewDirs}
                          attachedWorkspaces={activeAttached}
                          focusedWorkspaceId={focusedWorkspace?.id}
                          fileTreeEntries={fileTreeEntries}
                          fileTreeRoots={fileTreeRoots}
                          loadedFilePath={loadedFile?.path}
                          busy={busy}
                          fileOverlapsByKey={fileOverlapsByKey}
                          diffScope={diffScope}
                          onChangeDiffScope={(sc) => void handleSwitchDiffScope(sc)}
                          onOpenConflicts={() => {
                            setConflictsPanelOpen(true);
                            void handleInspectConflicts();
                          }}
                          onChangeTab={(tab) => {
                            setFileBrowserTab(tab);
                            if (tab === 'changed') {
                              setReviewPane('diff');
                            } else {
                              setReviewPane('code');
                              if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id, loadedFile?.path);
                            }
                          }}
                          onSelectAllChanged={() => {
                            setReviewPane('diff');
                            setDiffShowAllStacked(true);
                          }}
                          onSelectChangedFile={(f) => {
                            setReviewPane('diff');
                            setSelectedDiffFile(f.key);
                            setDiffShowAllStacked(false);
                          }}
                          onOpenChangedFileInEditor={(f) => {
                            setScopedWorkspaceId(f.workspaceId);
                            setFileBrowserTab('all');
                            setReviewPane('code');
                            void loadWorkspaceFile(f.workspaceId, f.path);
                          }}
                          onToggleDir={toggleReviewDir}
                          onCopyPatch={() => void handleCopyPatch()}
                          onSelectRepoRoot={(wsId) => {
                            setScopedWorkspaceId(wsId);
                            setReviewPane('code');
                            void loadWorkspaceFile(wsId);
                          }}
                          onSelectRepoFile={(path) => {
                            setReviewPane('code');
                            if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id, path);
                          }}
                          onSelectFileInRoot={(wsId, path) => {
                            setScopedWorkspaceId(wsId);
                            setReviewPane('code');
                            void loadWorkspaceFile(wsId, path);
                          }}
                          onStartResize={startResizeDrag('files')}
                          onResetWidth={() => setFilesRailWidth(196)}
                          bulkMode={bulkFileMode}
                          selectedFileKeys={selectedFileKeys}
                          bulkRunning={bulkGitOp.running}
                          onToggleBulkMode={() => {
                            setBulkFileMode((v) => !v);
                            setSelectedFileKeys([]);
                          }}
                          onToggleSelectFile={(key) =>
                            setSelectedFileKeys((prev) =>
                              prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
                            )
                          }
                          onBulkStageSelected={() => void handleBulkGitStageOp('stage')}
                          onBulkUnstageSelected={() => void handleBulkGitStageOp('unstage')}
                        />
                        </div>
                      )}

                      {/* Pierre Diff / Built-In Preview / Code Editor Surface */}
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        {reviewPane === 'diff' ? (
                          <div className="tk-canvas tk-diff-scroll" data-style={diffStyle} style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
                            {commitHistoryOpen && focusedWorkspace && (
                              <CommitHistoryPanel
                                branch={focusedWorkspace.branch}
                                commits={commitHistoryList}
                                loading={commitHistoryLoading}
                                selectedCommitDiff={selectedCommitDiff}
                                diffStyle={diffStyle}
                                onInspectCommit={(sha) => void handleInspectCommit(sha)}
                                onCherryPick={(sha) => void handleRunCommitOp('cherry_pick', sha)}
                                onSquashLastTwo={() => void handleRunCommitOp('squash_last', undefined, 2)}
                                onRefresh={() => void handleLoadCommitHistory()}
                                onHideDiff={() => setSelectedCommitDiff(null)}
                                onClose={() => {
                                  setCommitHistoryOpen(false);
                                  setSelectedCommitDiff(null);
                                }}
                              />
                            )}

                            {(conflictsPanelOpen || worktreeConflicts.length > 0) && focusedWorkspace && (
                              <ConflictResolverPanel
                                conflicts={worktreeConflicts}
                                busy={busy}
                                onResolve={(filePath, blockIndex, strategy) => {
                                  void runAction(async () => {
                                    const out = await cmdResolveConflict.run(
                                      { id: focusedWorkspace.id },
                                      { file_path: filePath, block_index: blockIndex, strategy },
                                    );
                                    if (out.status === 'applied') {
                                      try {
                                        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
                                      } catch {
                                        // ignore
                                      }
                                      void cmdRefreshDiff.run({ id: focusedWorkspace.id }, {});
                                    }
                                    return out;
                                  });
                                }}
                                onAskAgentResolve={(filePath, blockIndex) => {
                                  setComposerText(
                                    `Resolve Git merge conflict hunk #${blockIndex + 1} in ${filePath} cleanly, preserving intended behavior from both sides, and verify tests pass.`,
                                  );
                                  setShowChatPane(true);
                                  notify('info', `Queued conflict resolution prompt for ${filePath} in Composer.`);
                                }}
                                onRefresh={() => {
                                  void (async () => {
                                    const out = await cmdInspectConflicts.run({ id: focusedWorkspace.id }, {});
                                    if (out.status === 'applied') {
                                      try {
                                        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
                                      } catch {
                                        // ignore
                                      }
                                    }
                                  })();
                                }}
                                onClose={() => setConflictsPanelOpen(false)}
                              />
                            )}

                            {focusedWorkspace && diagnosticsByWs[focusedWorkspace.id] && (
                              <div style={{ marginBottom: 10 }}>
                                <DiagnosticsStrip
                                  report={diagnosticsByWs[focusedWorkspace.id]!}
                                  busy={busy}
                                  onRerun={() => void handleRunDiagnostics(focusedWorkspace.id)}
                                  onOpenFileLine={(file, line) => {
                                    setReviewPane('code');
                                    void loadWorkspaceFile(focusedWorkspace.id, file);
                                    notify('info', `Opened ${file}:${line} from diagnostics.`);
                                  }}
                                  onFixAllWithAgent={(prompt) => {
                                    setComposerText(prompt);
                                    setShowChatPane(true);
                                    notify('info', 'Loaded diagnostics into chat composer — press Enter to fix.');
                                  }}
                                  onDismiss={() =>
                                    setDiagnosticsByWs((prev) => {
                                      const next = { ...prev };
                                      delete next[focusedWorkspace.id];
                                      return next;
                                    })
                                  }
                                />
                              </div>
                            )}

                            {focusedWorkspace && aiReviewByWs[focusedWorkspace.id] && (
                              <PrePrReviewCard
                                branch={focusedWorkspace.branch}
                                report={aiReviewByWs[focusedWorkspace.id]!}
                                changedFiles={multiRepoFilePatches.map((f) => ({
                                  path: f.path,
                                  insertions: f.additions,
                                  deletions: f.deletions,
                                }))}
                                onCopyWalkthrough={(md) => {
                                  void navigator.clipboard?.writeText(md);
                                  notify('good', 'Copied structured PR Walkthrough Markdown to clipboard.');
                                }}
                                onFixAll={(prompt) => {
                                  setComposerText(prompt);
                                  setShowChatPane(true);
                                  notify('info', 'Loaded review findings into chat composer — press Enter to fix.');
                                }}
                                onOpenFinding={(f) => {
                                  setReviewPane('code');
                                  void loadWorkspaceFile(focusedWorkspace.id, f.file);
                                  notify('info', `${f.file}:${f.line} — ${f.title}`);
                                }}
                                onDismiss={() =>
                                  setAiReviewByWs((prev) => {
                                    const next = { ...prev };
                                    delete next[focusedWorkspace.id];
                                    return next;
                                  })
                                }
                              />
                            )}
                            {renderPierreDiffContent()}
                          </div>
                        ) : reviewPane === 'preview' ? (
                          <AppPreviewPane
                            processes={sessionProcessList}
                            visualSnapshots={visualSnapshotList}
                            selectedProcessId={selectedProcessId}
                            previewPath={previewPath}
                            snapshot={previewSnapshot}
                            loading={previewLoading}
                            busy={busy}
                            onBackToDiffs={() => setReviewPane('diff')}
                            onSelectProcess={(procId) => {
                              setSelectedProcessId(procId);
                              const match = sessionProcessList.find((p) => p.id === procId);
                              if (match && (match.preview_url || match.port)) {
                                void handleInspectPreview(match.preview_url || `http://127.0.0.1:${match.port}`);
                              }
                            }}
                            onPreviewPathChange={setPreviewPath}
                            onRefreshPreview={({ captureScreenshot, viewportWidth }) => {
                              const match = preferredPreview(sessionProcessList, selectedProcessId);
                              if (match && (match.preview_url || match.port)) {
                                void handleInspectPreview(match.preview_url || `http://127.0.0.1:${match.port}`, {
                                  path: previewPath,
                                  captureScreenshot,
                                  viewportWidth,
                                });
                              }
                            }}
                            onInteractPreview={(opts) => void handleInteractPreview(opts)}
                            onCaptureAllViewports={() => void handleCaptureViewports()}
                            onRunVerifySpec={() => void handleRunVerification()}
                            onStartService={(proc) => {
                              if (proc) {
                                void handleStartService({
                                  name: proc.name,
                                  command: proc.command,
                                  port: proc.port ?? undefined,
                                  processId: proc.id,
                                  openPreview: true,
                                });
                              } else {
                                void handleStartService({
                                  name: 'demo-app',
                                  command: 'taksal:demo-http',
                                  openPreview: true,
                                });
                              }
                            }}
                            onStopService={(procId) => void handleStopService(procId)}
                            onSendErrorsToAgent={(summary) => {
                              if (!activeSession) return;
                              setShowChatPane(true);
                              void runAction(() =>
                                cmdSendPrompt.run({ id: activeSession.id }, { prompt: summary }),
                              );
                            }}
                            onOpenProcessesDrawer={() => {
                              setBottomTab('processes');
                              setBottomCollapsed(false);
                            }}
                          />
                        ) : (
                          <WorkspaceCodeEditorPane
                            openEditorTabs={openEditorTabs}
                            loadedFile={loadedFile}
                            fileLoading={fileLoading}
                            editingFile={editingFile}
                            draftFileContent={draftFileContent}
                            codeViewMode={codeViewMode}
                            themeMode={resolvedTheme}
                            busy={busy}
                            blameOpen={blameOpen}
                            blameLoading={blameLoading}
                            blameLines={blameLines}
                            inspectedSymbol={inspectedSymbol}
                            inspectSymbolLoading={inspectSymbolLoading}
                            renamePreview={renamePreview}
                            autoInlineSuggest={autoInlineSuggest}
                            inlineCompletion={inlineCompletion}
                            activeFileDiagnostics={activeFileDiagnostics}
                            activeFileAnnotations={activeFileAnnotations}
                            inlineEditState={inlineEditState}
                            onSelectTab={(tab) => {
                              setScopedWorkspaceId(tab.workspaceId);
                              void loadWorkspaceFile(tab.workspaceId, tab.path);
                            }}
                            onCloseTab={(tab) => {
                              const { nextTabs, nextActive } = closeOpenEditorTab(
                                openEditorTabs,
                                tab.workspaceId,
                                tab.path,
                              );
                              setOpenEditorTabs(nextTabs);
                              if (loadedFile && loadedFile.workspaceId === tab.workspaceId && loadedFile.path === tab.path) {
                                if (nextActive) {
                                  void loadWorkspaceFile(nextActive.workspaceId, nextActive.path);
                                } else {
                                  setLoadedFile(null);
                                  setReviewPane('diff');
                                }
                              }
                            }}
                            onJumpToDiff={(fp) => {
                              setSelectedDiffFile(fp);
                              setReviewPane('diff');
                            }}
                            onBackToDiffs={() => {
                              setReviewPane('diff');
                              setFileBrowserTab('changed');
                            }}
                            onChangeCodeViewMode={setCodeViewMode}
                            onToggleBlame={() => void handleToggleBlame()}
                            onCloseBlame={() => setBlameOpen(false)}
                            onExplainFile={(fp) => {
                              setComposerText(`Explain \`${fp}\` concisely — key responsibilities, invariants, and edge cases.`);
                              setShowChatPane(true);
                              notify('info', `Loaded Explain prompt for ${fp}.`);
                            }}
                            onRefactorFile={(fp) => {
                              setComposerText(`Review and suggest clean, minimal refactors for \`${fp}\` without changing public behavior.`);
                              setShowChatPane(true);
                              notify('info', `Loaded Refactor prompt for ${fp}.`);
                            }}
                            onToggleInlineEdit={() => setInlineEditState((prev) => (prev ? null : { startLine: 1 }))}
                            onSetInlineEditState={setInlineEditState}
                            onToggleEditFile={(richKind) => {
                              if (!loadedFile) return;
                              const nextEditing = !editingFile;
                              setDraftFileContent(loadedFile.content);
                              setEditingFile(nextEditing);
                              if (nextEditing && richKind && codeViewMode === 'preview') {
                                setCodeViewMode('split');
                              }
                            }}
                            onSaveEditedFile={() => {
                              if (!loadedFile) return;
                              void runAction(async () => {
                                const res = await cmdSaveFile.run(
                                  { id: loadedFile.workspaceId },
                                  { file_path: loadedFile.path, content: draftFileContent },
                                );
                                if (res.status === 'applied') {
                                  setLoadedFile((prev) => (prev ? { ...prev, content: draftFileContent } : prev));
                                  setEditingFile(false);
                                  setInlineCompletion(null);
                                  void handleRunDiagnostics(loadedFile.workspaceId, { silent: true });
                                }
                                return res;
                              });
                            }}
                            onChangeDraftContent={setDraftFileContent}
                            onAddToChat={handleAddToChat}
                            onCodeSurfaceKeyDown={handleCodeSurfaceKeyDown}
                            onCodeSurfaceClick={handleCodeSurfaceClick}
                            onInspectSymbol={(sym) => {
                              setRenamePreview(null);
                              void handleInspectSymbolDefinition(sym);
                            }}
                            onClearInspectedSymbol={() => {
                              setInspectedSymbol(null);
                              setRenamePreview(null);
                            }}
                            onJumpToDefinition={(path) => {
                              if (!focusedWorkspace) return;
                              setReviewPane('code');
                              void loadWorkspaceFile(focusedWorkspace.id, path);
                            }}
                            onPreviewRename={(oldName, newName) => void handleSymbolRename(oldName, newName, false)}
                            onApplyRename={(oldName, newName) => void handleSymbolRename(oldName, newName, true)}
                            onToggleAutoInlineSuggest={() => setAutoInlineSuggest((v) => !v)}
                            onRequestInlineComplete={() => void handleRequestInlineComplete()}
                            onAcceptInlineComplete={(insertText) => {
                              setDraftFileContent((prev) => `${prev}${insertText}`);
                              setInlineCompletion(null);
                            }}
                            onDismissInlineComplete={() => setInlineCompletion(null)}
                            onFixFileDiagnostics={
                              loadedFile && activeFileDiagnostics.length > 0
                                ? () => {
                                    const summary = activeFileDiagnostics
                                      .slice(0, 6)
                                      .map((d) => `- ${loadedFile.path}:${d.line} [${d.severity}${d.code ? ` ${d.code}` : ''}] ${d.message}`)
                                      .join('\n');
                                    setComposerText(`Fix these diagnostics in \`${loadedFile.path}\`:\n${summary}`);
                                    setShowChatPane(true);
                                    notify('info', `Loaded ${activeFileDiagnostics.length} diagnostic(s) into composer.`);
                                  }
                                : undefined
                            }
                            onQuickFixDiagnostic={
                              loadedFile
                                ? (diag) => {
                                    setInlineEditState({
                                      startLine: Math.max(1, diag.line - 2),
                                      endLine: diag.line + 3,
                                      instruction: `Fix LSP ${diag.severity}${diag.code ? ` (${diag.code})` : ''} at line ${diag.line}: ${diag.message}`,
                                    });
                                  }
                                : undefined
                            }
                            onFindReferences={(sym) => {
                              setSearchQuery(sym);
                              setMainTab('search');
                              void handleSearchCode(sym, 'attached');
                            }}
                            onApplyInlineContent={(nextContent, summary) => {
                              if (!loadedFile) return;
                              void runAction(async () => {
                                const res = await cmdSaveFile.run(
                                  { id: loadedFile.workspaceId },
                                  { file_path: loadedFile.path, content: nextContent },
                                );
                                if (res.status === 'applied') {
                                  setLoadedFile((prev) => (prev ? { ...prev, content: nextContent } : prev));
                                  setDraftFileContent(nextContent);
                                  setEditingFile(false);
                                  notify('good', summary);
                                  void handleRunDiagnostics(loadedFile.workspaceId, { silent: true });
                                }
                                return res;
                              });
                            }}
                            onDispatchScopedEdit={(prompt) => {
                              setComposerText(prompt);
                              setShowChatPane(true);
                              void handleComposerSubmit(prompt);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {/* DRAG HANDLE: CODE & DIFF <-> CHAT */}
                {showDiffPane && showChatPane && (
                  <div
                    className="tk-resizer-v"
                    {...resizeKeys('Assistant width', fit.chat, fit.min, fit.max,
                      (w) => setChatRatio(w / fit.available), () => setChatRatio(BUILD_RATIO), chatPosition === 'right')}
                    style={{ order: 2 }}
                    data-dragging={draggingPane === 'split' ? 'true' : undefined}
                    onPointerDown={startResizeDrag('split')}
                    onDoubleClick={() => setChatRatio(BUILD_RATIO)}
                    title="Drag to adjust Code/Diff & Chat width · Double-click to reset"
                  />
                )}

                {/* CO-PRIMARY PANE B: CHAT / AGENT (extracted & memoized Wave 79) */}
                {showChatPane && (
                  <WorkspaceChatPane
                    showDiffPane={showDiffPane}
                    chatRatio={fit.ratio}
                    chatPosition={chatPosition}
                    activeSession={activeSession ?? null}
                    activeAttached={activeAttached}
                    focusedRepoName={focusedRepo?.name}
                    repoPath={focusedRepo?.local_path}
                    onCreateWorktree={() => {
                      if (focusedRepo) setWtRepoId(String(focusedRepo.id));
                      setModal('worktree');
                    }}
                    focusedWorkspace={focusedWorkspace ?? null}
                    checkoutStatus={checkout?.id === checkoutId ? checkout?.status : undefined}
                    onRefreshCheckout={() => setCheckoutRevision(n => n + 1)}
                    onReviewCheckout={() => {
                      if (!focusedWorkspace) return;
                      setShowDiffPane(true);
                      setFileBrowserTab('changed');
                      setReviewPane('diff');
                      setDiffScope('working');
                      setScopedDiffOverride(null);
                      void runAction(() => cmdRefreshDiff.run({ id: focusedWorkspace.id }, {}));
                    }}
                    history={{ key: readingKey, more: messages.page.hasMore, loading: messages.isFetching,
                      load: messages.more, failed: messages.isError || !!messages.refreshError }}
                    taskLoading={taskLoading || !!outside && selectedTask.isPending}
                    archived={!!activeSession?.archived}
                    doctorLoading={doctorLoading}
                    chatSubTab={chatSubTab}
                    onChangeChatSubTab={setChatSubTab}
                    chatMoreOpen={chatMoreOpen}
                    onToggleChatMore={() => {
                      setDiffMoreOpen(false);
                      setChatMoreOpen((v) => !v);
                    }}
                    onCloseChatMore={() => setChatMoreOpen(false)}
                    showInlineTools={showInlineTools}
                    onToggleInlineTools={() => setShowInlineTools((v) => !v)}
                    onSwapSides={() => setChatPosition((p) => (p === 'center' ? 'right' : 'center'))}
                    onOpenCheckpoints={(cpId) => void handleOpenCheckpoints(cpId)}
                    onOpenSubagentModal={() => setModal('subagent')}
                    onOpenRenameModal={() => activeSession && openRenameModal(activeSession)}
                    onOpenForkModal={() => openForkModal(activeSession)}
                    onHandoffSession={() => void handleHandoffSession()}
                    onExportSessionMarkdown={() => handleExportSession('md')}
                    onExportReplayHtml={() => handleExportSession('html')}
                    doctorReport={doctorReport}
                    draftNotice={draftNotice}
                    interrupted={interrupted[sid]}
                    onDismissInterrupted={() => dismissInterrupted(sid)}
                    onRestoreTask={() => { if (activeSession) void runAction(() => cmdArchiveSession.run({ id: activeSession.id }, { archived: false })); }}
                    needsSetup={setupAccount != null && setupAccount === activeSession?.provider_account_id}
                    demoMode={doctorReport?.canRunLiveAi === false && activeSession?.runtime_kind === 'native'
                      && modelOptions.some(m => m.id === String(activeSession.provider_account_id) && m.tier === 'setup needed')}
                    onOpenDoctor={() => {
                      setDoctorOpen(true);
                      void handleRunDoctor();
                    }}
                    onBrowseCodeAndDiff={() => {
                      setShowDiffPane(true);
                      // The file-loading effect opens the workspace when necessary.
                      // Keep the edited file and its unsaved draft if it is already open.
                      setFilesRailOpen(true);
                      setFileBrowserTab('all');
                      setReviewPane('code');
                    }}
                    onOpenGithubTab={() => setMainTab('github')}
                    onOpenAttachRepo={() => openAttachRepoModal()}
                    threadMessages={threadMessages}
                    sessionTurns={messageList.map((m) => ({
                      id: m.id,
                      role: m.role,
                      model: m.model_used || activeSession?.model_override || null,
                      contentLength: m.content.length,
                      createdAt: m.created_at ? String(m.created_at) : null,
                    }))}
                    resolvedTheme={resolvedTheme}
                    compactChatMeta={compactChatMeta}
                    expandReasoningByDefault={expandReasoningByDefault}
                    turnStartedAt={optimisticTurn?.startedAt ?? null}
                    onAddToChat={handleAddToChat}
                    onOpenThreadRawFileRef={handleOpenThreadRawFileRef}
                    onApproveFromChat={(numId) =>
                      void runAction(() => cmdApprove.run({ id: numId }, { decision_note: 'Approved from Chat' }))
                    }
                    onDenyFromChat={(numId) =>
                      void runAction(() => cmdDeny.run({ id: numId }, { decision_note: 'Denied from Chat' }))
                    }
                    onCancelActiveTurn={() => void handleCancelActiveTurn()}
                    onEditAndForkMessage={handleEditAndForkMessage}
                    turnDiffByMessageId={turnDiffByMessageId}
                    onApplyPatchBlock={
                      focusedWorkspace
                        ? (patchText) => {
                            void handleGitHunkOp(focusedWorkspace.id, 'apply_patch', patchText).then((out) => {
                              if (out?.ok) notify('good', `Applied patch from chat to ${focusedWorkspace.branch}.`);
                            });
                          }
                        : undefined
                    }
                    promptTemplates={promptTemplates}
                    activeDiffFile={selectedDiffFile ? selectedDiffFile.split(':').slice(1).join(':') : loadedFile?.path ?? null}
                    planViewSteps={planViewSteps}
                    toolCallItems={toolCallItems}
                    activeSessionApprovals={(!bottomCollapsed && bottomTab === 'approvals') || inboxOpen ? [] : activeSessionApprovals}
                    modelOptions={modelOptions}
                    reasoningEffort={reasoningEffort}
                    isStreamingTurn={isStreamingTurn}
                    composerText={composerText}
                    onComposerTextChange={setComposerText}
                    attachments={attachments}
                    onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                    imageAttachments={imageAttachments}
                    onAddImageAttachments={(imgs) => {
                      setImageAttachments((prev) => [...prev, ...imgs].slice(-4));
                      notify('good', `Attached ${imgs.length} image(s) to composer.`);
                    }}
                    onRemoveImageAttachment={(id) =>
                      setImageAttachments((prev) => prev.filter((img) => img.id !== id))
                    }
                    onImageError={(reason) => notify('bad', reason)}
                    mentionCandidates={composerMentionCandidates}
                    onPickMention={handlePickMention}
                    busy={busy}
                    onSubmitComposer={raw => handleComposerSubmit(raw, true)}
                    onSwitchModel={(accountId) => {
                      if (!activeSession) return;
                      void runAction(() =>
                        cmdSwitchModel.run({ id: activeSession.id }, { provider_account_id: accountId }),
                      );
                    }}
                    onCycleReasoning={cycleReasoningEffort}
                    onChangeAccess={setSessionAccess}
                    onApproveFromComposer={(id, editedCommand) =>
                      void runAction(() =>
                        cmdApprove.run(
                          { id },
                          {
                            decision_note: editedCommand
                              ? 'Approved with edited command from Chat composer'
                              : 'Approved from Chat composer',
                            ...(editedCommand ? { edited_command: editedCommand } : {}),
                          },
                        ),
                      )
                    }
                    onDenyFromComposer={(id) =>
                      void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied from Chat composer' }))
                    }
                    queuedPrompts={activeQueuedPrompts}
                    onQueuePrompt={handleQueueFollowup}
                    onRemoveQueuedPrompt={handleRemoveQueuedFollowup}
                    onMoveQueuedPromptUp={handleMoveQueuedFollowupUp}
                    onSteerQueuedPrompt={runQueuedFollowup}
                    autoVerifyEnabled={activeAutoVerifyEnabled}
                    autoVerifyRunning={autoVerifyRunning}
                    onToggleAutoVerify={() => {
                      if (!activeSession) return;
                      const next = !activeAutoVerifyEnabled;
                      setAutoVerifyBySession((prev) => ({ ...prev, [activeSession.id]: next }));
                      autoVerifyAttemptsRef.current[activeSession.id] = 0;
                      notify(
                        'info',
                        next
                          ? 'Auto-Verify enabled: edits will be checked & self-healed automatically (max 2 passes).'
                          : 'Auto-Verify disabled for this session.',
                      );
                    }}
                    onPinTracebackFrames={handlePinTracebackFrames}
                    onSavePromptTemplate={handleSavePromptTemplate}
                    relatedImportFiles={relatedImportFiles}
                    onPinRelatedFile={handlePinRelatedImport}
                    presencePeerEditing={livePresence.peerEditing}
                    presenceViewerCount={livePresence.peerCount}
                    steeringNotes={steeringNotesState}
                    onPostSteeringNote={(body) =>
                      void handleLivingSpecSteering({ action: 'post_steering', steering_body: body, steering_kind: 'steer' })
                    }
                    onAckSteeringNote={(noteId) =>
                      void handleLivingSpecSteering({ action: 'ack_steering', note_id: noteId }, { silent: true })
                    }
                    contextSummary={{
                      utilizationPct: contextBudget.utilizationPct,
                      pinnedCount: activePinnedCount,
                      skillsCount: activeSkillsCount,
                      status: contextBudget.status,
                    }}
                    onOpenContextSkills={(tab) => void handleOpenContextSkills(tab ?? 'context')}
                    retryBanner={(() => {
                      if (!activeSession) return null;
                      const stepSnap = interruptedStepBySession[activeSession.id] ?? null;
                      const lastUserMsg = [...messageList].reverse().find((m) => m.role === 'user');
                      const lastMsg = messageList[messageList.length - 1];
                      const isCancelledMsg =
                        lastMsg?.role === 'assistant' &&
                        /\b(?:cancelled|aborted|rate limit|timed out|budget cap)\b/i.test(lastMsg.content);
                      const hasErr = activeSession.status === 'failed' || Boolean(activeSession.last_error);
                      if (!stepSnap && !hasErr && !isCancelledMsg) return null;
                      const lastPrompt = stepSnap?.prompt || lastUserMsg?.content || '';
                      if (!lastPrompt) return null;
                      const reason =
                        activeSession.last_error ||
                        (stepSnap ? `Stopped after step #${stepSnap.stepNumber} (${stepSnap.reason})` : 'Last turn was cancelled or interrupted');
                      return {
                        reason,
                        lastPrompt,
                        interruptedStep: stepSnap?.stepNumber,
                      };
                    })()}
                    onRetryLastTurn={() => {
                      if (!activeSession) return;
                      const lastUserMsg = [...messageList].reverse().find((m) => m.role === 'user');
                      const stepSnap = interruptedStepBySession[activeSession.id] ?? null;
                      const promptToRun = stepSnap?.prompt || lastUserMsg?.content || '';
                      if (promptToRun) void handleComposerSubmit(promptToRun);
                    }}
                    onResumeInterruptedTurn={() => {
                      if (!activeSession) return;
                      const stepSnap = interruptedStepBySession[activeSession.id];
                      if (!stepSnap) return;
                      setInterruptedStepBySession((prev) => ({ ...prev, [activeSession.id]: null }));
                      const resumePrompt = `Resume the interrupted task from step #${stepSnap.stepNumber}${stepSnap.lastTool ? ` (last tool: ${stepSnap.lastTool})` : ''}. Original goal: ${stepSnap.prompt}`;
                      void handleComposerSubmit(resumePrompt);
                    }}
                  />
                )}
              </div>
            )}

            {/* === TABS 2-7 SECONDARY VIEWS (code-split via React.lazy + memoized) === */}
            {mainTab !== 'workspace' && (
              <Suspense
                fallback={
                  <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    Loading view…
                  </div>
                }
              >
                <LazyWorkbenchSecondaryViews
                  mainTab={mainTab}
                themeMode={resolvedTheme}
                busy={busy}
                activeSessionId={activeSession?.id}
                focusedWorkspace={focusedWorkspace}
                focusedRepo={focusedRepo}
                repoList={repoList}
                workspaceList={workspaceList}
                workspaceById={workspaceById}
                sessionList={sessionList}
                activeAttachedCount={activeAttached.length}
                isMultiRepoAllScope={isMultiRepoSession && scopedWorkspaceId === 'all'}
                spendBudget={spendBudget}
                latestVerificationBySession={latestVerificationBySession}
                latestVerificationStatus={latestVerification?.status ?? null}
                notify={notify}
                runAction={runAction}
                onFocusSession={focusSession}
                onBackToWorkspace={() => setMainTab('workspace')}
                onOpenWorkspaceFile={(workspaceId, filePath) => {
                  setScopedWorkspaceId(workspaceId);
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setFilesRailOpen(true);
                  setReviewPane('code');
                  void loadWorkspaceFile(workspaceId, filePath);
                }}
                onLoadComposerAndFocusChat={(text, toastMessage, tone) => {
                  setComposerText(text);
                  setMainTab('workspace');
                  setShowChatPane(true);
                  if (toastMessage) notify(tone ?? 'info', toastMessage);
                }}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenDoctor={() => {
                  setDoctorOpen(true);
                  void handleRunDoctor(true);
                }}
                onOpenMergeWorkspaceId={(wsId) => {
                  const targetWs = wsId != null ? workspaceList.find((w) => w.id === wsId) : undefined;
                  openMergeModal(targetWs ?? focusedWorkspace);
                }}
                onLaunchRaceModal={() => setModal('race')}
                onOpenRenameModal={openRenameModal}
                onAddToChat={handleAddToChat}
                onUpsertContext={handleUpsertContext}
                observeViewMode={observeViewMode}
                onChangeObserveViewMode={setObserveViewMode}
                observedSessions={observedSessions}
                observedStreamsStatus={observedStreams.status}
                observedStreamsMap={observedStreams.streams}
                attachedBySession={attachedBySession}
                messagesBySession={messagesBySession}
                toolsBySession={toolsBySession}
                latestToolBySession={latestToolBySession}
                pendingApprovalList={pendingApprovalList}
                processesBySession={processesBySession}
                onToggleWatchSession={toggleWatchSession}
                meshState={meshState}
                onRunAgentMesh={handleRunAgentMesh}
                livingSpecState={livingSpecState}
                onLivingSpecSteering={handleLivingSpecSteering}
                searchQuery={searchQuery}
                searchGlob={searchGlob}
                searchRegex={searchRegex}
                searchCaseSensitive={searchCaseSensitive}
                searchScope={searchScope}
                searchLoading={searchLoading}
                searchMeta={searchMeta}
                readPreview={async hit => {
                  const result = await cmdReadFile.run({ id: hit.workspaceId }, { file_path: hit.path });
                  if (result.status === 'applied' && result.output?.path === hit.path) return result.output.content;
                }}
                searchHits={searchHits}
                historyHits={historyHits}
                semanticHits={semanticHits}
                semanticStats={semanticStats}
                onSearchQueryChange={setSearchQuery}
                onSearchGlobChange={setSearchGlob}
                onToggleRegex={() => setSearchRegex((v) => !v)}
                onToggleCaseSensitive={() => setSearchCaseSensitive((v) => !v)}
                onSelectScope={setSearchScope}
                onSubmitSearch={(q, scopeOverride) => void handleSearchCode(q, scopeOverride)}
                raceGroupName={raceGroupName}
                raceWinnerId={raceWinnerId}
                raceCandidates={raceCandidates}
                routineList={routineList}
                routineRunList={routineRunList}
                workflowTemplates={workflowTemplates}
                setWorkflowTemplates={setWorkflowTemplates}
                dagRunning={dagRunning}
                setDagRunning={setDagRunning}
                latestDagRun={latestDagRun}
                setLatestDagRun={setLatestDagRun}
                githubPrList={githubPrList}
                githubNotifications={githubNotifications}
                discoveredGithubRepos={discoveredGithubRepos}
                setDiscoveredGithubRepos={setDiscoveredGithubRepos}
                prDetailById={prDetailById}
                actionsRuns={actionsRuns}
                activeActionDetail={activeActionDetail}
                workflowDispatches={workflowDispatches}
                activeActionArtifacts={activeActionArtifacts}
                syncingCockpit={syncingCockpit}
                setSyncingCockpit={setSyncingCockpit}
                onInspectPr={handleInspectPr}
                onSyncPrProof={handleSyncPrProof}
                onPlanPrAutoFix={handlePlanPrAutoFix}
                onListActionsRuns={handleListActionsRuns}
                onInspectActionJob={handleInspectActionJob}
                connectorList={connectorList}
                externalItemList={externalItemList}
                commands={{
                  cmdApprove,
                  cmdDeny,
                  cmdSteerSession,
                  cmdStopSession,
                  cmdAttachWorkspace,
                  cmdRunVerification,
                  cmdPickRaceWinner,
                  cmdRunRoutineNow,
                  cmdToggleRoutine,
                  cmdCreateRoutine,
                  cmdRunWorkflowDag,
                  cmdSaveWorkflowTemplate,
                  cmdDispatchGithubWorkflow,
                  cmdMergePrTrain,
                  cmdCascadeRebasePrStack,
                  cmdSyncGithubCockpit,
                  cmdToggleWatchRepo,
                  cmdDiscoverGithubRepos,
                  cmdRegisterGithubRepo,
                  cmdOpenPrInWorkbench,
                  cmdSendPrompt,
                  cmdSubmitPrReview,
                  cmdMergeGithubPr,
                  cmdRerunGithubChecks,
                  cmdTogglePrDraft,
                  cmdReplyGithubPr,
                  cmdSubmitBatchedPrReview,
                  cmdResolveGithubThread,
                  cmdUpdatePrBranchFromBase,
                  cmdFixAllPrThreads,
                  cmdCancelGithubActionRun,
                  cmdStartSessionFromExternalItem,
                  cmdPinExternalItemToSession,
                  cmdSyncConnector,
                  cmdSendConnectorTestAlert,
                  cmdUpsertConnector,
                }}
              />
              </Suspense>
            )}
          </div>
        </div>

        {/* === DRAG-RESIZABLE BOTTOM DRAWER (NEEDS YOU / TERMINAL, extracted Wave 68) === */}
        <WorkbenchBottomDrawer
          open={!bottomCollapsed}
          height={bottomHeight}
          onResizeHeight={setBottomHeight}
          dragging={draggingPane === 'bottom'}
          activeTab={bottomTab}
          busy={busy}
          resolvedTheme={resolvedTheme}
          activeSessionId={activeSession?.id}
          focusedWorkspace={focusedWorkspace}
          focusedRepoSlug={focusedRepo?.slug}
          activeAttached={activeAttached}
          approvalItems={approvalItems}
          activeProcessCount={activeProcessCount}
          sessionProcessList={sessionProcessList}
          fleetProcessList={(fleetProcesses.data ?? []) as typeof sessionProcessList}
          processScope={processScope}
          serviceNameInput={serviceNameInput}
          serviceCmdInput={serviceCmdInput}
          servicePresets={servicePresets}
          discoveredDbHooks={discoveredDbHooks}
          discoveredPorts={discoveredPorts}
          selectedLogProcId={selectedLogProcId}
          procTelemetry={procTelemetry}
          latestVerification={latestVerification ?? null}
          visualDiffStatus={visualDiffStatus}
          testRunReport={testRunReport}
          testTargetFile={testTargetFile}
          testRunning={testRunning}
          terminalLogList={terminalLogList}
          termCwdRel={focusedWorkspace ? (termCwdByWs[focusedWorkspace.id] ?? '') : ''}
          termLocations={focusedWorkspace ? (termLocationsByWs[focusedWorkspace.id] ?? []) : []}
          termCommand={termCommand}
          terminalRunning={terminalRunning}
          onStartResize={startResizeDrag('bottom')}
          onResetHeight={() => setBottomHeight(240)}
          onSelectTab={setBottomTab}
          onHide={() => setBottomCollapsed(true)}
          onSetProcessScope={setProcessScope}
          onSyncServices={() => void handleSyncServices()}
          onOpenPreviewPane={() => {
            setMainTab('workspace');
            setShowDiffPane(true);
            setReviewPane('preview');
          }}
          onRunVerification={(seedPlan) => void handleRunVerification(seedPlan)}
          onCaptureViewports={() => {
            setMainTab('workspace');
            setShowDiffPane(true);
            setReviewPane('preview');
            void handleCaptureViewports();
          }}
          onCompareVisualBaseline={(updateBaseline) => {
            if (!activeSession) return;
            void runAction(async () => {
              const out = await cmdCompareVisualBaseline.run(
                { id: activeSession.id },
                { update_baseline: updateBaseline },
              );
              if (out.status === 'applied' && out.output) {
                setVisualDiffStatus({
                  matched: out.output.matched,
                  baselineSaved: out.output.baseline_saved,
                  diffPct: out.output.diff_pct,
                  baselinePath: out.output.baseline_path,
                  summary: out.output.summary,
                  baselineDataUrl: out.output.baseline_data_url || undefined,
                  currentDataUrl: out.output.current_data_url || undefined,
                  diffOverlayDataUrl: out.output.diff_overlay_data_url || undefined,
                });
                notify(updateBaseline || out.output.matched ? 'good' : 'bad', out.output.summary);
              }
              return out;
            });
          }}
          onCopyPrProof={(md) => {
            void navigator.clipboard?.writeText(md);
            notify('good', 'Copied Verification Proof Markdown table for your GitHub PR!');
          }}
          onApproveOne={(id) =>
            void runAction(() => cmdApprove.run({ id }, { decision_note: 'Approved in Needs You queue' }))
          }
          onDenyOne={(id) =>
            void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied in Needs You queue' }))
          }
          onAlwaysAllow={(approval) => {
            if (!window.confirm(`Approve this request and switch “${approval.agentLabel ?? 'this session'}” to Auto for future tools? This applies to the entire session. Return to Ask in the composer.`)) return;
            void runAction(() => cmdApprove.run({ id: Number(approval.id) }, {
              decision_note: 'Approved and switched this session to Auto', always_allow: true,
            }));
          }}
          onApproveAll={(ids) => {
            void runAction(async () => {
              const summary = await bulkApproveRequest.run(
                ids.map((id) => ({ id: Number(id) })),
                () => ({ decision_note: 'Batch approved in Needs You queue' }),
              );
              return { message: `Approved ${summary.succeeded}/${summary.total} pending request(s).` };
            });
          }}
          onDenyAll={(ids) => {
            void runAction(async () => {
              const summary = await bulkDenyRequest.run(
                ids.map((id) => ({ id: Number(id) })),
                () => ({ decision_note: 'Batch denied in Needs You queue' }),
              );
              return { message: `Denied ${summary.succeeded}/${summary.total} pending request(s).` };
            });
          }}
          onOpenCodeFile={(fp, line) => {
            if (!focusedWorkspace) return;
            setMainTab('workspace');
            setShowDiffPane(true);
            setReviewPane('code');
            void loadWorkspaceFile(focusedWorkspace.id, fp);
            if (typeof line === 'number') {
              notify('info', `Opened ${fp}:${line} in code viewer.`);
            }
          }}
          onServiceNameChange={setServiceNameInput}
          onServiceCmdChange={setServiceCmdInput}
          onStartService={(opts) => void handleStartService(opts)}
          onStopService={(id) => void handleStopService(id)}
          onDiscoverServices={() => void handleDiscoverServices()}
          onRunDbHook={(hk) => {
            if (!activeSession) return;
            void runAction(() =>
              cmdRunWorktreeDbHook.run({ id: activeSession.id }, { name: hk.name, command: hk.command }),
            );
          }}
          onAdoptPort={(dp) => {
            if (!activeSession) return;
            void runAction(() =>
              cmdAdoptDiscoveredPort.run(
                { id: activeSession.id },
                {
                  port: dp.port,
                  name: dp.processName,
                  ...(dp.pid ? { pid: dp.pid } : {}),
                },
              ),
            );
          }}
          onOpenProcessPreview={(proc, active) => {
            setSelectedProcessId(proc.id);
            setMainTab('workspace');
            setShowDiffPane(true);
            setReviewPane('preview');
            if (active) {
              void handleInspectPreview(proc.preview_url || `http://127.0.0.1:${proc.port}`);
            }
          }}
          onToggleLogProc={setSelectedLogProcId}
          onSendPromptToAgent={(prompt, toastMessage, switchToWorkspace) => {
            setComposerText(prompt);
            if (switchToWorkspace) setMainTab('workspace');
            setShowChatPane(true);
            notify('info', toastMessage);
          }}
          onTestTargetFileChange={setTestTargetFile}
          onRunTestSuite={(tf) => void handleRunTestSuite(tf)}
          onStopTerminal={() => void handleStopTerminal()}
          onSwitchWorkspace={(wsId) => setScopedWorkspaceId(wsId)}
          onTermCommandChange={setTermCommand}
          onRunTerminal={(cmd) => void handleRunTerminal(cmd)}
        />

        {taskQuery !== undefined && <TaskFinder initial={taskQuery} search={searchTasks}
          close={() => setTaskQuery(undefined)} open={id => {
            setTaskQuery(undefined);
            resumeSession(id, true);
          }}/>}
        {paletteOpen && <CommandPalette
          open bindHotkey={false}
          onOpenChange={setPaletteOpen}
          emptyTitle="No quick match. Press Ctrl/⌘ + Enter to search all tasks."
          items={[...paletteItems, { id: 'history:all', label: 'Search all tasks and transcripts', shortcut: 'Ctrl/⌘ ↵', group: 'History' }]}
          onSelect={item => {
            if (item.id !== 'history:all') return handlePaletteSelect(item);
            setPaletteOpen(false);
            setTaskQuery('');
          }}
        />}

        {/* === LAZILY-MOUNTED WORKBENCH MODAL HOST (10 modals, extracted Wave 75) === */}
        {(quickOpenOpen ||
          doctorOpen ||
          analyticsOpen ||
          settingsOpen ||
          shortcutsOpen ||
          branchDrawerOpen ||
          checkpointsOpen ||
          worklistOpen ||
          modal !== null) && (
          <Suspense fallback={null}>
            <LazyWorkbenchModalHost
              busy={busy}
            activeSession={activeSession}
            focusedWorkspace={focusedWorkspace}
            focusedRepo={focusedRepo}
            isMultiRepoSession={isMultiRepoSession}
            activeAttached={activeAttached}
            repoList={repoList}
            workspaceList={workspaceList}
            sessionList={sessionList}
            providerList={providerList.map(p => ({ ...p, tier: modelOptions.find(m => m.id === String(p.id))?.tier }))}
            externalItemList={externalItemList}
            githubPrList={githubPrList}
            spendCapPolicy={spendCapPolicy}
            spendBudget={spendBudget}
            notify={notify}
            runAction={runAction}
            setSessionParam={showCreatedSession}
            folderSession={canOpenFolder ? {
              browse: async path => {
                const result = await cmdBrowseFolders.run({}, { path }, { quiet: true });
                if (result.status === 'applied' && result.output) return result.output;
                throw new Error(result.status === 'refused' ? result.message : 'Could not read this folder.');
              },
              start: async path => {
                const result = await cmdFolderSession.run({}, {
                  path, title: sessTitle.trim() || undefined, agent_role: sessRole, permission_mode: sessMode,
                  runtime_kind: runtimeForProvider(providerList.find(p => String(p.id) === sessProviderId)?.provider),
                  provider_account_id: Number(sessProviderId),
                }, { quiet: true });
                if (result.status !== 'applied' || !result.output?.session_id) {
                  throw new Error(result.status === 'refused' ? result.message : 'Check the session list before retrying.');
                }
                showCreatedSession(result.output.session_id);
                setModal(null);
              },
            } : undefined}
            setMainTab={setMainTab}
            setShowChatPane={setShowChatPane}
            setComposerText={setComposerText}
            onOpenWorkspaceFile={(workspaceId, path) => {
              setScopedWorkspaceId(workspaceId);
              setMainTab('workspace');
              setShowDiffPane(true);
              setFilesRailOpen(true);
              setReviewPane('code');
              void loadWorkspaceFile(workspaceId, path);
            }}
            onUpsertContext={handleUpsertContext}
            onSetScopedWorkspaceAll={() => setScopedWorkspaceId('all')}
            quickOpenOpen={quickOpenOpen}
            setQuickOpenOpen={setQuickOpenOpen}
            quickOpenQuery={quickOpenQuery}
            setQuickOpenQuery={setQuickOpenQuery}
            quickOpenSymbols={quickOpenSymbols}
            quickOpenFiles={quickOpenFiles}
            onOpenQuickOpen={handleOpenQuickOpen}
            doctorOpen={doctorOpen}
            setDoctorOpen={setDoctorOpen}
            onUseAgent={async accountId => {
              if (!activeSession || busy) return;
              const result = await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, { provider_account_id: accountId }));
              if (result?.status === 'applied') {
                setSetupAccount(null);
                setDoctorOpen(false);
                focusSession(activeSession.id, { openChat: true, compose: true });
              }
            }}
            doctorReport={doctorReport}
            doctorLoading={doctorLoading}
            signingInTarget={signingInTarget}
            onRunDoctor={handleRunDoctor}
            onLaunchCliSignIn={handleLaunchCliSignIn}
            worktreeHygiene={worktreeHygiene}
            hygieneLoading={hygieneLoading}
            hygieneSweeping={hygieneSweeping}
            onScanWorktrees={handleScanWorktrees}
            onSweepSafeWorktrees={handleSweepSafeWorktrees}
            analyticsOpen={analyticsOpen}
            setAnalyticsOpen={setAnalyticsOpen}
            analyticsReport={analyticsReport}
            routingPolicy={routingPolicy}
            analyticsDays={analyticsDays}
            setAnalyticsDays={setAnalyticsDays}
            analyticsLoading={analyticsLoading}
            savingRoutingPolicy={savingRoutingPolicy}
            onLoadWorkspaceAnalytics={loadWorkspaceAnalytics}
            onSaveRoutingPolicy={handleSaveRoutingPolicy}
            onDownloadDigest={handleDownloadDigest}
            settingsOpen={settingsOpen}
            setSettingsOpen={setSettingsOpen}
            themePref={themePref}
            setThemePref={setThemePref}
            resolvedTheme={resolvedTheme}
            accentPalette={accentPalette}
            setAccentPalette={setAccentPalette}
            densityPref={densityPref}
            setDensityPref={setDensityPref}
            diffStyle={diffStyle}
            setDiffStyle={setDiffStyle}
            chatPosition={chatPosition}
            setChatPosition={setChatPosition}
            autoWatchDiff={autoWatchDiff}
            setAutoWatchDiff={setAutoWatchDiff}
            compactChatMeta={compactChatMeta}
            setCompactChatMeta={setCompactChatMeta}
            expandReasoningByDefault={expandReasoningByDefault}
            setExpandReasoningByDefault={setExpandReasoningByDefault}
            reasoningEffort={reasoningEffort}
            setReasoningEffort={setReasoningEffort}
            onChangeSpendCapPolicy={(next) => {
              setSpendCapPolicy(next);
              saveSpendCapPolicy(next);
            }}
            notifyChimePref={notifyChimePref}
            onChangeNotifyChimePref={(next) => {
              setNotifyChimePref(next);
              saveNotifyChimePref(next);
            }}
            repoPermissions={repoPermissions}
            onSaveRepoPermissions={handleSaveRepoPermissions}
            repoHooks={repoHooks}
            onInstallHookPreset={handleInstallHookPreset}
            onRemoveHook={handleRemoveHook}
            onTestHooks={handleTestHooks}
            externalSetup={externalSetup}
            onImportExternalRules={handleImportExternalRules}
            onImportCliSession={handleImportCliSession}
            remoteRunnersState={remoteRunnersState}
            onSaveRemoteRunner={(input) => void handleSaveRemoteRunner(input)}
            onRemoveRemoteRunner={(name) => void handleRemoveRemoteRunner(name)}
            onProbeRemoteRunner={(name) => void handleProbeRemoteRunner(name)}
            isStandaloneApp={isStandaloneApp}
            hasDeferredInstallPrompt={Boolean(deferredInstallPrompt)}
            onOpenContextSkills={handleOpenContextSkills}
            onOpenAsApp={handleOpenAsApp}
            shortcutsOpen={shortcutsOpen}
            setShortcutsOpen={setShortcutsOpen}
            branchDrawerOpen={branchDrawerOpen}
            setBranchDrawerOpen={setBranchDrawerOpen}
            activeBranchSnapshot={activeBranchSnapshot}
            branchDrawerLoading={branchDrawerLoading}
            branchBusyOp={branchBusyOp}
            previewStashRef={previewStashRef}
            previewStashDiff={previewStashDiff}
            onMultiRepoGitSync={handleMultiRepoGitSync}
            onRunBranchStashOp={handleRunBranchStashOp}
            checkpointsOpen={checkpointsOpen}
            setCheckpointsOpen={setCheckpointsOpen}
            checkpointsList={checkpointsList}
            checkpointsLoading={checkpointsLoading}
            rewindingCheckpointId={rewindingCheckpointId}
            selectedCheckpointId={selectedCheckpointId}
            checkpointDiff={checkpointDiff}
            loadingCheckpointDiff={loadingCheckpointDiff}
            onInspectCheckpointDiff={handleInspectCheckpointDiff}
            onOpenCheckpoints={handleOpenCheckpoints}
            onRewindCheckpoint={handleRewindCheckpoint}
            modal={modal}
            onCloseModal={() => setModal(null)}
            onProvisionWorkspace={() => {
              const ws = workspaceList.find(w => w.id === Number(sessWsId));
              if (ws) setWtRepoId(String(ws.repository_id));
              setModal('worktree');
            }}
            onCreatedWorktree={(id) => { setSessWsId(String(id)); setSessMode('ask'); setModal('session'); }}
            activeFilePath={loadedFile?.path ?? selectedDiffFile ?? 'SPEC.md'}
            contextBudget={contextBudget}
            sessionContextList={sessionContextList}
            discoveredSkills={discoveredSkills}
            discoveredPlugins={discoveredPlugins}
            discoveredContextPacks={discoveredContextPacks}
            promptInspector={promptInspector}
            externalMcpProbes={externalMcpProbes}
            probingMcp={probingMcp}
            onProbeExternalMcp={handleProbeExternalMcp}
            evalReport={evalReport}
            runningEval={runningEval}
            onRunEvalBenchmark={handleRunEvalBenchmark}
            repoMemoryEntries={repoMemoryEntries}
            setRepoMemoryEntries={setRepoMemoryEntries}
            repoPersonas={repoPersonas}
            setRepoPersonas={setRepoPersonas}
            knowledgeDocs={knowledgeDocs}
            setKnowledgeDocs={setKnowledgeDocs}
            knowledgeCitations={knowledgeCitations}
            setKnowledgeCitations={setKnowledgeCitations}
            contextModalTab={contextModalTab}
            onSyncSkills={handleSyncSkills}
            onInspectPrompt={handleInspectPrompt}
            onCompactHistory={handleCompactHistory}
            onCompactAndContinue={handleCompactAndContinue}
            renameTargetId={renameTargetId}
            renameTitle={renameTitle}
            renameRole={renameRole}
            setRenameTitle={setRenameTitle}
            setRenameRole={setRenameRole}
            attachRepoId={attachRepoId}
            attachWorkspaceId={attachWorkspaceId}
            attachBranch={attachBranch}
            attachAlias={attachAlias}
            setAttachRepoId={setAttachRepoId}
            setAttachWorkspaceId={setAttachWorkspaceId}
            setAttachBranch={setAttachBranch}
            setAttachAlias={setAttachAlias}
            prMultiRepo={prMultiRepo}
            prTitle={prTitle}
            prBaseBranch={prBaseBranch}
            prBody={prBody}
            prDraft={prDraft}
            prAutoCommit={prAutoCommit}
            setPrMultiRepo={setPrMultiRepo}
            setPrTitle={setPrTitle}
            setPrBaseBranch={setPrBaseBranch}
            setPrBody={setPrBody}
            setPrDraft={setPrDraft}
            setPrAutoCommit={setPrAutoCommit}
            sessTitle={sessTitle}
            sessWsId={sessWsId}
            sessExtraRepoIds={sessExtraRepoIds}
            sessRole={sessRole}
            sessMode={sessMode}
            sessRuntime={runtimeForProvider(providerList.find(p => String(p.id) === sessProviderId)?.provider)}
            sessProviderId={sessProviderId}
            setSessTitle={setSessTitle}
            setSessWsId={setSessWsId}
            setSessExtraRepoIds={setSessExtraRepoIds}
            setSessRole={setSessRole}
            setSessMode={setSessMode}
            setSessProviderId={setSessProviderId}
            wtRepoId={wtRepoId}
            wtName={wtName}
            wtBranch={wtBranch}
            setWtRepoId={setWtRepoId}
            setWtName={setWtName}
            setWtBranch={setWtBranch}
            subTitle={subTitle}
            subRole={subRole}
            subPrompt={subPrompt}
            setSubTitle={setSubTitle}
            setSubRole={setSubRole}
            setSubPrompt={setSubPrompt}
            forkTitle={forkTitle}
            forkCreateWorktree={forkCreateWorktree}
            forkBranch={forkBranch}
            forkRuntime={forkRuntime}
            forkMode={forkMode}
            forkProviderId={forkProviderId}
            setForkTitle={setForkTitle}
            setForkCreateWorktree={setForkCreateWorktree}
            setForkBranch={setForkBranch}
            setForkRuntime={setForkRuntime}
            setForkMode={setForkMode}
            setForkProviderId={setForkProviderId}
            commitMsg={commitMsg}
            setCommitMsg={setCommitMsg}
            stashCountByWs={stashCountByWs}
            onGitWorktreeOp={handleGitWorktreeOp}
            mergeWorkspaceId={mergeWorkspaceId}
            mergeTargetBranch={mergeTargetBranch}
            mergeCommitMsg={mergeCommitMsg}
            setMergeTargetBranch={setMergeTargetBranch}
            setMergeCommitMsg={setMergeCommitMsg}
            raceTitle={raceTitle}
            racePrompt={racePrompt}
            setRaceTitle={setRaceTitle}
            setRacePrompt={setRacePrompt}
            patchPasteText={patchPasteText}
            setPatchPasteText={setPatchPasteText}
            patchCheckNote={patchCheckNote}
            setPatchCheckNote={setPatchCheckNote}
            onGitHunkOp={handleGitHunkOp}
            worklistOpen={worklistOpen}
            setWorklistOpen={setWorklistOpen}
            worklistTasks={worklistTasks}
            setWorklistTasks={setWorklistTasks}
            worklistDigest={worklistDigest}
            setWorklistDigest={setWorklistDigest}
            onAddWorklistTask={handleAddWorklistTask}
            onRemoveWorklistTask={handleRemoveWorklistTask}
            onUpdateWorklistStatus={handleUpdateWorklistStatus}
            onComposerSubmit={handleComposerSubmit}
            commands={{
              cmdManageKnowledgeBase,
              cmdManageRepoMemory,
              cmdManageRepoPersonas,
              cmdSaveSessionContextPack,
              cmdApplySessionContextPack,
              cmdUpdateBudget,
              cmdWriteMcpConfigToRepo,
              cmdRenameSession,
              cmdAttachWorkspace,
              cmdCreateMultiRepoPRs,
              cmdCreatePr,
              cmdStartSession,
              cmdCreateWorkspace,
              cmdSpawnSubagent,
              cmdForkSession,
              cmdCommit,
              cmdMergeWorkspace,
              cmdLaunchRace,
              cmdManageWorklistTasks,
            }}
          />
          </Suspense>
        )}
        {/* === MOBILE / TABLET PWA BOTTOM NAV BAR (<= 900px, extracted Wave 57) === */}
        <MobileWorkspaceNav
          sidebarOpen={sidebarMode !== 'hidden'}
          chatFocused={mainTab === 'workspace' && showChatPane && !showDiffPane}
          diffFocused={mainTab === 'workspace' && showDiffPane && !showChatPane}
          approvalsOpen={!bottomCollapsed && bottomTab === 'approvals'}
          diffCount={multiRepoFilePatches.length}
          approvalCount={approvalItems.length}
          onToggleSessions={() => {
            setMainTab('workspace');
            setSidebarMode((m) => (m === 'hidden' ? 'wide' : 'hidden'));
          }}
          onFocusChat={() => {
            setMainTab('workspace');
            setSidebarMode('hidden');
            setShowChatPane(true);
            setShowDiffPane(false);
          }}
          onFocusDiff={() => {
            setMainTab('workspace');
            setSidebarMode('hidden');
            setShowChatPane(false);
            setShowDiffPane(true);
          }}
          onOpenApprovals={() => {
            setBottomTab('approvals');
            setBottomCollapsed(false);
          }}
        />

        {/* Wave 50.2: Screen-reader ARIA live announcements for status & approvals */}
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            overflow: 'hidden',
            clipPath: 'inset(50%)',
            whiteSpace: 'nowrap',
          }}
        >
          {toast?.text ?? ''}
        </div>
      </div>
    </AgentUiProvider>
  );
}
