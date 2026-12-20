import { SessionActivity, type TaskActivity } from './SessionActivity.tsx';
import { shortcut } from './desktopLayout.ts';
/**
 * Unified Notification Inbox (replaces noisy footer chips with a calm, Linear/GitHub-style
 * Top Bar inbox aggregating approvals, blocked/failed sessions, failed CI, open review
 * comments, and provider failovers — with inline one-click resolution).
 */
import { useEffect, useRef, useState } from 'react';
import { summarizeApprovalPreview } from '../workbenchHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export type InboxFilter = 'all' | 'approvals' | 'reviews';

export interface InboxApprovalEntry {
  readonly id: number;
  readonly sessionId: number;
  readonly sessionTitle: string;
  readonly toolName: string;
  readonly commandPreview: string;
  readonly riskLevel: string;
}

export interface InboxSessionAlert {
  readonly sessionId: number;
  readonly sessionTitle: string;
  readonly status: string;
  readonly role: string;
}

export interface InboxCiAlert {
  readonly workspaceId: number;
  readonly repoLabel: string;
  readonly prNumber?: number;
  readonly ciFailed: number;
  readonly ciPassed: number;
}

export interface InboxCommentAlert {
  readonly id: number;
  readonly workspaceId: number;
  readonly sessionId: number | null;
  readonly filePath: string;
  readonly lineNumber: number;
  readonly body: string;
}

export interface InboxProviderAlert {
  readonly id: number;
  readonly name: string;
  readonly modelId: string;
}

export interface InboxExternalAlert {
  readonly id: number;
  readonly provider: string;
  readonly externalKey: string;
  readonly title: string;
  readonly subtitle: string;
  readonly priority: string;
}

export interface NotificationInboxProps {
  readonly open: boolean;
  readonly onOpenChange: (next: boolean) => void;
  readonly approvalPage: { more: boolean; load: () => void; loading: boolean };
  readonly approvals: readonly InboxApprovalEntry[];
  readonly sessionAlerts: readonly InboxSessionAlert[];
  readonly ciAlerts: readonly InboxCiAlert[];
  readonly openComments: readonly InboxCommentAlert[];
  readonly coolingProviders: readonly InboxProviderAlert[];
  readonly externalAlerts?: readonly InboxExternalAlert[];
  readonly activity: readonly TaskActivity[];
  readonly runningCount: number;
  readonly busy: boolean;
  readonly onApprove: (id: number) => void;
  readonly onDeny: (id: number) => void;
  readonly onApproveAll: (ids: readonly number[]) => void;
  readonly onJumpToSession: (sessionId: number) => void;
  readonly onFixCi: () => void;
  readonly onSendComment: (commentId: number) => void;
  readonly onOpenCommentFile: (workspaceId: number, filePath: string) => void;
  readonly onOpenLiveObserver: () => void;
  readonly onOpenGithub?: () => void;
  readonly onOpenConnectors?: () => void;
}

export function NotificationInbox({
  open,
  onOpenChange,
  approvalPage,
  approvals,
  sessionAlerts,
  ciAlerts,
  openComments,
  coolingProviders,
  externalAlerts = [],
  activity,
  runningCount,
  busy,
  onApprove,
  onDeny,
  onApproveAll,
  onJumpToSession,
  onFixCi,
  onSendComment,
  onOpenCommentFile,
  onOpenLiveObserver,
  onOpenGithub,
  onOpenConnectors,
}: NotificationInboxProps) {
  const [filter, setFilter] = useState<InboxFilter>('all');
  const rootRef = useRef<HTMLDivElement | null>(null);

  const suffix = approvalPage.more ? '+' : '';
  const urgentCount = approvals.length + sessionAlerts.length + ciAlerts.length;
  const reviewCount = ciAlerts.length + openComments.length + coolingProviders.length + externalAlerts.length;
  const totalCount = activity.length +
    approvals.length +
    sessionAlerts.length +
    ciAlerts.length +
    openComments.length +
    coolingProviders.length +
    externalAlerts.length;

  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const trigger = root?.querySelector('button');
    const panel = root?.querySelector<HTMLElement>('.tk-inbox-popover');
    panel?.focus({ preventScroll: true });
    return () => {
      if (!document.activeElement || document.activeElement === document.body || panel?.contains(document.activeElement)) trigger?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  const showApprovals = filter === 'all' || filter === 'approvals';
  const showReviews = filter === 'all' || filter === 'reviews';
  const visibleCount = (filter === 'all' ? activity.length : 0) +
    (showApprovals ? approvals.length + sessionAlerts.length : 0) +
    (showReviews ? ciAlerts.length + openComments.length + coolingProviders.length + externalAlerts.length : 0);

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className="tk-pane-btn tk-num"
        data-active={open ? 'true' : undefined}
        onClick={() => onOpenChange(!open)}
        title={
          urgentCount > 0
            ? `Unified Inbox · ${urgentCount}${suffix} item(s) need attention (${shortcut('⌘I')})`
            : shortcut('Unified Notification Inbox (⌘I)')
        }
        aria-label={totalCount > 0 ? `Inbox (${totalCount}${suffix})` : 'Inbox'}
        aria-expanded={open}
        style={
          urgentCount > 0 && !open
            ? {
                color: 'var(--status-warning)',
                borderColor: 'transparent',
                borderRadius: 999,
                padding: '0 9px',
                background: 'color-mix(in srgb, var(--status-warning) 12%, transparent)',
              }
            : undefined
        }
      >
        <UiIcon name="bell" size={13} />
        {totalCount > 0 && (
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              fontFamily: 'var(--mono)',
              color: urgentCount > 0 ? 'var(--status-warning)' : 'var(--ink-muted)',
            }}
          >
            {totalCount}{suffix}
          </span>
        )}
      </button>

      {open && (
        <section
          className="tk-inbox-popover"
          aria-label="Unified Notification Inbox"
          tabIndex={-1}
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: 'min(420px, calc(100vw - 24px))',
            maxHeight: 'min(540px, calc(100vh - 76px))',
            zIndex: 'var(--z-popover, 70)',
            borderRadius: 12,
            border: '1px solid var(--line)',
            background: 'var(--surface)',
            color: 'var(--ink)',
            boxShadow: 'var(--tk-shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            outline: 'none',
          }}
        >
          {/* Inbox Header */}
          <div
            className="tk-chrome-rail"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '9px 12px',
              borderBottom: '1px solid var(--line)',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>Inbox</strong>
              <div className="tk-seg-track">
                {(
                  [
                    ['all', `All ${totalCount}${suffix}`],
                    ['approvals', `Needs You ${approvals.length + sessionAlerts.length}${suffix}`],
                    ['reviews', `Reviews & CI ${reviewCount}`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="tk-seg tk-num"
                    data-active={filter === id ? 'true' : undefined}
                    onClick={() => setFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              aria-label="Close inbox"
              onClick={() => onOpenChange(false)}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>

          {/* Batch Approve Strip */}
          {showApprovals && (approvals.length >= 2 || approvalPage.more) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 12px',
                borderBottom: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 11.5,
                flexShrink: 0,
              }}
            >
              <span className="tk-num" style={{ color: 'var(--ink-muted)' }}>
                {approvals.length}{suffix} pending requests
              </span>
              {approvalPage.more && <button type="button" disabled={approvalPage.loading}
                className="tk-ghost tk-ghost-sm" onClick={() => approvalPage.load()}>Load more requests</button>}
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '3px 9px', fontSize: 11 }}
                disabled={busy}
                onClick={() => onApproveAll(approvals.map((a) => a.id))}
              >
                Review requests
              </button>
            </div>
          )}

          {/* Unified Feed */}
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
            {visibleCount === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: 12 }}>
                All clear — no sessions waiting for help or approval.
              </div>
            ) : (
              <>
                {filter === 'all' && <SessionActivity items={activity} onOpen={id => {
                  onJumpToSession(id);
                  onOpenChange(false);
                }}/>}
                {showApprovals &&
                  approvals.map((ap) => {
                    const parsed = summarizeApprovalPreview(ap.toolName, ap.commandPreview);
                    return (
                      <div
                        key={`ap-${ap.id}`}
                        style={{
                          padding: '10px 12px',
                          borderBottom: '1px solid var(--line)',
                          borderLeft: '2px solid var(--status-warning)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 620, letterSpacing: '-0.01em', minWidth: 0 }}>
                            <span style={{ color: 'var(--status-warning)', display: 'inline-flex' }}>
                              <UiIcon name="alert" size={12} />
                            </span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {ap.sessionTitle}
                            </span>
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontFamily: 'var(--mono)',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              color: 'var(--status-warning)',
                              flexShrink: 0,
                            }}
                          >
                            {ap.riskLevel}
                          </span>
                        </div>
                        <div
                          className="tk-request-details"
                          style={{
                            fontSize: 11.5,
                            fontFamily: 'var(--mono)',
                            color: 'var(--ink)',
                            background: 'var(--raised)',
                            padding: '5px 8px',
                            borderRadius: 6,
                            border: '1px solid var(--line)',
                            overflowWrap: 'anywhere',
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {parsed.summary}
                          <details style={{ marginTop: 3 }}><summary>Full request</summary>{ap.commandPreview}</details>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            onClick={() => {
                              onJumpToSession(ap.sessionId);
                              onOpenChange(false);
                            }}
                          >
                            Open session
                          </button>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-sm"
                              disabled={busy}
                              onClick={() => onDeny(ap.id)}
                            >
                              Deny
                            </button>
                            <button
                              type="button"
                              className="tk-primary-cta"
                              style={{ padding: '3px 10px', fontSize: 11 }}
                              disabled={busy}
                              onClick={() => onApprove(ap.id)}
                            >
                              Approve once
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                {showApprovals &&
                  sessionAlerts.map((sa) => (
                    <div
                      key={`sess-${sa.sessionId}`}
                      style={{
                        padding: '10px 12px',
                        borderBottom: '1px solid var(--line)',
                        borderLeft: `2px solid ${sa.status === 'failed' ? 'var(--status-critical)' : 'var(--status-warning)'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {sa.sessionTitle}
                        </div>
                        <div style={{ fontSize: 11, color: sa.status === 'failed' ? 'var(--status-critical)' : 'var(--status-warning)' }}>
                          {sa.status === 'failed' ? 'Session failed — needs intervention' : 'Paused waiting for operator input'} · {sa.role}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ padding: '3px 9px', fontSize: 11 }}
                        onClick={() => {
                          onJumpToSession(sa.sessionId);
                          onOpenChange(false);
                        }}
                      >
                        Inspect
                      </button>
                    </div>
                  ))}

                {showReviews &&
                  ciAlerts.map((ci) => (
                    <div
                      key={`ci-${ci.workspaceId}`}
                      style={{
                        padding: '10px 12px',
                        borderBottom: '1px solid var(--line)',
                        borderLeft: '2px solid var(--status-critical)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>
                          CI failing on {ci.repoLabel} {ci.prNumber ? `PR #${ci.prNumber}` : ''}
                        </div>
                        <div className="tk-num" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {ci.ciFailed} failed · {ci.ciPassed} passed
                        </div>
                      </div>
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ padding: '3px 9px', fontSize: 11, color: 'var(--status-critical)' }}
                        disabled={busy}
                        onClick={() => {
                          onFixCi();
                          onOpenChange(false);
                        }}
                      >
                        Fix CI
                      </button>
                    </div>
                  ))}

                {showReviews &&
                  openComments.slice(0, 6).map((c) => (
                    <div
                      key={`cmt-${c.id}`}
                      style={{
                        padding: '9px 12px',
                        borderBottom: '1px solid var(--line)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm tk-num"
                          style={{ padding: 0, fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)' }}
                          onClick={() => {
                            onOpenCommentFile(c.workspaceId, c.filePath);
                            onOpenChange(false);
                          }}
                        >
                          {c.filePath}:{c.lineNumber}
                        </button>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          disabled={busy}
                          onClick={() => onSendComment(c.id)}
                        >
                          Send to agent
                        </button>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.body}
                      </div>
                    </div>
                  ))}

                {showReviews &&
                  externalAlerts.slice(0, 6).map((ext) => (
                    <div
                      key={`ext-${ext.id}`}
                      style={{
                        padding: '9px 12px',
                        borderBottom: '1px solid var(--line)',
                        borderLeft: `2px solid ${ext.priority === 'urgent' ? 'var(--status-critical)' : 'var(--accent)'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--accent)', textTransform: 'uppercase' }}>
                            {ext.provider} · {ext.externalKey}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ext.title}
                        </div>
                        {ext.subtitle && (
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ext.subtitle}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        style={{ flexShrink: 0 }}
                        onClick={() => {
                          if (ext.provider === 'github' && onOpenGithub) {
                            onOpenGithub();
                          } else if (onOpenConnectors) {
                            onOpenConnectors();
                          }
                          onOpenChange(false);
                        }}
                      >
                        Open
                      </button>
                    </div>
                  ))}

                {showReviews &&
                  coolingProviders.map((p) => (
                    <div
                      key={`prov-${p.id}`}
                      style={{
                        padding: '9px 12px',
                        borderBottom: '1px solid var(--line)',
                        borderLeft: '2px solid var(--status-info)',
                        fontSize: 11.5,
                      }}
                    >
                      <strong>{p.name}</strong> ({p.modelId}) is cooling down — failover chain active.
                    </div>
                  ))}
              </>
            )}
          </div>

          {/* Quiet Footer Link to Live Observer Fleet */}
          <div
            className="tk-chrome-rail"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '7px 12px',
              borderTop: '1px solid var(--line)',
              fontSize: 11.5,
              flexShrink: 0,
            }}
          >
            <span className="tk-num" style={{ color: 'var(--ink-muted)' }}>
              {runningCount} active session{runningCount === 1 ? '' : 's'} running
            </span>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ color: 'var(--ink)', fontWeight: 500 }}
              onClick={() => {
                onOpenLiveObserver();
                onOpenChange(false);
              }}
            >
              Open Live Observer
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
