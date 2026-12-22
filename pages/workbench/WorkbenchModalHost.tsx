import type { FolderSessionActions } from './LocalFolderPicker.tsx';
/**
 * Memoized Workbench Modal Host (`pages/workbench/WorkbenchModalHost.tsx`).
 *
 * Extracted in Wave 75 out of `pages/workbench.page.tsx` (-795 lines):
 * - QuickOpenModal (⌘P)
 * - EnvironmentDoctorModal
 * - AnalyticsModal
 * - SettingsModal (⌘,)
 * - ShortcutsModal (?)
 * - GitBranchStashModal (⌘⇧B)
 * - CheckpointsModal
 * - ContextSkillsModal
 * - SessionCrudModals
 * - WorklistModal (Kanban Command Board + GitHub Issue Pipeline)
 *
 * Mounted lazily only when at least one modal is open (`anyModalOpen`), so
 * normal coding, diffing, and streaming turns pay zero reconciliation or
 * Kanban telemetry calculation overhead.
 */
import { lazy, memo, Suspense, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type {
  AnalyticsModalProps,
  SmartRoutingPolicyView,
  WorkspaceAnalyticsView,
} from './AnalyticsModal.tsx';
import type {
  AcpTurnSummaryView,
  TurnCheckpointDiffView,
  WorktreeCheckpointView,
} from './CheckpointsModal.tsx';
import type { ExternalItemRow } from './ConnectorsView.tsx';
import type {
  AgentPersonaView,
  ContextBudgetView,
  ContextSkillsModalProps,
  DiscoveredPluginEntry,
  DiscoveredSkillEntry,
  ExternalMcpProbeView,
  PromptInspectorViewData,
  RepoMemoryEntryView,
  SessionContextItemRow,
  SessionEvalReportView,
} from './ContextSkillsModal.tsx';
import type {
  DoctorSignInTarget,
  EnvironmentDoctorViewReport,
  WorktreeHygieneReportView,
} from './EnvironmentDoctorModal.tsx';
import type {
  WorktreeBranchStashSnapshot,
} from './GitBranchStashModal.tsx';
import type { GithubPrRow } from './GithubCockpitView.tsx';
import type { KnowledgeCitationUiItem, KnowledgeDocUiItem } from './KnowledgeBasePanel.tsx';
import type { QuickOpenFileItem, QuickOpenSymbolItem } from './QuickOpenModal.tsx';
import type { WorkbenchCrudModalKind } from './SessionCrudModals.tsx';
import {
  SettingsModal,
  type AccentPalettePref,
  type DensityPref,
  type SettingsModalProps,
  type SpendCapSettingsPref,
  type ThemeModePref,
} from './SettingsModal.tsx';
import { ShortcutsModal } from './ShortcutsModal.tsx';
import type { WorklistTaskUiItem } from './WorklistModal.tsx';
import type { NotifyChimePref } from './audioChime.ts';
import { buildKanbanImportCandidates, computeKanbanTelemetryMap } from './kanbanPipelineHelpers.ts';
import type { AttachedWorkspaceItem, MainTab } from './uiPrimitives.tsx';

const AnalyticsModal = lazy(() => import('./AnalyticsModal.tsx').then((m) => ({ default: m.AnalyticsModal })));
const CheckpointsModal = lazy(() => import('./CheckpointsModal.tsx').then((m) => ({ default: m.CheckpointsModal })));
const ContextSkillsModal = lazy(() => import('./ContextSkillsModal.tsx').then((m) => ({ default: m.ContextSkillsModal })));
const EnvironmentDoctorModal = lazy(() => import('./EnvironmentDoctorModal.tsx').then((m) => ({ default: m.EnvironmentDoctorModal })));
const GitBranchStashModal = lazy(() => import('./GitBranchStashModal.tsx').then((m) => ({ default: m.GitBranchStashModal })));
const QuickOpenModal = lazy(() => import('./QuickOpenModal.tsx').then((m) => ({ default: m.QuickOpenModal })));
const SessionCrudModals = lazy(() => import('./SessionCrudModals.tsx').then((m) => ({ default: m.SessionCrudModals })));
const WorklistModal = lazy(() => import('./WorklistModal.tsx').then((m) => ({ default: m.WorklistModal })));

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

export interface ModalHostSessionRow {
  readonly id: number;
  readonly workspace_id: number;
  readonly title: string;
  readonly status: string;
  readonly agent_role: string;
  readonly model_override?: string | null;
  readonly input_tokens?: number | null;
  readonly cached_tokens?: number | null;
  readonly output_tokens?: number | null;
  readonly tokens_saved?: number | null;
  readonly estimated_cost_usd?: number | null;
  readonly token_budget?: number | null;
  readonly auto_compact_pct?: number | null;
}

export interface ModalHostWorkspaceRow {
  readonly repository_id: number;
  readonly worktree_path?: string | null;
  readonly id: number;
  readonly name: string;
  readonly branch: string;
  readonly base_branch?: string | null;
  readonly status: string;
  readonly pr_url?: string | null;
  readonly files_changed?: number | null;
}

export interface ModalHostRepoRow {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
}

export interface ModalHostProviderRow {
  readonly tier?: string;
  readonly id: number;
  readonly name: string;
}

export interface WorkbenchModalHostProps {
  readonly busy: boolean;
  readonly activeSession: ModalHostSessionRow | undefined;
  readonly focusedWorkspace: ModalHostWorkspaceRow | undefined;
  readonly focusedRepo: ModalHostRepoRow | undefined;
  readonly isMultiRepoSession: boolean;
  readonly activeAttached: readonly AttachedWorkspaceItem[];
  readonly repoList: readonly ModalHostRepoRow[];
  readonly workspaceList: readonly ModalHostWorkspaceRow[];
  readonly sessionList: readonly ModalHostSessionRow[];
  readonly providerList: readonly ModalHostProviderRow[];
  readonly externalItemList: readonly ExternalItemRow[];
  readonly githubPrList: readonly GithubPrRow[];
  readonly spendCapPolicy: SpendCapSettingsPref;
  readonly spendBudget: {
    readonly shouldBlockLaunch: boolean;
    readonly headline: string;
    readonly todaySpendUsd: number;
    readonly repoSpendUsd: number;
  };
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string) => Promise<T | undefined>;
  readonly setSessionParam: (sessionId: number) => void;
  readonly setMainTab: (tab: MainTab) => void;
  readonly setShowChatPane: Dispatch<SetStateAction<boolean>>;
  readonly setComposerText: Dispatch<SetStateAction<string>>;
  readonly onOpenWorkspaceFile: (workspaceId: number, path: string) => void;
  readonly onUpsertContext: (input: {
    kind: string;
    ref: string;
    title: string;
    content?: string;
    enabled?: boolean;
    remove?: boolean;
  }) => Promise<void>;
  readonly onSetScopedWorkspaceAll: () => void;

  // QuickOpen
  readonly quickOpenOpen: boolean;
  readonly setQuickOpenOpen: Dispatch<SetStateAction<boolean>>;
  readonly quickOpenQuery: string;
  readonly setQuickOpenQuery: Dispatch<SetStateAction<string>>;
  readonly quickOpenSymbols: readonly QuickOpenSymbolItem[];
  readonly quickOpenFiles: readonly QuickOpenFileItem[];
  readonly onOpenQuickOpen: (queryText: string) => Promise<void>;

  // Doctor
  readonly doctorOpen: boolean;
  readonly setDoctorOpen: Dispatch<SetStateAction<boolean>>;
  readonly doctorReport: EnvironmentDoctorViewReport | null;
  readonly onUseAgent: (accountId: number) => Promise<void>;
  readonly doctorLoading: boolean;
  readonly signingInTarget: string | null;
  readonly onRunDoctor: (silent?: boolean, testCodex?: boolean) => Promise<void>;
  readonly onLaunchCliSignIn: (target: DoctorSignInTarget) => Promise<void>;
  readonly worktreeHygiene: WorktreeHygieneReportView | null;
  readonly hygieneLoading: boolean;
  readonly hygieneSweeping: boolean;
  readonly onScanWorktrees: () => Promise<void>;
  readonly onSweepSafeWorktrees: () => Promise<void>;

  // Analytics
  readonly analyticsOpen: boolean;
  readonly setAnalyticsOpen: Dispatch<SetStateAction<boolean>>;
  readonly analyticsReport: WorkspaceAnalyticsView | null;
  readonly routingPolicy: SmartRoutingPolicyView | null;
  readonly analyticsDays: number;
  readonly setAnalyticsDays: Dispatch<SetStateAction<number>>;
  readonly analyticsLoading: boolean;
  readonly savingRoutingPolicy: boolean;
  readonly onLoadWorkspaceAnalytics: (days?: number) => Promise<void>;
  readonly onSaveRoutingPolicy: AnalyticsModalProps['onSavePolicy'];
  readonly onDownloadDigest: (days: number) => Promise<void>;
  readonly feedbackSummary?: import('../../shared/agentCitations.ts').TurnFeedbackSummary | null;

  // Settings
  readonly settingsOpen: boolean;
  readonly setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  readonly themePref: ThemeModePref;
  readonly setThemePref: (v: ThemeModePref) => void;
  readonly resolvedTheme: 'light' | 'dark';
  readonly accentPalette: AccentPalettePref;
  readonly setAccentPalette: (v: AccentPalettePref) => void;
  readonly densityPref: DensityPref;
  readonly setDensityPref: (v: DensityPref) => void;
  readonly diffStyle: 'unified' | 'split';
  readonly setDiffStyle: (v: 'unified' | 'split') => void;
  readonly chatPosition: 'center' | 'right';
  readonly setChatPosition: (v: 'center' | 'right') => void;
  readonly autoWatchDiff: boolean;
  readonly setAutoWatchDiff: Dispatch<SetStateAction<boolean>>;
  readonly compactChatMeta: boolean;
  readonly setCompactChatMeta: Dispatch<SetStateAction<boolean>>;
  readonly expandReasoningByDefault: boolean;
  readonly setExpandReasoningByDefault: Dispatch<SetStateAction<boolean>>;
  readonly reasoningEffort: 'off' | 'low' | 'medium' | 'high';
  readonly setReasoningEffort: (v: 'off' | 'low' | 'medium' | 'high') => void;
  readonly onChangeSpendCapPolicy: (next: SpendCapSettingsPref) => void;
  readonly notifyChimePref: NotifyChimePref;
  readonly onChangeNotifyChimePref: (next: NotifyChimePref) => void;
  readonly repoPermissions: SettingsModalProps['repoPermissions'];
  readonly onSaveRepoPermissions: (patch: {
    readonly allowCsv?: string;
    readonly askCsv?: string;
    readonly denyCsv?: string;
    readonly denyPathsCsv?: string;
    readonly sandboxShell?: 'host' | 'os';
    readonly sandboxNetwork?: 'none' | 'host';
  }) => Promise<void>;
  readonly repoHooks: SettingsModalProps['repoHooks'];
  readonly onInstallHookPreset: (presetId: string) => Promise<void>;
  readonly onRemoveHook: (hookId: string) => Promise<void>;
  readonly onTestHooks: (ev: 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop' | 'SubagentStop') => Promise<void>;
  readonly externalSetup: SettingsModalProps['externalSetup'];
  readonly onImportExternalRules: () => Promise<void>;
  readonly onImportCliSession: (filePath: string) => Promise<void>;
  readonly remoteRunnersState: SettingsModalProps['remoteRunners'];
  readonly onSaveRemoteRunner: NonNullable<SettingsModalProps['onSaveRemoteRunner']>;
  readonly onRemoveRemoteRunner: (name: string) => void;
  readonly onProbeRemoteRunner: (name: string) => void;
  readonly isStandaloneApp: boolean;
  readonly hasDeferredInstallPrompt: boolean;
  readonly onOpenContextSkills: (tab?: 'context' | 'skills' | 'plugins') => Promise<void>;
  readonly onOpenAsApp: () => Promise<void>;
  readonly remoteCompanionInfo?: SettingsModalProps['remoteCompanionInfo'];
  readonly remoteCompanionLoading?: boolean;
  readonly onRefreshRemoteCompanion?: () => void;

  // Shortcuts
  readonly shortcutsOpen: boolean;
  readonly setShortcutsOpen: Dispatch<SetStateAction<boolean>>;

  // Branches & Stash
  readonly branchDrawerOpen: boolean;
  readonly setBranchDrawerOpen: Dispatch<SetStateAction<boolean>>;
  readonly activeBranchSnapshot: WorktreeBranchStashSnapshot | null;
  readonly branchDrawerLoading: boolean;
  readonly branchBusyOp: string | null;
  readonly previewStashRef: string | null;
  readonly previewStashDiff: string;
  readonly onMultiRepoGitSync: (
    op: 'commit_all' | 'branch_all',
    payload: { commitMessage?: string; branchName?: string },
  ) => Promise<void>;
  readonly onRunBranchStashOp: (
    op: 'list' | 'checkout' | 'create_branch' | 'stash_push' | 'stash_pop' | 'stash_drop' | 'stash_show' | 'rebase_base',
    opts?: { silent?: boolean; branchName?: string; message?: string; stashRef?: string },
  ) => Promise<void>;

  // Checkpoints
  readonly checkpointsOpen: boolean;
  readonly setCheckpointsOpen: Dispatch<SetStateAction<boolean>>;
  readonly checkpointsList: readonly WorktreeCheckpointView[];
  readonly acpTurnsList?: readonly AcpTurnSummaryView[];
  readonly checkpointsLoading: boolean;
  readonly rewindingCheckpointId: string | null;
  readonly selectedCheckpointId: string | null;
  readonly checkpointDiff: TurnCheckpointDiffView | null;
  readonly loadingCheckpointDiff: boolean;
  readonly onInspectCheckpointDiff: (id: string) => Promise<void>;
  readonly onOpenCheckpoints: () => Promise<void>;
  readonly onRewindCheckpoint: (id: string) => Promise<void>;

  // Context & Skills modal
  readonly modal: WorkbenchCrudModalKind;
  readonly onCreatedWorktree: (id: number) => void;
  readonly onCloseModal: () => void;
  readonly activeFilePath: string;
  readonly contextBudget: ContextBudgetView;
  readonly sessionContextList: readonly SessionContextItemRow[];
  readonly discoveredSkills: readonly DiscoveredSkillEntry[];
  readonly discoveredPlugins: readonly DiscoveredPluginEntry[];
  readonly discoveredContextPacks: ContextSkillsModalProps['contextPacks'];
  readonly promptInspector: PromptInspectorViewData | null;
  readonly externalMcpProbes: readonly ExternalMcpProbeView[] | null;
  readonly probingMcp: boolean;
  readonly onProbeExternalMcp: () => Promise<void>;
  readonly evalReport: SessionEvalReportView | null;
  readonly runningEval: boolean;
  readonly onRunEvalBenchmark: (trials: number, saveBaseline?: boolean) => Promise<void>;
  readonly repoMemoryEntries: readonly RepoMemoryEntryView[];
  readonly setRepoMemoryEntries: Dispatch<SetStateAction<readonly RepoMemoryEntryView[]>>;
  readonly repoPersonas: readonly AgentPersonaView[];
  readonly setRepoPersonas: Dispatch<SetStateAction<readonly AgentPersonaView[]>>;
  readonly knowledgeDocs: readonly KnowledgeDocUiItem[];
  readonly setKnowledgeDocs: Dispatch<SetStateAction<readonly KnowledgeDocUiItem[]>>;
  readonly knowledgeCitations: readonly KnowledgeCitationUiItem[];
  readonly setKnowledgeCitations: Dispatch<SetStateAction<readonly KnowledgeCitationUiItem[]>>;
  readonly contextModalTab: ContextSkillsModalProps['initialTab'];
  readonly onSyncSkills: () => Promise<void>;
  readonly onInspectPrompt: () => Promise<void>;
  readonly onCompactHistory: () => Promise<void>;
  readonly onCompactAndContinue?: () => Promise<void>;

  // SessionCrudModals state
  readonly renameTargetId: number | null;
  readonly renameTitle: string;
  readonly renameRole: string;
  readonly setRenameTitle: (v: string) => void;
  readonly setRenameRole: (v: string) => void;
  readonly attachRepoId: string;
  readonly attachWorkspaceId: string;
  readonly attachBranch: string;
  readonly attachAlias: string;
  readonly setAttachRepoId: (v: string) => void;
  readonly setAttachWorkspaceId: (v: string) => void;
  readonly setAttachBranch: (v: string) => void;
  readonly setAttachAlias: (v: string) => void;
  readonly prMultiRepo: boolean;
  readonly prTitle: string;
  readonly prBaseBranch: string;
  readonly prBody: string;
  readonly prDraft: boolean;
  readonly prAutoCommit: boolean;
  readonly setPrMultiRepo: (v: boolean) => void;
  readonly setPrTitle: (v: string) => void;
  readonly setPrBaseBranch: (v: string) => void;
  readonly setPrBody: (v: string) => void;
  readonly setPrDraft: (v: boolean) => void;
  readonly setPrAutoCommit: (v: boolean) => void;
  readonly sessTitle: string;
  readonly folderSession?: FolderSessionActions;
  readonly sessWsId: string;
  readonly sessExtraRepoIds: readonly number[];
  readonly sessRole: string;
  readonly sessMode: string;
  readonly sessRuntime: string;
  readonly sessProviderId: string;
  readonly setSessTitle: (v: string) => void;
  readonly setSessWsId: (v: string) => void;
  readonly setSessExtraRepoIds: Dispatch<SetStateAction<number[]>>;
  readonly setSessRole: (v: string) => void;
  readonly setSessMode: (v: string) => void;
  readonly onProvisionWorkspace: () => void;
  readonly setSessProviderId: (v: string) => void;
  readonly wtRepoId: string;
  readonly wtName: string;
  readonly wtBranch: string;
  readonly setWtRepoId: (v: string) => void;
  readonly setWtName: (v: string) => void;
  readonly setWtBranch: (v: string) => void;
  readonly subTitle: string;
  readonly subRole: string;
  readonly subPrompt: string;
  readonly setSubTitle: (v: string) => void;
  readonly setSubRole: (v: string) => void;
  readonly setSubPrompt: (v: string) => void;
  readonly forkTitle: string;
  readonly forkCreateWorktree: boolean;
  readonly forkBranch: string;
  readonly forkRuntime: string;
  readonly forkMode: string;
  readonly forkProviderId: string;
  readonly setForkTitle: (v: string) => void;
  readonly setForkCreateWorktree: (v: boolean) => void;
  readonly setForkBranch: (v: string) => void;
  readonly setForkRuntime: (v: string) => void;
  readonly setForkMode: (v: string) => void;
  readonly setForkProviderId: (v: string) => void;
  readonly commitMsg: string;
  readonly setCommitMsg: (v: string) => void;
  readonly stashCountByWs: Readonly<Record<number, number>>;
  readonly onGitWorktreeOp: (
    workspaceId: number,
    op: 'stash' | 'stash_pop' | 'amend' | 'rebase' | 'stage' | 'unstage',
    opts?: { message?: string; baseBranch?: string },
  ) => Promise<void>;
  readonly mergeWorkspaceId: number | null;
  readonly mergeTargetBranch: string;
  readonly mergeCommitMsg: string;
  readonly setMergeTargetBranch: (v: string) => void;
  readonly setMergeCommitMsg: (v: string) => void;
  readonly raceTitle: string;
  readonly racePrompt: string;
  readonly setRaceTitle: (v: string) => void;
  readonly setRacePrompt: (v: string) => void;
  readonly patchPasteText: string;
  readonly setPatchPasteText: (v: string) => void;
  readonly patchCheckNote: { readonly ok: boolean; readonly text: string } | null;
  readonly setPatchCheckNote: Dispatch<SetStateAction<{ readonly ok: boolean; readonly text: string } | null>>;
  readonly onGitHunkOp: (
    workspaceId: number,
    op: 'check_patch' | 'apply_patch',
    patch: string,
  ) => Promise<{ readonly ok: boolean; readonly message: string } | null | undefined>;

  // Worklist Modal
  readonly worklistOpen: boolean;
  readonly setWorklistOpen: Dispatch<SetStateAction<boolean>>;
  readonly worklistTasks: readonly WorklistTaskUiItem[];
  readonly setWorklistTasks: Dispatch<SetStateAction<readonly WorklistTaskUiItem[]>>;
  readonly worklistDigest: string;
  readonly setWorklistDigest: Dispatch<SetStateAction<string>>;
  readonly onAddWorklistTask: (input: {
    title: string;
    prompt: string;
    branch?: string;
    sourceRef?: string;
    sourceUrl?: string;
  }) => Promise<void>;
  readonly onRemoveWorklistTask: (taskId: string) => Promise<void>;
  readonly onUpdateWorklistStatus: (taskId: string, status: WorklistTaskUiItem['status']) => Promise<void>;
  readonly onComposerSubmit: (raw: string) => Promise<void>;

  // Modal commands
  readonly commands: {
    readonly cmdManageKnowledgeBase: CommandRunner<
      { id: number },
      { action: string; filename?: string; text_content?: string; base64_content?: string; query?: string },
      { readonly docs_json: string; readonly citations_json?: string }
    >;
    readonly cmdManageRepoMemory: CommandRunner<
      { id: number },
      { action: string; category?: string; title?: string; content?: string; entry_id?: string },
      { readonly entries_json: string }
    >;
    readonly cmdManageRepoPersonas: CommandRunner<
      { id: number },
      { action: string },
      { readonly personas_json: string }
    >;
    readonly cmdSaveSessionContextPack: CommandRunner<{ id: number }, { name: string }>;
    readonly cmdApplySessionContextPack: CommandRunner<{ id: number }, { slug: string }>;
    readonly cmdUpdateBudget: CommandRunner<{ id: number }, { token_budget: number; auto_compact_pct: number }>;
    readonly cmdWriteMcpConfigToRepo: CommandRunner<{ id: number }, { base_url: string }>;
    readonly cmdRenameSession: CommandRunner<
      { id: number },
      { title: string; agent_role: 'lead' | 'coder' | 'researcher' | 'reviewer' | 'cli_worker' }
    >;
    readonly cmdAttachWorkspace: CommandRunner<
      { id: number },
      { workspace_id?: number; repository_id?: number; branch?: string; alias?: string; added_by: string }
    >;
    readonly cmdCreateMultiRepoPRs: CommandRunner<
      { id: number },
      { title: string; body?: string; draft: boolean; auto_commit: boolean }
    >;
    readonly cmdCreatePr: CommandRunner<
      { id: number },
      { title: string; body?: string; base_branch?: string; draft: boolean; auto_commit: boolean }
    >;
    readonly cmdStartSession: CommandRunner<
      { id: number },
      {
        title: string;
        agent_role: 'lead' | 'coder' | 'researcher' | 'reviewer';
        runtime_kind: 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini';
        permission_mode: 'plan' | 'ask' | 'auto';
        provider_account_id?: number;
        extra_repository_ids?: string;
      },
      { readonly session_id?: number }
    >;
    readonly cmdCreateWorkspace: CommandRunner<{ id: number }, { name: string; branch: string }, { workspace_id: number }>;
    readonly cmdSpawnSubagent: CommandRunner<
      { id: number },
      { title: string; agent_role: 'researcher' | 'reviewer' | 'coder' | 'cli_worker'; prompt: string }
    >;
    readonly cmdForkSession: CommandRunner<
      { id: number },
      {
        title?: string;
        create_worktree: boolean;
        branch_name?: string;
        provider_account_id?: number;
        runtime_kind: 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini';
        permission_mode: 'plan' | 'ask' | 'auto';
        up_to_turn_index?: number;
      },
      { readonly session_id?: number }
    >;
    readonly cmdCommit: CommandRunner<{ id: number }, { commit_message: string }>;
    readonly cmdMergeWorkspace: CommandRunner<{ id: number }, { target_branch?: string; commit_message?: string }>;
    readonly cmdLaunchRace: CommandRunner<
      { id: number },
      { title: string; prompt: string; permission_mode: 'auto' }
    >;
    readonly cmdManageWorklistTasks: CommandRunner<
      { id: number },
      {
        action: string;
        auto_run_tests: boolean;
        max_tasks: number;
        sandbox_mode: string;
        daily_usd_cap: number;
        current_spend_usd: number;
      },
      { readonly tasks_json: string; readonly digest_markdown: string }
    >;
  };
}

export const WorkbenchModalHost = memo(function WorkbenchModalHost(props: WorkbenchModalHostProps) {
  const {
    busy,
    activeSession,
    focusedWorkspace,
    focusedRepo,
    isMultiRepoSession,
    activeAttached,
    repoList,
    workspaceList,
    sessionList,
    providerList,
    externalItemList,
    githubPrList,
    spendCapPolicy,
    spendBudget,
    notify,
    runAction,
    setSessionParam,
    setMainTab,
    setShowChatPane,
    setComposerText,
    onOpenWorkspaceFile,
    onUpsertContext,
    onSetScopedWorkspaceAll,
    quickOpenOpen,
    setQuickOpenOpen,
    quickOpenQuery,
    setQuickOpenQuery,
    quickOpenSymbols,
    quickOpenFiles,
    onOpenQuickOpen,
    doctorOpen,
    setDoctorOpen,
    doctorReport,
    doctorLoading,
    signingInTarget,
    onRunDoctor,
    onLaunchCliSignIn,
    worktreeHygiene,
    hygieneLoading,
    hygieneSweeping,
    onScanWorktrees,
    onSweepSafeWorktrees,
    analyticsOpen,
    setAnalyticsOpen,
    analyticsReport,
    routingPolicy,
    analyticsDays,
    setAnalyticsDays,
    analyticsLoading,
    savingRoutingPolicy,
    onLoadWorkspaceAnalytics,
    onSaveRoutingPolicy,
    onDownloadDigest,
    feedbackSummary,
    settingsOpen,
    setSettingsOpen,
    themePref,
    setThemePref,
    resolvedTheme,
    accentPalette,
    setAccentPalette,
    densityPref,
    setDensityPref,
    diffStyle,
    setDiffStyle,
    chatPosition,
    setChatPosition,
    autoWatchDiff,
    setAutoWatchDiff,
    compactChatMeta,
    setCompactChatMeta,
    expandReasoningByDefault,
    setExpandReasoningByDefault,
    reasoningEffort,
    setReasoningEffort,
    onChangeSpendCapPolicy,
    notifyChimePref,
    onChangeNotifyChimePref,
    repoPermissions,
    onSaveRepoPermissions,
    repoHooks,
    onInstallHookPreset,
    onRemoveHook,
    onTestHooks,
    externalSetup,
    onImportExternalRules,
    onImportCliSession,
    remoteRunnersState,
    onSaveRemoteRunner,
    onRemoveRemoteRunner,
    onProbeRemoteRunner,
    isStandaloneApp,
    hasDeferredInstallPrompt,
    onOpenContextSkills,
    onOpenAsApp,
    remoteCompanionInfo,
    remoteCompanionLoading,
    onRefreshRemoteCompanion,
    shortcutsOpen,
    setShortcutsOpen,
    branchDrawerOpen,
    setBranchDrawerOpen,
    activeBranchSnapshot,
    branchDrawerLoading,
    branchBusyOp,
    previewStashRef,
    previewStashDiff,
    onMultiRepoGitSync,
    onRunBranchStashOp,
    checkpointsOpen,
    setCheckpointsOpen,
    checkpointsList,
    acpTurnsList,
    checkpointsLoading,
    rewindingCheckpointId,
    selectedCheckpointId,
    checkpointDiff,
    loadingCheckpointDiff,
    onInspectCheckpointDiff,
    onOpenCheckpoints,
    onRewindCheckpoint,
    modal,
    onCreatedWorktree,
    onCloseModal,
    activeFilePath,
    contextBudget,
    sessionContextList,
    discoveredSkills,
    discoveredPlugins,
    discoveredContextPacks,
    promptInspector,
    externalMcpProbes,
    probingMcp,
    onProbeExternalMcp,
    evalReport,
    runningEval,
    onRunEvalBenchmark,
    repoMemoryEntries,
    setRepoMemoryEntries,
    repoPersonas,
    setRepoPersonas,
    knowledgeDocs,
    setKnowledgeDocs,
    knowledgeCitations,
    setKnowledgeCitations,
    contextModalTab,
    onSyncSkills,
    onInspectPrompt,
    onCompactHistory,
    onCompactAndContinue,
    renameTargetId,
    renameTitle,
    renameRole,
    setRenameTitle,
    setRenameRole,
    attachRepoId,
    attachWorkspaceId,
    attachBranch,
    attachAlias,
    setAttachRepoId,
    setAttachWorkspaceId,
    setAttachBranch,
    setAttachAlias,
    prMultiRepo,
    prTitle,
    prBaseBranch,
    prBody,
    prDraft,
    prAutoCommit,
    setPrMultiRepo,
    setPrTitle,
    setPrBaseBranch,
    setPrBody,
    setPrDraft,
    setPrAutoCommit,
    sessTitle,
    sessWsId,
    sessExtraRepoIds,
    sessRole,
    sessMode,
    sessRuntime,
    sessProviderId,
    setSessTitle,
    setSessWsId,
    setSessExtraRepoIds,
    setSessRole,
    setSessMode,
    onProvisionWorkspace,
    setSessProviderId,
    wtRepoId,
    wtName,
    wtBranch,
    setWtRepoId,
    setWtName,
    setWtBranch,
    subTitle,
    subRole,
    subPrompt,
    setSubTitle,
    setSubRole,
    setSubPrompt,
    forkTitle,
    forkCreateWorktree,
    forkBranch,
    forkRuntime,
    forkMode,
    forkProviderId,
    setForkTitle,
    setForkCreateWorktree,
    setForkBranch,
    setForkRuntime,
    setForkMode,
    setForkProviderId,
    commitMsg,
    setCommitMsg,
    stashCountByWs,
    onGitWorktreeOp,
    mergeWorkspaceId,
    mergeTargetBranch,
    mergeCommitMsg,
    setMergeTargetBranch,
    setMergeCommitMsg,
    raceTitle,
    racePrompt,
    setRaceTitle,
    setRacePrompt,
    patchPasteText,
    setPatchPasteText,
    patchCheckNote,
    setPatchCheckNote,
    onGitHunkOp,
    worklistOpen,
    setWorklistOpen,
    worklistTasks,
    setWorklistTasks,
    worklistDigest,
    setWorklistDigest,
    onAddWorklistTask,
    onRemoveWorklistTask,
    onUpdateWorklistStatus,
    onComposerSubmit,
    commands,
  } = props;

  const crudOptions = useMemo(() => {
    if (!modal || modal === 'context') {
      return {
        repoOptions: [] as { value: string; label: string }[],
        repoItems: [] as { id: number; name: string }[],
        workspaceOptions: [] as { value: string; label: string }[],
        unattachedWorkspaceOptions: [] as { value: string; label: string }[],
        providerOptions: [] as { value: string; label: string }[],
      };
    }
    // Sessions arrive newest first. Keep the first occurrence of each workspace.
    const recent = new Map<number, number>();
    for (const session of sessionList) {
      if (!recent.has(session.workspace_id)) recent.set(session.workspace_id, recent.size);
    }
    return {
      repoOptions: repoList.map((r) => ({ value: String(r.id), label: `${r.name} (${r.slug})` })),
      repoItems: repoList.map((r) => ({ id: r.id, name: r.name })),
      workspaceOptions: workspaceList
        .filter((w) => w.status !== 'archived')
        .sort((a, b) => (recent.get(a.id) ?? Infinity) - (recent.get(b.id) ?? Infinity))
        .map(w => ({
          value: String(w.id), path: w.worktree_path, repoId: w.repository_id, branch: w.branch,
          label: w.name.endsWith(` (${w.branch})`) ? w.name.slice(0, -w.branch.length - 3) : w.name,
        })),
      unattachedWorkspaceOptions: workspaceList
        .filter((w) => w.status !== 'archived' && !activeAttached.some((a) => a.workspaceId === w.id))
        .map((w) => ({ value: String(w.id), label: w.name.endsWith(`(${w.branch})`) ? w.name : `${w.name} [${w.branch}]` })),
      providerOptions: providerList.map((p) => ({
        value: String(p.id),
        label: [p.name, p.tier].filter(Boolean).join(' · '),
        disabled: p.tier === 'disabled',
      })),
    };
  }, [modal, repoList, workspaceList, activeAttached, providerList, sessionList]);

  const [forkingCheckpointId, setForkingCheckpointId] = useState<string | null>(null);

  const kanbanImportCandidates = useMemo(() => {
    if (!worklistOpen) return [];
    return buildKanbanImportCandidates(
      externalItemList.map((item) => ({
        id: item.id,
        provider: item.provider,
        external_key: item.external_key,
        title: item.title,
        summary: item.subtitle || item.body_markdown || '',
        url: item.url,
      })),
      worklistTasks,
    );
  }, [worklistOpen, externalItemList, worklistTasks]);

  const kanbanTelemetryByTaskId = useMemo(() => {
    if (!worklistOpen) return {};
    return computeKanbanTelemetryMap(worklistTasks, {
      workspaces: workspaceList.map((w) => ({
        id: w.id,
        branch: w.branch,
        pr_url: w.pr_url ?? null,
        files_changed: w.files_changed ?? 0,
      })),
      sessions: sessionList.map((s) => {
        const primaryWs = workspaceList.find((w) => w.id === s.workspace_id);
        return {
          id: s.id,
          title: s.title,
          status: s.status,
          branch: primaryWs?.branch ?? null,
        };
      }),
      prs: githubPrList.map((p) => ({
        pr_number: p.pr_number,
        head_branch: p.head_branch,
        pr_url: p.pr_url,
        checks_status: p.ci_status,
        state: p.state,
      })),
    });
  }, [worklistOpen, worklistTasks, workspaceList, sessionList, githubPrList]);

  return (
    <Suspense fallback={null}>
      {quickOpenOpen && activeSession && (
        <QuickOpenModal
          query={quickOpenQuery}
          symbols={quickOpenSymbols}
          files={quickOpenFiles}
          busy={busy}
          onQueryChange={(val) => {
            setQuickOpenQuery(val);
            void onOpenQuickOpen(val);
          }}
          onClose={() => setQuickOpenOpen(false)}
          onOpenTarget={(workspaceId, path) => {
            setQuickOpenOpen(false);
            onOpenWorkspaceFile(workspaceId, path);
          }}
          onPinContext={(payload) => void onUpsertContext(payload)}
        />
      )}

      {doctorOpen && (
        <EnvironmentDoctorModal
          report={doctorReport}
          readyAgents={providerList.filter(p => p.tier === 'ready')}
          onUseAgent={activeSession && activeSession.status !== 'stopped' && !props.busy ? props.onUseAgent : undefined}
          loading={doctorLoading}
          signingInTarget={signingInTarget}
          onClose={() => setDoctorOpen(false)}
          onTestCodex={() => void onRunDoctor(false, true)}
          onRefresh={() => void onRunDoctor()}
          onSignIn={(target) => void onLaunchCliSignIn(target)}
          onCopyNotice={(msg) => notify('good', msg)}
          worktreeHygiene={worktreeHygiene}
          hygieneLoading={hygieneLoading}
          hygieneSweeping={hygieneSweeping}
          onScanWorktrees={() => void onScanWorktrees()}
          onSweepSafeWorktrees={() => void onSweepSafeWorktrees()}
        />
      )}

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
            void onLoadWorkspaceAnalytics(d);
          }}
          onRefresh={() => void onLoadWorkspaceAnalytics()}
          onSavePolicy={(patch) => void onSaveRoutingPolicy(patch)}
          onDownloadDigest={(d) => void onDownloadDigest(d)}
          feedbackSummary={feedbackSummary}
        />
      )}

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
        onChangeSpendCapPolicy={onChangeSpendCapPolicy}
        notifyChimePref={notifyChimePref}
        onChangeNotifyChimePref={onChangeNotifyChimePref}
        repoPermissions={repoPermissions}
        onSaveRepoPermissions={(patch) => void onSaveRepoPermissions(patch)}
        repoHooks={repoHooks}
        onInstallHookPreset={(presetId) => void onInstallHookPreset(presetId)}
        onRemoveHook={(hookId) => void onRemoveHook(hookId)}
        onTestHooks={(ev) => void onTestHooks(ev)}
        externalSetup={externalSetup}
        onImportExternalRules={() => void onImportExternalRules()}
        onImportCliSession={(filePath) => void onImportCliSession(filePath)}
        remoteRunners={remoteRunnersState}
        onSaveRemoteRunner={onSaveRemoteRunner}
        onRemoveRemoteRunner={onRemoveRemoteRunner}
        onProbeRemoteRunner={onProbeRemoteRunner}
        isStandaloneApp={isStandaloneApp}
        hasDeferredInstallPrompt={hasDeferredInstallPrompt}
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
          void onRunDoctor(true);
        }}
        onOpenAnalytics={() => {
          setAnalyticsOpen(true);
          void onLoadWorkspaceAnalytics();
        }}
        onOpenContext={() => void onOpenContextSkills('context')}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenAsApp={() => void onOpenAsApp()}
        remoteCompanionInfo={remoteCompanionInfo}
        remoteCompanionLoading={remoteCompanionLoading}
        onRefreshRemoteCompanion={onRefreshRemoteCompanion}
        doctorReport={doctorReport}
        doctorLoading={doctorLoading}
        onRefreshDoctor={() => void onRunDoctor(false)}
        routingPolicy={routingPolicy}
        savingRoutingPolicy={savingRoutingPolicy}
        onChangeRoutingPreset={(preset) =>
          void onSaveRoutingPolicy({
            preset,
            dailyUsdCap: routingPolicy?.dailyUsdCap ?? spendCapPolicy.dailyHardCapUsd,
            budgetStepDownPct: routingPolicy?.budgetStepDownPct ?? 80,
          })
        }
        contextBudget={contextBudget}
        activePinnedCount={sessionContextList.filter((i) => i.enabled).length}
        activeSkillsCount={discoveredSkills.length}
        repoMemoryCount={repoMemoryEntries.length}
        onClose={() => setSettingsOpen(false)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <GitBranchStashModal
        open={branchDrawerOpen}
        workspaceName={focusedWorkspace?.name ?? 'Worktree'}
        snapshot={activeBranchSnapshot}
        loading={branchDrawerLoading}
        busyOp={branchBusyOp}
        previewStashRef={previewStashRef}
        previewStashDiff={previewStashDiff}
        attachedReposCount={activeAttached.length}
        onMultiRepoCommitAll={(commitMessage) => void onMultiRepoGitSync('commit_all', { commitMessage })}
        onMultiRepoBranchAll={(branchName) => void onMultiRepoGitSync('branch_all', { branchName })}
        onClose={() => setBranchDrawerOpen(false)}
        onRefresh={() => void onRunBranchStashOp('list', { silent: true })}
        onCheckoutBranch={(branchName) => void onRunBranchStashOp('checkout', { branchName })}
        onCreateBranch={(branchName) => void onRunBranchStashOp('create_branch', { branchName })}
        onStashPush={(message) => void onRunBranchStashOp('stash_push', { message })}
        onStashPop={(stashRef) => void onRunBranchStashOp('stash_pop', { stashRef })}
        onStashDrop={(stashRef) => void onRunBranchStashOp('stash_drop', { stashRef })}
        onPreviewStash={(stashRef) => void onRunBranchStashOp('stash_show', { stashRef })}
        onRebaseBase={() => void onRunBranchStashOp('rebase_base')}
      />

      {checkpointsOpen && activeSession && (
        <CheckpointsModal
          sessionTitle={activeSession.title}
          branchName={focusedWorkspace?.branch ?? 'main'}
          checkpoints={checkpointsList}
          acpTurns={acpTurnsList}
          loading={checkpointsLoading}
          rewindingId={rewindingCheckpointId}
          selectedCheckpointId={selectedCheckpointId}
          checkpointDiff={checkpointDiff}
          loadingDiff={loadingCheckpointDiff}
          forkingId={forkingCheckpointId}
          onInspectDiff={(id) => void onInspectCheckpointDiff(id)}
          onForkFromCheckpoint={(cp) => {
            void runAction(async () => {
              setForkingCheckpointId(cp.id);
              try {
                const res = await commands.cmdForkSession.run(
                  { id: activeSession.id },
                  {
                    title: `${activeSession.title} (turn #${cp.turnNumber})`.slice(0, 120),
                    create_worktree: true,
                    branch_name: `fork/turn-${cp.turnNumber}-${cp.treeOid.slice(0, 6)}`,
                    runtime_kind: (forkRuntime as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini') || 'native',
                    permission_mode: (forkMode as 'plan' | 'ask' | 'auto') || 'ask',
                  },
                );
                if (res.status === 'applied' && res.output?.session_id) {
                  setSessionParam(res.output.session_id);
                  setCheckpointsOpen(false);
                }
                return res;
              } finally {
                setForkingCheckpointId(null);
              }
            });
          }}
          onForkAtAcpTurn={(turn) => {
            void runAction(async () => {
              const turnKey = `acp-turn-${turn.turnIndex}`;
              setForkingCheckpointId(turnKey);
              try {
                const res = await commands.cmdForkSession.run(
                  { id: activeSession.id },
                  {
                    title: `${activeSession.title} (ACP turn #${turn.turnIndex})`.slice(0, 120),
                    create_worktree: true,
                    branch_name: `fork/acp-turn-${turn.turnIndex}-${Date.now().toString(36).slice(-4)}`,
                    runtime_kind: (forkRuntime as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini') || 'native',
                    permission_mode: (forkMode as 'plan' | 'ask' | 'auto') || 'ask',
                    up_to_turn_index: turn.turnIndex,
                  },
                );
                if (res.status === 'applied' && res.output?.session_id) {
                  setSessionParam(res.output.session_id);
                  setCheckpointsOpen(false);
                }
                return res;
              } finally {
                setForkingCheckpointId(null);
              }
            });
          }}
          onClose={() => setCheckpointsOpen(false)}
          onRefresh={() => void onOpenCheckpoints()}
          onRewind={(id) => void onRewindCheckpoint(id)}
        />
      )}

      {modal === 'context' && activeSession && (
        <ContextSkillsModal
          sessionTitle={activeSession.title}
          modelLabel={activeSession.model_override || 'claude-sonnet-4-6'}
          activeFilePath={activeFilePath}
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
          onProbeExternalMcp={() => void onProbeExternalMcp()}
          evalReport={evalReport}
          runningEval={runningEval}
          onRunEvalBenchmark={(trials, saveBaseline) => void onRunEvalBenchmark(trials, saveBaseline)}
          repoMemory={repoMemoryEntries}
          repoPersonas={repoPersonas}
          knowledgeDocs={knowledgeDocs}
          knowledgeCitations={knowledgeCitations}
          onLoadKnowledgeDocs={() => {
            const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
            if (!targetRepoId) return;
            void commands.cmdManageKnowledgeBase.run({ id: targetRepoId }, { action: 'list' }).then((out) => {
              if (out.status === 'applied' && out.output) {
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
              const out = await commands.cmdManageKnowledgeBase.run(
                { id: targetRepoId },
                {
                  action: 'save',
                  filename: payload.filename,
                  ...(payload.textContent ? { text_content: payload.textContent } : {}),
                  ...(payload.base64Content ? { base64_content: payload.base64Content } : {}),
                },
              );
              if (out.status === 'applied' && out.output) {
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
              const out = await commands.cmdManageKnowledgeBase.run(
                { id: targetRepoId },
                { action: 'remove', filename: fname },
              );
              if (out.status === 'applied' && out.output) {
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
            void commands.cmdManageKnowledgeBase.run({ id: targetRepoId }, { action: 'search', query: q }).then((out) => {
              if (out.status === 'applied' && out.output) {
                try {
                  setKnowledgeDocs(JSON.parse(out.output.docs_json) as KnowledgeDocUiItem[]);
                  if (out.output.citations_json) {
                    setKnowledgeCitations(JSON.parse(out.output.citations_json) as KnowledgeCitationUiItem[]);
                  }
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
                commands.cmdManageRepoMemory.run({ id: targetRepoId }, { action: 'list' }),
                commands.cmdManageRepoPersonas.run({ id: targetRepoId }, { action: 'list' }),
              ]);
              if (memOut.status === 'applied' && memOut.output) {
                try {
                  setRepoMemoryEntries(JSON.parse(memOut.output.entries_json) as RepoMemoryEntryView[]);
                } catch {
                  // ignore
                }
              }
              if (perOut.status === 'applied' && perOut.output) {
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
              const out = await commands.cmdManageRepoMemory.run(
                { id: targetRepoId },
                { action: 'add', category: payload.category, title: payload.title, content: payload.content },
              );
              if (out.status === 'applied' && out.output) {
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
              const out = await commands.cmdManageRepoMemory.run(
                { id: targetRepoId },
                { action: 'remove', entry_id: entryId },
              );
              if (out.status === 'applied' && out.output) {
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
            void onUpsertContext({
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
          onClose={() => onCloseModal()}
          onSyncCatalog={() => void onSyncSkills()}
          onInspectPrompt={() => void onInspectPrompt()}
          onUpsertContext={(payload) => void onUpsertContext(payload)}
          onCompactHistory={() => void onCompactHistory()}
          onCompactAndContinue={onCompactAndContinue ? () => void onCompactAndContinue() : undefined}
          onSaveContextPack={(name) =>
            void runAction(async () => {
              const out = await commands.cmdSaveSessionContextPack.run({ id: activeSession.id }, { name });
              if (out.status === 'applied') await onSyncSkills();
              return out;
            })
          }
          onApplyContextPack={(slug) =>
            void runAction(() => commands.cmdApplySessionContextPack.run({ id: activeSession.id }, { slug }))
          }
          onUpdateBudget={(tokenBudget, autoCompactPct) =>
            void runAction(() =>
              commands.cmdUpdateBudget.run(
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
                    const res = await commands.cmdWriteMcpConfigToRepo.run(
                      { id: focusedWorkspace.id },
                      { base_url: origin },
                    );
                    await onSyncSkills();
                    return res;
                  });
                }
              : undefined
          }
          onOpenFile={(fp) => {
            if (!focusedWorkspace) return;
            onOpenWorkspaceFile(focusedWorkspace.id, fp);
          }}
        />
      )}

      <SessionCrudModals
        modal={modal}
        busy={busy}
        onClose={() => onCloseModal()}
        activeSession={activeSession}
        focusedWorkspace={focusedWorkspace}
        focusedRepo={focusedRepo}
        isMultiRepoSession={isMultiRepoSession}
        activeAttachedCount={activeAttached.length}
        repoOptions={crudOptions.repoOptions}
        repoItems={crudOptions.repoItems}
        workspaceOptions={crudOptions.workspaceOptions}
        unattachedWorkspaceOptions={crudOptions.unattachedWorkspaceOptions}
        providerOptions={crudOptions.providerOptions}
        renameTargetId={renameTargetId}
        renameTitle={renameTitle}
        renameRole={renameRole}
        onRenameTitleChange={setRenameTitle}
        onRenameRoleChange={setRenameRole}
        onConfirmRename={() => {
          if (renameTargetId == null) return;
          void runAction(async () => {
            const res = await commands.cmdRenameSession.run(
              { id: renameTargetId },
              {
                title: renameTitle.trim(),
                agent_role: renameRole as 'lead' | 'coder' | 'researcher' | 'reviewer' | 'cli_worker',
              },
            );
            if (res.status === 'applied') onCloseModal();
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
            const res = await commands.cmdAttachWorkspace.run(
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
              onSetScopedWorkspaceAll();
              onCloseModal();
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
              const res = await commands.cmdCreateMultiRepoPRs.run(
                { id: activeSession.id },
                {
                  title: prTitle.trim(),
                  ...(prBody.trim() ? { body: prBody.trim() } : {}),
                  draft: prDraft,
                  auto_commit: prAutoCommit,
                },
              );
              if (res.status === 'applied') onCloseModal();
              return res;
            }
            const res = await commands.cmdCreatePr.run(
              { id: focusedWorkspace.id },
              {
                title: prTitle.trim(),
                ...(prBody.trim() ? { body: prBody.trim() } : {}),
                ...(prBaseBranch.trim() ? { base_branch: prBaseBranch.trim() } : {}),
                draft: prDraft,
                auto_commit: prAutoCommit,
              },
            );
            if (res.status === 'applied') onCloseModal();
            return res;
          });
        }}
        sessTitle={sessTitle}
        folderSession={props.folderSession}
        sessWsId={sessWsId}
        sessExtraRepoIds={sessExtraRepoIds}
        sessRole={sessRole}
        sessMode={sessMode}
        sessRuntime={sessRuntime}
        sessProviderId={sessProviderId}
        onSessTitleChange={setSessTitle}
        onSessWsIdChange={id => {
          setSessWsId(id);
          setSessExtraRepoIds([]);
        }}
        onToggleSessExtraRepo={(repoId, checked) =>
          setSessExtraRepoIds((prev) => (checked ? [...prev, repoId] : prev.filter((id) => id !== repoId)))
        }
        onSessRoleChange={setSessRole}
        onSessModeChange={setSessMode}
        onProvisionWorkspace={onProvisionWorkspace}
        onSessProviderIdChange={setSessProviderId}
        onConfirmNewSession={() => {
          void runAction(async () => {
            const res = await commands.cmdStartSession.run(
              { id: Number(sessWsId) },
              {
                title: sessTitle.trim() || 'New session',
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
              onCloseModal();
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
            const res = await commands.cmdCreateWorkspace.run(
              { id: Number(wtRepoId) },
              { name: wtName.trim(), branch: wtBranch.trim() },
            );
            if (res.status === 'applied') {
              setWtName('');
              setWtBranch('');
              if (res.output?.workspace_id) onCreatedWorktree(res.output.workspace_id);
              else onCloseModal();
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
            const res = await commands.cmdSpawnSubagent.run(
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
              onCloseModal();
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
            const res = await commands.cmdForkSession.run(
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
              onCloseModal();
            }
            return res;
          });
        }}
        commitMsg={commitMsg}
        stashCount={focusedWorkspace ? (stashCountByWs[focusedWorkspace.id] ?? 0) : 0}
        onCommitMsgChange={setCommitMsg}
        onCommitGitOp={(op) => {
          if (!focusedWorkspace) return;
          void onGitWorktreeOp(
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
            const res = await commands.cmdCommit.run({ id: focusedWorkspace.id }, { commit_message: commitMsg.trim() });
            if (res.status === 'applied') {
              setCommitMsg('');
              onCloseModal();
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
            const res = await commands.cmdMergeWorkspace.run(
              { id: mergeWorkspaceId },
              {
                ...(mergeTargetBranch.trim() ? { target_branch: mergeTargetBranch.trim() } : {}),
                ...(mergeCommitMsg.trim() ? { commit_message: mergeCommitMsg.trim() } : {}),
              },
            );
            if (res.status === 'applied') onCloseModal();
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
            const res = await commands.cmdLaunchRace.run(
              { id: focusedRepo.id },
              { title: raceTitle.trim(), prompt: racePrompt.trim(), permission_mode: 'auto' },
            );
            if (res.status === 'applied') {
              setRaceTitle('');
              setRacePrompt('');
              setMainTab('race');
              onCloseModal();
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
          void onGitHunkOp(focusedWorkspace.id, 'check_patch', patchPasteText).then((out) => {
            if (out) setPatchCheckNote({ ok: out.ok, text: out.message });
          });
        }}
        onConfirmApplyPatch={() => {
          if (!focusedWorkspace) return;
          void onGitHunkOp(focusedWorkspace.id, 'apply_patch', patchPasteText).then((out) => {
            if (out) {
              setPatchCheckNote({ ok: out.ok, text: out.message });
              if (out.ok) {
                setPatchPasteText('');
                onCloseModal();
              }
            }
          });
        }}
      />

      <WorklistModal
        open={worklistOpen}
        repoName={focusedRepo?.name ?? repoList[0]?.name ?? 'Repository'}
        tasks={worklistTasks}
        digestMarkdown={worklistDigest}
        busy={busy}
        spendBlocked={spendBudget.shouldBlockLaunch}
        importCandidates={kanbanImportCandidates}
        telemetryByTaskId={kanbanTelemetryByTaskId}
        onAddTask={(input) => void onAddWorklistTask(input)}
        onRemoveTask={(taskId) => void onRemoveWorklistTask(taskId)}
        onMarkStatus={(taskId, status) => void onUpdateWorklistStatus(taskId, status)}
        onRunTaskNow={(task) => {
          setWorklistOpen(false);
          setMainTab('workspace');
          setShowChatPane(true);
          setComposerText(task.prompt);
          void onUpdateWorklistStatus(task.id, 'running');
          void onComposerSubmit(task.prompt);
        }}
        onRunQueue={({ autoRunTests, maxTasks, sandboxMode }) => {
          const targetRepo = focusedRepo ?? repoList[0];
          if (!targetRepo) return;
          void runAction(async () => {
            const res = await commands.cmdManageWorklistTasks.run(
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
    </Suspense>
  );
});
