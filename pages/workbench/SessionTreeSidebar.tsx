import { SessionActivity, type TaskActivity } from './SessionActivity.tsx';
import { FolderIcon } from './LocalFolderPicker.tsx';
import { shortcut } from './desktopLayout.ts';
import { resizeKeys } from './desktopControls.tsx';
/**
 * Unified IDE Session Tree Sidebar (Wide collapsible tree + 48px Thin monogram rail).
 * Uses recessed neutral chrome surface (`tk-chrome-rail`), authored 1.5px SVG icons,
 * smooth rotating chevrons, tabular counts, and pointer-captured drag resizing.
 */
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Select, TextField } from '@mistriwork/mistri/page';
import {
  sessionMonogram,
  statusDotColor,
  UiIcon,
  type AttachedWorkspaceItem,
  type SidebarMode,
} from './uiPrimitives.tsx';

export interface SidebarSessionRecord {
  readonly id: number;
  readonly parent_session_id: number | null;
  readonly title: string;
  readonly agent_role: string;
  readonly status: string;
  readonly pinned?: boolean | number | null;
  readonly archived?: boolean | number | null;
  readonly race_group?: string | null;
}

export interface SidebarTreeData<T extends SidebarSessionRecord = SidebarSessionRecord> {
  readonly pinnedRoots: readonly T[];
  readonly regularRoots: readonly T[];
  readonly raceGroups: readonly { readonly name: string; readonly sessions: readonly T[] }[];
  readonly archivedRoots: readonly T[];
  readonly childrenByParent: ReadonlyMap<number, readonly T[]>;
  readonly totalCount: number;
}

export interface SessionTreeSidebarProps<T extends SidebarSessionRecord = SidebarSessionRecord> {
  readonly mode: SidebarMode;
  readonly width: number;
  readonly dragging: boolean;
  readonly activeSessionId?: number;
  readonly hasActiveSession: boolean;
  readonly activity: readonly TaskActivity[];
  readonly onOpenActivity: (id: number) => void;
  readonly allNonArchivedSessions: readonly T[];
  readonly sidebarTree: SidebarTreeData<T>;
  readonly attachedBySession: ReadonlyMap<number, readonly AttachedWorkspaceItem[]>;
  readonly pendingCountBySession: ReadonlyMap<number, number>;
  readonly watchedSessionIds: readonly number[];
  readonly collapsedTreeNodes: Readonly<Record<string, boolean>>;
  readonly sidebarQuery: string;
  readonly inlineRenameId: number | null;
  readonly inlineRenameText: string;
  readonly onSidebarQueryChange: (value: string) => void;
  readonly onDeepSearchSubmit: (query?: string) => void;
  readonly onSelectSession: (id: number) => void;
  readonly onToggleTreeNode: (key: string) => void;
  readonly onNewSession: () => void;
  readonly onStartHere: (workspaceId?: number) => void;
  readonly startLabel?: string;
  readonly starting: boolean;
  readonly sessionLabel: (session: T) => string;
  readonly previous?: { title: string; onClick: () => void };
  readonly onNewSubagent: () => void;
  readonly onOpenRaceCompare: () => void;
  readonly onToggleWatch: (id: number) => void;
  readonly onOpenRenameModal: (session: T) => void;
  readonly onStartInlineRename: (session: T) => void;
  readonly onInlineRenameTextChange: (value: string) => void;
  readonly onCommitInlineRename: (session: T) => void;
  readonly onCancelInlineRename: () => void;
  readonly onTogglePin: (id: number) => void;
  readonly onToggleArchive: (id: number) => void;
  readonly onStartResize: (ev: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onResizeWidth: (width: number) => void;
  readonly onResetWidth: () => void;
  readonly doctorStatus?: { readonly ready: number; readonly total: number; readonly liveAi: boolean } | null;
  readonly onOpenDoctor?: () => void;
  readonly onOpenProcesses?: () => void;
  readonly bulkMode?: boolean;
  readonly selectedSessionIds?: readonly number[];
  readonly bulkRunning?: boolean;
  readonly onToggleBulkMode?: () => void;
  readonly onToggleSelectSession?: (id: number) => void;
  readonly onBulkArchiveSelected?: () => void;
  readonly onOpenAnalytics?: () => void;
  readonly projects?: readonly { readonly id: number; readonly label: string; readonly slug: string }[];
  readonly selectedProjectId?: number | 'all';
  readonly onSelectProject?: (repoId: number | 'all') => void;
  readonly onAddProject?: () => void;
  readonly draftSessionIds?: ReadonlySet<number>;
}

export function SessionTreeSidebar<T extends SidebarSessionRecord>({
  mode,
  width,
  dragging,
  activeSessionId,
  hasActiveSession,
  allNonArchivedSessions,
  activity,
  onOpenActivity,
  sidebarTree,
  attachedBySession,
  pendingCountBySession,
  watchedSessionIds,
  collapsedTreeNodes,
  sidebarQuery,
  inlineRenameId,
  inlineRenameText,
  onSidebarQueryChange,
  onDeepSearchSubmit,
  onSelectSession,
  onToggleTreeNode,
  onNewSession, onStartHere, startLabel, starting, sessionLabel, previous,
  onNewSubagent,
  onOpenRaceCompare,
  onToggleWatch,
  onOpenRenameModal,
  onStartInlineRename,
  onInlineRenameTextChange,
  onCommitInlineRename,
  onCancelInlineRename,
  onTogglePin,
  onToggleArchive,
  onStartResize,
  onResetWidth,
  onResizeWidth,
  doctorStatus = null,
  onOpenDoctor,
  onOpenProcesses,
  onOpenAnalytics,
  bulkMode = false,
  selectedSessionIds = [],
  bulkRunning = false,
  onToggleBulkMode,
  onToggleSelectSession,
  onBulkArchiveSelected,
  projects = [],
  selectedProjectId = 'all',
  onSelectProject,
  onAddProject,
  draftSessionIds,
}: SessionTreeSidebarProps<T>) {
  const [actionsId, setActionsId] = useState<number>();
  if (mode === 'hidden') return null;

  const labelFor = (title: string) => mode === 'thin' ? sessionMonogram(title) : title;
  const counts = new Map<string, number>();
  for (const session of allNonArchivedSessions) {
    const key = labelFor(sessionLabel(session));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ambiguous = (title: string) => (counts.get(labelFor(title)) ?? 0) > 1;
  if (mode === 'thin') {
    return (
      <aside
        className="tk-chrome-rail"
        style={{
          width: 48,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          padding: '8px 0',
          borderRight: '1px solid var(--line)',
          overflowY: 'auto',
        }}
      >
        <button
          type="button"
          className="tk-rail-btn"
          onClick={() => onStartHere()}
          disabled={starting}
          title={startLabel ? `New session in ${startLabel}` : 'Choose a workspace'}
          aria-label="New coding session"
        >
          <UiIcon name="plus" size={14} />
        </button>
        <button type="button" className="tk-rail-btn" aria-label="Session options" onClick={onNewSession} title="Choose workspace and session options">
          <UiIcon name="settings" size={14}/>
        </button>
        {onAddProject && <button type="button" className="tk-rail-btn" aria-label="Open folder" onClick={onAddProject} title="Open folder">
          <FolderIcon/>
        </button>}
        <div style={{ width: 22, height: 1, background: 'var(--line)' }} />
        {allNonArchivedSessions.map((s) => {
          const selected = activeSessionId === s.id;
          const att = attachedBySession.get(s.id) ?? [];
          const directPending = pendingCountBySession.get(s.id) ?? 0;
          const childPending = (sidebarTree.childrenByParent.get(s.id) ?? []).reduce(
            (acc, c) => acc + (pendingCountBySession.get(c.id) ?? 0),
            0,
          );
          const totalPending = directPending + childPending;
          const needsHelp = totalPending > 0 || s.status === 'awaiting_approval';
          const isFailed = s.status === 'failed';
          return (
            <button
              key={s.id}
              type="button"
              className="tk-rail-btn"
              aria-label={`${sessionLabel(s)} · ${s.agent_role} · ${att[0]?.branch ?? 'workspace'} · #${s.id}`}
              aria-current={selected || undefined}
              data-selected={selected ? 'true' : undefined}
              style={
                needsHelp
                  ? { borderColor: 'color-mix(in srgb, var(--status-warning) 60%, var(--line))' }
                  : isFailed
                    ? { borderColor: 'color-mix(in srgb, var(--status-critical) 60%, var(--line))' }
                    : undefined
              }
              onClick={() => onSelectSession(s.id)}
              title={`${sessionLabel(s)}${needsHelp ? ` · Needs you (${totalPending || 1})` : isFailed ? ' · FAILED' : ''} (${s.agent_role} · ${att.map((a) => a.shortLabel).join(' + ') || 'workspace'})`}
            >
              {ambiguous(sessionLabel(s)) ? `#${s.id}` : sessionMonogram(sessionLabel(s))}
              {(needsHelp || isFailed) && (
                <span
                  className="tk-num"
                  style={{
                    position: 'absolute',
                    top: -3,
                    right: -3,
                    minWidth: 14,
                    height: 14,
                    padding: '0 3px',
                    borderRadius: 'var(--radius)',
                    background: isFailed ? 'var(--status-critical)' : 'var(--status-warning)',
                    color: 'var(--surface)',
                    fontSize: 9.5,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1,
                  }}
                >
                  {totalPending > 0 ? totalPending : '!'}
                </span>
              )}
              <span
                style={{
                  position: 'absolute',
                  bottom: 3,
                  right: 3,
                  width: 6,
                  height: 6,
                  borderRadius: 'var(--radius)',
                  background: statusDotColor(s.status),
                }}
              />
            </button>
          );
        })}
        {onOpenDoctor && (
          <div
            style={{
              marginTop: 'auto',
              paddingTop: 8,
              borderTop: '1px solid var(--line)',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <button
              type="button"
              className="tk-rail-btn"
              onClick={onOpenDoctor}
              title={
                doctorStatus
                  ? `Environment & Provider Doctor (${doctorStatus.ready}/${doctorStatus.total} ready · ${doctorStatus.liveAi ? 'Live AI ready' : 'Offline fallback'})`
                  : 'Environment & Provider Doctor (API keys, ACP CLIs, toolchain)'
              }
              aria-label="Open Environment & Provider Doctor"
              style={{ fontSize: 10.5, fontFamily: 'var(--mono)' }}
            >
              ENV
              <span
                style={{
                  position: 'absolute',
                  bottom: 3,
                  right: 3,
                  width: 6,
                  height: 6,
                  borderRadius: '999px',
                  background: doctorStatus?.liveAi ? 'var(--status-good)' : 'var(--status-warning)',
                }}
              />
            </button>
          </div>
        )}
      </aside>
    );
  }

  // Keep separate checkouts of the same branch distinct. An unloaded primary
  // workspace must never pick up the ID of a secondary attachment.
  const groups = new Map<number, { workspace: AttachedWorkspaceItem; sessions: T[] }>();
  const ungrouped: T[] = [];
  for (const session of sidebarTree.regularRoots) {
    const primary = attachedBySession.get(session.id)?.find(item => item.role === 'primary');
    if (!primary) {
      ungrouped.push(session);
      continue;
    }
    const group = groups.get(primary.workspaceId);
    if (group) group.sessions.push(session);
    else groups.set(primary.workspaceId, { workspace: primary, sessions: [session] });
  }

  const renderNode = (s: T, isChild = false, grouped = false): ReactNode => {
    const selected = activeSessionId === s.id;
    const watched = watchedSessionIds.includes(s.id);
    const attached = attachedBySession.get(s.id) ?? [];
    const pendingCount = pendingCountBySession.get(s.id) ?? 0;
    const children = sidebarTree.childrenByParent.get(s.id) ?? [];
    const hasChildren = children.length > 0;
    const childPendingCount = children.reduce(
      (acc, c) => acc + (pendingCountBySession.get(c.id) ?? 0),
      0,
    );
    const nodeKey = `session:${s.id}`;
    const isCollapsed = Boolean(collapsedTreeNodes[nodeKey]);
    const isRenaming = inlineRenameId === s.id;
    const effectivePending = isCollapsed ? pendingCount + childPendingCount : pendingCount;
    const needsHelp = effectivePending > 0 || s.status === 'awaiting_approval';
    const isFailed = s.status === 'failed';

    const compact = grouped && !bulkMode && !isRenaming && !needsHelp && !isFailed && s.agent_role === 'lead' && attached.length === 1 && s.status !== 'running';
    const repoSummary =
      attached.length > 1
        ? attached.map((a) => a.shortLabel).join(' + ')
        : attached[0]?.shortLabel ?? '';

    return (
      <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <div
          className="tk-session-row"
          data-compact={compact || undefined}
          onBlur={e => {
            if (actionsId === s.id && !e.currentTarget.contains(e.relatedTarget)) setActionsId(undefined);
          }}
          data-selected={selected ? 'true' : undefined}
          data-attention={needsHelp ? 'warning' : isFailed ? 'critical' : undefined}
          style={{
            padding: '6px 8px',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 }}>
              {!isChild && (
                hasChildren ? (
                  <button
                    type="button"
                    className="tk-tree-caret"
                    onClick={() => onToggleTreeNode(nodeKey)}
                    title={isCollapsed ? `Expand ${children.length} sub-agent(s)` : 'Collapse sub-agents'}
                    aria-label={isCollapsed ? 'Expand sub-agents' : 'Collapse sub-agents'}
                  >
                    <UiIcon name="chevron" size={11} open={!isCollapsed} />
                  </button>
                ) : (
                  <span style={{ width: 16, flexShrink: 0 }} />
                )
              )}
              {isRenaming ? (
                <form
                  style={{ flex: 1, minWidth: 0 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    onCommitInlineRename(s);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      onCancelInlineRename();
                    }
                  }}
                >
                  <TextField
                    label={`Rename ${s.title}`}
                    labelHidden
                    value={inlineRenameText}
                    onValueChange={onInlineRenameTextChange}
                    onBlur={() => onCommitInlineRename(s)}
                    ref={(el) => {
                      if (el && document.activeElement !== el) {
                        el.focus();
                        el.select();
                      }
                    }}
                  />
                </form>
              ) : (
                <button
                  type="button"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink)',
                    textAlign: 'left',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                  aria-current={selected || undefined}
                  aria-pressed={bulkMode ? selectedSessionIds.includes(s.id) : undefined}
                  onClick={() => (bulkMode && onToggleSelectSession ? onToggleSelectSession(s.id) : onSelectSession(s.id))}
                  onDoubleClick={() => {
                    if (!bulkMode) onStartInlineRename(s);
                  }}
                  title={[sessionLabel(s), repoSummary, attached[0]?.branch, bulkMode ? 'Toggle selection' : 'Double-click to rename'].filter(Boolean).join(' · ')}
                >
                  {bulkMode ? (
                    <span
                      aria-hidden="true"
                      style={{
                        width: 13,
                        height: 13,
                        borderRadius: 'var(--radius)',
                        border: `1px solid ${selectedSessionIds.includes(s.id) ? 'var(--accent)' : 'var(--line)'}`,
                        background: selectedSessionIds.includes(s.id) ? 'var(--accent)' : 'transparent',
                        color: 'var(--accent-ink, var(--surface))',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {selectedSessionIds.includes(s.id) && <UiIcon name="check" size={9} />}
                    </span>
                  ) : (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: needsHelp ? 'var(--status-warning)' : statusDotColor(s.status),
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <span
                    style={{
                      fontSize: isChild ? 12 : 12.5,
                      fontWeight: selected ? 600 : isChild ? 450 : 500,
                      letterSpacing: '-0.012em',
                      color: selected ? 'var(--ink)' : 'color-mix(in srgb, var(--ink) 88%, var(--ink-muted))',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {ambiguous(sessionLabel(s)) && <span className="tk-num">#{s.id} · </span>}{sessionLabel(s)}
                  </span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              {compact && draftSessionIds?.has(s.id) && <span className="tk-draft-tag">Draft</span>}
              {compact && <button className="tk-ghost tk-session-more" type="button" aria-expanded={actionsId === s.id}
                aria-label={`Actions for ${sessionLabel(s)}`} onClick={() => setActionsId(actionsId === s.id ? undefined : s.id)}>
                <UiIcon name="more" size={14}/>
              </button>}
              {hasChildren && isCollapsed && (
                <span className="tk-num" style={{ fontSize: 10, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                  {children.length}
                </span>
              )}
              {needsHelp ? (
                <span
                  className="tk-needs-help-pill tk-num"
                  style={{ padding: '1px 5px', gap: 3, fontSize: 10 }}
                  title={
                    effectivePending > 0
                      ? `${effectivePending} pending approval request(s) waiting on you`
                      : 'Session is paused waiting for your help'
                  }
                  aria-label={effectivePending > 0 ? `Needs you: ${effectivePending} pending` : 'Needs you'}
                >
                  <UiIcon name="alert" size={10} />
                  <span>{effectivePending > 0 ? effectivePending : '!'}</span>
                </span>
              ) : isFailed ? (
                <span
                  className="tk-needs-help-pill"
                  data-tone="critical"
                  title="Session encountered an error"
                >
                  <UiIcon name="alert" size={10} />
                  <span>Failed</span>
                </span>
              ) : null}
            </div>
          </div>

          {/* Quiet metadata + hover-revealed authored SVG inline actions */}
          {(!compact || actionsId === s.id) && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingLeft: isChild ? 12 : 24 }}>
            {!compact && <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, overflow: 'hidden' }}>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', flexShrink: 0 }}>
                {s.agent_role}
              </span>
              {repoSummary && (
                <span
                  style={{
                    fontSize: 10.5,
                    color: 'var(--ink-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={repoSummary}
                >
                  · {repoSummary}
                </span>
              )}
              {(() => {
                const isRunning = s.status === 'running' || s.status === 'busy';
                const totalChanged = attached.reduce((acc, a) => acc + (a.filesChanged ?? 0), 0);
                if (!isRunning && !draftSessionIds?.has(s.id)) return null;
                return (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    {isRunning && totalChanged > 0 && (
                      <span
                        className="tk-num"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          fontSize: 10,
                          color: 'var(--status-good)',
                          fontFamily: 'var(--mono)',
                        }}
                        title={`Agent actively touching ${totalChanged} file(s)`}
                      >
                        <span className="tk-touch-pulse" aria-hidden="true" />
                        <span>{totalChanged}f</span>
                      </span>
                    )}
                    {draftSessionIds?.has(s.id) && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 600,
                          padding: '0 4px',
                          borderRadius: 4,
                          background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                          color: 'var(--accent)',
                          lineHeight: 1.4,
                        }}
                        title="Unsent composer draft saved locally"
                      >
                        Draft
                      </span>
                    )}
                  </span>
                );
              })()}
            </div>}

            <div className={compact ? 'tk-folder-actions' : 'tk-row-actions'} onClick={() => setActionsId(undefined)} style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{
                  padding: '2px 3px',
                  color: watched ? 'var(--accent)' : 'var(--ink-muted)',
                }}
                title={watched ? 'Watching live (click to unwatch)' : 'Watch session live'}
                aria-label={watched ? 'Unwatch session' : 'Watch session live'}
                onClick={() => onToggleWatch(s.id)}
              >
                <UiIcon name={watched ? 'eye-active' : 'eye'} size={11.5} />
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ padding: '2px 3px' }}
                title="Rename session or sub-agent"
                aria-label="Rename session"
                onClick={() => onOpenRenameModal(s)}
              >
                <UiIcon name="pencil" size={11} />
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{
                  padding: '2px 3px',
                  color: s.pinned ? 'var(--ink)' : 'var(--ink-muted)',
                }}
                title={s.pinned ? 'Unpin' : 'Pin to top'}
                aria-label={s.pinned ? 'Unpin session' : 'Pin session'}
                onClick={() => onTogglePin(s.id)}
              >
                <UiIcon name={s.pinned ? 'star-filled' : 'star'} size={11} />
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ padding: '2px 3px' }}
                title={s.archived ? 'Restore session' : 'Archive session'}
                aria-label={s.archived ? 'Restore session' : 'Archive session'}
                onClick={() => onToggleArchive(s.id)}
              >
                <UiIcon name={s.archived ? 'restore' : 'archive'} size={11} />
              </button>
            </div>
          </div>}
        </div>

        {/* Collapsible subagent branch with crisp 1px hairline tree guide */}
        {hasChildren && !isCollapsed && (
          <div className="tk-tree-branch">
            {children.map((sub) => renderNode(sub, true))}
          </div>
        )}
      </div>
    );
  };

  const renderGroup = (
    key: string,
    label: string,
    count: number,
    content: ReactNode,
    guideBranch = false,
    action?: ReactNode,
  ) => {
    const collapsed = Boolean(collapsedTreeNodes[key]);
    return (
      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="tk-tree-group-btn"
            aria-expanded={!collapsed}
            style={{ flex: 1, minWidth: 0 }}
            onClick={() => onToggleTreeNode(key)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden' }}>
              <UiIcon name="chevron" size={10} open={!collapsed} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            </span>
            <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10, fontWeight: 500 }}>
              {count}
            </span>
          </button>
          {action}
        </div>
        {!collapsed && (
          guideBranch ? (
            <div className="tk-tree-branch">{content}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{content}</div>
          )
        )}
      </div>
    );
  };

  return (
    <>
      <aside
        className="tk-chrome-rail"
        style={{
          width,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          overflow: 'hidden',
        }}
      >
        <div className="tk-session-actions" style={{ padding: '10px 10px 4px', gap: 6 }}>
          <div className="tk-new-session" style={{ flex: '1 1 100%' }}>
            <button type="button" className="tk-primary-cta" style={{ height: 34, fontSize: 12.5, borderRadius: '10px 0 0 10px' }} aria-label="New coding session" onClick={() => onStartHere()}
              disabled={starting} title={startLabel ? `Start a new session in ${startLabel}` : 'Choose a workspace'}>
              <UiIcon name="plus" size={13}/> New session
            </button>
            <button type="button" className="tk-primary-cta" style={{ height: 34, borderRadius: '0 10px 10px 0' }} onClick={onNewSession} aria-label="Session options"
              title="Choose workspace, model and permissions"><UiIcon name="chevron" open size={12}/></button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, width: '100%', paddingTop: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 }}>
              {onAddProject && (
                <button type="button" className="tk-ghost tk-ghost-sm" style={{ padding: '0 6px', height: 24, fontSize: 11.5 }} onClick={onAddProject}
                  title="Start a new session in another repository or folder">
                  <FolderIcon/> Open folder
                </button>
              )}
              {hasActiveSession && (
                <button type="button" className="tk-ghost tk-ghost-sm" style={{ padding: '0 6px', height: 24, fontSize: 11.5 }} onClick={onNewSubagent}>
                  <UiIcon name="plus" size={11} />
                  <span>Subagent</span>
                </button>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
              {previous && <button type="button" className="tk-ghost tk-ghost-sm" style={{ height: 24, padding: '0 4px' }} onClick={previous.onClick}
                aria-label="Previous session" title={`Back to ${previous.title} (${shortcut('⌘;')})`}>
                <UiIcon name="arrow-left" size={13}/>
              </button>}
              {onToggleBulkMode && sidebarTree.totalCount > 1 && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ height: 24, padding: bulkMode ? '0 6px' : '0 5px' }}
                  data-active={bulkMode ? 'true' : undefined}
                  onClick={onToggleBulkMode}
                  title={bulkMode ? 'Exit multi-select mode' : 'Multi-select sessions for bulk archive'}
                  aria-label={bulkMode ? 'Done selecting sessions' : 'Select sessions'}
                >
                  {bulkMode ? 'Done' : <UiIcon name="checklist" size={12} />}
                </button>
              )}
            </div>
          </div>
        </div>

        <SessionActivity items={activity} onOpen={onOpenActivity}/>

        {/* Multi-Project Switcher */}
        {projects.length > 1 && onSelectProject && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 8px 2px',
              flexShrink: 0,
            }}
          >
            <div className="tk-toolbar-select tk-sidebar-project-select" style={{ flex: 1, minWidth: 0 }}>
              <Select
                label="Filter sessions by project repository"
                labelHidden
                value={selectedProjectId === 'all' ? 'all' : String(selectedProjectId)}
                onValueChange={(v) => onSelectProject(v === 'all' ? 'all' : Number(v))}
                options={[
                  { value: 'all', label: `All projects (${projects.length})` },
                  ...projects.map((p) => ({ value: String(p.id), label: p.label })),
                ]}
              />
            </div>
          </div>
        )}

        {bulkMode && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '5px 8px',
              borderBottom: '1px solid var(--line)',
              background: 'var(--raised)',
              fontSize: 11,
              flexShrink: 0,
            }}
          >
            <span className="tk-num" style={{ color: 'var(--ink-muted)' }}>
              {selectedSessionIds.length} selected
            </span>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={bulkRunning || selectedSessionIds.length === 0 || !onBulkArchiveSelected}
              onClick={onBulkArchiveSelected}
            >
              {bulkRunning ? 'Archiving…' : 'Archive selected'}
            </button>
          </div>
        )}

        {/* Live Filter Input (Enter runs deep transcript search across entire tree) */}
        <div className="tk-sidebar-search" style={{ padding: '4px 10px 4px', flexShrink: 0 }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const inputEl = e.currentTarget.querySelector('input');
              const liveValue = typeof inputEl?.value === 'string' ? inputEl.value : '';
              onDeepSearchSubmit(liveValue || sidebarQuery);
            }}
          >
            <TextField
              label="Filter sessions, subagents, repos, messages"
              labelHidden
              value={sidebarQuery}
              onValueChange={onSidebarQueryChange}
              placeholder="Find a task or folder…"
            />
            <button type="submit" className="tk-all-tasks" title="Search every task and transcript">
              Search all tasks <span>↵</span>
            </button>
          </form>
        </div>

        {/* Single Unified Collapsible Session Tree */}
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '6px 6px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {sidebarTree.totalCount === 0 ? (
            <div style={{ padding: 18, fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center' }}>
              No matching sessions.
            </div>
          ) : (
            <>
              {sidebarTree.pinnedRoots.length > 0 &&
                renderGroup(
                  'section:pinned',
                  'Pinned',
                  sidebarTree.pinnedRoots.length,
                  sidebarTree.pinnedRoots.map((root) => renderNode(root, false)),
                )}

              {Array.from(groups.values()).map(({ workspace, sessions }) => {
                const key = `folder:${workspace.workspaceId}`;
                const collapsed = Boolean(collapsedTreeNodes[key]) && !sidebarQuery.trim();
                const label = workspace.folderName || workspace.shortLabel;
                const path = workspace.path || workspace.name;
                const active = sessions.some(s => s.id === activeSessionId);
                return (
                  <section key={key} className="tk-folder-group" data-active={active} aria-label={path}>
                    <div className="tk-folder-heading">
                      <button type="button" title={path} aria-expanded={!collapsed} disabled={Boolean(sidebarQuery.trim())}
                        onClick={() => onToggleTreeNode(key)}>
                        <UiIcon name="chevron" size={11} open={!collapsed}/>
                        <FolderIcon/>
                        <span><strong>{label}</strong><small><bdi dir="ltr">{path}</bdi></small></span>
                      </button>
                      {workspace.status !== 'archived' &&
                        <button type="button" className="tk-ghost" disabled={starting}
                          title={`New session in ${path}`} aria-label={`New session in ${path}`}
                          onClick={() => onStartHere(workspace.workspaceId)}>
                          <UiIcon name="plus" size={15}/>
                        </button>}
                    </div>
                    {!collapsed && sessions.map(s => renderNode(s, false, true))}
                  </section>
                );
              })}
              {ungrouped.map(s => renderNode(s))}
              {sidebarTree.raceGroups.map((group) =>
                renderGroup(
                  `race:${group.name}`,
                  `Race · ${group.name}`,
                  group.sessions.length,
                  group.sessions.map((racer) => renderNode(racer, true)),
                  false,
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ padding: '2px 5px', fontSize: 10.5 }}
                    onClick={onOpenRaceCompare}
                    title="Compare race candidates side-by-side"
                  >
                    Compare
                  </button>,
                ),
              )}

              {sidebarTree.archivedRoots.length > 0 &&
                renderGroup(
                  'section:archived',
                  'Archived',
                  sidebarTree.archivedRoots.length,
                  sidebarTree.archivedRoots.map((root) => renderNode(root, false)),
                )}
            </>
          )}
        </div>

        {/* Calm IDE Bottom Utility Strip (Env Doctor + Processes shortcut) */}
        {(onOpenDoctor || onOpenProcesses) && (
          <div
            style={{
              borderTop: '1px solid var(--line)',
              padding: '7px 8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
              flexShrink: 0,
            }}
          >
            {onOpenDoctor && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 11, gap: 6, flex: 1, justifyContent: 'flex-start' }}
                onClick={onOpenDoctor}
                title="Check API keys, ACP CLIs (Claude/Codex/Gemini), GitHub CLI, Docker & Playwright"
              >
                <span
                  className="tk-dot"
                  style={{
                    background: doctorStatus
                      ? doctorStatus.liveAi
                        ? 'var(--status-good)'
                        : 'var(--status-warning)'
                      : 'var(--ink-muted)',
                  }}
                />
                <span>
                  {doctorStatus
                    ? doctorStatus.liveAi
                      ? `Env ${doctorStatus.ready}/${doctorStatus.total}`
                      : 'Setup AI / CLI'
                    : 'Env & Keys'}
                </span>
              </button>
            )}
            {onOpenAnalytics && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 11 }}
                onClick={onOpenAnalytics}
                title="Cost, Efficiency & Smart Routing Dashboard"
              >
                Stats
              </button>
            )}
            {onOpenProcesses && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 11 }}
                onClick={onOpenProcesses}
                title={shortcut("Open Processes, Verify & Terminal drawer (⌘J)")}
              >
                Terminal
              </button>
            )}
          </div>
        )}
      </aside>

      {/* GPU-composited Drag Handle: Sidebar <-> Workspace */}
      <div
        className="tk-resizer-v"
        {...resizeKeys('Sessions width', width, 196, 400, onResizeWidth, onResetWidth)}
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={onStartResize}
        onDoubleClick={onResetWidth}
        title="Drag to resize sidebar · Double-click to reset"
      />
    </>
  );
}
