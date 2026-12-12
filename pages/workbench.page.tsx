/**
 * Taksal — Focused Code/Diff, GitHub PR & Multi-Repo Multi-Agent Coding IDE (`pages/workbench.page.tsx`).
 *
 * Built natively on Mistri 1.7.0 (`layout: 'bare'`, `useLook`, `useBlocker`, `page.useRows`, `page.useCommand`,
 * `page.useAgentStream`, `page.useAgentStreams`), `@mistriwork/agent-ui`, and `@mistriwork/agent-ui/pierre`
 * backed by `@pierre/diffs@1.7.2` + `@pierre/diffs/edit`.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import * as pierreDiffs from '@pierre/diffs/react';
import { Editor as PierreEditor } from '@pierre/diffs/edit';
import {
  AgentUiProvider,
  ApprovalQueue,
  CodeSurface,
  CommandPalette,
  DiffSurface,
  PlanView,
  RaceCompare,
  TabStrip,
  ToolCallInspector,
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
  usePersistedParam,
} from '@mistriwork/mistri/page';
import {
  buildCompactReviewTree,
  buildSessionMarkdownExport,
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
  CheckpointsModal,
  type TurnCheckpointDiffView,
  type WorktreeCheckpointView,
} from './workbench/CheckpointsModal.tsx';
import {
  CodeOutlineStrip,
  type InlineCompletionUi,
  type SymbolDefinitionUi,
  type SymbolRenamePreviewUi,
} from './workbench/CodeOutlineStrip.tsx';
import {
  ComposerDock,
  type ComposerImageAttachment,
  type ComposerMentionCandidate,
  type QueuedFollowupItem,
} from './workbench/ComposerDock.tsx';
import { ConflictResolverPanel, type ConflictedFileView } from './workbench/ConflictResolverPanel.tsx';
import {
  ContextSkillsModal,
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
import { QuickOpenModal } from './workbench/QuickOpenModal.tsx';
import { RaceArenaView } from './workbench/RaceArenaView.tsx';
import { DiffReviewHeaderBar } from './workbench/DiffReviewHeaderBar.tsx';
import { MobileWorkspaceNav } from './workbench/MobileWorkspaceNav.tsx';
import { SessionCrudModals } from './workbench/SessionCrudModals.tsx';
import type { KnowledgeCitationUiItem, KnowledgeDocUiItem } from './workbench/KnowledgeBasePanel.tsx';
import { useWorkbenchCommandPalette } from './workbench/useWorkbenchCommandPalette.ts';
import { useWorkbenchIntelligenceState } from './workbench/useWorkbenchIntelligence.ts';
import { ChatThreadView } from './workbench/ChatThreadView.tsx';
import {
  SettingsModal,
  type AccentPalettePref,
  type DensityPref,
  type ThemeModePref,
} from './workbench/SettingsModal.tsx';
import { ShortcutsModal } from './workbench/ShortcutsModal.tsx';
import { TopNavBar } from './workbench/TopNavBar.tsx';
import {
  UnifiedSearchView,
  type SearchScopeMode,
  type SemanticHitUi,
  type SemanticIndexStatsUi,
} from './workbench/UnifiedSearchView.tsx';
import {
  TerminalPanel,
  type ParsedTerminalLocation,
} from './workbench/TerminalPanel.tsx';
import { BlameGutterPanel, CommitHistoryPanel } from './workbench/CommitHistoryPanel.tsx';
import {
  ConnectorsView,
  type ConnectorRow,
  type ExternalItemRow,
} from './workbench/ConnectorsView.tsx';
import {
  AnalyticsModal,
  type RoutingPresetView,
  type SmartRoutingPolicyView,
  type WorkspaceAnalyticsView,
} from './workbench/AnalyticsModal.tsx';
import {
  EnvironmentDoctorModal,
  type EnvironmentDoctorViewReport,
  type WorktreeHygieneReportView,
} from './workbench/EnvironmentDoctorModal.tsx';
import { ClusterStudioTab } from './workbench/ClusterStudioTab.tsx';
import type { ClusterMeshState, LivingSpecUiState } from './workbench/ClusterMeshPanel.tsx';
import {
  GithubCockpitView,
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
import { RichPreviewSurface } from './workbench/RichPreviewSurface.tsx';
import { ReviewFileTree } from './workbench/ReviewFileTree.tsx';
import { RoutinesView, type RoutineRow, type RoutineRunRow } from './workbench/RoutinesView.tsx';
import { type DagNodeOutcomeView, type DagRunSnapshotView } from './workbench/WorkflowDagPanel.tsx';
import { ProcessesDrawerPanel } from './workbench/ProcessesDrawerPanel.tsx';
import { VerifyDrawerPanel, type VisualDiffStatusView } from './workbench/VerifyDrawerPanel.tsx';
import {
  DiagnosticsStrip,
  type DiagnosticItemView,
  type DiagnosticsReportView,
} from './workbench/DiagnosticsStrip.tsx';
import { SessionTreeSidebar } from './workbench/SessionTreeSidebar.tsx';
import {
  GitBranchStashModal,
  type WorktreeBranchStashSnapshot,
} from './workbench/GitBranchStashModal.tsx';
import { BottomDrawerShell } from './workbench/BottomDrawerShell.tsx';
import { TestRunnerPanel, type TestRunReportView } from './workbench/TestRunnerPanel.tsx';
import { WorklistModal, type WorklistTaskUiItem } from './workbench/WorklistModal.tsx';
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
  buildHunkAiPrompt,
  buildTurnDiffLookup,
  computeFileOverlaps,
  computeReviewProgress,
  DRAFT_STORAGE_KEY,
  evaluateSpendBudgetClient,
  expandPromptTemplateClient,
  extractChangedPathsFromPatch,
  extractRelatedImportPaths,
  flattenFileHunks,
  loadPaletteFrecency,
  loadSpendCapPolicy,
  parseDraftMap,
  saveSpendCapPolicy,
  stepHunkCursor,
  updateDraftMap,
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
  TERMINAL_PRESETS,
  UiIcon,
  type AttachedWorkspaceItem,
  type BottomTab,
  type ChatSubTab,
  type DeepSessionSearchHit,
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
  const [sidebarWidth, setSidebarWidth] = useState(savedLayout?.sidebarWidth ?? 232);
  const [showChatPane, setShowChatPane] = useState(savedLayout?.showChatPane ?? true);
  const [showDiffPane, setShowDiffPane] = useState(savedLayout?.showDiffPane ?? false);
  const autoDiffInitializedRef = useRef(savedLayout?.showDiffPane !== undefined);
  const [chatRatio, setChatRatio] = useState(savedLayout?.chatRatio ?? 0.48);
  const [chatPosition, setChatPosition] = useState<'center' | 'right'>(savedLayout?.chatPosition ?? 'center');
  const [filesRailOpen, setFilesRailOpen] = useState(savedLayout?.filesRailOpen ?? true);
  const [filesRailWidth, setFilesRailWidth] = useState(savedLayout?.filesRailWidth ?? 196);
  const [fileBrowserTab, setFileBrowserTab] = useState<FileBrowserTab>('changed');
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
  const setReviewPane = (next: ReviewPane | ((prev: ReviewPane) => ReviewPane)) => {
    const resolved = typeof next === 'function' ? next(reviewPane) : next;
    setRawPaneParam(resolved);
  };
  const [chatSubTab, setChatSubTab] = useState<ChatSubTab>('chat');
  const [bottomTab, setBottomTab] = useState<BottomTab>('approvals');
  const [bottomCollapsed, setBottomCollapsed] = useState(true);
  const [bottomHeight, setBottomHeight] = useState(240);
  const [draggingPane, setDraggingPane] = useState<'sidebar' | 'files' | 'split' | 'bottom' | null>(null);
  const workspaceStageRef = useRef<HTMLDivElement | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);

  // Multi-session sidebar search, collapsible tree, inline rename & live observation state.
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [collapsedTreeNodes, setCollapsedTreeNodes] = useState<Record<string, boolean>>({
    'section:archived': true,
  });
  const [inlineRenameId, setInlineRenameId] = useState<number | null>(null);
  const [inlineRenameText, setInlineRenameText] = useState('');
  const [deepSearchHits, setDeepSearchHits] = useState<readonly DeepSessionSearchHit[] | null>(null);
  const [deepSearching, setDeepSearching] = useState(false);
  const [watchedSessionIds, setWatchedSessionIds] = useState<number[]>([]);
  const [observerDrawerOpen, setObserverDrawerOpen] = useState(false);

  // Multi-repo scope state (`'all'` or a specific workspaceId) + sidebar project filter.
  const [scopedWorkspaceId, setScopedWorkspaceId] = useState<number | 'all'>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<number | 'all'>('all');

  // Composer, per-session draft persistence, reasoning effort & attachments state.
  const [draftsBySession, setDraftsBySession] = useState<Record<string, string>>(() => {
    try {
      return parseDraftMap(
        typeof window !== 'undefined' ? window.localStorage.getItem(DRAFT_STORAGE_KEY) : null,
      );
    } catch {
      return {};
    }
  });
  const lastDraftSessionIdRef = useRef<number | null>(null);
  const [composerText, setComposerText] = useState('');
  const [reasoningEffort, setReasoningEffort] = useState<'off' | 'low' | 'medium' | 'high'>(
    savedLayout?.reasoningEffort ?? 'medium',
  );
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [imageAttachments, setImageAttachments] = useState<ComposerImageAttachment[]>([]);
  const [dagRunning, setDagRunning] = useState(false);

  // Browser online/offline resilience state.
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Diff review & Pierre code viewer/editor state.
  const [diffStyle, setDiffStyle] = useState<DiffStyleMode>(savedLayout?.diffStyle ?? 'unified');
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | undefined>(undefined);
  const [activeHunkCursor, setActiveHunkCursor] = useState<{ fileKey: string; hunkIndex: number } | null>(null);
  const [diffShowAllStacked, setDiffShowAllStacked] = useState(true);
  const [viewedFiles, setViewedFiles] = useState<Record<string, boolean>>({});
  const [collapsedDiffFiles, setCollapsedDiffFiles] = useState<Record<string, boolean>>({});
  const [pendingComment, setPendingComment] = useState<PendingLineComment | null>(null);
  const [commentBody, setCommentBody] = useState('');
  const [loadedFile, setLoadedFile] = useState<LoadedFileState | null>(null);
  const [workspaceFilesCache, setWorkspaceFilesCache] = useState<Record<number, readonly string[]>>({});
  const [fileLoading, setFileLoading] = useState(false);
  const [editingFile, setEditingFile] = useState(false);
  const [codeViewMode, setCodeViewMode] = useState<'preview' | 'split' | 'source'>('preview');
  const [draftFileContent, setDraftFileContent] = useState('');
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
  const [busy, setBusy] = useState(false);

  // Modal form state (Mistri form primitives only).
  const [wtName, setWtName] = useState('');
  const [wtBranch, setWtBranch] = useState('');
  const [wtRepoId, setWtRepoId] = useState('');
  const [sessTitle, setSessTitle] = useState('');
  const [sessWsId, setSessWsId] = useState('');
  const [sessRole, setSessRole] = useState('lead');
  const [sessRuntime, setSessRuntime] = useState('native');
  const [sessMode, setSessMode] = useState('auto');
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
  const repos = page.useRows('repository', { limit: 30 });
  const workspaces = page.useRows('workspace', { sort: 'created_at desc', limit: 80 });
  const sessions = page.useRows('session', { sort: 'updated_at desc', limit: 120 });
  const sessionWorkspaces = page.useRows('session_workspace', { limit: 240 });
  const providers = page.useRows('provider_account', { sort: 'priority asc', limit: 30 });
  const pendingApprovals = page.useRows('approval', { query: 'status = pending', sort: 'created_at desc', limit: 80 });
  const diffComments = page.useRows('diff_comment', { sort: 'created_at desc', limit: 100 });

  const sessionList = sessions.data ?? [];
  const workspaceList = workspaces.data ?? [];
  const swList = sessionWorkspaces.data ?? [];
  const providerList = providers.data ?? [];
  const repoList = repos.data ?? [];
  const pendingApprovalList = pendingApprovals.data ?? [];
  const diffCommentList = diffComments.data ?? [];

  const repoById = useMemo(() => new Map(repoList.map((r) => [r.id, r])), [repoList]);
  const workspaceById = useMemo(() => new Map(workspaceList.map((w) => [w.id, w])), [workspaceList]);

  const activeSession =
    sessionList.find((s) => String(s.id) === String(sessionParam)) ??
    sessionList.find((s) => !s.archived && s.pinned) ??
    sessionList.find((s) => !s.archived && s.status === 'awaiting_approval') ??
    sessionList.find((s) => !s.archived && s.parent_session_id == null) ??
    sessionList[0];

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
    return workspaceById.get(activeSession?.workspace_id ?? -1) ?? workspaceList[0];
  }, [scopedWorkspaceId, workspaceById, activeAttached, activeSession?.workspace_id, workspaceList]);

  const focusedRepo = repoById.get(focusedWorkspace?.repository_id ?? -1) ?? repoList[0];

  // Reset workspace scope when switching sessions if previous scope isn't attached.
  useEffect(() => {
    if (!activeSession) return;
    if (scopedWorkspaceId !== 'all' && !activeAttached.some((a) => a.workspaceId === scopedWorkspaceId)) {
      setScopedWorkspaceId(activeAttached.length > 1 ? 'all' : activeSession.workspace_id);
    }
  }, [activeSession?.id, activeAttached.length]);

  const messages = page.useRows('message', {
    query: activeSession ? `session_id = ${activeSession.id}` : 'session_id = -1',
    sort: 'created_at asc',
    limit: 120,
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
  const fleetVerifications = page.useRows('verification_run', { sort: 'created_at desc', limit: 60 });
  const routinesQuery = page.useRows('routine', { sort: 'name asc', limit: 40 });
  const routineRunsQuery = page.useRows('routine_run', { sort: 'created_at desc', limit: 60 });
  const githubPrsQuery = page.useRows('github_pr', { sort: 'updated_at desc', limit: 80 });
  const connectorsQuery = page.useRows('connector', { sort: 'provider asc', limit: 30 });
  const externalItemsQuery = page.useRows('external_item', { sort: 'updated_at desc', limit: 80 });
  const fleetMessages = page.useRows('message', { sort: 'created_at desc', limit: 200 });
  const fleetTools = page.useRows('tool_call', { sort: 'created_at desc', limit: 120 });
  const fleetProcesses = page.useRows('session_process', { limit: 60 });
  const [observeViewMode, setObserveViewMode] = useState<'split' | 'forge' | 'stream' | 'cards' | 'mesh'>('split');

  const messageList = messages.data ?? [];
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
        themeMode: look.mode === 'dark' ? 'dark' : 'light',
        diffStyle: 'unified',
        unsafeCSS: '[data-diffs-header] { display: none !important; }',
      }),
    [look.mode],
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
  const [repoHooks, setRepoHooks] = useState<{
    readonly hooks: readonly {
      readonly id: string;
      readonly event: string;
      readonly matcher?: string;
      readonly command: string;
      readonly description?: string;
      readonly enabled: boolean;
    }[];
    readonly presets: readonly {
      readonly id: string;
      readonly title: string;
      readonly description: string;
      readonly event: string;
    }[];
    readonly existsOnDisk: boolean;
    readonly lastTestMessage?: string | null;
  } | null>(null);
  const [externalSetup, setExternalSetup] = useState<{
    readonly rules: readonly {
      readonly source: string;
      readonly relativePath: string;
      readonly title: string;
      readonly preview: string;
    }[];
    readonly cliSessions: readonly {
      readonly id: string;
      readonly tool: string;
      readonly filePath: string;
      readonly title: string;
      readonly messageCount: number;
    }[];
    readonly lastMessage?: string | null;
  } | null>(null);
  const [repoPermissions, setRepoPermissions] = useState<{
    readonly allowCommands: readonly string[];
    readonly askCommands: readonly string[];
    readonly denyCommands: readonly string[];
    readonly denyPaths: readonly string[];
    readonly existsOnDisk: boolean;
  } | null>(null);
  const [worklistOpen, setWorklistOpen] = useState(false);
  const [worklistTasks, setWorklistTasks] = useState<readonly WorklistTaskUiItem[]>([]);
  const [worklistDigest, setWorklistDigest] = useState('');
  const [diffScope, setDiffScope] = useState<'working' | 'staged' | 'branch_base'>('working');
  const [scopedDiffOverride, setScopedDiffOverride] = useState<{
    readonly workspaceId: number;
    readonly scope: 'staged' | 'branch_base';
    readonly patch: string;
  } | null>(null);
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
  const [queuedPromptsBySession, setQueuedPromptsBySession] = useState<Record<number, QueuedFollowupItem[]>>({});
  const [autoVerifyBySession, setAutoVerifyBySession] = useState<Record<number, boolean>>({});
  const [autoVerifyRunning, setAutoVerifyRunning] = useState(false);
  const autoVerifyAttemptsRef = useRef<Record<number, number>>({});
  const prevRunningStateRef = useRef<Record<number, boolean>>({});
  const [worktreeHygiene, setWorktreeHygiene] = useState<WorktreeHygieneReportView | null>(null);
  const [hygieneLoading, setHygieneLoading] = useState(false);
  const [hygieneSweeping, setHygieneSweeping] = useState(false);
  const [shippingPr, setShippingPr] = useState(false);
  const [diagnosticsByWs, setDiagnosticsByWs] = useState<Record<number, DiagnosticsReportView>>({});
  const handleRunDiagnostics = async (workspaceId: number) => {
    await runAction(async () => {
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
        notify(out.output.ok ? 'good' : 'bad', out.output.summary);
      }
      return out;
    });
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
  const [optimisticTurn, setOptimisticTurn] = useState<{
    readonly sessionId: number;
    readonly prompt: string;
    readonly modelLabel: string;
    readonly startedAt: number;
  } | null>(null);
  const [turnElapsedSec, setTurnElapsedSec] = useState(0);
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

  async function runAction<T>(fn: () => Promise<T>, fallbackOk?: string): Promise<T | undefined> {
    setBusy(true);
    try {
      const outcome = (await fn()) as
        | { status?: 'applied' | 'refused' | 'closed'; output?: { message?: string }; message?: string }
        | undefined;
      if (outcome?.status === 'refused') {
        notify('bad', outcome.message || 'Command refused.');
        return undefined;
      }
      if (outcome?.status === 'closed') return undefined;
      const msg = outcome?.output?.message || outcome?.message || fallbackOk;
      if (msg) notify('good', msg);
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
    setFilesRailOpen((v) => !v);
  };

  const togglePlanMode = () => {
    if (!activeSession || busy) return;
    const isPlan = activeSession.permission_mode === 'plan';
    void runAction(() =>
      cmdSwitchModel.run(
        { id: activeSession.id },
        isPlan ? { permission_mode: 'auto', full_access: false } : { permission_mode: 'plan', full_access: false },
      ),
    );
  };

  const toggleFullAccess = () => {
    if (!activeSession || busy) return;
    const nextFull = !(activeSession.permission_mode !== 'plan' && Boolean(activeSession.full_access));
    void runAction(() =>
      cmdSwitchModel.run({ id: activeSession.id }, { permission_mode: 'auto', full_access: nextFull }),
    );
  };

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
      const startSidebarW = sidebarWidth;
      const startFilesW = filesRailWidth;
      const startBottomH = bottomHeight;
      const startStageW = workspaceStageRef.current?.offsetWidth ?? 0;
      const startChatR = chatRatio;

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
          const nextRatio = Math.min(0.72, Math.max(0.24, raw));
          setChatRatio(Number(nextRatio.toFixed(3)));
        } else if (which === 'bottom') {
          const nextH = Math.min(480, Math.max(140, startBottomH + (startY - moveEv.clientY)));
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
    if (totalChanged > 0) {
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
    if (preset === 'build') {
      setSidebarMode('wide');
      setFilesRailOpen(true);
      setShowDiffPane(true);
      setShowChatPane(true);
      setDiffStyle('unified');
      setChatRatio(0.38);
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
    hasModal: Boolean(modal),
    hasActiveSession: Boolean(activeSession),
    onCloseSettings: () => setSettingsOpen(false),
    onCloseShortcuts: () => setShortcutsOpen(false),
    onCloseDoctor: () => setDoctorOpen(false),
    onCloseQuickOpen: () => setQuickOpenOpen(false),
    onCloseInbox: () => setInboxOpen(false),
    onCloseModal: () => setModal(null),
    onToggleShortcuts: () => setShortcutsOpen((v) => !v),
    onTogglePlanMode: togglePlanMode,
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

  // Seed default modal selections.
  useEffect(() => {
    if (!wtRepoId && repoList[0]) setWtRepoId(String(repoList[0].id));
    if (!sessWsId && focusedWorkspace) setSessWsId(String(focusedWorkspace.id));
    if (!sessProviderId && providerList[0]) setSessProviderId(String(providerList[0].id));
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

  const draftSessionIds = useMemo(() => {
    const ids = new Set<number>();
    for (const [k, v] of Object.entries(draftsBySession)) {
      const n = Number(k);
      if (Number.isFinite(n) && v.trim().length > 0) ids.add(n);
    }
    return ids;
  }, [draftsBySession]);

  // Hydrate composer draft when switching sessions.
  useEffect(() => {
    const sid = activeSession?.id ?? null;
    if (sid === lastDraftSessionIdRef.current) return;
    lastDraftSessionIdRef.current = sid;
    setComposerText(sid != null ? draftsBySession[String(sid)] ?? '' : '');
  }, [activeSession?.id]);

  // Persist composer draft per session to localStorage so switching threads or reloading never loses text.
  useEffect(() => {
    const sid = activeSession?.id;
    if (sid == null || lastDraftSessionIdRef.current !== sid) return;
    setDraftsBySession((prev) => {
      const currentSaved = prev[String(sid)] ?? '';
      if (currentSaved === composerText) return prev;
      const next = updateDraftMap(prev, sid, composerText);
      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota failures
      }
      return next;
    });
  }, [activeSession?.id, composerText]);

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

  const activeFileAnnotations = useMemo<CodeAnnotation[]>(() => {
    if (!loadedFile) return [];
    return diffCommentList
      .filter((c) => c.workspace_id === loadedFile.workspaceId && c.file_path === loadedFile.path)
      .map((c) => ({
        id: String(c.id),
        line: c.line_number,
        author: c.body.startsWith('[GH @') ? 'GitHub' : c.status,
        body: c.body,
      }));
  }, [diffCommentList, loadedFile]);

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
        sessionTitle: s?.title,
        input: parsed.input,
        createdAt: String(a.created_at),
      };
    });
    const fromStream = streamStateToApprovals(stream, {
      sessionId: activeSession ? String(activeSession.id) : undefined,
      agentLabel: activeSession?.title,
    });
    const seen = new Set(fromDb.map((x) => x.id));
    return [...fromDb, ...fromStream.filter((x) => !seen.has(x.id))];
  }, [pendingApprovalList, sessionList, stream, activeSession?.id, activeSession?.title]);

  const activeSessionApprovals = useMemo(
    () =>
      pendingApprovalList
        .filter((a) => a.session_id === activeSession?.id)
        .map((a) => ({
          id: String(a.id),
          tool: a.tool_name,
          summary: summarizeApprovalPreview(a.tool_name, a.command_preview).summary,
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

  function handleOpenThreadRawFileRef(rawRef: string) {
    const parsed = extractFileRefFromCodeSpan(rawRef);
    if (parsed) {
      handleOpenThreadFileRef(parsed.path, parsed.line);
      return;
    }
    handleOpenThreadFileRef(rawRef);
  }

  function handleOpenThreadFileRef(filePath: string, line?: number) {
    const normalized = filePath.replace(/^\.\//, '');
    const matchedPatch = multiRepoFilePatches.find(
      (p) => p.path === normalized || p.path.endsWith(`/${normalized}`),
    );
    setMainTab('workspace');
    setShowDiffPane(true);
    if (matchedPatch && !line) {
      setScopedWorkspaceId(matchedPatch.workspaceId);
      setReviewPane('diff');
      setSelectedDiffFile(matchedPatch.key);
      setDiffShowAllStacked(false);
      notify('info', `Focused ${matchedPatch.path} in Diff`);
      return;
    }
    const targetWsId = matchedPatch?.workspaceId ?? focusedWorkspace?.id;
    const resolvedPath = matchedPatch?.path ?? normalized;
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
    const doctorByKey = new Map((doctorReport?.items ?? []).map((c) => [c.id, c.status]));
    return providerList.map((p) => {
      const prov = p.provider.toLowerCase();
      let readiness = p.status === 'rate_limited' ? 'cooling' : p.status;
      if (p.status === 'ready') {
        if (prov === 'anthropic') {
          readiness = doctorByKey.get('env_anthropic') === 'ready' ? 'ready' : 'sign-in needed';
        } else if (prov === 'openai') {
          readiness = doctorByKey.get('env_openai') === 'ready' ? 'ready' : 'sign-in needed';
        } else if (prov === 'google') {
          readiness = doctorByKey.get('env_gemini') === 'ready' ? 'ready' : 'sign-in needed';
        } else if (prov === 'acp_claude' || prov === 'cli_claude') {
          readiness = doctorByKey.get('acp_claude') === 'ready' ? 'ready' : 'sign-in needed';
        } else if (prov === 'acp_codex' || prov === 'cli_codex') {
          readiness = doctorByKey.get('acp_codex') === 'ready' ? 'ready' : 'sign-in needed';
        } else if (prov === 'acp_gemini') {
          readiness = doctorByKey.get('acp_gemini') === 'ready' ? 'ready' : 'sign-in needed';
        } else {
          readiness = 'ready';
        }
      }
      return {
        id: String(p.id),
        label: p.name.replace(/\s*\([^)]*\)\s*/g, '').trim() || p.name,
        badge: readiness,
        disabled: p.status === 'disabled',
      };
    });
  }, [providerList, doctorReport]);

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
    const deepIds = deepSearchHits ? new Set(deepSearchHits.map((h) => h.session_id)) : null;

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
      if (deepIds?.has(s.id)) return true;
      const attached = attachedBySession.get(s.id) ?? [];
      const repoText = attached.map((a) => `${a.alias} ${a.branch}`).join(' ').toLowerCase();
      return (
        s.title.toLowerCase().includes(q) ||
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
  }, [sessionList, sidebarQuery, deepSearchHits, attachedBySession, selectedProjectId, workspaceById]);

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

  async function handleDeepSessionSearch() {
    if (!activeSession) return;
    setDeepSearching(true);
    try {
      const outcome = await cmdSearchSessions.run(
        { id: activeSession.id },
        {
          ...(sidebarQuery.trim() ? { query: sidebarQuery.trim() } : {}),
          status: 'all',
          include_archived: true,
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        setDeepSearchHits(outcome.output.hits);
        if (outcome.output.hits.some((h) => h.archived)) {
          setCollapsedTreeNodes((prev) => ({ ...prev, 'section:archived': false }));
        }
        notify('info', `Searched all sessions & transcripts: ${outcome.output.total} match(es).`);
      }
    } finally {
      setDeepSearching(false);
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

  async function handleSearchCode(rawQuery: string, overrideScope?: SearchScopeMode) {
    const q = rawQuery.trim();
    if (!q || !activeSession) return;
    const effectiveScope = overrideScope ?? searchScope;
    setSearchLoading(true);
    try {
      if (effectiveScope === 'semantic') {
        const repoId = focusedRepo?.id ?? repoList[0]?.id;
        if (!repoId) {
          notify('bad', 'No repository selected for semantic codebase search.');
          return;
        }
        const outcome = await cmdQueryCodeIntelligence.run(
          { id: repoId },
          { action: 'semantic_search', query: q, limit: 15 },
        );
        if (outcome.status === 'applied' && outcome.output) {
          try {
            setSemanticHits(JSON.parse(outcome.output.results_json) as readonly SemanticHitUi[]);
          } catch {
            setSemanticHits([]);
          }
          try {
            setSemanticStats(JSON.parse(outcome.output.stats_json) as SemanticIndexStatsUi);
          } catch {
            setSemanticStats(null);
          }
          setSearchMeta({
            total: outcome.output.total,
            truncated: false,
            label: 'semantic index (BM25 + symbols + import graph)',
          });
        } else if (outcome.status === 'refused') {
          notify('bad', outcome.message);
        }
        return;
      }

      if (effectiveScope === 'history') {
        const outcome = await cmdSearchUnifiedHistory.run({ id: activeSession.id }, { query: q, limit: 40 });
        if (outcome.status === 'applied' && outcome.output) {
          try {
            setHistoryHits(JSON.parse(outcome.output.hits_json) as typeof historyHits);
          } catch {
            setHistoryHits([]);
          }
          setSearchMeta({
            total: outcome.output.total,
            truncated: outcome.output.total > 40,
            label: 'unified history (sessions, transcripts, comments, terminals, connectors)',
          });
        } else if (outcome.status === 'refused') {
          notify('bad', outcome.message);
        }
        return;
      }

      const inputPayload: {
        query: string;
        max_hits: number;
        regex?: boolean;
        case_sensitive?: boolean;
        glob?: string;
        scope?: string;
      } = {
        query: q,
        max_hits: 90,
        scope: effectiveScope,
      };
      if (searchRegex) inputPayload.regex = true;
      if (searchCaseSensitive) inputPayload.case_sensitive = true;
      if (searchGlob.trim()) inputPayload.glob = searchGlob.trim();

      const outcome = await cmdSearchSessionWorkspaces.run({ id: activeSession.id }, inputPayload);
      if (outcome.status === 'applied' && outcome.output) {
        setSearchHits(
          outcome.output.hits.map((h) => ({
            workspaceId: h.workspace_id,
            repositoryId: h.repository_id,
            repoAlias: shortRepoLabel(h.repo_alias),
            attached: h.attached,
            path: h.path,
            line: h.line,
            column: h.column,
            preview: h.preview,
          })),
        );
        setSearchMeta({
          total: outcome.output.total_matches,
          truncated: outcome.output.truncated,
          label: `${outcome.output.repos_searched} ${effectiveScope === 'all_registered' ? 'registered' : 'attached'} repo(s) via ${outcome.output.engine}`,
        });
      } else if (outcome.status === 'refused') {
        notify('bad', outcome.message);
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleInspectSymbolDefinition(symbolName: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId || !symbolName.trim()) return;
    setInspectSymbolLoading(true);
    try {
      const outcome = await cmdQueryCodeIntelligence.run(
        { id: repoId },
        {
          action: 'resolve_symbol',
          symbol_name: symbolName.trim(),
          ...(loadedFile?.path ? { from_file: loadedFile.path } : {}),
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const defs = JSON.parse(outcome.output.definitions_json) as readonly SymbolDefinitionUi[];
        if (defs.length > 0) {
          setInspectedSymbol(defs[0]!);
        } else {
          setInspectedSymbol(null);
          notify('info', `No indexed definition found for ${symbolName}; try Find Refs.`);
        }
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      setInspectSymbolLoading(false);
    }
  }

  async function handleSymbolRename(oldName: string, newName: string, apply: boolean) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    try {
      const outcome = await cmdManageLspIntelligence.run(
        { id: repoId },
        {
          action: apply ? 'rename_apply' : 'rename_preview',
          symbol_name: oldName,
          new_name: newName,
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const parsed = JSON.parse(outcome.output.rename_json) as SymbolRenamePreviewUi;
        setRenamePreview(apply ? null : parsed);
        notify('good', outcome.output.message);
        if (apply && focusedWorkspace && loadedFile?.path) {
          setInspectedSymbol(null);
          void loadWorkspaceFile(focusedWorkspace.id, loadedFile.path);
        }
      } else if (outcome.status === 'refused') {
        notify('bad', outcome.message);
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRequestInlineComplete() {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId || !loadedFile) return;
    const text = draftFileContent;
    try {
      const outcome = await cmdManageLspIntelligence.run(
        { id: repoId },
        {
          action: 'inline_complete',
          file_path: loadedFile.path,
          content: text.slice(-30_000),
          cursor_offset: Math.min(text.length, 30_000),
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const parsed = JSON.parse(outcome.output.completion_json) as InlineCompletionUi & { ok?: boolean };
        if (parsed?.ok && parsed.insertText) {
          setInlineCompletion({ insertText: parsed.insertText, label: parsed.label, source: parsed.source });
        } else {
          setInlineCompletion(null);
          notify('info', 'No inline completion available at the end of the current draft.');
        }
      }
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err));
    }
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
    const activeProc =
      sessionProcessList.find((p) => p.id === selectedProcessId) ??
      sessionProcessList.find((p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port));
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

  async function handleComposerSubmit(raw: string) {
    if (!activeSession) {
      notify('bad', 'Select or start a session first.');
      return;
    }
    const text = raw.trim();
    if (!text) return;

    if (text === '/plan' || text.startsWith('/plan ')) {
      setComposerText('');
      await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, { permission_mode: 'plan', full_access: false }));
      return;
    }
    if (text === '/sandbox' || text.startsWith('/sandbox ') || text === '/auto' || text.startsWith('/auto ')) {
      setComposerText('');
      await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, { permission_mode: 'auto', full_access: false }));
      return;
    }
    if (text === '/full-access' || text.startsWith('/full-access ')) {
      setComposerText('');
      await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, { permission_mode: 'auto', full_access: true }));
      return;
    }
    if (text === '/ask' || text.startsWith('/ask ')) {
      setComposerText('');
      await runAction(() => cmdSwitchModel.run({ id: activeSession.id }, { permission_mode: 'ask', full_access: false }));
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

    const attachmentContext =
      attachments.length > 0
        ? `\n\nAttached code snippets:\n${attachments
            .map((a) => `- ${a.label}${a.text ? `\n\`\`\`\n${a.text}\n\`\`\`` : ''}`)
            .join('\n')}`
        : '';
    const imageContext =
      imageAttachments.length > 0
        ? `\n\nAttached screenshots/images (${imageAttachments.length}):\n${imageAttachments
            .map((img) => `- ${img.label} (${img.mimeType}, ${Math.max(1, Math.round(img.sizeBytes / 1024))} KB)`)
            .join('\n')}`
        : '';
    const fullText = `${text}${attachmentContext}${imageContext}`.trim();

    setComposerText('');
    setAttachments([]);
    setImageAttachments([]);
    // Smart auto-steer: if the agent is actively running, sending steers mid-flight!
    if (activeSession.status === 'running' || isStreamingTurn) {
      await runAction(() => cmdSteerSession.run({ id: activeSession.id }, { directive: fullText }));
    } else {
      const activeModelLabel =
        activeSession.model_override ||
        modelOptions.find((m) => Number(m.id) === activeSession.provider_account_id)?.label ||
        'assistant';
      setOptimisticTurn({
        sessionId: activeSession.id,
        prompt: fullText,
        modelLabel: activeModelLabel,
        startedAt: Date.now(),
      });
      setTurnElapsedSec(0);
      try {
        await runAction(() => cmdSendPrompt.run({ id: activeSession.id }, { prompt: fullText }));
      } finally {
        setOptimisticTurn(null);
        setTurnElapsedSec(0);
      }
    }
  }

  async function handleCancelActiveTurn() {
    if (!activeSession) return;
    const out = await cmdCancelTurn.run({ id: activeSession.id }, {});
    if (out.status === 'applied') {
      notify('info', out.output?.message || 'Cancelled active turn.');
    }
    setOptimisticTurn(null);
    setTurnElapsedSec(0);
  }

  async function handleRunDoctor(silent = false) {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setDoctorLoading(true);
    try {
      const out = await cmdInspectEnvironmentDoctor.run({ id: targetRepoId }, {});
      if (out.status === 'applied' && out.output?.report_json) {
        try {
          setDoctorReport(JSON.parse(out.output.report_json) as EnvironmentDoctorViewReport);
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
    if (!optimisticTurn) {
      setTurnElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setTurnElapsedSec(Math.max(0, (Date.now() - optimisticTurn.startedAt) / 1000));
    }, 200);
    return () => window.clearInterval(id);
  }, [optimisticTurn]);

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

  function handleExportSessionMarkdown() {
    if (!activeSession) return;
    const md = buildSessionMarkdownExport({
      title: activeSession.title,
      branch: focusedWorkspace?.branch ?? 'main',
      model: activeSession.model_override || 'taksal-local',
      tokensUsed: activeSession.tokens_used ?? 0,
      messages: messageList.map((m) => ({
        role: m.role,
        content: m.content,
        model_used: m.model_used,
        created_at: String(m.created_at ?? ''),
      })),
    });
    const slug = activeSession.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `session-${activeSession.id}`;
    triggerTextDownload(`${slug}.md`, md, 'text/markdown;charset=utf-8');
    notify('good', `Exported ${slug}.md (${messageList.length} message(s)).`);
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
    if (!activeSession || !text.trim()) return;
    const item: QueuedFollowupItem = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: text.trim(),
    };
    setQueuedPromptsBySession((prev) => ({
      ...prev,
      [activeSession.id]: [...(prev[activeSession.id] ?? []), item].slice(0, 8),
    }));
    notify('info', 'Queued follow-up — will run automatically when the active turn finishes.');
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

  const handleSteerQueuedFollowup = (id: string) => {
    if (!activeSession) return;
    const list = queuedPromptsBySession[activeSession.id] ?? [];
    const target = list.find((q) => q.id === id);
    if (!target) return;
    handleRemoveQueuedFollowup(id);
    void runAction(() => cmdSteerSession.run({ id: activeSession.id }, { directive: target.text }));
  };

  // Wave 1 & Wave 2: On active turn settle (running -> idle), auto-dispatch queued follow-up OR run Auto-Verify self-heal (max 2 retries).
  useEffect(() => {
    if (!activeSession) return;
    const sid = activeSession.id;
    const nowRunning = activeSession.status === 'running';
    const wasRunning = Boolean(prevRunningStateRef.current[sid]);
    prevRunningStateRef.current[sid] = nowRunning;

    if (!wasRunning || nowRunning || busy) return;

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

    // 1. Queued follow-ups take priority when the turn finishes cleanly.
    const queue = queuedPromptsBySession[sid] ?? [];
    if (queue.length > 0) {
      const [nextItem, ...rest] = queue;
      setQueuedPromptsBySession((prev) => ({ ...prev, [sid]: rest }));
      if (nextItem) {
        autoVerifyAttemptsRef.current[sid] = 0;
        notify('info', `Running queued follow-up: "${nextItem.text.slice(0, 64)}"`);
        void handleComposerSubmit(nextItem.text);
      }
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

  async function handleLoadRepoPermissions() {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const out = await cmdManageRepoPermissions.run({ id: repoId }, { action: 'get' });
    if (out.status === 'applied' && out.output) {
      try {
        const parsed = JSON.parse(out.output.policy_json) as {
          allowCommands?: string[];
          askCommands?: string[];
          denyCommands?: string[];
          denyPaths?: string[];
        };
        setRepoPermissions({
          allowCommands: parsed.allowCommands ?? [],
          askCommands: parsed.askCommands ?? [],
          denyCommands: parsed.denyCommands ?? [],
          denyPaths: parsed.denyPaths ?? [],
          existsOnDisk: out.output.exists_on_disk,
        });
      } catch {
        // ignore malformed policy json
      }
    }
  }

  async function handleSaveRepoPermissions(patch: {
    readonly allowCsv: string;
    readonly askCsv: string;
    readonly denyCsv: string;
    readonly denyPathsCsv: string;
  }) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageRepoPermissions.run(
        { id: repoId },
        {
          action: 'save',
          allow_csv: patch.allowCsv,
          ask_csv: patch.askCsv,
          deny_csv: patch.denyCsv,
          deny_paths_csv: patch.denyPathsCsv,
        },
      );
      if (out.status === 'applied' && out.output) {
        notify('good', out.output.message);
        void handleLoadRepoPermissions();
      }
      return out;
    });
  }

  async function handleLoadRepoHooks(lastTestMessage?: string | null) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const out = await cmdManageRepoHooks.run({ id: repoId }, { action: 'get' });
    if (out.status === 'applied' && out.output) {
      try {
        const hooks = JSON.parse(out.output.hooks_json) as NonNullable<typeof repoHooks>['hooks'];
        const presets = JSON.parse(out.output.presets_json) as NonNullable<typeof repoHooks>['presets'];
        setRepoHooks({
          hooks: Array.isArray(hooks) ? hooks : [],
          presets: Array.isArray(presets) ? presets : [],
          existsOnDisk: out.output.exists_on_disk,
          lastTestMessage: lastTestMessage ?? null,
        });
      } catch {
        // ignore parse error
      }
    }
    void handleLoadRemoteRunners();
  }

  async function handleLoadRemoteRunners(lastMessage?: string | null) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const out = await cmdManageAutoFixAndRunners.run({ id: repoId }, { action: 'snapshot' });
    if (out.status === 'applied' && out.output) {
      try {
        const runners = JSON.parse(out.output.runners_json) as NonNullable<typeof remoteRunnersState>['runners'];
        const docker = JSON.parse(out.output.docker_json) as {
          dockerInstalled?: boolean;
          daemonReachable?: boolean;
          note?: string;
        };
        setRemoteRunnersState({
          runners: Array.isArray(runners) ? runners : [],
          dockerInstalled: Boolean(docker?.dockerInstalled),
          dockerDaemonReachable: Boolean(docker?.daemonReachable),
          dockerNote: docker?.note ?? '',
          lastMessage: lastMessage ?? null,
        });
      } catch {
        // ignore malformed json
      }
    }
  }

  async function handleSaveRemoteRunner(input: {
    name: string;
    host: string;
    user: string;
    port: number;
    remoteWorkdir: string;
  }) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageAutoFixAndRunners.run(
        { id: repoId },
        {
          action: 'save_runner',
          runner_name: input.name,
          host: input.host,
          ssh_user: input.user,
          port: input.port,
          remote_workdir: input.remoteWorkdir,
        },
      );
      if (out.status === 'applied' && out.output) {
        notify('good', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveRemoteRunner(name: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageAutoFixAndRunners.run(
        { id: repoId },
        { action: 'remove_runner', runner_name: name },
      );
      if (out.status === 'applied' && out.output) {
        notify('info', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handleProbeRemoteRunner(name: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageAutoFixAndRunners.run(
        { id: repoId },
        { action: 'probe_runner', runner_name: name },
      );
      if (out.status === 'applied' && out.output) {
        notify(out.output.ok ? 'good' : 'info', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handlePlanPrAutoFix(pr: {
    readonly id: number;
    readonly repository_id?: number | null;
    readonly repo_slug: string;
    readonly pr_number: number;
    readonly threads_json: string | null;
  }) {
    const repoId = pr.repository_id ?? focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageAutoFixAndRunners.run(
        { id: repoId },
        {
          action: 'plan_pr_autofix',
          pr_number: pr.pr_number,
          repo_slug: pr.repo_slug,
          threads_json: pr.threads_json ?? '[]',
        },
      );
      if (out.status === 'applied' && out.output) {
        try {
          const plan = JSON.parse(out.output.autofix_plan_json) as { scopedPrompt?: string };
          if (plan?.scopedPrompt) {
            setComposerText(plan.scopedPrompt);
            setMainTab('workspace');
            setShowChatPane(true);
          }
        } catch {
          // ignore
        }
        notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleInstallHookPreset(presetId: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageRepoHooks.run({ id: repoId }, { action: 'install_preset', preset_id: presetId });
      if (out.status === 'applied' && out.output) {
        notify('good', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveHook(hookId: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageRepoHooks.run({ id: repoId }, { action: 'remove', hook_id: hookId });
      if (out.status === 'applied' && out.output) {
        notify('info', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleTestHooks(event: 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop' | 'SubagentStop') {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageRepoHooks.run({ id: repoId }, { action: 'test', event, tool_name: 'write_file' });
      if (out.status === 'applied' && out.output) {
        notify('info', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleScanExternalSetup(lastMessage?: string | null) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const out = await cmdImportExternalSetup.run({ id: repoId }, { action: 'scan' });
    if (out.status === 'applied' && out.output) {
      try {
        const rules = JSON.parse(out.output.rules_json) as NonNullable<typeof externalSetup>['rules'];
        const cliSessions = JSON.parse(out.output.cli_sessions_json) as NonNullable<typeof externalSetup>['cliSessions'];
        setExternalSetup({
          rules: Array.isArray(rules) ? rules : [],
          cliSessions: Array.isArray(cliSessions) ? cliSessions : [],
          lastMessage: lastMessage ?? null,
        });
      } catch {
        // ignore parse error
      }
    }
  }

  async function handleImportExternalRules() {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdImportExternalSetup.run({ id: repoId }, { action: 'import_rules', target_store: 'both' });
      if (out.status === 'applied' && out.output) {
        notify('good', out.output.message);
        void handleScanExternalSetup(out.output.message);
      }
      return out;
    });
  }

  async function handleImportCliSession(filePath: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdImportExternalSetup.run({ id: repoId }, { action: 'import_cli_session', cli_session_path: filePath });
      if (out.status === 'applied' && out.output) {
        notify('good', out.output.message);
        void handleScanExternalSetup(out.output.message);
      }
      return out;
    });
  }

  async function handleRunAgentMesh(
    input: Parameters<typeof cmdManageAgentMesh.run>[1],
    options?: { readonly silent?: boolean },
  ) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const exec = async () => {
      const out = await cmdManageAgentMesh.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output) {
        try {
          const leases = JSON.parse(out.output.leases_json) as ClusterMeshState['leases'];
          const mailbox = JSON.parse(out.output.mailbox_json) as ClusterMeshState['mailbox'];
          const mergeQueue = JSON.parse(out.output.merge_queue_json) as ClusterMeshState['mergeQueue'];
          setMeshState({
            leases: Array.isArray(leases) ? leases : [],
            mailbox: Array.isArray(mailbox) ? mailbox : [],
            mergeQueue: Array.isArray(mergeQueue) ? mergeQueue : [],
            lastMessage: out.output.message,
          });
          if (!options?.silent) {
            notify(out.output.conflict ? 'bad' : 'good', out.output.message);
          }
        } catch {
          // ignore malformed json
        }
      }
      return out;
    };
    if (options?.silent) {
      await exec();
      if (input?.action === 'snapshot') {
        void handleLivingSpecSteering({ action: 'snapshot' }, { silent: true });
      }
    } else {
      await runAction(exec);
    }
  }

  async function handleLivingSpecSteering(
    input: NonNullable<Parameters<typeof cmdManageLivingSpec.run>[1]>,
    options?: { readonly silent?: boolean },
  ) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const payload = {
      ...input,
      ...(activeSession && !input.session_id ? { session_id: activeSession.id } : {}),
    };
    const exec = async () => {
      const out = await cmdManageLivingSpec.run({ id: repoId }, payload);
      if (out.status === 'applied' && out.output) {
        try {
          setLivingSpecState(JSON.parse(out.output.spec_json) as LivingSpecUiState);
        } catch {
          // ignore
        }
        try {
          setSteeringNotesState(JSON.parse(out.output.steering_json) as typeof steeringNotesState);
        } catch {
          // ignore
        }
        if (!options?.silent) notify('good', out.output.message);
      }
      return out;
    };
    if (options?.silent) {
      await exec();
    } else {
      await runAction(exec);
    }
  }

  useEffect(() => {
    if (mainTab !== 'observe') return;
    void handleRunAgentMesh({ action: 'snapshot' }, { silent: true });
  }, [mainTab, observeViewMode, focusedRepo?.id]);

  useEffect(() => {
    if (!settingsOpen) return;
    void handleLoadRepoPermissions();
    void handleLoadRepoHooks();
    void handleScanExternalSetup();
  }, [settingsOpen, focusedRepo?.id]);

  async function handleOpenWorklist() {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    setWorklistOpen(true);
    const out = await cmdManageWorklistTasks.run({ id: repoId }, { action: 'list' });
    if (out.status === 'applied' && out.output) {
      try {
        setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
      } catch {
        setWorklistTasks([]);
      }
      setWorklistDigest(out.output.digest_markdown || '');
    }
  }

  async function handleAddWorklistTask(input: { readonly title: string; readonly prompt: string; readonly branch?: string }) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageWorklistTasks.run(
        { id: repoId },
        { action: 'add', title: input.title, prompt: input.prompt, ...(input.branch ? { branch: input.branch } : {}) },
      );
      if (out.status === 'applied' && out.output) {
        try {
          setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
        } catch {
          // keep current
        }
        setWorklistDigest(out.output.digest_markdown || '');
        notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveWorklistTask(taskId: string) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    await runAction(async () => {
      const out = await cmdManageWorklistTasks.run({ id: repoId }, { action: 'remove', task_id: taskId });
      if (out.status === 'applied' && out.output) {
        try {
          setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
        } catch {
          // keep current
        }
        setWorklistDigest(out.output.digest_markdown || '');
      }
      return out;
    });
  }

  async function handleUpdateWorklistStatus(taskId: string, status: WorklistTaskUiItem['status']) {
    const repoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!repoId) return;
    const out = await cmdManageWorklistTasks.run({ id: repoId }, { action: 'update_status', task_id: taskId, status });
    if (out.status === 'applied' && out.output) {
      try {
        setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
      } catch {
        // ignore
      }
      setWorklistDigest(out.output.digest_markdown || '');
    }
  }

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
    const match =
      sessionProcessList.find((p) => p.id === selectedProcessId) ??
      sessionProcessList.find((p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port)) ??
      sessionProcessList.find((p) => Boolean(p.preview_url || p.port));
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
      .slice(0, 12)
      .map((s) => ({ id: s.id, title: s.title, status: s.status })),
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
    onJumpSession: (sessionId) => {
      setSessionParam(sessionId);
      setMainTab('workspace');
      setShowChatPane(true);
    },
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
      openNewSession: () => setModal('session'),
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

  const isStreamingTurn =
    stream.turnStatus === 'streaming' ||
    (stream.status === 'streaming' &&
      (Boolean(stream.text) || Boolean(stream.reasoning) || stream.toolCalls.length > 0));
  const runningCount = sessionList.filter((s) => !s.archived && s.status === 'running').length;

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
      filesRailOpen={filesRailOpen}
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
      onOpenFilesRail={() => setFilesRailOpen(true)}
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
          const runningWeb =
            sessionProcessList.find((p) => p.id === selectedProcessId && (p.preview_url || p.port)) ??
            sessionProcessList.find((p) => (p.status === 'healthy' || p.status === 'running') && (p.preview_url || p.port));
          if (runningWeb) {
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

  // Reusable Pierre Diff list + inline review comments panel.
  const renderPierreDiffContent = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Wave 42.2 — Auto-Rebase Drift Banner */}
      {focusedWorkspace && activeBranchSnapshot && activeBranchSnapshot.behindBase > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '8px 12px',
            borderRadius: 'var(--radius)',
            border: '1px solid color-mix(in srgb, var(--status-warning) 38%, var(--line))',
            background: 'color-mix(in srgb, var(--status-warning) 8%, var(--surface))',
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
            <span>
              <strong>{activeBranchSnapshot.behindBase} commit{activeBranchSnapshot.behindBase === 1 ? '' : 's'} behind</strong>{' '}
              <code>{activeBranchSnapshot.baseBranch}</code>
              {activeBranchSnapshot.aheadBase > 0 && ` (↑${activeBranchSnapshot.aheadBase} ahead)`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => void handleOpenBranchDrawer()}
            >
              Branches
            </button>
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11.5, height: 24, padding: '0 10px' }}
              disabled={branchBusyOp === 'rebase_base'}
              onClick={() => void handleRunBranchStashOp('rebase_base')}
            >
              {branchBusyOp === 'rebase_base' ? 'Rebasing…' : `Rebase onto ${activeBranchSnapshot.baseBranch}`}
            </button>
          </div>
        </div>
      )}

      {/* Wave 42.4 — Daily & Per-Repo Spend Cap Alert Banner */}
      {spendBudget.status !== 'ok' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '7px 12px',
            borderRadius: 'var(--radius)',
            border: `1px solid color-mix(in srgb, ${spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)'} 42%, var(--line))`,
            background: `color-mix(in srgb, ${spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)'} 8%, var(--surface))`,
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span
              className="tk-dot"
              style={{ background: spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)' }}
            />
            <span className="tk-num">{spendBudget.headline}</span>
          </div>
          <button
            type="button"
            className="tk-ghost tk-ghost-xs"
            onClick={() => setSettingsOpen(true)}
          >
            Spend Caps
          </button>
        </div>
      )}

      {/* Wave 42.1 — Batched Local Diff -> GitHub PR Review Draft Tray */}
      {prDraftComments.length > 0 && (
        <div
          style={{
            border: '1px solid color-mix(in srgb, var(--accent) 45%, var(--line))',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <strong style={{ fontSize: 12 }}>
                GitHub PR Review Draft ({prDraftComments.length} comment{prDraftComments.length === 1 ? '' : 's'})
              </strong>
              {matchingOpenPrForBranch && (
                <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                  {matchingOpenPrForBranch.repo_slug}#{matchingOpenPrForBranch.pr_number}
                </span>
              )}
            </div>
            <button
              type="button"
              className="tk-ghost tk-ghost-xs"
              onClick={() => setPrDraftComments([])}
            >
              Clear Draft
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {prDraftComments.map((c) => (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 6,
                  background: 'var(--raised)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <code style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--accent)' }}>
                    {c.file}:{c.line}
                  </code>{' '}
                  <span style={{ color: 'var(--ink)' }}>{c.body}</span>
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-xs"
                  aria-label="Remove drafted PR comment"
                  onClick={() => setPrDraftComments((prev) => prev.filter((item) => item.id !== c.id))}
                >
                  <UiIcon name="close" size={10} />
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ width: 165 }}>
              <Select
                label="Review event"
                labelHidden
                value={prDraftEvent}
                onValueChange={(v) => setPrDraftEvent(v as 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES')}
                options={[
                  { value: 'COMMENT', label: 'Comment' },
                  { value: 'APPROVE', label: 'Approve' },
                  { value: 'REQUEST_CHANGES', label: 'Request Changes' },
                ]}
              />
            </div>
            <div style={{ flex: '1 1 200px', minWidth: 160 }}>
              <TextField
                label="Review summary"
                labelHidden
                value={prDraftSummary}
                onValueChange={setPrDraftSummary}
                placeholder="Optional top-level PR review summary…"
              />
            </div>
            <button
              type="button"
              className="tk-primary-cta"
              disabled={submittingPrDraft || !matchingOpenPrForBranch}
              onClick={() => void handleSubmitLocalPrReviewDraft()}
            >
              {submittingPrDraft
                ? 'Submitting…'
                : matchingOpenPrForBranch
                  ? `Submit PR #${matchingOpenPrForBranch.pr_number} Review`
                  : 'Sync PR to Submit'}
            </button>
          </div>
        </div>
      )}

      {pendingComment && (
        <div
          style={{
            border: '1px solid var(--accent)',
            borderRadius: 'var(--radius)',
            padding: 12,
            background: 'var(--raised)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <strong style={{ color: 'var(--accent)' }}>
              Review comment on {pendingComment.file}:{pendingComment.line}
            </strong>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              aria-label="Dismiss comment editor"
              onClick={() => {
                setPendingComment(null);
                setCommentBody('');
              }}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>
          {pendingComment.code && (
            <code
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 11,
                padding: '4px 8px',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pendingComment.code}
            </code>
          )}
          <TextArea
            label="Review comment"
            labelHidden
            value={commentBody}
            onValueChange={setCommentBody}
            rows={2}
            placeholder="Describe the change you want the agent to make on this line…"
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={commentBody.trim().length < 2}
              onClick={() => {
                setPrDraftComments((prev) => [
                  ...prev,
                  {
                    id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    file: pendingComment.file,
                    line: pendingComment.line,
                    body: commentBody.trim(),
                  },
                ]);
                setPendingComment(null);
                setCommentBody('');
                notify('good', `Added ${pendingComment.file}:${pendingComment.line} to GitHub PR Review draft.`);
              }}
            >
              + Draft PR Comment
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={commentBody.trim().length < 2}
              onClick={() => {
                const snippet = `- \`${pendingComment.file}:${pendingComment.line}\`: ${commentBody.trim()}`;
                setComposerText((prev) => (prev.trim() ? `${prev.trim()}\n${snippet}` : snippet));
                setPendingComment(null);
                setCommentBody('');
                notify('good', `Queued review note for ${pendingComment.file}:${pendingComment.line} in composer.`);
              }}
            >
              Queue in Composer
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={busy || commentBody.trim().length < 2}
              onClick={() => void handleSubmitLineComment(false)}
            >
              Save Open
            </button>
            <button
              type="button"
              className="tk-primary-cta"
              disabled={busy || commentBody.trim().length < 2}
              onClick={() => void handleSubmitLineComment(true)}
            >
              Send to Agent
            </button>
          </div>
        </div>
      )}

      {multiRepoFilePatches.length === 0 ? (
        <div
          style={{
            padding: '24px 22px',
            border: '1px dashed var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                Clean working tree · {scopedWorkspaceId === 'all' ? 'attached repos' : focusedWorkspace?.branch ?? 'workspace'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                No uncommitted diffs yet. Kick off your first workflow in one click:
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="tk-btn-secondary"
                onClick={() => {
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setFilesRailOpen(true);
                  setReviewPane('code');
                  if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id);
                }}
              >
                Browse &amp; Edit Code
              </button>
              {focusedWorkspace && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4111';
                    void runAction(async () => {
                      const res = await cmdWriteMcpConfigToRepo.run(
                        { id: focusedWorkspace.id },
                        { base_url: origin },
                      );
                      await handleSyncSkills();
                      return res;
                    });
                  }}
                >
                  Write .mcp.json
                </button>
              )}
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                onClick={() => {
                  setMainTab('workspace');
                  setShowChatPane(true);
                }}
              >
                Prompt Agent
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            {[
              {
                key: 'spec',
                tag: 'SPEC & VERIFY',
                title: 'Scan Repo & Generate SPEC.md',
                desc: 'Inspect the repository structure and draft a verification-ready SPEC.md with build & test checks.',
                disabled: busy || !activeSession,
                onClick: () => {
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
                },
              },
              {
                key: 'github',
                tag: 'GITHUB COCKPIT',
                title: 'Sync GitHub PRs & CI',
                desc: 'Pull open PRs, review queue items, and GitHub Actions check rollups directly into Taksal.',
                disabled: busy || !focusedRepo,
                onClick: () => {
                  if (!focusedRepo) return;
                  setMainTab('github');
                  void runAction(() => cmdSyncGithubCockpit.run({ id: focusedRepo.id }, {}));
                },
              },
              {
                key: 'connectors',
                tag: 'CONNECTORS HUB',
                title: 'Start from Jira / Slack',
                desc: 'Pull Jira tickets, Confluence RFCs, or Slack/Teams threads and spin up an isolated worktree.',
                disabled: false,
                onClick: () => {
                  setMainTab('connectors');
                },
              },
              {
                key: 'researcher',
                tag: 'SUB-AGENT',
                title: 'Spawn Researcher to Map Codebase',
                desc: 'Launch a read-only researcher sub-agent to map architecture, entrypoints, and hot files.',
                disabled: busy || !activeSession,
                onClick: () => {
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
                },
              },
            ].map((card) => (
              <button
                key={card.key}
                type="button"
                disabled={card.disabled}
                onClick={card.onClick}
                style={{
                  textAlign: 'left',
                  padding: '12px 13px',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  cursor: card.disabled ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  opacity: card.disabled ? 0.6 : 1,
                }}
              >
                <span style={{ fontSize: 10, fontFamily: 'var(--mono)', fontWeight: 700, color: 'var(--accent)', letterSpacing: '0.04em' }}>
                  {card.tag}
                </span>
                <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>{card.title}</strong>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.4 }}>{card.desc}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        (diffShowAllStacked ? multiRepoFilePatches : activeDiffSelection ? [activeDiffSelection] : []).map((fileItem) => {
          const isViewed = Boolean(viewedFiles[fileItem.key]);
          const isCollapsed = Boolean(collapsedDiffFiles[fileItem.key]);
          const isFocusedFile = selectedDiffFile === fileItem.key || selectedDiffFile === fileItem.path;
          const fileHunks = splitFilePatchIntoHunks(fileItem.patch);
          const hunksExpanded = Boolean(expandedHunksByFile[fileItem.key]);
          return (
            <div
              key={fileItem.key}
              id={`tk-diff-file-${fileItem.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
              className="tk-diff-card"
              style={{
                border: `1px solid ${isFocusedFile ? 'color-mix(in srgb, var(--accent) 55%, var(--line))' : 'var(--line)'}`,
                borderRadius: 'var(--radius)',
                overflow: 'hidden',
                background: 'var(--surface)',
              }}
            >
              {/* Crisp 32px single-row file header (Pierre inner [data-diffs-header] is hidden) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'nowrap',
                  gap: 8,
                  padding: '0 10px',
                  height: 32,
                  borderBottom: isCollapsed ? 'none' : '1px solid var(--line)',
                  background: 'var(--raised)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 auto', minWidth: 0, overflow: 'hidden' }}>
                  <button
                    type="button"
                    className="tk-tree-caret"
                    onClick={() => toggleCollapsedDiffFile(fileItem.key)}
                    title={isCollapsed ? 'Expand file diff' : 'Collapse file diff'}
                    aria-label={isCollapsed ? `Expand ${fileItem.path}` : `Collapse ${fileItem.path}`}
                  >
                    <UiIcon name="chevron" size={11} open={!isCollapsed} />
                  </button>
                  <code
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11.5,
                      fontWeight: 500,
                      letterSpacing: '-0.01em',
                      color: isViewed ? 'var(--ink-muted)' : 'var(--ink)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={isMultiRepoSession ? `${fileItem.shortRepo} · ${fileItem.path}` : fileItem.path}
                  >
                    {fileItem.path}
                  </code>
                  <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', flexShrink: 0, opacity: 0.9 }}>
                    <span style={{ color: 'var(--status-good)' }}>+{fileItem.additions}</span>{' '}
                    <span style={{ color: 'var(--status-critical)' }}>-{fileItem.deletions}</span>
                  </span>
                  {(() => {
                    const totalDelta = Math.max(1, fileItem.additions + fileItem.deletions);
                    const addPct = Math.round((fileItem.additions / totalDelta) * 100);
                    const delPct = 100 - addPct;
                    const openFileCommentCount = diffCommentList.filter(
                      (c) => c.workspace_id === fileItem.workspaceId && c.file_path === fileItem.path && c.status === 'open',
                    ).length;
                    return (
                      <span
                        className="tk-diff-secondary-action"
                        title={`Change density: +${fileItem.additions} / -${fileItem.deletions} across ${fileHunks.length} hunk(s)${openFileCommentCount > 0 ? ` · ${openFileCommentCount} open comment(s)` : ''}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            width: 34,
                            height: 5,
                            borderRadius: 999,
                            overflow: 'hidden',
                            display: 'inline-flex',
                            background: 'var(--line)',
                          }}
                        >
                          {addPct > 0 && (
                            <span style={{ width: `${addPct}%`, background: 'var(--status-good)', display: 'block' }} />
                          )}
                          {delPct > 0 && (
                            <span style={{ width: `${delPct}%`, background: 'var(--status-critical)', display: 'block' }} />
                          )}
                        </span>
                        {openFileCommentCount > 0 && (
                          <span
                            className="tk-dot"
                            style={{ width: 6, height: 6, background: 'var(--status-warning)' }}
                          />
                        )}
                      </span>
                    );
                  })()}
                  {(() => {
                    const overlap = fileOverlapsByKey[fileItem.key];
                    if (!overlap) return null;
                    const names = overlap.otherSessions.map((s) => s.sessionTitle).join(', ');
                    return (
                      <button
                        type="button"
                        className="tk-overlap-pill tk-num tk-diff-secondary-action"
                        style={{ flexShrink: 0, padding: '0 5px' }}
                        onClick={() => {
                          setConflictsPanelOpen(true);
                          void handleInspectConflicts();
                        }}
                        title={`Overlap warning: also edited in ${names} — click to inspect conflicts`}
                      >
                        <span>⚡{overlap.otherSessions.length}</span>
                      </button>
                    );
                  })()}
                </div>
                <div className="tk-diff-card-actions" style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                  {fileHunks.length > 0 && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs tk-num"
                      data-active={hunksExpanded ? 'true' : undefined}
                      onClick={() =>
                        setExpandedHunksByFile((prev) => ({
                          ...prev,
                          [fileItem.key]: !prev[fileItem.key],
                        }))
                      }
                      title="Toggle per-hunk Accept / Revert / Comment controls ([ / ] to step hunks)"
                    >
                      Hunks ({fileHunks.length})
                    </button>
                  )}
                  {(() => {
                    const isStaged = (stagedFilesByWs[fileItem.workspaceId] ?? []).includes(fileItem.path);
                    return (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                        data-active={isStaged ? 'true' : undefined}
                        disabled={busy}
                        onClick={() =>
                          void handleGitWorktreeOp(
                            fileItem.workspaceId,
                            isStaged ? 'unstage' : 'stage',
                            { filePath: fileItem.path },
                          )
                        }
                        title={isStaged ? `Unstage ${fileItem.path}` : `Stage ${fileItem.path} for commit`}
                      >
                        <span style={{ color: isStaged ? 'var(--accent)' : undefined }}>
                          {isStaged ? 'Staged' : 'Stage'}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                    data-active={isViewed ? 'true' : undefined}
                    onClick={() => toggleViewedFile(fileItem.key)}
                    title={isViewed ? 'Mark file unviewed and expand' : 'Mark file viewed and collapse'}
                    aria-label={isViewed ? `Mark ${fileItem.path} unviewed` : `Mark ${fileItem.path} viewed`}
                  >
                    <span style={{ color: isViewed ? 'var(--status-good)' : 'var(--ink-muted)', display: 'inline-flex' }}>
                      <UiIcon name={isViewed ? 'check' : 'circle'} size={11} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                    onClick={() => {
                      setPendingComment({ workspaceId: fileItem.workspaceId, file: fileItem.path, line: 1, code: '' });
                      setCommentBody('');
                    }}
                    title={`Add review comment on ${fileItem.path}`}
                    aria-label={`Comment on ${fileItem.path}`}
                  >
                    <UiIcon name="plus" size={11} />
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => {
                      setScopedWorkspaceId(fileItem.workspaceId);
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setFilesRailOpen(true);
                      setReviewPane('code');
                      void loadWorkspaceFile(fileItem.workspaceId, fileItem.path);
                    }}
                    title={`Open ${fileItem.path} in code editor`}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    disabled={busy}
                    onClick={() => void handleRevertFile(fileItem.workspaceId, fileItem.path)}
                    title={`Revert ${fileItem.path}`}
                    aria-label={`Revert ${fileItem.path}`}
                  >
                    <UiIcon name="restore" size={11} />
                  </button>
                </div>
              </div>
              {!isCollapsed && hunksExpanded && fileHunks.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '6px 8px',
                    borderBottom: '1px solid var(--line)',
                    background: 'var(--ground)',
                  }}
                >
                  {fileHunks.map((hk) => {
                    const isHunkFocused =
                      activeHunkCursor?.fileKey === fileItem.key && activeHunkCursor?.hunkIndex === hk.index;
                    return (
                      <div
                        key={`${fileItem.key}:hunk:${hk.index}`}
                        id={`tk-hunk-${fileItem.key.replace(/[^a-zA-Z0-9_-]/g, '_')}-${hk.index}`}
                        className="tk-hunk-row"
                        data-active={isHunkFocused ? 'true' : undefined}
                        onClick={() => {
                          setSelectedDiffFile(fileItem.key);
                          setActiveHunkCursor({ fileKey: fileItem.key, hunkIndex: hk.index });
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                          <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)' }}>
                            Hunk {hk.index + 1}/{fileHunks.length} · L{hk.newStart}
                          </span>
                          <code
                            style={{
                              fontFamily: 'var(--mono)',
                              fontSize: 10.5,
                              color: 'var(--ink-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {hk.header}
                          </code>
                          <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, flexShrink: 0 }}>
                            <span style={{ color: 'var(--status-good)' }}>+{hk.additions}</span>{' '}
                            <span style={{ color: 'var(--status-critical)' }}>-{hk.deletions}</span>
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="tk-hunk-accept-btn"
                            disabled={busy}
                            title="Accept (Stage) this hunk (shortcut: a)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              void handleGitHunkOp(fileItem.workspaceId, 'stage_hunk', hk.patch);
                            }}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Revert this hunk (shortcut: x)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              void handleGitHunkOp(fileItem.workspaceId, 'revert_hunk', hk.patch);
                            }}
                          >
                            Revert
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Ask agent to explain this hunk in plain language"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              const prompt = buildHunkAiPrompt('explain', {
                                file: fileItem.path,
                                startLine: hk.newStart,
                                header: hk.header,
                                patch: hk.patch,
                              });
                              setShowChatPane(true);
                              setComposerText(prompt);
                              void handleComposerSubmit(prompt);
                            }}
                          >
                            Explain
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Ask agent to generate focused unit tests for this hunk"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              const prompt = buildHunkAiPrompt('test', {
                                file: fileItem.path,
                                startLine: hk.newStart,
                                header: hk.header,
                                patch: hk.patch,
                              });
                              setShowChatPane(true);
                              setComposerText(prompt);
                              void handleComposerSubmit(prompt);
                            }}
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            title="Add inline review comment on this hunk (shortcut: c)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setPendingComment({
                                workspaceId: fileItem.workspaceId,
                                file: fileItem.path,
                                line: hk.newStart,
                                code: hk.header,
                              });
                              setCommentBody('');
                            }}
                          >
                            Comment
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!isCollapsed && (
                <DiffSurface
                  patch={fileItem.patch}
                  selectedFile={fileItem.path}
                  diffStyle={diffStyle}
                  maxLinesPerFile={400}
                  annotations={annotationsForPatchFile(fileItem.workspaceId, fileItem.path)}
                  onLineComment={(file, line, content) => {
                    setPendingComment({ workspaceId: fileItem.workspaceId, file: file || fileItem.path, line, code: content });
                    setCommentBody('');
                  }}
                  onAddToChat={handleAddToChat}
                />
              )}
            </div>
          );
        })
      )}

      {/* Inline & Imported GitHub PR Review Comments */}
      {scopedComments.length > 0 && (
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 8 }}>
            Review Comments & PR Threads ({scopedComments.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {scopedComments.slice(0, 12).map((c) => {
              const isGh = c.body.startsWith('[GH @');
              return (
                <div
                  key={c.id}
                  style={{
                    fontSize: 12,
                    padding: '8px 12px',
                    border: '1px solid var(--line)',
                    borderLeft: isGh ? '2px solid var(--status-info)' : '2px solid var(--accent)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--surface)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                      {c.file_path}:{c.line_number} · {c.status}
                    </span>
                    {c.status === 'open' && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => void runAction(() => cmdSendComment.run({ id: c.id }, {}))}
                      >
                        Send to agent
                      </button>
                    )}
                  </div>
                  <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{c.body}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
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
          sidebarMode={sidebarMode}
          showDiffPane={showDiffPane}
          showChatPane={showChatPane}
          filesRailOpen={filesRailOpen}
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
              onApproveAll={(ids) => {
                void runAction(async () => {
                  for (const id of ids) {
                    await cmdApprove.run({ id }, { decision_note: 'Batch approved from Unified Inbox' });
                  }
                  return { message: `Approved all ${ids.length} pending request(s).` };
                });
              }}
              onJumpToSession={(id) => {
                setSessionParam(id);
                setMainTab('workspace');
                setShowChatPane(true);
              }}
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
            mode={sidebarMode}
            width={sidebarWidth}
            dragging={draggingPane === 'sidebar'}
            activeSessionId={activeSession?.id}
            hasActiveSession={Boolean(activeSession)}
            allNonArchivedSessions={allNonArchivedSessions}
            sidebarTree={sidebarTree}
            attachedBySession={attachedBySession}
            pendingCountBySession={pendingCountBySession}
            watchedSessionIds={watchedSessionIds}
            collapsedTreeNodes={collapsedTreeNodes}
            sidebarQuery={sidebarQuery}
            deepSearching={deepSearching}
            inlineRenameId={inlineRenameId}
            inlineRenameText={inlineRenameText}
            onSidebarQueryChange={(v) => {
              setSidebarQuery(v);
              if (!v.trim()) setDeepSearchHits(null);
            }}
            onDeepSearchSubmit={() => void handleDeepSessionSearch()}
            onSelectSession={(id) => setSessionParam(id)}
            onToggleTreeNode={toggleTreeNode}
            onNewSession={() => setModal('session')}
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
            onResetWidth={() => setSidebarWidth(236)}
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
              label: r.name || r.slug.split('/').pop() || r.slug,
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
            onAddProject={() => {
              setMainTab('github');
              notify('info', 'Register or discover repositories in GitHub Cockpit, or attach a worktree from any session.');
            }}
            draftSessionIds={draftSessionIds}
          />

          {/* === MAIN STAGE === */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            {isOffline && (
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
                      flex: showChatPane ? 1 - chatRatio : 1,
                      order: chatPosition === 'center' ? 3 : 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      minHeight: 0,
                      overflow: 'hidden',
                    }}
                  >
                    {renderMultiRepoAndGithubBar()}

                    <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
                      {filesRailOpen && (
                        <ReviewFileTree
                          width={filesRailWidth}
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
                      )}

                      {/* Pierre Diff / Built-In Preview / Code Editor Surface */}
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        {reviewPane === 'diff' ? (
                          <div className="tk-canvas" style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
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
                              const match =
                                sessionProcessList.find((p) => p.id === selectedProcessId) ??
                                sessionProcessList.find((p) => Boolean(p.preview_url || p.port));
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
                        ) : (() => {
                          const richKind = loadedFile ? detectRichPreviewKind(loadedFile.path, loadedFile.language) : null;
                          const effectiveView: 'preview' | 'split' | 'source' = richKind ? codeViewMode : 'source';
                          const activeCodeText = editingFile
                            ? draftFileContent
                            : loadedFile?.content ?? '// Select a file from the left tree…';
                          const themeMode = look.mode === 'dark' ? 'dark' : 'light';
                          return (
                            <>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  padding: '0 14px',
                                  height: 38,
                                  borderBottom: '1px solid var(--line)',
                                  background: 'var(--surface)',
                                  fontSize: 12,
                                  flexShrink: 0,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                  <button
                                    type="button"
                                    className="tk-ghost tk-ghost-sm"
                                    onClick={() => {
                                      setReviewPane('diff');
                                      setFileBrowserTab('changed');
                                    }}
                                  >
                                    <UiIcon name="arrow-left" size={12} />
                                    <span>Diffs</span>
                                  </button>
                                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {fileLoading
                                      ? 'Loading file…'
                                      : loadedFile
                                        ? `${loadedFile.path} · ${loadedFile.repoAlias}`
                                        : 'Select a file to view or edit'}
                                  </span>
                                </div>
                                {loadedFile && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                    {richKind && (
                                      <div className="tk-seg-track">
                                        {(
                                          [
                                            ['preview', 'Preview'],
                                            ['split', 'Split'],
                                            ['source', 'Source'],
                                          ] as const
                                        ).map(([modeId, label]) => (
                                          <button
                                            key={modeId}
                                            type="button"
                                            className="tk-seg"
                                            data-active={effectiveView === modeId ? 'true' : undefined}
                                            onClick={() => setCodeViewMode(modeId)}
                                          >
                                            {label}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      className="tk-ghost tk-ghost-sm"
                                      data-active={blameOpen ? 'true' : undefined}
                                      disabled={blameLoading}
                                      onClick={() => void handleToggleBlame()}
                                      title="Toggle inline git blame annotations for this file"
                                    >
                                      {blameLoading ? 'Blame…' : 'Blame'}
                                    </button>
                                    <button
                                      type="button"
                                      className="tk-ghost tk-ghost-sm"
                                      onClick={() => {
                                        setComposerText(`Explain \`${loadedFile.path}\` concisely — key responsibilities, invariants, and edge cases.`);
                                        setShowChatPane(true);
                                        notify('info', `Loaded Explain prompt for ${loadedFile.path}.`);
                                      }}
                                      title="Ask assistant to explain this file"
                                    >
                                      Explain
                                    </button>
                                    <button
                                      type="button"
                                      className="tk-ghost tk-ghost-sm"
                                      onClick={() => {
                                        setComposerText(`Review and suggest clean, minimal refactors for \`${loadedFile.path}\` without changing public behavior.`);
                                        setShowChatPane(true);
                                        notify('info', `Loaded Refactor prompt for ${loadedFile.path}.`);
                                      }}
                                      title="Ask assistant to refactor this file"
                                    >
                                      Refactor
                                    </button>
                                    <button
                                      type="button"
                                      className="tk-ghost tk-ghost-sm"
                                      data-active={editingFile ? 'true' : undefined}
                                      onClick={() => {
                                        const nextEditing = !editingFile;
                                        setDraftFileContent(loadedFile.content);
                                        setEditingFile(nextEditing);
                                        if (nextEditing && richKind && codeViewMode === 'preview') {
                                          setCodeViewMode('split');
                                        }
                                      }}
                                    >
                                      {editingFile ? 'Cancel' : 'Edit'}
                                    </button>
                                    {editingFile && (
                                      <button
                                        type="button"
                                        className="tk-primary-cta"
                                        disabled={busy}
                                        onClick={() => {
                                          void runAction(async () => {
                                            const res = await cmdSaveFile.run(
                                              { id: loadedFile.workspaceId },
                                              { file_path: loadedFile.path, content: draftFileContent },
                                            );
                                            if (res.status === 'applied') {
                                              setLoadedFile((prev) => (prev ? { ...prev, content: draftFileContent } : prev));
                                              setEditingFile(false);
                                            }
                                            return res;
                                          });
                                        }}
                                      >
                                        Save
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {richKind && loadedFile && effectiveView === 'preview' ? (
                                <div
                                  style={{
                                    flex: 1,
                                    minHeight: 0,
                                    overflow: richKind === 'markdown' ? 'auto' : 'hidden',
                                    padding: richKind === 'markdown' ? '18px 24px' : '12px 14px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                  }}
                                >
                                  <RichPreviewSurface
                                    kind={richKind}
                                    content={activeCodeText}
                                    path={loadedFile.path}
                                    themeMode={themeMode}
                                    onAddToChat={handleAddToChat}
                                  />
                                </div>
                              ) : richKind && loadedFile && effectiveView === 'split' ? (
                                <div
                                  style={{
                                    flex: 1,
                                    minHeight: 0,
                                    display: 'grid',
                                    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      minHeight: 0,
                                      overflow: 'auto',
                                      padding: '12px 14px',
                                      borderRight: '1px solid var(--line)',
                                    }}
                                  >
                                    <CodeSurface
                                      path={loadedFile.path}
                                      content={activeCodeText}
                                      language={loadedFile.language}
                                      editable={editingFile}
                                      onChange={setDraftFileContent}
                                      annotations={activeFileAnnotations}
                                      onAddToChat={handleAddToChat}
                                    />
                                  </div>
                                  <div
                                    style={{
                                      minHeight: 0,
                                      overflow: richKind === 'markdown' ? 'auto' : 'hidden',
                                      padding: richKind === 'markdown' ? '16px 20px' : '12px 14px',
                                      display: 'flex',
                                      flexDirection: 'column',
                                    }}
                                  >
                                    <RichPreviewSurface
                                      kind={richKind}
                                      content={activeCodeText}
                                      path={loadedFile.path}
                                      themeMode={themeMode}
                                      onAddToChat={handleAddToChat}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
                                  {blameOpen && (
                                    <BlameGutterPanel
                                      lines={blameLines}
                                      loading={blameLoading}
                                      onClose={() => setBlameOpen(false)}
                                    />
                                  )}
                                  <div style={{ marginBottom: 8, borderRadius: 'var(--radius)', border: '1px solid var(--line)', overflow: 'hidden' }}>
                                    <CodeOutlineStrip
                                      content={activeCodeText}
                                      onInspectSymbol={(sym) => {
                                        setRenamePreview(null);
                                        void handleInspectSymbolDefinition(sym);
                                      }}
                                      inspectedSymbol={inspectedSymbol}
                                      inspectLoading={inspectSymbolLoading}
                                      onClearInspected={() => {
                                        setInspectedSymbol(null);
                                        setRenamePreview(null);
                                      }}
                                      onJumpToDefinition={(path) => {
                                        if (!focusedWorkspace) return;
                                        setReviewPane('code');
                                        void loadWorkspaceFile(focusedWorkspace.id, path);
                                      }}
                                      renamePreview={renamePreview}
                                      onPreviewRename={(oldName, newName) => void handleSymbolRename(oldName, newName, false)}
                                      onApplyRename={(oldName, newName) => void handleSymbolRename(oldName, newName, true)}
                                      editing={editingFile}
                                      inlineCompletion={inlineCompletion}
                                      onRequestInlineComplete={() => void handleRequestInlineComplete()}
                                      onAcceptInlineComplete={(insertText) => {
                                        setDraftFileContent((prev) => `${prev}${insertText}`);
                                        setInlineCompletion(null);
                                      }}
                                      onDismissInlineComplete={() => setInlineCompletion(null)}
                                      onFindReferences={(sym) => {
                                        setSearchQuery(sym);
                                        setMainTab('search');
                                        void handleSearchCode(sym, 'attached');
                                      }}
                                    />
                                  </div>
                                  <CodeSurface
                                    path={loadedFile?.path ?? 'server/worktree.ts'}
                                    content={activeCodeText}
                                    language={loadedFile?.language}
                                    editable={editingFile}
                                    onChange={setDraftFileContent}
                                    annotations={activeFileAnnotations}
                                    onAddToChat={handleAddToChat}
                                  />
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </section>
                )}

                {/* DRAG HANDLE: CODE & DIFF <-> CHAT */}
                {showDiffPane && showChatPane && (
                  <div
                    className="tk-resizer-v"
                    style={{ order: 2 }}
                    data-dragging={draggingPane === 'split' ? 'true' : undefined}
                    onPointerDown={startResizeDrag('split')}
                    onDoubleClick={() => setChatRatio(0.42)}
                    title="Drag to adjust Code/Diff & Chat width · Double-click to reset"
                  />
                )}

                {/* CO-PRIMARY PANE B: CHAT / AGENT */}
                {showChatPane && (
                  <section
                    style={{
                      flex: showDiffPane ? chatRatio : 1,
                      order: chatPosition === 'center' ? 1 : 3,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      minHeight: 0,
                      background: 'var(--surface)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Clean 40px Co-Primary Chat Header */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '0 14px',
                        height: 40,
                        borderBottom: '1px solid var(--line)',
                        background: 'var(--surface)',
                        flexShrink: 0,
                        position: 'relative',
                        zIndex: 2,
                        overflow: 'visible',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                        <strong
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            minWidth: 0,
                          }}
                          title={activeSession?.title}
                        >
                          {activeSession?.title ?? 'Agent Chat'}
                        </strong>
                        <div className="tk-seg-track" style={{ flexShrink: 0 }}>
                          {(
                            [
                              ['chat', 'Chat'],
                              ['plan', planViewSteps.length > 0 ? `Plan ${planViewSteps.length}` : 'Plan'],
                              ['tools', toolCallItems.length > 0 ? `Tools ${toolCallItems.length}` : 'Tools'],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              className="tk-seg tk-num"
                              data-active={chatSubTab === id ? 'true' : undefined}
                              onClick={() => setChatSubTab(id)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                        {activeSession && (
                          <>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-sm"
                              onClick={() => {
                                setChatMoreOpen(false);
                                void handleOpenCheckpoints();
                              }}
                              title="Per-turn worktree checkpoints & 1-click rewind (/rewind)"
                            >
                              Rewind
                            </button>
                            <div className="tk-popover-wrap">
                              <button
                                type="button"
                                className="tk-ghost tk-ghost-sm"
                                style={{ padding: '4px 5px' }}
                                data-active={chatMoreOpen ? 'true' : undefined}
                                onClick={() => {
                                  setDiffMoreOpen(false);
                                  setChatMoreOpen((v) => !v);
                                }}
                                title="Session actions (Sub-agent, Rename, Fork, Swap sides)"
                                aria-label="More session actions"
                              >
                                <UiIcon name="more" size={13} />
                              </button>
                              {chatMoreOpen && (
                                <div className="tk-popover-menu">
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      setModal('subagent');
                                    }}
                                  >
                                    <span>Spawn Sub-Agent…</span>
                                    <UiIcon name="plus" size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      openRenameModal(activeSession);
                                    }}
                                  >
                                    <span>Rename Session…</span>
                                    <UiIcon name="pencil" size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      openForkModal(activeSession);
                                    }}
                                  >
                                    <span>Fork Thread…</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      void handleHandoffSession();
                                    }}
                                  >
                                    <span>Hand Off to Fresh Session</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      setShowInlineTools((v) => !v);
                                    }}
                                  >
                                    <span>{showInlineTools ? 'Hide Inline Tool Steps' : 'Show Inline Tool Steps'}</span>
                                    {showInlineTools && <UiIcon name="check" size={11} />}
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      handleExportSessionMarkdown();
                                    }}
                                  >
                                    <span>Export Session (.md)</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="tk-popover-item"
                                    onClick={() => {
                                      setChatMoreOpen(false);
                                      void runAction(async () => {
                                        const out = await cmdExportSessionReplay.run(
                                          { id: activeSession.id },
                                          { format: 'html' },
                                        );
                                        if (out.status === 'applied' && out.output) {
                                          const blob = new Blob([out.output.content], { type: out.output.mime_type });
                                          const url = URL.createObjectURL(blob);
                                          const a = document.createElement('a');
                                          a.href = url;
                                          a.download = out.output.filename;
                                          a.click();
                                          URL.revokeObjectURL(url);
                                          notify('good', out.output.summary);
                                        }
                                        return out;
                                      });
                                    }}
                                  >
                                    <span>Export Replay Report (.html)</span>
                                  </button>
                                  {showDiffPane && (
                                    <>
                                      <div className="tk-popover-sep" />
                                      <button
                                        type="button"
                                        className="tk-popover-item"
                                        onClick={() => {
                                          setChatMoreOpen(false);
                                          setChatPosition((p) => (p === 'center' ? 'right' : 'center'));
                                        }}
                                      >
                                        <span>Swap Chat &amp; Diff Sides</span>
                                        <UiIcon name="swap" size={11} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Chat / Plan / Tools Body (Front & Center, 820px editorial reading width when focused) */}
                    {chatSubTab === 'chat' ? (
                      <div
                        style={{
                          flex: '1 1 0%',
                          minHeight: 0,
                          display: 'flex',
                          flexDirection: 'column',
                          overflow: 'hidden',
                          ...(!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : {}),
                        }}
                      >
                        {!threadMessages.some((m) => m.role === 'user' || m.role === 'assistant') ? (
                          <div
                            style={{
                              flex: 1,
                              minHeight: 0,
                              overflow: 'auto',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'center',
                              padding: '24px 20px 12px',
                              gap: 18,
                            }}
                          >
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span
                                  style={{
                                    fontFamily: 'var(--mono)',
                                    fontSize: 11,
                                    padding: '2px 8px',
                                    borderRadius: 99,
                                    background: 'var(--raised)',
                                    border: '1px solid var(--line)',
                                    color: 'var(--ink-muted)',
                                  }}
                                >
                                  {focusedRepo?.name ?? 'workspace'} · {focusedWorkspace?.branch ?? 'main'}
                                </span>
                                <button
                                  type="button"
                                  className="tk-ghost tk-ghost-sm"
                                  style={{
                                    fontSize: 11,
                                    color: doctorReport && !doctorReport.canRunLiveAi ? 'var(--status-warning)' : 'var(--status-good)',
                                  }}
                                  onClick={() => {
                                    setDoctorOpen(true);
                                    void handleRunDoctor();
                                  }}
                                  title="Inspect API keys, bundled ACP harnesses, and CLI login status"
                                >
                                  <span
                                    className="tk-dot"
                                    style={{
                                      background: doctorReport && !doctorReport.canRunLiveAi ? 'var(--status-warning)' : 'var(--status-good)',
                                    }}
                                  />
                                  <span>
                                    {doctorReport
                                      ? doctorReport.canRunLiveAi
                                        ? `Live AI ready (${doctorReport.readyCount}/${doctorReport.totalCount})`
                                        : 'Configure API Key or Sign In →'
                                      : 'Env & Keys'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="tk-ghost tk-ghost-sm"
                                  style={{ fontSize: 11 }}
                                  onClick={() => {
                                    setShowDiffPane(true);
                                    setFileBrowserTab('all');
                                    setReviewPane('code');
                                    if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id);
                                  }}
                                >
                                  Browse Code &amp; Diff →
                                </button>
                              </div>
                              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                                What are we building in {focusedRepo?.name ?? 'this workspace'}?
                              </h2>
                              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                                Isolated Git worktree ready. Ask the assistant to implement a feature, audit code, verify against <code>SPEC.md</code>, or triage GitHub PRs.
                              </p>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                              {[
                                {
                                  title: 'Map codebase architecture',
                                  desc: 'Summarize entrypoints, data model, and hot files',
                                  prompt: 'Map this repository architecture: summarize key entrypoints, schema, commands, and test coverage.',
                                },
                                {
                                  title: 'Generate & verify SPEC.md',
                                  desc: 'Draft verification checks and run the test suite',
                                  prompt: 'Inspect the repo structure and draft a verification-ready SPEC.md with build, lint, and test checks.',
                                },
                                {
                                  title: 'Review uncommitted changes',
                                  desc: 'Inspect current worktree diff for bugs and regressions',
                                  prompt: 'Inspect git diff across the current worktree and review all changes for edge cases, security issues, or missing tests.',
                                },
                                {
                                  title: 'Triage GitHub PRs & CI',
                                  desc: 'Sync open PRs, review threads, and failing workflows',
                                  action: () => setMainTab('github'),
                                },
                              ].map((card) => (
                                <button
                                  key={card.title}
                                  type="button"
                                  className="tk-welcome-chip"
                                  onClick={() => {
                                    if (card.action) {
                                      card.action();
                                    } else if (card.prompt) {
                                      setComposerText(card.prompt);
                                    }
                                  }}
                                >
                                  <strong style={{ fontSize: 12.5, fontWeight: 600 }}>{card.title}</strong>
                                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{card.desc}</span>
                                </button>
                              ))}
                            </div>

                            {doctorReport && (
                              <div
                                style={{
                                  border: doctorReport.canRunLiveAi
                                    ? '1px solid var(--line)'
                                    : '1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line))',
                                  borderRadius: 'var(--radius)',
                                  background: doctorReport.canRunLiveAi
                                    ? 'var(--raised)'
                                    : 'color-mix(in srgb, var(--status-warning) 7%, var(--surface))',
                                  padding: '10px 12px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 8,
                                  fontSize: 12,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                                  <span style={{ color: 'var(--ink-muted)' }}>
                                    {doctorReport.canRunLiveAi ? (
                                      <>
                                        <strong style={{ color: 'var(--ink)' }}>Quick-start ready:</strong>{' '}
                                        {doctorReport.readyCount}/{doctorReport.totalCount} providers &amp; local tools detected.
                                      </>
                                    ) : (
                                      <>
                                        <strong style={{ color: 'var(--ink)' }}>10-second setup:</strong> Export an API key or sign in to a local CLI (Claude Code / Codex / Gemini) for live edits.
                                      </>
                                    )}
                                  </span>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <button
                                      type="button"
                                      className="tk-ghost tk-ghost-xs"
                                      onClick={() => openAttachRepoModal()}
                                    >
                                      + Attach Repo
                                    </button>
                                    <button
                                      type="button"
                                      className="tk-btn-secondary"
                                      onClick={() => {
                                        setDoctorOpen(true);
                                        void handleRunDoctor();
                                      }}
                                    >
                                      Env &amp; Keys
                                    </button>
                                  </div>
                                </div>
                                {doctorReport.items.length > 0 && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    {doctorReport.items.slice(0, 6).map((chk) => (
                                      <span
                                        key={chk.id}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          fontSize: 11,
                                          padding: '2px 7px',
                                          borderRadius: 999,
                                          border: '1px solid var(--line)',
                                          background: 'var(--surface)',
                                          color: chk.status === 'ready' ? 'var(--ink)' : 'var(--ink-muted)',
                                        }}
                                        title={chk.detail}
                                      >
                                        <span
                                          className="tk-dot"
                                          style={{
                                            background:
                                              chk.status === 'ready'
                                                ? 'var(--status-good)'
                                                : chk.status === 'warning'
                                                  ? 'var(--status-warning)'
                                                  : 'var(--ink-muted)',
                                          }}
                                        />
                                        <span>{chk.name}</span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {threadMessages.length > 0 && (
                              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                                {threadMessages[threadMessages.length - 1]?.content}
                              </div>
                            )}
                          </div>
                        ) : (
                          <ChatThreadView
                            messages={threadMessages}
                            themeMode={resolvedTheme}
                            compactMeta={compactChatMeta}
                            defaultExpandReasoning={expandReasoningByDefault}
                            elapsedSec={turnElapsedSec}
                            onAddToChat={handleAddToChat}
                            onOpenFileRef={handleOpenThreadRawFileRef}
                            onApprove={(approvalId) => {
                              const numId = Number(approvalId);
                              if (Number.isFinite(numId)) {
                                void runAction(() => cmdApprove.run({ id: numId }, { decision_note: 'Approved from Chat' }));
                              }
                            }}
                            onDeny={(approvalId) => {
                              const numId = Number(approvalId);
                              if (Number.isFinite(numId)) {
                                void runAction(() => cmdDeny.run({ id: numId }, { decision_note: 'Denied from Chat' }));
                              }
                            }}
                            onStop={() => void handleCancelActiveTurn()}
                            onEditAndFork={handleEditAndForkMessage}
                            turnDiffByMessageId={turnDiffByMessageId}
                            onInspectTurnDiff={(cpId) => void handleOpenCheckpoints(cpId)}
                            onApplyPatchBlock={
                              focusedWorkspace
                                ? (patchText) => {
                                    void handleGitHunkOp(focusedWorkspace.id, 'apply_patch', patchText).then((out) => {
                                      if (out?.ok) notify('good', `Applied patch from chat to ${focusedWorkspace.branch}.`);
                                    });
                                  }
                                : undefined
                            }
                            emptyContext={{
                              repoName: focusedRepo?.name,
                              branch: focusedWorkspace?.branch,
                              runtimeLabel: activeSession?.runtime_kind ? `Runtime: ${activeSession.runtime_kind}` : undefined,
                              starters:
                                promptTemplates.length > 0
                                  ? promptTemplates.slice(0, 4).map((t) => ({
                                      label: `/${t.slug} — ${t.name}`,
                                      prompt: expandPromptTemplateClient(t.body, {
                                        file: selectedDiffFile ? selectedDiffFile.split(':').slice(1).join(':') : loadedFile?.path ?? null,
                                        branch: focusedWorkspace?.branch ?? null,
                                        repo: focusedRepo?.name ?? null,
                                      }),
                                    }))
                                  : [
                                      { label: 'Review current diff', prompt: 'Review the current diff for bugs, regressions, and missing edge-case tests.' },
                                      { label: 'Write unit tests', prompt: 'Write focused unit tests covering the recent changes and verify they pass.' },
                                      { label: 'Explain architecture', prompt: 'Summarize the architecture and key entry points of this repository.' },
                                    ],
                            }}
                            onPickStarter={(promptText) => setComposerText(promptText)}
                          />
                        )}
                      </div>
                    ) : (
                      <div style={{ flex: '1 1 0%', minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
                        <div style={!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : undefined}>
                          {chatSubTab === 'plan' && (
                            <PlanView
                              title={activeSession ? `Plan — ${activeSession.title}` : 'Plan'}
                              steps={planViewSteps}
                            />
                          )}
                          {chatSubTab === 'tools' && (
                            <ToolCallInspector
                              calls={toolCallItems}
                              title="Agent Tool Telemetry"
                              initialVisibleCount={50}
                              loadMoreStep={50}
                              maxOutputChars={8000}
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {/* Unified Clip-Proof Composer Dock (flexShrink: 0 guarantees it NEVER clips off-screen) */}
                    <div
                      style={{
                        flexShrink: 0,
                        ...(!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : {}),
                      }}
                    >
                      <ComposerDock
                        activeSession={activeSession}
                        activeAttached={activeAttached}
                        activeSessionApprovals={activeSessionApprovals}
                        modelOptions={modelOptions}
                        reasoningEffort={reasoningEffort}
                        isStreamingTurn={isStreamingTurn}
                        composerText={composerText}
                        attachments={attachments}
                        imageAttachments={imageAttachments}
                        mentionCandidates={composerMentionCandidates}
                        busy={busy}
                        onComposerTextChange={setComposerText}
                        onSubmit={handleComposerSubmit}
                        onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                        onAddImageAttachments={(imgs) => {
                          setImageAttachments((prev) => [...prev, ...imgs].slice(-4));
                          notify('good', `Attached ${imgs.length} image(s) to composer.`);
                        }}
                        onRemoveImageAttachment={(id) =>
                          setImageAttachments((prev) => prev.filter((img) => img.id !== id))
                        }
                        onImageError={(reason) => notify('bad', reason)}
                        onPickMention={handlePickMention}
                        onSwitchModel={(accountId) => {
                          if (!activeSession) return;
                          void runAction(() =>
                            cmdSwitchModel.run({ id: activeSession.id }, { provider_account_id: accountId }),
                          );
                        }}
                        onCycleReasoning={cycleReasoningEffort}
                        onTogglePlan={togglePlanMode}
                        onToggleFullAccess={toggleFullAccess}
                        onStopSession={() => void handleCancelActiveTurn()}
                        onApprove={(id, editedCommand) =>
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
                        onDeny={(id) =>
                          void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied from Chat composer' }))
                        }
                        queuedPrompts={activeQueuedPrompts}
                        onQueuePrompt={handleQueueFollowup}
                        onRemoveQueuedPrompt={handleRemoveQueuedFollowup}
                        onMoveQueuedPromptUp={handleMoveQueuedFollowupUp}
                        onSteerQueuedPrompt={handleSteerQueuedFollowup}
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
                        promptTemplates={promptTemplates}
                        activeDiffFile={selectedDiffFile ? selectedDiffFile.split(':').slice(1).join(':') : loadedFile?.path ?? null}
                        activeBranch={focusedWorkspace?.branch ?? null}
                        activeRepoName={focusedRepo?.name ?? null}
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
                        onForkSession={() => openForkModal(activeSession)}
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
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* === TAB 2: LIVE CLUSTER STUDIO (ISOMETRIC FORGE + MULTI-TRACK STREAM + OBSERVER CARDS) === */}
            {mainTab === 'observe' && (
              <ClusterStudioTab
                observeViewMode={observeViewMode}
                onChangeViewMode={setObserveViewMode}
                themeMode={look.mode === 'dark' ? 'dark' : 'light'}
                busy={busy}
                sessionList={sessionList}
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
                onApprove={(id, note) => void runAction(() => cmdApprove.run({ id }, { decision_note: note }))}
                onDeny={(id, note) => void runAction(() => cmdDeny.run({ id }, { decision_note: note }))}
                onSteer={async (sessionId, directive) => {
                  await runAction(() => cmdSteerSession.run({ id: sessionId }, { directive }));
                }}
                onOpenDiff={(sessionId) => {
                  setSessionParam(sessionId);
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setReviewPane('diff');
                }}
                onOpenChat={(sessionId) => {
                  setSessionParam(sessionId);
                  setMainTab('workspace');
                  setShowChatPane(true);
                }}
                onFocusSession={(sessionId) => {
                  setSessionParam(sessionId);
                  setMainTab('workspace');
                }}
                onRenameSession={(obs) => openRenameModal(obs)}
                onStopSession={(sessionId) => void runAction(() => cmdStopSession.run({ id: sessionId }, {}))}
                repoName={focusedRepo?.name ?? repoList[0]?.name ?? 'Repository'}
                mesh={meshState}
                onRefreshMesh={() => void handleRunAgentMesh({ action: 'snapshot' })}
                onClaimLease={(input) =>
                  void handleRunAgentMesh({
                    action: 'claim_lease',
                    file_path: input.filePath,
                    session_id: input.sessionId,
                    agent_label: input.agentLabel,
                    branch: input.branch,
                    reason: input.reason,
                  })
                }
                onReleaseLease={(filePath) =>
                  void handleRunAgentMesh({ action: 'release_lease', file_path: filePath })
                }
                onSendMeshMessage={(input) =>
                  void handleRunAgentMesh({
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
                  void handleRunAgentMesh({
                    action: 'enqueue_merge',
                    branch: input.branch,
                    base_branch: input.baseBranch,
                    run_tests: input.runTests,
                  })
                }
                onRemoveMerge={(mergeId) =>
                  void handleRunAgentMesh({ action: 'remove_merge', merge_id: mergeId })
                }
                onRunMergeQueue={(dryRun) =>
                  void handleRunAgentMesh({ action: 'run_merge_queue', dry_run: dryRun })
                }
                livingSpec={livingSpecState}
                onSaveLivingSpec={(input) =>
                  void handleLivingSpecSteering({ action: 'save_spec', title: input.title, goal: input.goal })
                }
                onAddSpecContract={(contract) =>
                  void handleLivingSpecSteering({ action: 'add_contract', item_text: contract })
                }
                onAddSpecCheck={(text) =>
                  void handleLivingSpecSteering({ action: 'add_check', item_text: text })
                }
                onToggleSpecCheck={(itemId, done) =>
                  void handleLivingSpecSteering({ action: 'toggle_check', item_id: itemId, done })
                }
              />
            )}

            {/* === TAB 3: CROSS-REPO RIPGREP SEARCH (⌘⇧F) === */}
            {mainTab === 'search' && (
              <UnifiedSearchView
                searchQuery={searchQuery}
                searchGlob={searchGlob}
                searchRegex={searchRegex}
                searchCaseSensitive={searchCaseSensitive}
                searchScope={searchScope}
                searchLoading={searchLoading}
                searchMeta={searchMeta}
                searchHits={searchHits}
                historyHits={historyHits}
                semanticHits={semanticHits}
                semanticStats={semanticStats}
                repoCount={repoList.length}
                attachedCount={activeAttached.length}
                isMultiRepoAllScope={isMultiRepoSession && scopedWorkspaceId === 'all'}
                focusedBranch={focusedWorkspace?.branch ?? 'worktree'}
                hasActiveSession={Boolean(activeSession)}
                busy={busy}
                onSearchQueryChange={setSearchQuery}
                onSearchGlobChange={setSearchGlob}
                onToggleRegex={() => setSearchRegex((v) => !v)}
                onToggleCaseSensitive={() => setSearchCaseSensitive((v) => !v)}
                onSelectScope={setSearchScope}
                onSubmitSearch={(q, scopeOverride) => void handleSearchCode(q, scopeOverride)}
                onOpenSession={(sessionId) => {
                  setSessionParam(sessionId);
                  setMainTab('workspace');
                  setShowChatPane(true);
                }}
                onOpenCodeHit={(hit) => {
                  if (hit.attached !== false && hit.workspaceId > 0) {
                    setScopedWorkspaceId(hit.workspaceId);
                    setMainTab('workspace');
                    setShowDiffPane(true);
                    setFilesRailOpen(true);
                    setReviewPane('code');
                    void loadWorkspaceFile(hit.workspaceId, hit.path);
                  } else {
                    notify('info', `Attach ${hit.repoAlias} first to open ${hit.path} in the editor.`);
                  }
                }}
                onAttachRepo={(repoId) => {
                  if (!activeSession) return;
                  void runAction(() =>
                    cmdAttachWorkspace.run({ id: activeSession.id }, { repository_id: repoId, added_by: 'user' }),
                  );
                }}
                onPinCodeHit={(hit) =>
                  void handleUpsertContext({
                    kind: hit.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
                    ref: `${hit.path}:${Math.max(1, hit.line - 15)}-${hit.line + 35}`,
                    title: `${hit.path}:L${hit.line}`,
                    enabled: true,
                  })
                }
                onAddHitToChat={(hit) =>
                  handleAddToChat({
                    path: `${hit.repoAlias}/${hit.path}`,
                    startLine: hit.line,
                    endLine: hit.line,
                    text: hit.preview,
                  })
                }
                onOpenSemanticHit={(hit) => {
                  if (!focusedWorkspace) return;
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setFilesRailOpen(true);
                  setReviewPane('code');
                  void loadWorkspaceFile(focusedWorkspace.id, hit.path);
                }}
                onPinSemanticHit={(hit) =>
                  void handleUpsertContext({
                    kind: hit.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
                    ref: `${hit.path}:${Math.max(1, hit.line - 15)}-${hit.line + 45}`,
                    title: `${hit.path}:L${hit.line}`,
                    enabled: true,
                  })
                }
                onAddSemanticHitToChat={(hit) =>
                  handleAddToChat({
                    path: hit.path,
                    startLine: hit.line,
                    endLine: hit.line,
                    text: hit.snippet,
                  })
                }
              />
            )}

            {/* === TAB 4: PARALLEL RACE COMPARE === */}
            {mainTab === 'race' && (
              <RaceArenaView
                raceGroupName={raceGroupName}
                raceWinnerId={raceWinnerId}
                candidates={raceCandidates}
                filesBySession={(() => {
                  const map: Record<number, readonly string[]> = {};
                  if (!raceGroupName) return map;
                  for (const racer of sessionList) {
                    if (racer.race_group !== raceGroupName) continue;
                    const ws = workspaceById.get(racer.workspace_id);
                    map[racer.id] = extractChangedPathsFromPatch(extractPatchFromDiffSummary(ws?.diff_summary ?? null));
                  }
                  return map;
                })()}
                scorecards={
                  raceGroupName
                    ? sessionList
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
                        })
                    : []
                }
                busy={busy}
                onMergeWinner={() => {
                  const winnerWs = workspaceList.find((w) => String(w.id) === raceWinnerId);
                  openMergeModal(winnerWs ?? focusedWorkspace);
                }}
                onLaunchRace={() => setModal('race')}
                onInspectSessionDiff={(sessionId) => {
                  setSessionParam(sessionId);
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setReviewPane('diff');
                }}
                onReverifySession={(sessionId) =>
                  void runAction(() =>
                    cmdRunVerification.run(
                      { id: sessionId },
                      { spec_path: 'SPEC.md', color_scheme: look.mode === 'light' ? 'light' : 'dark' },
                    ),
                  )
                }
                onPickWinner={(wsId) => void runAction(() => cmdPickRaceWinner.run({ id: Number(wsId) }, {}))}
                onInspectCandidateWorkspace={(wsId) => {
                  const match = sessionList.find((s) => String(s.workspace_id) === wsId);
                  if (match) {
                    setSessionParam(match.id);
                    setMainTab('workspace');
                  }
                }}
              />
            )}

            {/* === TAB 5: WORKTREE ROUTINES === */}
            {mainTab === 'routines' && (
              <RoutinesView
                routines={routineList}
                runs={routineRunList}
                repositories={repoList.map((r) => ({ id: r.id, name: r.name, slug: r.slug }))}
                busy={busy}
                onBackToWorkspace={() => setMainTab('workspace')}
                onRunRoutineNow={(routineId) =>
                  void runAction(() => cmdRunRoutineNow.run({ id: routineId }, { trigger_source: 'manual' }))
                }
                onToggleRoutine={(routineId) =>
                  void runAction(() => cmdToggleRoutine.run({ id: routineId }, {}))
                }
                onCreateRoutine={(payload) =>
                  void runAction(() =>
                    cmdCreateRoutine.run(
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
                onInspectSessionDiff={(sessId) => {
                  setSessionParam(sessId);
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setReviewPane('diff');
                }}
                workflowTemplates={workflowTemplates}
                activeSessionId={activeSession?.id}
                dagRunning={dagRunning}
                latestDagRun={latestDagRun}
                onCloseDagRun={() => setLatestDagRun(null)}
                onSendDagSummaryToThread={(summaryText) => {
                  setComposerText(summaryText);
                  setMainTab('workspace');
                  setShowChatPane(true);
                  notify('good', 'Loaded DAG Mission Control summary into composer.');
                }}
                onRunWorkflowTemplate={(slug) => {
                  if (!activeSession) {
                    notify('info', 'Select or start a session first to run a Workflow DAG.');
                    return;
                  }
                  void runAction(async () => {
                    setDagRunning(true);
                    try {
                      if (spendBudget.shouldBlockLaunch) {
                        notify('bad', spendBudget.headline);
                        setSettingsOpen(true);
                        return;
                      }
                      const out = await cmdRunWorkflowDag.run(
                        { id: activeSession.id },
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
                    const out = await cmdSaveWorkflowTemplate.run(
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
            )}

            {/* === TAB 6: GITHUB PR & REVIEW COCKPIT === */}
            {mainTab === 'github' && (
              <GithubCockpitView
                prs={githubPrList}
                repositories={repoList.map((r) => ({
                  id: r.id,
                  name: r.name,
                  slug: r.slug,
                  default_branch: r.default_branch,
                  remote_url: r.remote_url,
                  watched: r.watched,
                  active: r.active,
                }))}
                notifications={githubNotifications}
                discoveredRepos={discoveredGithubRepos}
                prDetailById={prDetailById}
                actionsRuns={actionsRuns}
                activeActionDetail={activeActionDetail}
                workflowDispatches={workflowDispatches}
                activeActionArtifacts={activeActionArtifacts}
                activeSessionId={activeSession?.id ?? null}
                onDispatchWorkflow={(repoId, slug, workflowFile, ref, inputs) =>
                  void runAction(async () => {
                    const out = await cmdDispatchGithubWorkflow.run(
                      { id: repoId },
                      {
                        repo_slug: slug,
                        workflow_file: workflowFile,
                        ref,
                        inputs_json: JSON.stringify(inputs),
                      },
                    );
                    if (out.status === 'applied') void handleListActionsRuns(repoId, slug);
                    return out;
                  })
                }
                onMergePrTrain={(repoId, prIds) =>
                  void runAction(() =>
                    cmdMergePrTrain.run(
                      { id: repoId },
                      { strategy: 'squash', pr_ids_csv: prIds.join(',') },
                    ),
                  )
                }
                onCascadeRebasePrStack={(repoId, prIds, dryRun) =>
                  void runAction(async () => {
                    const out = await cmdCascadeRebasePrStack.run(
                      { id: repoId },
                      { pr_ids_json: JSON.stringify(prIds), dry_run: dryRun },
                    );
                    if (out.status === 'applied' && out.output) {
                      notify(out.output.ok ? 'good' : 'bad', out.output.summary);
                    }
                    return out;
                  })
                }
                onSyncPrProof={(prId) => void handleSyncPrProof(prId)}
                busy={busy}
                syncing={syncingCockpit}
                onSyncCockpit={() => {
                  const targetRepoId = repoList[0]?.id;
                  if (!targetRepoId) return;
                  setSyncingCockpit(true);
                  void runAction(() => cmdSyncGithubCockpit.run({ id: targetRepoId }, {})).finally(() =>
                    setSyncingCockpit(false),
                  );
                }}
                onToggleWatchRepo={(repoId) =>
                  void runAction(() => cmdToggleWatchRepo.run({ id: repoId }, {}))
                }
                onDiscoverRepos={(owner) => {
                  const targetRepoId = repoList[0]?.id;
                  if (!targetRepoId) return;
                  void runAction(async () => {
                    const out = await cmdDiscoverGithubRepos.run(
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
                  void runAction(() => cmdRegisterGithubRepo.run({ id: targetRepoId }, input));
                }}
                onOpenPrInWorkbench={(prId, intent = 'open') => {
                  void runAction(async () => {
                    const out = await cmdOpenPrInWorkbench.run({ id: prId }, { intent });
                    if (out.status === 'applied' && out.output?.session_id) {
                      const targetSessionId = out.output.session_id;
                      setSessionParam(targetSessionId);
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setShowChatPane(true);
                      setReviewPane('diff');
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
                        await cmdSendPrompt.run(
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
                onInspectPr={(prId) => void handleInspectPr(prId)}
                onOpenDoctor={() => {
                  setDoctorOpen(true);
                  void handleRunDoctor(true);
                }}
                onSubmitPrReview={(prId, event, body) =>
                  void runAction(() =>
                    cmdSubmitPrReview.run({ id: prId }, body ? { event, body } : { event }),
                  )
                }
                onMergePr={(prId, method) =>
                  void runAction(() => cmdMergeGithubPr.run({ id: prId }, { method }))
                }
                onRerunChecks={(prId) =>
                  void runAction(() => cmdRerunGithubChecks.run({ id: prId }, {}))
                }
                onTogglePrDraft={(prId) =>
                  void runAction(async () => {
                    const out = await cmdTogglePrDraft.run({ id: prId }, {});
                    if (out.status === 'applied') void handleInspectPr(prId);
                    return out;
                  })
                }
                onReplyPrThread={(prId, body, file, line) => {
                  const payload: { body: string; file?: string; line?: number } = { body };
                  if (file) payload.file = file;
                  if (typeof line === 'number' && line > 0) payload.line = line;
                  void runAction(async () => {
                    const out = await cmdReplyGithubPr.run({ id: prId }, payload);
                    if (out.status === 'applied') void handleInspectPr(prId);
                    return out;
                  });
                }}
                latestVerifyStatus={latestVerification?.status ?? null}
                onSubmitBatchedReview={(prId, event, body, comments) =>
                  void runAction(async () => {
                    const out = await cmdSubmitBatchedPrReview.run(
                      { id: prId },
                      { event, ...(body ? { body } : {}), comments_json: JSON.stringify(comments) },
                    );
                    if (out.status === 'applied') void handleInspectPr(prId);
                    return out;
                  })
                }
                onResolvePrThread={(prId, resolve, threadId) =>
                  void runAction(async () => {
                    const payload: { resolve: boolean; thread_id?: string } = { resolve };
                    if (threadId) payload.thread_id = threadId;
                    const out = await cmdResolveGithubThread.run({ id: prId }, payload);
                    if (out.status === 'applied') void handleInspectPr(prId);
                    return out;
                  })
                }
                onUpdatePrBranch={(prId) =>
                  void runAction(() => cmdUpdatePrBranchFromBase.run({ id: prId }, {}))
                }
                onPlanPrAutoFix={(pr) => void handlePlanPrAutoFix(pr)}
                onFixAllPrThreads={(prId) => {
                  void runAction(async () => {
                    const out = await cmdFixAllPrThreads.run({ id: prId }, {});
                    if (out.status === 'applied' && out.output?.prompt) {
                      setComposerText(out.output.prompt);
                      setMainTab('workspace');
                      setShowChatPane(true);
                    }
                    return out;
                  });
                }}
                onListActionsRuns={(repoId, slug, branch) =>
                  void handleListActionsRuns(repoId, slug, branch)
                }
                onInspectActionJob={(repoId, slug, runId, jobId) =>
                  void handleInspectActionJob(repoId, slug, runId, jobId)
                }
                onCancelActionRun={(repoId, slug, runId) =>
                  void runAction(async () => {
                    const out = await cmdCancelGithubActionRun.run(
                      { id: repoId },
                      { repo_slug: slug, run_id: runId },
                    );
                    if (out.status === 'applied') void handleListActionsRuns(repoId, slug);
                    return out;
                  })
                }
                onSendCiLogToAgent={(summary) => {
                  setComposerText(summary);
                  setMainTab('workspace');
                  setShowChatPane(true);
                  notify('info', 'Loaded failing CI log details into chat composer — review and press Send.');
                }}
                onJumpToCodeFile={(filePath) => {
                  if (!focusedWorkspace) return;
                  setMainTab('workspace');
                  setShowDiffPane(true);
                  setFilesRailOpen(true);
                  setReviewPane('code');
                  void loadWorkspaceFile(focusedWorkspace.id, filePath);
                }}
                onStartSessionFromNotif={(itemId, repositoryId) => {
                  void runAction(async () => {
                    const out = await cmdStartSessionFromExternalItem.run(
                      { id: itemId },
                      { repository_id: repositoryId },
                    );
                    if (out.status === 'applied' && out.output?.session_id) {
                      setSessionParam(out.output.session_id);
                      setMainTab('workspace');
                      setShowChatPane(true);
                    }
                    return out;
                  });
                }}
                onPinNotifToSession={(itemId, sessionId) =>
                  void runAction(() =>
                    cmdPinExternalItemToSession.run({ id: itemId }, { session_id: sessionId }),
                  )
                }
                onJumpToSession={(sessId) => {
                  setSessionParam(sessId);
                  setMainTab('workspace');
                  setShowChatPane(true);
                }}
              />
            )}

            {/* === TAB 7: UNIFIED CONNECTORS HUB (JIRA / CONFLUENCE / SLACK / TEAMS) === */}
            {mainTab === 'connectors' && (
              <ConnectorsView
                connectors={connectorList}
                externalItems={externalItemList}
                repositories={repoList.map((r) => ({ id: r.id, name: r.name, slug: r.slug }))}
                activeSessionId={activeSession?.id ?? null}
                themeMode={look.mode === 'dark' ? 'dark' : 'light'}
                busy={busy}
                onSyncConnector={(connectorId) =>
                  void runAction(() => cmdSyncConnector.run({ id: connectorId }, {}))
                }
                onSendTestAlert={(connectorId, providerName) =>
                  void runAction(() =>
                    cmdSendConnectorTestAlert.run(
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
                  void runAction(() => cmdUpsertConnector.run({ id: targetRepoId }, input));
                }}
                onStartSessionFromItem={(itemId, repositoryId) => {
                  void runAction(async () => {
                    const out = await cmdStartSessionFromExternalItem.run(
                      { id: itemId },
                      { repository_id: repositoryId },
                    );
                    if (out.status === 'applied' && out.output?.session_id) {
                      setSessionParam(out.output.session_id);
                      setMainTab('workspace');
                      setShowChatPane(true);
                    }
                    return out;
                  });
                }}
                onPinItemToSession={(itemId, sessionId) =>
                  void runAction(() =>
                    cmdPinExternalItemToSession.run({ id: itemId }, { session_id: sessionId }),
                  )
                }
                onJumpToSession={(sessId) => {
                  setSessionParam(sessId);
                  setMainTab('workspace');
                  setShowChatPane(true);
                }}
              />
            )}
          </div>
        </div>

        {/* === DRAG-RESIZABLE BOTTOM DRAWER (NEEDS YOU / TERMINAL) === */}
        <BottomDrawerShell
          open={!bottomCollapsed}
          height={bottomHeight}
          dragging={draggingPane === 'bottom'}
          activeTab={bottomTab}
          onStartResize={startResizeDrag('bottom')}
          onResetHeight={() => setBottomHeight(240)}
          onSelectTab={(id) => setBottomTab(id as BottomTab)}
          onHide={() => setBottomCollapsed(true)}
          tabs={[
            {
              id: 'approvals',
              label: 'Needs You',
              badge: String(approvalItems.length),
              tone: approvalItems.length > 0 ? 'warning' : 'good',
            },
            {
              id: 'processes',
              label: 'Processes',
              badge: activeProcessCount > 0 ? `${activeProcessCount}/${sessionProcessList.length}` : String(sessionProcessList.length),
              tone: activeProcessCount > 0 ? 'good' : undefined,
            },
            {
              id: 'verify',
              label: 'Verify',
              badge: latestVerification
                ? `${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0}`
                : '0',
              tone:
                latestVerification?.status === 'passed'
                  ? 'good'
                  : latestVerification?.status === 'failed'
                    ? 'critical'
                    : latestVerification?.status === 'warning'
                      ? 'warning'
                      : undefined,
            },
            {
              id: 'tests',
              label: 'Tests',
              badge: testRunReport ? `${testRunReport.passedCount}/${testRunReport.passedCount + testRunReport.failedCount}` : '0',
              tone: testRunReport ? (testRunReport.ok ? 'good' : 'critical') : undefined,
            },
            { id: 'terminal', label: 'Terminal', badge: String(terminalLogList.length) },
          ]}
          headerActions={
            <>
              {bottomTab === 'approvals' && approvalItems.length >= 2 && (
                <button
                  type="button"
                  className="tk-primary-cta"
                  disabled={busy}
                  onClick={() => {
                    const ids = approvalItems.map((a) => Number(a.id)).filter(Number.isFinite);
                    void runAction(async () => {
                      for (const id of ids) {
                        await cmdApprove.run({ id }, { decision_note: 'Batch approved in Needs You queue' });
                      }
                      return { message: `Approved all ${ids.length} pending request(s).` };
                    });
                  }}
                >
                  Approve All ({approvalItems.length})
                </button>
              )}
              {bottomTab === 'processes' && activeSession && (
                <>
                  <div className="tk-seg-track">
                    <button
                      type="button"
                      className="tk-seg"
                      data-active={processScope === 'session' ? 'true' : undefined}
                      onClick={() => setProcessScope('session')}
                    >
                      Session ({sessionProcessList.length})
                    </button>
                    <button
                      type="button"
                      className="tk-seg"
                      data-active={processScope === 'fleet' ? 'true' : undefined}
                      onClick={() => setProcessScope('fleet')}
                    >
                      All Worktrees ({(fleetProcesses.data ?? []).length})
                    </button>
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    onClick={() => void handleSyncServices()}
                    title="Reconcile running PIDs, listening ports, and session-labeled Docker containers"
                  >
                    <UiIcon name="refresh" size={11.5} />
                    <span>Sync PIDs & Docker</span>
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => {
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setReviewPane('preview');
                    }}
                  >
                    Open Preview
                  </button>
                </>
              )}
              {bottomTab === 'verify' && activeSession && (
                <>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    style={{ padding: '2px 9px', fontSize: 11 }}
                    disabled={busy}
                    onClick={() => void handleRunVerification(false)}
                  >
                    Run Verify (SPEC.md)
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    onClick={() => void handleRunVerification(true)}
                    title="Run verification and seed unchecked SPEC.md acceptance items into the session Plan"
                  >
                    Seed Plan
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    onClick={() => {
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setReviewPane('preview');
                      void handleCaptureViewports();
                    }}
                  >
                    Capture 3 Viewports
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    title="Save latest viewport PNG as repo visual baseline (.taksal/baselines/*.png)"
                    onClick={() => {
                      void runAction(async () => {
                        const out = await cmdCompareVisualBaseline.run(
                          { id: activeSession.id },
                          { update_baseline: true },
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
                          notify('good', out.output.summary);
                        }
                        return out;
                      });
                    }}
                  >
                    Save Baseline
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    title="Compare latest viewport PNG pixel-by-pixel against saved baseline"
                    onClick={() => {
                      void runAction(async () => {
                        const out = await cmdCompareVisualBaseline.run(
                          { id: activeSession.id },
                          { update_baseline: false },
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
                          notify(out.output.matched ? 'good' : 'bad', out.output.summary);
                        }
                        return out;
                      });
                    }}
                  >
                    Diff Baseline
                  </button>
                  {latestVerification && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      onClick={() => {
                        let rows: Array<{ kind: string; name: string; status: string; detail: string }> = [];
                        try {
                          rows = JSON.parse(latestVerification.checks_json || '[]') as typeof rows;
                        } catch {
                          rows = [];
                        }
                        const statusGlyph = latestVerification.status === 'passed' ? '✅' : latestVerification.status === 'warning' ? '⚠️' : '❌';
                        const md = [
                          `### ${statusGlyph} Taksal Verification Proof (\`${latestVerification.spec_path}\`)`,
                          '',
                          `- **Checks:** ${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0} passed · **Console Errors:** ${latestVerification.console_errors ?? 0} · **Viewports:** ${latestVerification.viewports_captured ?? 0}`,
                          '',
                          '| Status | Kind | Check | Detail |',
                          '| --- | --- | --- | --- |',
                          ...rows.map(
                            (r) =>
                              `| ${r.status === 'passed' ? '✅' : r.status === 'warning' ? '⚠️' : '❌'} | \`${r.kind}\` | ${r.name} | ${r.detail.replace(/\|/g, '\\|')} |`,
                          ),
                        ].join('\n');
                        void navigator.clipboard?.writeText(md);
                        notify('good', 'Copied Verification Proof Markdown table for your GitHub PR!');
                      }}
                      title="Copy formatted Verification Proof Markdown table to paste into your GitHub PR"
                    >
                      Copy PR Proof
                    </button>
                  )}
                </>
              )}
              {bottomTab === 'terminal' && focusedWorkspace && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {TERMINAL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ fontFamily: 'var(--mono)', fontSize: 10.5, padding: '0 7px', whiteSpace: 'nowrap' }}
                      disabled={busy}
                      onClick={() => void handleRunTerminal(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}
            </>
          }
        >
                {bottomTab === 'approvals' ? (
                  <ApprovalQueue
                    approvals={approvalItems}
                    onApprove={(id) =>
                      void runAction(() => cmdApprove.run({ id: Number(id) }, { decision_note: 'Approved in Needs You queue' }))
                    }
                    onDeny={(id) =>
                      void runAction(() => cmdDeny.run({ id: Number(id) }, { decision_note: 'Denied in Needs You queue' }))
                    }
                    onAlwaysAllow={(approval) =>
                      void runAction(() =>
                        cmdApprove.run(
                          { id: Number(approval.id) },
                          { decision_note: `Always Allow enabled for ${approval.tool}`, always_allow: true },
                        ),
                      )
                    }
                    onApproveAllLowRisk={(ids) => {
                      void runAction(async () => {
                        const summary = await bulkApproveRequest.run(
                          ids.map((id) => ({ id: Number(id) })),
                          () => ({ decision_note: 'Batch approved (low risk)' }),
                        );
                        return { message: `Approved ${summary.succeeded}/${summary.total} low-risk request(s).` };
                      });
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
                  />
                ) : bottomTab === 'verify' ? (
                  <VerifyDrawerPanel
                    visualDiffStatus={visualDiffStatus}
                    latestVerification={latestVerification ?? null}
                    hasFocusedWorkspace={Boolean(focusedWorkspace)}
                    onOpenFile={(fp) => {
                      if (!focusedWorkspace) return;
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setReviewPane('code');
                      void loadWorkspaceFile(focusedWorkspace.id, fp);
                    }}
                  />
                ) : bottomTab === 'processes' ? (
                  <ProcessesDrawerPanel
                    hasActiveSession={Boolean(activeSession)}
                    busy={busy}
                    processScope={processScope}
                    sessionProcesses={sessionProcessList}
                    allFleetProcesses={(fleetProcesses.data ?? []) as typeof sessionProcessList}
                    serviceNameInput={serviceNameInput}
                    serviceCmdInput={serviceCmdInput}
                    servicePresets={servicePresets}
                    discoveredDbHooks={discoveredDbHooks}
                    discoveredPorts={discoveredPorts}
                    selectedLogProcId={selectedLogProcId}
                    procTelemetry={procTelemetry}
                    onServiceNameChange={setServiceNameInput}
                    onServiceCmdChange={setServiceCmdInput}
                    onStartService={(opts) => void handleStartService(opts)}
                    onStopService={(id) => void handleStopService(id)}
                    onDiscoverServices={() => void handleDiscoverServices()}
                    onRunDbHook={(hk) => {
                      if (!activeSession) return;
                      void runAction(() =>
                        cmdRunWorktreeDbHook.run(
                          { id: activeSession.id },
                          { name: hk.name, command: hk.command },
                        ),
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
                    onOpenPreview={(proc, active) => {
                      setSelectedProcessId(proc.id);
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setReviewPane('preview');
                      if (active) {
                        void handleInspectPreview(proc.preview_url || `http://127.0.0.1:${proc.port}`);
                      }
                    }}
                    onToggleLogProc={setSelectedLogProcId}
                    onSendLogsToAgent={(targetProc) => {
                      const tail = (targetProc.log_tail || '').slice(-2200);
                      setComposerText(
                        `Investigate ${targetProc.status} service \`${targetProc.name}\` (\`${targetProc.command}\`):\n\`\`\`\n${tail}\n\`\`\`\nIdentify the root cause and fix it.`,
                      );
                      setMainTab('workspace');
                      setShowChatPane(true);
                      notify('info', `Loaded ${targetProc.name} logs into chat composer.`);
                    }}
                  />
                ) : bottomTab === 'tests' ? (
                  <TestRunnerPanel
                    workspaceId={focusedWorkspace?.id}
                    report={testRunReport}
                    targetFile={testTargetFile}
                    running={testRunning}
                    disabled={!focusedWorkspace}
                    onTargetFileChange={setTestTargetFile}
                    onRunTests={(tf) => void handleRunTestSuite(tf)}
                    onStopTests={() => void handleStopTerminal()}
                    onSendFailureToAgent={(prompt) => {
                      setComposerText(prompt);
                      setMainTab('workspace');
                      setShowChatPane(true);
                      notify('info', 'Loaded failing test report into chat composer — press Enter to fix.');
                    }}
                  />
                ) : (
                  <TerminalPanel
                    workspaceId={focusedWorkspace?.id}
                    attachedWorkspaces={activeAttached.map((a) => ({
                      workspaceId: a.workspaceId,
                      shortLabel: a.shortLabel,
                      branch: a.branch,
                    }))}
                    onSwitchWorkspace={(wsId) => setScopedWorkspaceId(wsId)}
                    title={focusedWorkspace ? `${shortRepoLabel(focusedRepo?.slug)} (${focusedWorkspace.branch})` : 'Worktree Terminal'}
                    branchLabel={focusedWorkspace?.branch ?? 'worktree'}
                    cwdRel={focusedWorkspace ? (termCwdByWs[focusedWorkspace.id] ?? '') : ''}
                    resolvedTheme={resolvedTheme}
                    logs={terminalLogList.map((l) => ({
                      id: l.id,
                      command: l.command,
                      output: l.output,
                      exit_code: l.exit_code ?? 0,
                      created_at: String(l.created_at),
                    }))}
                    parsedLocations={focusedWorkspace ? (termLocationsByWs[focusedWorkspace.id] ?? []) : []}
                    commandText={termCommand}
                    busy={busy}
                    running={terminalRunning}
                    disabled={!focusedWorkspace}
                    onCommandTextChange={setTermCommand}
                    onRunCommand={(cmd) => void handleRunTerminal(cmd)}
                    onStopCommand={() => void handleStopTerminal()}
                    onJumpToFileLine={(file, line) => {
                      if (!focusedWorkspace) return;
                      setMainTab('workspace');
                      setShowDiffPane(true);
                      setReviewPane('code');
                      void loadWorkspaceFile(focusedWorkspace.id, file);
                      notify('info', `Opened ${file}:${line} in code viewer.`);
                    }}
                    onSendFailureToAgent={(prompt) => {
                      setComposerText(prompt);
                      setShowChatPane(true);
                      notify('info', 'Loaded terminal failure into chat composer — press Enter to fix.');
                    }}
                  />
                )}
        </BottomDrawerShell>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          items={paletteItems}
          onSelect={handlePaletteSelect}
        />

        {/* === MODAL: ⌘P QUICK-OPEN FILES & SYMBOLS === */}
        {quickOpenOpen && activeSession && (
          <QuickOpenModal
            query={quickOpenQuery}
            symbols={quickOpenSymbols}
            files={quickOpenFiles}
            busy={busy}
            onQueryChange={(val) => {
              setQuickOpenQuery(val);
              void handleOpenQuickOpen(val);
            }}
            onClose={() => setQuickOpenOpen(false)}
            onOpenTarget={(workspaceId, path) => {
              setQuickOpenOpen(false);
              setScopedWorkspaceId(workspaceId);
              setMainTab('workspace');
              setShowDiffPane(true);
              setFilesRailOpen(true);
              setReviewPane('code');
              void loadWorkspaceFile(workspaceId, path);
            }}
            onPinContext={(payload) => void handleUpsertContext(payload)}
          />
        )}

        {/* === MODAL: ENVIRONMENT & PROVIDER DOCTOR === */}
        {doctorOpen && (
          <EnvironmentDoctorModal
            report={doctorReport}
            loading={doctorLoading}
            signingInTarget={signingInTarget}
            onClose={() => setDoctorOpen(false)}
            onRefresh={() => void handleRunDoctor()}
            onSignIn={(target) => void handleLaunchCliSignIn(target)}
            onCopyNotice={(msg) => notify('good', msg)}
            worktreeHygiene={worktreeHygiene}
            hygieneLoading={hygieneLoading}
            hygieneSweeping={hygieneSweeping}
            onScanWorktrees={() => void handleScanWorktrees()}
            onSweepSafeWorktrees={() => void handleSweepSafeWorktrees()}
          />
        )}

        {/* === MODAL: COST, EFFICIENCY & SMART ROUTING === */}
        {analyticsOpen && (
          <AnalyticsModal
            report={analyticsReport}
            policy={routingPolicy}
            days={analyticsDays}
            loading={analyticsLoading}
            savingPolicy={savingRoutingPolicy}
            onClose={() => setAnalyticsOpen(false)}
            onChangeDays={(d) => {
              setAnalyticsDays(d);
              void loadWorkspaceAnalytics(d);
            }}
            onRefresh={() => void loadWorkspaceAnalytics()}
            onSavePolicy={(patch) => void handleSaveRoutingPolicy(patch)}
            onDownloadDigest={(d) => void handleDownloadDigest(d)}
          />
        )}

        {/* === MODAL: SETTINGS & APPEARANCE (⌘,) === */}
        <SettingsModal
          open={settingsOpen}
          themePref={themePref}
          resolvedTheme={resolvedTheme}
          accentPalette={accentPalette}
          densityPref={densityPref}
          diffStyle={diffStyle}
          chatPosition={chatPosition}
          autoWatchDiff={autoWatchDiff}
          compactChatMeta={compactChatMeta}
          expandReasoningByDefault={expandReasoningByDefault}
          reasoningEffort={reasoningEffort}
          spendCapPolicy={spendCapPolicy}
          todaySpendUsd={spendBudget.todaySpendUsd}
          repoSpendUsd={spendBudget.repoSpendUsd}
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
          onSaveRepoPermissions={(patch) => void handleSaveRepoPermissions(patch)}
          repoHooks={repoHooks}
          onInstallHookPreset={(presetId) => void handleInstallHookPreset(presetId)}
          onRemoveHook={(hookId) => void handleRemoveHook(hookId)}
          onTestHooks={(ev) => void handleTestHooks(ev)}
          externalSetup={externalSetup}
          onImportExternalRules={() => void handleImportExternalRules()}
          onImportCliSession={(filePath) => void handleImportCliSession(filePath)}
          remoteRunners={remoteRunnersState}
          onSaveRemoteRunner={(input) => void handleSaveRemoteRunner(input)}
          onRemoveRemoteRunner={(name) => void handleRemoveRemoteRunner(name)}
          onProbeRemoteRunner={(name) => void handleProbeRemoteRunner(name)}
          isStandaloneApp={isStandaloneApp}
          hasDeferredInstallPrompt={Boolean(deferredInstallPrompt)}
          onChangeTheme={setThemePref}
          onChangeAccent={setAccentPalette}
          onChangeDensity={setDensityPref}
          onChangeDiffStyle={setDiffStyle}
          onChangeChatPosition={setChatPosition}
          onToggleAutoWatchDiff={() => setAutoWatchDiff((v) => !v)}
          onToggleCompactChatMeta={() => setCompactChatMeta((v) => !v)}
          onToggleExpandReasoning={() => setExpandReasoningByDefault((v) => !v)}
          onChangeReasoningEffort={setReasoningEffort}
          onOpenDoctor={() => {
            setDoctorOpen(true);
            void handleRunDoctor(true);
          }}
          onOpenAnalytics={() => {
            setAnalyticsOpen(true);
            void loadWorkspaceAnalytics();
          }}
          onOpenContext={() => void handleOpenContextSkills('context')}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenAsApp={() => void handleOpenAsApp()}
          onClose={() => setSettingsOpen(false)}
        />

        {/* === MODAL: KEYBOARD SHORTCUTS CHEAT SHEET (?) === */}
        <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

        {/* === MODAL: BRANCHES & STASH DRAWER (⌘⇧B) === */}
        <GitBranchStashModal
          open={branchDrawerOpen}
          workspaceName={focusedWorkspace?.name ?? 'Worktree'}
          snapshot={activeBranchSnapshot}
          loading={branchDrawerLoading}
          busyOp={branchBusyOp}
          previewStashRef={previewStashRef}
          previewStashDiff={previewStashDiff}
          attachedReposCount={activeAttached.length}
          onMultiRepoCommitAll={(commitMessage) => void handleMultiRepoGitSync('commit_all', { commitMessage })}
          onMultiRepoBranchAll={(branchName) => void handleMultiRepoGitSync('branch_all', { branchName })}
          onClose={() => setBranchDrawerOpen(false)}
          onRefresh={() => void handleRunBranchStashOp('list', { silent: true })}
          onCheckoutBranch={(branchName) => void handleRunBranchStashOp('checkout', { branchName })}
          onCreateBranch={(branchName) => void handleRunBranchStashOp('create_branch', { branchName })}
          onStashPush={(message) => void handleRunBranchStashOp('stash_push', { message })}
          onStashPop={(stashRef) => void handleRunBranchStashOp('stash_pop', { stashRef })}
          onStashDrop={(stashRef) => void handleRunBranchStashOp('stash_drop', { stashRef })}
          onPreviewStash={(stashRef) => void handleRunBranchStashOp('stash_show', { stashRef })}
          onRebaseBase={() => void handleRunBranchStashOp('rebase_base')}
        />

        {/* === MODAL: WORKTREE TURN CHECKPOINTS & REWIND === */}
        {checkpointsOpen && activeSession && (
          <CheckpointsModal
            sessionTitle={activeSession.title}
            branchName={focusedWorkspace?.branch ?? 'main'}
            checkpoints={checkpointsList}
            loading={checkpointsLoading}
            rewindingId={rewindingCheckpointId}
            selectedCheckpointId={selectedCheckpointId}
            checkpointDiff={checkpointDiff}
            loadingDiff={loadingCheckpointDiff}
            onInspectDiff={(id) => void handleInspectCheckpointDiff(id)}
            onClose={() => setCheckpointsOpen(false)}
            onRefresh={() => void handleOpenCheckpoints()}
            onRewind={(id) => void handleRewindCheckpoint(id)}
          />
        )}

        {/* === MODAL: CONTEXT BUDGET, SKILLS & PLUGINS === */}
        {modal === 'context' && activeSession && (
          <ContextSkillsModal
            sessionTitle={activeSession.title}
            modelLabel={activeSession.model_override || 'claude-sonnet-4-6'}
            activeFilePath={loadedFile?.path ?? selectedDiffFile ?? 'SPEC.md'}
            budget={contextBudget}
            efficiency={{
              inputTokens: activeSession.input_tokens ?? 0,
              cachedTokens: activeSession.cached_tokens ?? 0,
              outputTokens: activeSession.output_tokens ?? 0,
              tokensSaved: activeSession.tokens_saved ?? 0,
              estimatedCostUsd: activeSession.estimated_cost_usd ?? 0,
              tokenBudget: activeSession.token_budget ?? 250000,
              autoCompactPct: activeSession.auto_compact_pct ?? 70,
            }}
            contextItems={sessionContextList}
            skills={discoveredSkills}
            plugins={discoveredPlugins}
            contextPacks={discoveredContextPacks}
            promptInspector={promptInspector}
            externalMcpProbes={externalMcpProbes}
            probingMcp={probingMcp}
            onProbeExternalMcp={() => void handleProbeExternalMcp()}
            evalReport={evalReport}
            runningEval={runningEval}
            onRunEvalBenchmark={(trials, saveBaseline) => void handleRunEvalBenchmark(trials, saveBaseline)}
            repoMemory={repoMemoryEntries}
            repoPersonas={repoPersonas}
            knowledgeDocs={knowledgeDocs}
            knowledgeCitations={knowledgeCitations}
            onLoadKnowledgeDocs={() => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void cmdManageKnowledgeBase.run({ id: targetRepoId }, { action: 'list' }).then((out) => {
                if (out.status === 'applied') {
                  try {
                    setKnowledgeDocs(JSON.parse(out.output.docs_json) as KnowledgeDocUiItem[]);
                  } catch {
                    // ignore
                  }
                }
              });
            }}
            onSaveKnowledgeDoc={(payload) => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void runAction(async () => {
                const out = await cmdManageKnowledgeBase.run(
                  { id: targetRepoId },
                  {
                    action: 'save',
                    filename: payload.filename,
                    ...(payload.textContent ? { text_content: payload.textContent } : {}),
                    ...(payload.base64Content ? { base64_content: payload.base64Content } : {}),
                  },
                );
                if (out.status === 'applied') {
                  try {
                    setKnowledgeDocs(JSON.parse(out.output.docs_json) as KnowledgeDocUiItem[]);
                  } catch {
                    // ignore
                  }
                }
                return out;
              });
            }}
            onRemoveKnowledgeDoc={(fname) => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void runAction(async () => {
                const out = await cmdManageKnowledgeBase.run({ id: targetRepoId }, { action: 'remove', filename: fname });
                if (out.status === 'applied') {
                  try {
                    setKnowledgeDocs(JSON.parse(out.output.docs_json) as KnowledgeDocUiItem[]);
                  } catch {
                    // ignore
                  }
                }
                return out;
              });
            }}
            onSearchKnowledgeDocs={(q) => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void cmdManageKnowledgeBase.run({ id: targetRepoId }, { action: 'search', query: q }).then((out) => {
                if (out.status === 'applied') {
                  try {
                    setKnowledgeDocs(JSON.parse(out.output.docs_json) as KnowledgeDocUiItem[]);
                    setKnowledgeCitations(JSON.parse(out.output.citations_json) as KnowledgeCitationUiItem[]);
                  } catch {
                    // ignore
                  }
                }
              });
            }}
            onLoadMemoryAndPersonas={() => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void (async () => {
                const [memOut, perOut] = await Promise.all([
                  cmdManageRepoMemory.run({ id: targetRepoId }, { action: 'list' }),
                  cmdManageRepoPersonas.run({ id: targetRepoId }, { action: 'list' }),
                ]);
                if (memOut.status === 'applied') {
                  try {
                    setRepoMemoryEntries(JSON.parse(memOut.output.entries_json) as RepoMemoryEntryView[]);
                  } catch {
                    // ignore
                  }
                }
                if (perOut.status === 'applied') {
                  try {
                    setRepoPersonas(JSON.parse(perOut.output.personas_json) as AgentPersonaView[]);
                  } catch {
                    // ignore
                  }
                }
              })();
            }}
            onAddRepoMemory={(payload) => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void runAction(async () => {
                const out = await cmdManageRepoMemory.run(
                  { id: targetRepoId },
                  { action: 'add', category: payload.category, title: payload.title, content: payload.content },
                );
                if (out.status === 'applied') {
                  try {
                    setRepoMemoryEntries(JSON.parse(out.output.entries_json) as RepoMemoryEntryView[]);
                  } catch {
                    // ignore
                  }
                }
                return out;
              });
            }}
            onRemoveRepoMemory={(entryId) => {
              const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
              if (!targetRepoId) return;
              void runAction(async () => {
                const out = await cmdManageRepoMemory.run(
                  { id: targetRepoId },
                  { action: 'remove', entry_id: entryId },
                );
                if (out.status === 'applied') {
                  try {
                    setRepoMemoryEntries(JSON.parse(out.output.entries_json) as RepoMemoryEntryView[]);
                  } catch {
                    // ignore
                  }
                }
                return out;
              });
            }}
            onApplyPersona={(persona) => {
              void handleUpsertContext({
                kind: 'note',
                ref: `persona:${persona.slug}`,
                title: `Persona · ${persona.name} (${persona.role})`,
                content: persona.instructions,
                enabled: true,
              });
              notify('good', `Applied "${persona.name}" persona to session context.`);
            }}
            busy={busy}
            initialTab={contextModalTab}
            onClose={() => setModal(null)}
            onSyncCatalog={() => void handleSyncSkills()}
            onInspectPrompt={() => void handleInspectPrompt()}
            onUpsertContext={(payload) => void handleUpsertContext(payload)}
            onCompactHistory={() => void handleCompactHistory()}
            onSaveContextPack={(name) =>
              void runAction(async () => {
                const out = await cmdSaveSessionContextPack.run({ id: activeSession.id }, { name });
                if (out.status === 'applied') await handleSyncSkills();
                return out;
              })
            }
            onApplyContextPack={(slug) =>
              void runAction(() => cmdApplySessionContextPack.run({ id: activeSession.id }, { slug }))
            }
            onUpdateBudget={(tokenBudget, autoCompactPct) =>
              void runAction(() =>
                cmdUpdateBudget.run(
                  { id: activeSession.id },
                  { token_budget: tokenBudget, auto_compact_pct: autoCompactPct },
                ),
              )
            }
            onWriteMcpJson={
              focusedWorkspace
                ? () => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4111';
                    void runAction(async () => {
                      const res = await cmdWriteMcpConfigToRepo.run(
                        { id: focusedWorkspace.id },
                        { base_url: origin },
                      );
                      await handleSyncSkills();
                      return res;
                    });
                  }
                : undefined
            }
            onOpenFile={(fp) => {
              if (!focusedWorkspace) return;
              setMainTab('workspace');
              setShowDiffPane(true);
              setReviewPane('code');
              void loadWorkspaceFile(focusedWorkspace.id, fp);
            }}
          />
        )}

        {/* === MEMOIZED SESSION & GIT CRUD MODALS HOST (Wave 52) === */}
        <SessionCrudModals
          modal={modal}
          busy={busy}
          onClose={() => setModal(null)}
          activeSession={activeSession}
          focusedWorkspace={focusedWorkspace}
          focusedRepo={focusedRepo}
          isMultiRepoSession={isMultiRepoSession}
          activeAttachedCount={activeAttached.length}
          repoOptions={repoList.map((r) => ({ value: String(r.id), label: `${r.name} (${r.slug})` }))}
          repoItems={repoList.map((r) => ({ id: r.id, name: r.name }))}
          workspaceOptions={workspaceList
            .filter((w) => w.status !== 'archived')
            .map((w) => ({ value: String(w.id), label: `${w.name} [${w.branch}]` }))}
          unattachedWorkspaceOptions={workspaceList
            .filter((w) => w.status !== 'archived' && !activeAttached.some((a) => a.workspaceId === w.id))
            .map((w) => ({ value: String(w.id), label: `${w.name} [${w.branch}]` }))}
          providerOptions={providerList.map((p) => ({
            value: String(p.id),
            label: p.name.replace(/\s*\([^)]*\)\s*/g, '').trim() || p.name,
          }))}
          renameTargetId={renameTargetId}
          renameTitle={renameTitle}
          renameRole={renameRole}
          onRenameTitleChange={setRenameTitle}
          onRenameRoleChange={setRenameRole}
          onConfirmRename={() => {
            if (renameTargetId == null) return;
            void runAction(async () => {
              const res = await cmdRenameSession.run(
                { id: renameTargetId },
                {
                  title: renameTitle.trim(),
                  agent_role: renameRole as 'lead' | 'coder' | 'researcher' | 'reviewer' | 'cli_worker',
                },
              );
              if (res.status === 'applied') setModal(null);
              return res;
            });
          }}
          attachRepoId={attachRepoId}
          attachWorkspaceId={attachWorkspaceId}
          attachBranch={attachBranch}
          attachAlias={attachAlias}
          onAttachRepoIdChange={setAttachRepoId}
          onAttachWorkspaceIdChange={setAttachWorkspaceId}
          onAttachBranchChange={setAttachBranch}
          onAttachAliasChange={setAttachAlias}
          onConfirmAttachRepo={() => {
            if (!activeSession) return;
            void runAction(async () => {
              const res = await cmdAttachWorkspace.run(
                { id: activeSession.id },
                {
                  ...(attachWorkspaceId
                    ? { workspace_id: Number(attachWorkspaceId) }
                    : { repository_id: Number(attachRepoId) }),
                  ...(attachBranch.trim() ? { branch: attachBranch.trim() } : {}),
                  ...(attachAlias.trim() ? { alias: attachAlias.trim() } : {}),
                  added_by: 'user',
                },
              );
              if (res.status === 'applied') {
                setScopedWorkspaceId('all');
                setModal(null);
              }
              return res;
            });
          }}
          prMultiRepo={prMultiRepo}
          prTitle={prTitle}
          prBaseBranch={prBaseBranch}
          prBody={prBody}
          prDraft={prDraft}
          prAutoCommit={prAutoCommit}
          onPrMultiRepoChange={setPrMultiRepo}
          onPrTitleChange={setPrTitle}
          onPrBaseBranchChange={setPrBaseBranch}
          onPrBodyChange={setPrBody}
          onPrDraftChange={setPrDraft}
          onPrAutoCommitChange={setPrAutoCommit}
          onConfirmPr={() => {
            if (!focusedWorkspace) return;
            void runAction(async () => {
              if (prMultiRepo && activeSession) {
                const res = await cmdCreateMultiRepoPRs.run(
                  { id: activeSession.id },
                  {
                    title: prTitle.trim(),
                    ...(prBody.trim() ? { body: prBody.trim() } : {}),
                    draft: prDraft,
                    auto_commit: prAutoCommit,
                  },
                );
                if (res.status === 'applied') setModal(null);
                return res;
              }
              const res = await cmdCreatePr.run(
                { id: focusedWorkspace.id },
                {
                  title: prTitle.trim(),
                  ...(prBody.trim() ? { body: prBody.trim() } : {}),
                  ...(prBaseBranch.trim() ? { base_branch: prBaseBranch.trim() } : {}),
                  draft: prDraft,
                  auto_commit: prAutoCommit,
                },
              );
              if (res.status === 'applied') setModal(null);
              return res;
            });
          }}
          sessTitle={sessTitle}
          sessWsId={sessWsId}
          sessExtraRepoIds={sessExtraRepoIds}
          sessRole={sessRole}
          sessMode={sessMode}
          sessRuntime={sessRuntime}
          sessProviderId={sessProviderId}
          onSessTitleChange={setSessTitle}
          onSessWsIdChange={setSessWsId}
          onToggleSessExtraRepo={(repoId, checked) =>
            setSessExtraRepoIds((prev) => (checked ? [...prev, repoId] : prev.filter((id) => id !== repoId)))
          }
          onSessRoleChange={setSessRole}
          onSessModeChange={setSessMode}
          onSessRuntimeChange={setSessRuntime}
          onSessProviderIdChange={setSessProviderId}
          onConfirmNewSession={() => {
            void runAction(async () => {
              const res = await cmdStartSession.run(
                { id: Number(sessWsId) },
                {
                  title: sessTitle.trim(),
                  agent_role: sessRole as 'lead' | 'coder' | 'researcher' | 'reviewer',
                  runtime_kind: sessRuntime as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini',
                  permission_mode: sessMode as 'plan' | 'ask' | 'auto',
                  ...(sessProviderId ? { provider_account_id: Number(sessProviderId) } : {}),
                  ...(sessExtraRepoIds.length > 0 ? { extra_repository_ids: sessExtraRepoIds.join(',') } : {}),
                },
              );
              if (res.status === 'applied' && res.output?.session_id) {
                setSessionParam(res.output.session_id);
                setSessTitle('');
                setSessExtraRepoIds([]);
                setModal(null);
              }
              return res;
            });
          }}
          wtRepoId={wtRepoId}
          wtName={wtName}
          wtBranch={wtBranch}
          onWtRepoIdChange={setWtRepoId}
          onWtNameChange={setWtName}
          onWtBranchChange={setWtBranch}
          onConfirmNewWorktree={() => {
            void runAction(async () => {
              const res = await cmdCreateWorkspace.run(
                { id: Number(wtRepoId) },
                { name: wtName.trim(), branch: wtBranch.trim() },
              );
              if (res.status === 'applied') {
                setWtName('');
                setWtBranch('');
                setModal(null);
              }
              return res;
            });
          }}
          subTitle={subTitle}
          subRole={subRole}
          subPrompt={subPrompt}
          onSubTitleChange={setSubTitle}
          onSubRoleChange={setSubRole}
          onSubPromptChange={setSubPrompt}
          onConfirmSpawnSubagent={() => {
            if (!activeSession) return;
            void runAction(async () => {
              const res = await cmdSpawnSubagent.run(
                { id: activeSession.id },
                {
                  title: subTitle.trim(),
                  agent_role: subRole as 'researcher' | 'reviewer' | 'coder' | 'cli_worker',
                  prompt: subPrompt.trim(),
                },
              );
              if (res.status === 'applied') {
                setSubTitle('');
                setSubPrompt('');
                setModal(null);
              }
              return res;
            });
          }}
          forkTitle={forkTitle}
          forkCreateWorktree={forkCreateWorktree}
          forkBranch={forkBranch}
          forkRuntime={forkRuntime}
          forkMode={forkMode}
          forkProviderId={forkProviderId}
          onForkTitleChange={setForkTitle}
          onForkCreateWorktreeChange={setForkCreateWorktree}
          onForkBranchChange={setForkBranch}
          onForkRuntimeChange={setForkRuntime}
          onForkModeChange={setForkMode}
          onForkProviderIdChange={setForkProviderId}
          onConfirmFork={() => {
            if (!activeSession) return;
            void runAction(async () => {
              const res = await cmdForkSession.run(
                { id: activeSession.id },
                {
                  ...(forkTitle.trim() ? { title: forkTitle.trim() } : {}),
                  create_worktree: forkCreateWorktree,
                  ...(forkBranch.trim() ? { branch_name: forkBranch.trim() } : {}),
                  ...(forkProviderId ? { provider_account_id: Number(forkProviderId) } : {}),
                  runtime_kind: forkRuntime as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini',
                  permission_mode: forkMode as 'plan' | 'ask' | 'auto',
                },
              );
              if (res.status === 'applied' && res.output?.session_id) {
                setSessionParam(res.output.session_id);
                setModal(null);
              }
              return res;
            });
          }}
          commitMsg={commitMsg}
          stashCount={focusedWorkspace ? (stashCountByWs[focusedWorkspace.id] ?? 0) : 0}
          onCommitMsgChange={setCommitMsg}
          onCommitGitOp={(op) => {
            if (!focusedWorkspace) return;
            void handleGitWorktreeOp(
              focusedWorkspace.id,
              op,
              op === 'stash' || op === 'amend'
                ? { message: commitMsg.trim() || undefined }
                : op === 'rebase'
                  ? { baseBranch: focusedWorkspace.base_branch || 'main' }
                  : undefined,
            );
          }}
          onConfirmCommit={() => {
            if (!focusedWorkspace) return;
            void runAction(async () => {
              const res = await cmdCommit.run({ id: focusedWorkspace.id }, { commit_message: commitMsg.trim() });
              if (res.status === 'applied') {
                setCommitMsg('');
                setModal(null);
              }
              return res;
            });
          }}
          mergeWorkspaceId={mergeWorkspaceId}
          mergeTargetBranch={mergeTargetBranch}
          mergeCommitMsg={mergeCommitMsg}
          onMergeTargetBranchChange={setMergeTargetBranch}
          onMergeCommitMsgChange={setMergeCommitMsg}
          onConfirmMerge={() => {
            if (mergeWorkspaceId == null) return;
            void runAction(async () => {
              const res = await cmdMergeWorkspace.run(
                { id: mergeWorkspaceId },
                {
                  ...(mergeTargetBranch.trim() ? { target_branch: mergeTargetBranch.trim() } : {}),
                  ...(mergeCommitMsg.trim() ? { commit_message: mergeCommitMsg.trim() } : {}),
                },
              );
              if (res.status === 'applied') setModal(null);
              return res;
            });
          }}
          raceTitle={raceTitle}
          racePrompt={racePrompt}
          onRaceTitleChange={setRaceTitle}
          onRacePromptChange={setRacePrompt}
          onConfirmLaunchRace={() => {
            if (!focusedRepo) return;
            if (spendBudget.shouldBlockLaunch) {
              notify('bad', spendBudget.headline);
              setSettingsOpen(true);
              return;
            }
            void runAction(async () => {
              const res = await cmdLaunchRace.run(
                { id: focusedRepo.id },
                { title: raceTitle.trim(), prompt: racePrompt.trim(), permission_mode: 'auto' },
              );
              if (res.status === 'applied') {
                setRaceTitle('');
                setRacePrompt('');
                setMainTab('race');
                setModal(null);
              }
              return res;
            });
          }}
          patchPasteText={patchPasteText}
          patchCheckNote={patchCheckNote}
          onPatchPasteTextChange={(val) => {
            setPatchPasteText(val);
            setPatchCheckNote(null);
          }}
          onDryRunPatch={() => {
            if (!focusedWorkspace) return;
            void handleGitHunkOp(focusedWorkspace.id, 'check_patch', patchPasteText).then((out) => {
              if (out) setPatchCheckNote({ ok: out.ok, text: out.message });
            });
          }}
          onConfirmApplyPatch={() => {
            if (!focusedWorkspace) return;
            void handleGitHunkOp(focusedWorkspace.id, 'apply_patch', patchPasteText).then((out) => {
              if (out) {
                setPatchCheckNote({ ok: out.ok, text: out.message });
                if (out.ok) {
                  setPatchPasteText('');
                  setModal(null);
                }
              }
            });
          }}
        />

        {/* === MODAL: AUTONOMOUS TASK WORKLIST (Wave 48.3) === */}
        <WorklistModal
          open={worklistOpen}
          repoName={focusedRepo?.name ?? repoList[0]?.name ?? 'Repository'}
          tasks={worklistTasks}
          digestMarkdown={worklistDigest}
          busy={busy}
          spendBlocked={spendBudget.shouldBlockLaunch}
          onAddTask={(input) => void handleAddWorklistTask(input)}
          onRemoveTask={(taskId) => void handleRemoveWorklistTask(taskId)}
          onMarkStatus={(taskId, status) => void handleUpdateWorklistStatus(taskId, status)}
          onRunTaskNow={(task) => {
            setWorklistOpen(false);
            setMainTab('workspace');
            setShowChatPane(true);
            setComposerText(task.prompt);
            void handleUpdateWorklistStatus(task.id, 'running');
            void handleComposerSubmit(task.prompt);
          }}
          onRunQueue={({ autoRunTests, maxTasks, sandboxMode }) => {
            const targetRepo = focusedRepo ?? repoList[0];
            if (!targetRepo) return;
            void runAction(async () => {
              const res = await cmdManageWorklistTasks.run(
                { id: targetRepo.id },
                {
                  action: 'run_queue',
                  auto_run_tests: autoRunTests,
                  max_tasks: maxTasks,
                  sandbox_mode: sandboxMode ?? 'host',
                  daily_usd_cap: spendCapPolicy.hardPauseEnabled ? spendCapPolicy.dailyHardCapUsd : 0,
                  current_spend_usd: spendBudget.todaySpendUsd,
                },
              );
              if (res.status === 'applied' && res.output) {
                try {
                  setWorklistTasks(JSON.parse(res.output.tasks_json) as WorklistTaskUiItem[]);
                } catch {
                  // ignore malformed tasks
                }
                setWorklistDigest(res.output.digest_markdown);
              }
              return res;
            });
          }}
          onCopyDigest={() => {
            if (!worklistDigest) return;
            void navigator.clipboard?.writeText(worklistDigest);
            notify('good', 'Copied Worklist Digest Markdown to clipboard.');
          }}
          onClose={() => setWorklistOpen(false)}
        />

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
