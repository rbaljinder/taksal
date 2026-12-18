import { Select } from '@mistriwork/mistri/page';
import { shortcut } from './desktopLayout.ts';
/**
 * Top Studio Navigation Bar (`pages/workbench/TopNavBar.tsx`).
 *
 * Calm 3-Zone Header:
 * - Left: TAKSAL brand mark + active repository/branch context subtitle
 * - Center: Segmented view switcher (Workspace, Cluster, GitHub, Connectors, Routines)
 * - Right: Pane toggles, Unified Search, Notification Inbox slot, App window, ⌘P, ⌘K
 */
import type { ReactNode } from 'react';
import { PaneIcon, UiIcon, type MainTab, type SidebarMode } from './uiPrimitives.tsx';

export interface TopNavBarProps {
  readonly layout: 'build' | 'review' | 'chat';
  readonly onLayout: (layout: 'build' | 'review' | 'chat') => void;
  readonly mainTab: MainTab;
  readonly activeContextLabel: string;
  readonly runningCount: number;
  readonly inboundOpenReviewCount: number;
  readonly flaggedRoutineCount: number;
  readonly backgroundWatchedCount: number;
  readonly observerDrawerOpen: boolean;
  readonly sidebarMode: SidebarMode;
  readonly showDiffPane: boolean;
  readonly showChatPane: boolean;
  readonly filesRailOpen: boolean;
  readonly bottomCollapsed: boolean;
  readonly themeMode: 'dark' | 'light';
  readonly presencePeerCount?: number;
  readonly presencePeerEditing?: boolean;
  readonly presenceServerSynced?: boolean;
  readonly isOnline?: boolean;
  readonly onFlushOfflineQueue?: () => void;
  readonly notificationInboxSlot: ReactNode;
  readonly onSelectTab: (tab: MainTab) => void;
  readonly onToggleTab: (tab: Exclude<MainTab, 'workspace'>) => void;
  readonly onToggleObserverDrawer: () => void;
  readonly onCycleSidebar: () => void;
  readonly onToggleFileTree: () => void;
  readonly onToggleDiffPane: () => void;
  readonly onToggleChatPane: () => void;
  readonly onToggleBottomDrawer: () => void;
  readonly onToggleTheme: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenPalette: () => void;
}

export function TopNavBar({
  mainTab,
  layout,
  onLayout,
  activeContextLabel,
  runningCount,
  inboundOpenReviewCount,
  flaggedRoutineCount,
  backgroundWatchedCount,
  observerDrawerOpen,
  sidebarMode,
  showDiffPane,
  showChatPane,
  filesRailOpen,
  bottomCollapsed,
  themeMode,
  presencePeerCount = 0,
  presencePeerEditing = false,
  presenceServerSynced = false,
  isOnline = true,
  onFlushOfflineQueue,
  notificationInboxSlot,
  onSelectTab,
  onToggleTab,
  onToggleObserverDrawer,
  onCycleSidebar,
  onToggleFileTree,
  onToggleDiffPane,
  onToggleChatPane,
  onToggleBottomDrawer,
  onToggleTheme,
  onOpenSettings,
  onOpenPalette,
}: TopNavBarProps) {
  return (
    <header
      className="tk-chrome-rail tk-topbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '0 12px',
        borderBottom: '1px solid var(--line)',
        height: 44,
        minWidth: 0,
        position: 'relative',
        zIndex: 'var(--z-popover, 70)',
        overflow: 'visible',
        flexShrink: 0,
      }}
    >
      {/* Left Zone: Brand + Active Repo/Branch Context + Live Presence */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 0', overflow: 'hidden' }}>
        <button
          type="button"
          className="tk-ghost"
          style={{ padding: '2px 5px', fontWeight: 700, fontSize: 12, letterSpacing: '0.09em', color: 'var(--ink)' }}
          onClick={() => onSelectTab('workspace')}
          title="Return to Workspace"
        >
          <strong>TAKSAL</strong>
        </button>

        {activeContextLabel && (
          <>
            <span className="tk-sep tk-topbar-context" />
            <span
              className="tk-topbar-context"
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 11.25,
                letterSpacing: '-0.01em',
                color: 'var(--ink-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={activeContextLabel}
            >
              {activeContextLabel}
            </span>
          </>
        )}

        {presencePeerCount > 0 && (
          <span
            className="tk-badge tk-num tk-topbar-presence"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10,
              fontWeight: 600,
              color: presencePeerEditing ? 'var(--status-warning)' : 'var(--accent)',
              background: presencePeerEditing
                ? 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))'
                : 'color-mix(in srgb, var(--accent) 9%, var(--surface))',
              borderColor: presencePeerEditing
                ? 'color-mix(in srgb, var(--status-warning) 28%, var(--line))'
                : 'color-mix(in srgb, var(--accent) 26%, var(--line))',
              flexShrink: 0,
            }}
            title={`This session is open in ${presencePeerCount + 1} ${presenceServerSynced ? 'live synced' : 'local'} window(s) (${presencePeerEditing ? 'editing elsewhere' : 'viewing'})`}
          >
            {presencePeerCount + 1} {presenceServerSynced ? 'live' : 'tabs'} · {presencePeerEditing ? 'editing' : 'active'}
          </span>
        )}

        {!isOnline && (
          <button
            type="button"
            className="tk-badge"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10,
              color: 'var(--status-warning)',
              flexShrink: 0,
              cursor: 'pointer',
              border: '1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line))',
              background: 'color-mix(in srgb, var(--status-warning) 8%, transparent)',
            }}
            onClick={() => onFlushOfflineQueue?.()}
            title="Offline PWA mode: read cache active and safe mutations will sync on reconnect (click to retry)"
          >
            Offline · queueing ↻
          </button>
        )}
      </div>

      {/* Center Zone: Calm Segmented Workspace Navigation */}
      <nav
        aria-label="Primary views"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          padding: 2,
          borderRadius: 9,
          background: 'color-mix(in srgb, var(--raised) 80%, transparent)',
          border: '1px solid color-mix(in srgb, var(--line) 75%, transparent)',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          className="tk-nav-tab"
          data-active={mainTab === 'workspace' ? 'true' : undefined}
          onClick={() => onSelectTab('workspace')}
          title="Assistant & Code Workbench"
        >
          <span>Workspace</span>
        </button>
        <button
          type="button"
          className="tk-nav-tab tk-num"
          data-active={mainTab === 'observe' ? 'true' : undefined}
          onClick={() => onToggleTab('observe')}
          title={shortcut("Open Live Cluster Studio: Isometric Taksal Forge + Multi-Track Execution Stream (⌘⇧O / /cluster)")}
        >
          <span>Cluster</span>
          {runningCount > 0 && (
            <span className="tk-dot" style={{ background: 'var(--status-good)' }} />
          )}
        </button>
        <button
          type="button"
          className="tk-nav-tab tk-num"
          data-active={mainTab === 'github' ? 'true' : undefined}
          onClick={() => onToggleTab('github')}
          title="Open GitHub PR & Review Cockpit (/github)"
        >
          <span>GitHub{inboundOpenReviewCount > 0 ? ` (${inboundOpenReviewCount})` : ''}</span>
        </button>
        <button
          type="button"
          className="tk-nav-tab"
          data-active={mainTab === 'connectors' ? 'true' : undefined}
          onClick={() => onToggleTab('connectors')}
          title="Open Jira, Confluence, Slack & Teams Connectors (/connectors)"
        >
          <span>Connectors</span>
        </button>
        <button
          type="button"
          className="tk-nav-tab tk-num"
          data-active={mainTab === 'routines' ? 'true' : undefined}
          onClick={() => onToggleTab('routines')}
          title="Open Scheduled & Event-Driven Worktree Routines (/routines)"
        >
          <span>Routines</span>
          {flaggedRoutineCount > 0 && (
            <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
          )}
        </button>
      </nav>

      {/* Right Zone: Clean Panel Toggles, Inbox & Palette */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, flex: '1 1 0', flexShrink: 0 }}>
        {mainTab === 'workspace' && (
          <div className="tk-layout tk-topbar-desktop-only">
            <Select label="Workspace layout" labelHidden value={layout}
              options={[{ value: 'build', label: 'Build' },
                { value: 'review', label: 'Review' }, { value: 'chat', label: 'Chat' }]}
              onValueChange={value => { if (value === 'build' || value === 'review' || value === 'chat') onLayout(value); }} />
          </div>
        )}
        {backgroundWatchedCount > 0 && mainTab !== 'observe' && (
          <button
            type="button"
            className="tk-ghost tk-ghost-sm tk-num"
            data-active={observerDrawerOpen ? 'true' : undefined}
            onClick={onToggleObserverDrawer}
          >
            Watching ({backgroundWatchedCount})
          </button>
        )}

        <button
          type="button"
          className="tk-pane-btn tk-topbar-desktop-only"
          data-active={sidebarMode !== 'hidden' ? 'true' : undefined}
          onClick={onCycleSidebar}
          title={`Sidebar: ${sidebarMode} — click or press ${shortcut('⌘B')}`}
        >
          <PaneIcon kind="sidebar" />
        </button>
        <button
          type="button"
          className="tk-pane-btn tk-topbar-desktop-only"
          data-active={mainTab === 'workspace' && showDiffPane && filesRailOpen ? 'true' : undefined}
          data-file-picker-trigger=""
          aria-expanded={mainTab === 'workspace' && showDiffPane && filesRailOpen}
          onClick={onToggleFileTree}
          title={shortcut("Toggle File Tree Browser (⌘⇧E)")}
          aria-label="Toggle File Tree Browser"
        >
          <PaneIcon kind="tree" />
        </button>
        <button
          type="button"
          className="tk-pane-btn tk-topbar-desktop-only"
          data-active={mainTab === 'workspace' && showDiffPane ? 'true' : undefined}
          onClick={onToggleDiffPane}
          title={shortcut("Toggle Code & Diff Inspector (⌘E)")}
        >
          <PaneIcon kind="diff" />
          <span>Diff</span>
        </button>
        {mainTab === 'workspace' && !showChatPane && (
          <button
            type="button"
            className="tk-pane-btn tk-topbar-desktop-only"
            onClick={onToggleChatPane}
            title={shortcut("Show Assistant Chat (⌘L)")}
          >
            <PaneIcon kind="chat" />
            <span>Chat</span>
          </button>
        )}
        <button
          type="button"
          className="tk-pane-btn tk-topbar-desktop-only"
          data-active={!bottomCollapsed ? 'true' : undefined}
          onClick={onToggleBottomDrawer}
          title={shortcut("Toggle Needs You, Processes, Verify & Terminal drawer (⌘J)")}
        >
          <PaneIcon kind="drawer" />
        </button>

        <span className="tk-sep tk-topbar-desktop-only" />

        <button
          type="button"
          className="tk-pane-btn"
          data-active={mainTab === 'search' ? 'true' : undefined}
          onClick={() => onToggleTab('search')}
          title={shortcut("Search across attached repositories & history (⌘⇧F)")}
          aria-label="Search code"
        >
          <PaneIcon kind="search" />
        </button>
        {notificationInboxSlot}
        <button
          type="button"
          className="tk-pane-btn"
          onClick={onToggleTheme}
          title={themeMode === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          aria-label={themeMode === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
        >
          <UiIcon name={themeMode === 'dark' ? 'sun' : 'moon'} size={13.5} />
        </button>
        <button
          type="button"
          className="tk-pane-btn"
          onClick={onOpenSettings}
          title={shortcut("Settings & Appearance (⌘,)")}
          aria-label="Settings and Appearance"
        >
          <UiIcon name="settings" size={13.5} />
        </button>
        <button
          type="button"
          className="tk-btn-secondary tk-topbar-kbd-btn"
          style={{ fontFamily: 'var(--mono)', fontSize: 11, height: 26, padding: '0 8px', color: 'var(--ink-muted)' }}
          onClick={onOpenPalette}
          title={shortcut("Command Palette (⌘K) · Quick Open File (⌘P)")}
        >
          {shortcut('⌘K')}
        </button>
      </div>
    </header>
  );
}
