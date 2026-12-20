import { shortcut } from './desktopLayout.ts';
/**
 * Extracted Command Palette hook (`pages/workbench/useWorkbenchCommandPalette.ts`).
 *
 * Wave 52: Moves `⌘K` item assembly, frecency ranking, and selection dispatch
 * out of `pages/workbench.page.tsx` to trim main-page complexity and isolate memo updates.
 */
import { useCallback, useMemo } from 'react';
import type { CommandPaletteItem } from '@mistriwork/agent-ui';
import {
  expandPromptTemplateClient,
  extractGithubUrlRefs,
  rankPaletteItems,
  recordPaletteFrecency,
  type ParsedGithubUrlRef,
  type PromptTemplateUiItem,
} from './dailyWorkflowHelpers.ts';

export type PaletteFrecencyMap = Record<string, { readonly count: number; readonly lastMs: number }>;

export interface UseWorkbenchCommandPaletteOptions {
  readonly resolvedTheme: 'dark' | 'light';
  readonly sidebarMode: 'wide' | 'thin' | 'hidden';
  readonly filesRailOpen: boolean;
  readonly showDiffPane: boolean;
  readonly showChatPane: boolean;
  readonly chatPosition: 'center' | 'right';
  readonly bottomCollapsed: boolean;
  readonly zenMode?: boolean;
  readonly diffStyle: 'unified' | 'split';
  readonly isMultiRepoSession: boolean;
  readonly activeAttachedCount: number;
  readonly raceCandidateCount: number;
  readonly routineCount: number;
  readonly githubPrCount: number;
  readonly connectorCount: number;
  readonly activeSession?: {
    readonly id: number;
    readonly title: string;
    readonly permission_mode: string;
    readonly full_access?: boolean | number | null;
  } | null;
  readonly focusedWorkspace?: {
    readonly id: number;
    readonly branch: string;
    readonly base_branch: string;
  } | null;
  readonly focusedRepoName?: string | null;
  readonly activeDiffFile?: string | null;
  readonly composerText?: string;
  readonly doctorSummary?: { readonly readyCount: number; readonly totalCount: number } | null;
  readonly promptTemplates: readonly PromptTemplateUiItem[];
  readonly jumpSessions?: readonly { readonly id: number; readonly title: string; readonly status: string; readonly project?: string }[];
  readonly jumpWorkspaces?: readonly { readonly id: number; readonly name: string; readonly branch: string }[];
  readonly jumpPrs?: readonly { readonly number: number; readonly title: string; readonly repoSlug: string }[];
  readonly paletteFrecency: PaletteFrecencyMap;
  readonly setPaletteFrecency: (updater: (prev: PaletteFrecencyMap) => PaletteFrecencyMap) => void;
  readonly setPaletteOpen: (open: boolean) => void;
  readonly onInsertPromptTemplate: (expanded: string, slug: string) => void;
  readonly onCheckoutGithubRef?: (ref: ParsedGithubUrlRef) => void;
  readonly onJumpSession?: (sessionId: number) => void;
  readonly onJumpWorkspace?: (workspaceId: number) => void;
  readonly onJumpPr?: (prNumber: number) => void;
  readonly actions: {
    readonly openWorklist: () => void;
    readonly runTests: () => void;
    readonly downloadDigest: () => void;
    readonly handoffSession: () => void;
    readonly openBranchDrawer: () => void;
    readonly openSettings: () => void;
    readonly toggleTheme: () => void;
    readonly openDoctor: () => void;
    readonly openAsApp: () => void;
    readonly openContext: () => void;
    readonly rewindCheckpoint: () => void;
    readonly aiDiffReview: () => void;
    readonly probeExternalMcp: () => void;
    readonly runEvalBenchmark: () => void;
    readonly captureViewports: () => void;
    readonly verifySpec: () => void;
    readonly openRoutines: () => void;
    readonly openGithub: () => void;
    readonly openConnectors: () => void;
    readonly applyLayoutPreset: (preset: 'build' | 'review' | 'chat') => void;
    readonly cycleSidebarMode: () => void;
    readonly toggleFileTreeBrowser: () => void;
    readonly toggleDiffPane: () => void;
    readonly toggleChatPane: () => void;
    readonly toggleZenMode?: () => void;
    readonly swapPanes: () => void;
    readonly togglePlanMode: () => void;
    readonly toggleFullAccess: () => void;
    readonly openNewSession: () => void;
    readonly openFolder?: () => void;
    readonly openShortcuts: () => void;
    readonly openRenameSession: () => void;
    readonly openAttachRepo: () => void;
    readonly watchFleet: () => void;
    readonly openRace: () => void;
    readonly forkSession: () => void;
    readonly openSpawnSubagent: () => void;
    readonly openPr: () => void;
    readonly syncPr: () => void;
    readonly openCommit: () => void;
    readonly openMerge: () => void;
    readonly toggleDiffStyle: () => void;
    readonly openNewWorktree: () => void;
    readonly openLaunchRace: () => void;
    readonly openQuickOpen: () => void;
    readonly openSearchCode: () => void;
    readonly toggleBottomDrawer: () => void;
    readonly openOverview: () => void;
  };
}

export function useWorkbenchCommandPalette(opts: UseWorkbenchCommandPaletteOptions) {
  const {
    resolvedTheme,
    sidebarMode,
    filesRailOpen,
    showDiffPane,
    showChatPane,
    chatPosition,
    bottomCollapsed,
    zenMode = false,
    diffStyle,
    isMultiRepoSession,
    activeAttachedCount,
    raceCandidateCount,
    routineCount,
    githubPrCount,
    connectorCount,
    activeSession,
    focusedWorkspace,
    focusedRepoName,
    activeDiffFile,
    composerText = '',
    doctorSummary,
    promptTemplates,
    jumpSessions = [],
    jumpWorkspaces = [],
    jumpPrs = [],
    paletteFrecency,
    setPaletteFrecency,
    setPaletteOpen,
    onInsertPromptTemplate,
    onCheckoutGithubRef,
    onJumpSession,
    onJumpWorkspace,
    onJumpPr,
    actions,
  } = opts;

  const detectedGithubRefs = useMemo(() => extractGithubUrlRefs(composerText, 2), [composerText]);

  const paletteItems = useMemo<CommandPaletteItem[]>(() => {
    const raw: CommandPaletteItem[] = [
      ...(onCheckoutGithubRef
        ? detectedGithubRefs.map((ref, idx) => ({
            id: `gh-checkout:${idx}`,
            label:
              ref.kind === 'pull'
                ? `Checkout GitHub PR #${ref.number} (${ref.label}) into Worktree`
                : `Start GitHub Issue #${ref.number} (${ref.label}) in Worktree`,
            group: 'GitHub',
          }))
        : []),
      { id: 'open-settings', label: 'Settings & Appearance (Theme, Accent, Density, Chat)', shortcut: shortcut('⌘,'), group: 'Appearance' },
      {
        id: 'toggle-theme',
        label: resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        group: 'Appearance',
      },
      { id: 'preset-build', label: 'Preset: Build Mode (Tree + Diff + Chat)', shortcut: shortcut('⌘1'), group: 'Layout' },
      { id: 'preset-review', label: 'Preset: Review Mode (Thin Rail + Tree + Split Diff)', shortcut: shortcut('⌘2'), group: 'Layout' },
      { id: 'preset-chat', label: 'Preset: Focus Chat (Wide Tree + Centered Chat)', shortcut: shortcut('⌘3'), group: 'Layout' },
      { id: 'cycle-sidebar', label: `Sidebar: ${sidebarMode} → next (Wide / Thin / Hidden)`, shortcut: shortcut('⌘B'), group: 'Layout' },
      { id: 'toggle-file-tree', label: filesRailOpen ? 'Hide File Tree Browser' : 'Show File Tree Browser', shortcut: shortcut('⌘⇧E'), group: 'Layout' },
      { id: 'toggle-diff-pane', label: showDiffPane ? 'Hide Code & Diff Pane' : 'Show Code & Diff Pane', shortcut: shortcut('⌘E'), group: 'Layout' },
      { id: 'toggle-chat-pane', label: showChatPane ? 'Hide Chat Pane (Full Diff)' : 'Show Chat Pane', shortcut: shortcut('⌘L'), group: 'Layout' },
      { id: 'toggle-zen-mode', label: zenMode ? 'Exit Zen Focus Mode' : 'Enter Zen Focus Mode (Hide Sidebars & Drawer)', shortcut: shortcut('⌘\\'), group: 'Layout' },
      {
        id: 'swap-panes',
        label: chatPosition === 'center' ? 'Swap Sides: Put Diff Left & Chat Right' : 'Swap Sides: Put Chat Center & Diff Right',
        group: 'Layout',
      },
      {
        id: 'toggle-bottom',
        label: bottomCollapsed ? 'Show Needs You / Terminal Drawer' : 'Hide Bottom Drawer',
        shortcut: shortcut('⌘J'),
        group: 'Layout',
      },
      { id: 'open-shortcuts', label: 'Keyboard Shortcuts Cheat Sheet', shortcut: '?', group: 'Help' },
      { id: 'new-session', label: 'New Coding Session (Single or Multi-Repo)', group: 'Sessions' },
      ...(actions.openFolder ? [{ id: 'open-folder', label: 'Open folder in a new session', group: 'Sessions' }] : []),
      ...(activeSession
        ? [
            {
              id: 'toggle-plan',
              label: activeSession.permission_mode === 'plan' ? 'Exit Plan Mode → Ask' : 'Switch to Plan Mode (Read-Only)',
              group: 'Permissions',
            },
            {
              id: 'toggle-full-access',
              label: activeSession.full_access ? 'Switch to Sandbox-First Permissions' : 'Arm Full Access (No Approval Pauses)',
              group: 'Permissions',
            },
            { id: 'rename-session', label: `Rename "${activeSession.title}"`, group: 'Sessions' },
            { id: 'attach-repo', label: 'Attach Another Repository to Active Session', group: 'Multi-Repo' },
            { id: 'watch-fleet', label: 'Open Live Multi-Session Observer', shortcut: shortcut('⌘⇧O'), group: 'Observe' },
            { id: 'fork-session', label: 'Fork Active Session', group: 'Sessions' },
            { id: 'handoff-session', label: 'Hand Off Session to Fresh Clean Context (.taksal-handoff.md)', group: 'Sessions' },
            { id: 'spawn-subagent', label: 'Spawn Sub-Agent (Researcher / Reviewer / Coder)', group: 'Sessions' },
          ]
        : []),
      ...(raceCandidateCount > 0
        ? [{ id: 'open-race', label: `Compare Race Candidates (${raceCandidateCount})`, group: 'Sessions' }]
        : []),
      ...(focusedWorkspace
        ? [
            { id: 'open-branch-drawer', label: 'Branches & Stash Drawer (Switch, Stash, Multi-Repo Sync)', shortcut: shortcut('⌘⇧B'), group: 'Git' },
            {
              id: 'open-pr',
              label: isMultiRepoSession ? `Open Linked Multi-Repo PRs (${activeAttachedCount})` : 'Open GitHub Pull Request',
              group: 'GitHub',
            },
            { id: 'sync-pr', label: 'Sync GitHub PR, CI Checks & Review Comments', group: 'GitHub' },
            { id: 'commit-ws', label: `Commit Worktree (${focusedWorkspace.branch})`, group: 'Git' },
            { id: 'merge-ws', label: `Merge "${focusedWorkspace.branch}" into ${focusedWorkspace.base_branch}`, group: 'Git' },
            {
              id: 'toggle-diff-style',
              label: diffStyle === 'unified' ? 'Switch Diff to Side-by-Side Split' : 'Switch Diff to Unified',
              group: 'Layout',
            },
          ]
        : []),
      ...promptTemplates.slice(0, 8).map((tpl) => ({
        id: `tpl:${tpl.slug}`,
        label: `Prompt Template: /${tpl.slug} — ${tpl.name}`,
        group: 'Prompts',
      })),
      { id: 'open-worklist', label: 'Open Autonomous Task Worklist (.taksal/worklist.json)', group: 'Sessions' },
      { id: 'run-tests', label: 'Run Interactive Test Suite (Bottom Drawer → Tests)', group: 'Verify' },
      { id: 'download-digest', label: 'Download Engineering Digest Report (.md)', group: 'Analytics' },
      { id: 'open-context', label: 'Open Context Budget, Knowledge Base Docs, Skills & Plugins', group: 'Context' },
      { id: 'rewind-checkpoint', label: 'Rewind Worktree to Per-Turn Checkpoint (/rewind)', group: 'Git' },
      { id: 'ai-diff-review', label: 'Run AI Pre-PR Diff Review (Pin Findings to Gutter)', group: 'Verify' },
      { id: 'probe-external-mcp', label: 'Probe External .mcp.json Servers & Tools', group: 'Context' },
      { id: 'run-eval-benchmark', label: 'Run Agent Eval Benchmark (pass@k & USD Cost)', group: 'Verify' },
      { id: 'capture-viewports', label: 'Capture 3 Viewports (Desktop / Tablet / Mobile)', group: 'Verify' },
      { id: 'verify-spec', label: 'Run Spec & Code Verification (SPEC.md)', group: 'Verify' },
      { id: 'open-routines', label: `Open Worktree Routines (${routineCount})`, group: 'Routines' },
      { id: 'open-github', label: `Open GitHub PR & Review Cockpit (${githubPrCount} PRs)`, group: 'GitHub' },
      { id: 'open-connectors', label: `Open Jira / Confluence / Slack / Teams Connectors (${connectorCount})`, group: 'Connectors' },
      { id: 'new-worktree', label: 'New Isolated Git Worktree', group: 'Git' },
      { id: 'launch-race', label: 'Launch Parallel Race (Compare 2 Models)', group: 'Sessions' },
      { id: 'quick-open', label: 'Quick-Open File or Symbol', shortcut: shortcut('⌘P'), group: 'Navigation' },
      {
        id: 'search-code',
        label: isMultiRepoSession ? 'Search Across All Attached Repos' : 'Search Worktree Code',
        shortcut: shortcut('⌘⇧F'),
        group: 'Navigation',
      },
      {
        id: 'open-doctor',
        label: doctorSummary
          ? `Environment & Provider Doctor (${doctorSummary.readyCount}/${doctorSummary.totalCount} ready)`
          : 'Open Environment & Provider Doctor (API Keys, ACP CLIs, Toolchain)',
        group: 'System',
      },
      {
        id: 'open-as-app',
        label: 'Open Taksal as Standalone Desktop App Window (Chrome/Edge/Brave --app)',
        group: 'Layout',
      },
      { id: 'open-overview', label: 'Open Mistri Overview Dashboard', group: 'Navigation' },
      // Wave 55.1: Live cross-resource record jumps directly inside ⌘K
      ...jumpSessions.map((s) => ({
        id: `jump:session:${s.id}`,
        label: [s.title, s.project, s.status, `#${s.id}`].filter(Boolean).join(' · '),
        group: 'Jump · Sessions',
      })),
      ...jumpWorkspaces.slice(0, 10).map((w) => ({
        id: `jump:ws:${w.id}`,
        label: `Branch ${w.branch} — ${w.name}`,
        group: 'Jump · Worktrees',
      })),
      ...jumpPrs.slice(0, 10).map((p) => ({
        id: `jump:pr:${p.number}`,
        label: `PR #${p.number} (${p.repoSlug}): ${p.title}`,
        group: 'Jump · Pull Requests',
      })),
    ];
    return rankPaletteItems(raw, paletteFrecency);
  }, [
    !!actions.openFolder,
    activeSession,
    focusedWorkspace,
    isMultiRepoSession,
    activeAttachedCount,
    diffStyle,
    bottomCollapsed,
    sidebarMode,
    filesRailOpen,
    showDiffPane,
    showChatPane,
    chatPosition,
    raceCandidateCount,
    routineCount,
    githubPrCount,
    connectorCount,
    doctorSummary,
    resolvedTheme,
    promptTemplates,
    jumpSessions,
    jumpWorkspaces,
    jumpPrs,
    detectedGithubRefs,
    onCheckoutGithubRef,
    paletteFrecency,
  ]);

  const handlePaletteSelect = useCallback(
    (item: CommandPaletteItem) => {
      setPaletteOpen(false);
      setPaletteFrecency((prev) => recordPaletteFrecency(prev, item.id));
      if (item.id.startsWith('gh-checkout:')) {
        const idx = Number(item.id.slice('gh-checkout:'.length));
        const ref = detectedGithubRefs[idx];
        if (ref && onCheckoutGithubRef) onCheckoutGithubRef(ref);
        return;
      }
      if (item.id.startsWith('jump:session:')) {
        const sid = Number(item.id.slice('jump:session:'.length));
        if (Number.isInteger(sid) && sid > 0) onJumpSession?.(sid);
        return;
      }
      if (item.id.startsWith('jump:ws:')) {
        const wid = Number(item.id.slice('jump:ws:'.length));
        if (Number.isInteger(wid) && wid > 0) onJumpWorkspace?.(wid);
        return;
      }
      if (item.id.startsWith('jump:pr:')) {
        const prNum = Number(item.id.slice('jump:pr:'.length));
        if (Number.isInteger(prNum) && prNum > 0) onJumpPr?.(prNum);
        return;
      }
      if (item.id.startsWith('tpl:')) {
        const slug = item.id.slice(4);
        const tpl = promptTemplates.find((t) => t.slug === slug);
        if (tpl) {
          const expanded = expandPromptTemplateClient(tpl.body, {
            file: activeDiffFile ?? null,
            branch: focusedWorkspace?.branch ?? null,
            repo: focusedRepoName ?? null,
          });
          onInsertPromptTemplate(expanded, tpl.slug);
        }
        return;
      }
      switch (item.id) {
        case 'open-worklist':
          actions.openWorklist();
          break;
        case 'run-tests':
          actions.runTests();
          break;
        case 'download-digest':
          actions.downloadDigest();
          break;
        case 'handoff-session':
          actions.handoffSession();
          break;
        case 'open-branch-drawer':
          actions.openBranchDrawer();
          break;
        case 'open-settings':
          actions.openSettings();
          break;
        case 'toggle-theme':
          actions.toggleTheme();
          break;
        case 'open-doctor':
          actions.openDoctor();
          break;
        case 'open-as-app':
          actions.openAsApp();
          break;
        case 'open-context':
          actions.openContext();
          break;
        case 'rewind-checkpoint':
          actions.rewindCheckpoint();
          break;
        case 'ai-diff-review':
          actions.aiDiffReview();
          break;
        case 'probe-external-mcp':
          actions.probeExternalMcp();
          break;
        case 'run-eval-benchmark':
          actions.runEvalBenchmark();
          break;
        case 'capture-viewports':
          actions.captureViewports();
          break;
        case 'verify-spec':
          actions.verifySpec();
          break;
        case 'open-routines':
          actions.openRoutines();
          break;
        case 'open-github':
          actions.openGithub();
          break;
        case 'open-connectors':
          actions.openConnectors();
          break;
        case 'preset-build':
          actions.applyLayoutPreset('build');
          break;
        case 'preset-review':
          actions.applyLayoutPreset('review');
          break;
        case 'preset-chat':
          actions.applyLayoutPreset('chat');
          break;
        case 'cycle-sidebar':
          actions.cycleSidebarMode();
          break;
        case 'toggle-file-tree':
          actions.toggleFileTreeBrowser();
          break;
        case 'toggle-diff-pane':
          actions.toggleDiffPane();
          break;
        case 'toggle-chat-pane':
          actions.toggleChatPane();
          break;
        case 'toggle-zen-mode':
          actions.toggleZenMode?.();
          break;
        case 'swap-panes':
          actions.swapPanes();
          break;
        case 'toggle-plan':
          actions.togglePlanMode();
          break;
        case 'toggle-full-access':
          actions.toggleFullAccess();
          break;
        case 'open-folder':
          actions.openFolder?.();
          break;
        case 'new-session':
          actions.openNewSession();
          break;
        case 'open-shortcuts':
          actions.openShortcuts();
          break;
        case 'rename-session':
          actions.openRenameSession();
          break;
        case 'attach-repo':
          actions.openAttachRepo();
          break;
        case 'watch-fleet':
          actions.watchFleet();
          break;
        case 'open-race':
          actions.openRace();
          break;
        case 'fork-session':
          actions.forkSession();
          break;
        case 'spawn-subagent':
          actions.openSpawnSubagent();
          break;
        case 'open-pr':
          actions.openPr();
          break;
        case 'sync-pr':
          actions.syncPr();
          break;
        case 'commit-ws':
          actions.openCommit();
          break;
        case 'merge-ws':
          actions.openMerge();
          break;
        case 'toggle-diff-style':
          actions.toggleDiffStyle();
          break;
        case 'new-worktree':
          actions.openNewWorktree();
          break;
        case 'launch-race':
          actions.openLaunchRace();
          break;
        case 'quick-open':
          actions.openQuickOpen();
          break;
        case 'search-code':
          actions.openSearchCode();
          break;
        case 'toggle-bottom':
          actions.toggleBottomDrawer();
          break;
        case 'open-overview':
          actions.openOverview();
          break;
        default:
          break;
      }
    },
    [
      setPaletteOpen,
      setPaletteFrecency,
      promptTemplates,
      activeDiffFile,
      focusedWorkspace,
      focusedRepoName,
      detectedGithubRefs,
      onInsertPromptTemplate,
      onCheckoutGithubRef,
      onJumpSession,
      onJumpWorkspace,
      onJumpPr,
      actions,
    ],
  );

  return { paletteItems, handlePaletteSelect };
}
