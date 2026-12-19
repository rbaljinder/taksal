/**
 * Wave 90: GitHub Notifications & Activity Tab (`pages/workbench/github/GithubNotificationsTab.tsx`).
 * Extracted cleanly from `GithubCockpitView.tsx`.
 */
import type { GithubExternalNotifRow } from '../GithubCockpitView.tsx';

export interface GithubNotificationsTabProps {
  readonly notifications: readonly GithubExternalNotifRow[];
  readonly busy: boolean;
  readonly defaultRepoId: number;
  readonly activeSessionId?: number | null;
  readonly onJumpToSession: (sessionId: number) => void;
  readonly onStartSessionFromNotif: (externalItemId: number, repoId: number) => void;
  readonly onPinNotifToSession: (externalItemId: number, sessionId: number) => void;
}

export function GithubNotificationsTab({
  notifications,
  busy,
  defaultRepoId,
  activeSessionId,
  onJumpToSession,
  onStartSessionFromNotif,
  onPinNotifToSession,
}: GithubNotificationsTabProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {notifications.length === 0 ? (
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '20px 16px',
            color: 'var(--ink-muted)',
            fontSize: 12.5,
          }}
        >
          Inbox zero for GitHub notifications. Click <strong>Sync GitHub</strong> to poll for new review requests, mentions, and CI activity.
        </div>
      ) : (
        notifications.map((n) => (
          <div
            key={n.id}
            style={{
              border: '1px solid var(--line)',
              borderLeft: `3px solid ${n.priority === 'urgent' ? 'var(--status-critical)' : n.priority === 'high' ? 'var(--status-warning)' : 'var(--accent)'}`,
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 320px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', padding: '1px 6px', borderRadius: 4, background: 'var(--raised)', color: 'var(--accent)' }}>
                  {n.external_key}
                </span>
                <strong style={{ fontSize: 12.5 }}>{n.title}</strong>
              </div>
              {n.subtitle && (
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3 }}>{n.subtitle}</div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {n.session_id ? (
                <button
                  type="button"
                  className="tk-btn-secondary"
                  onClick={() => onJumpToSession(n.session_id!)}
                >
                  Open Session
                </button>
              ) : (
                <button
                  type="button"
                  className="tk-primary-cta"
                  disabled={busy}
                  onClick={() => onStartSessionFromNotif(n.id, defaultRepoId)}
                >
                  Start Worktree Session
                </button>
              )}
              {activeSessionId && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() => onPinNotifToSession(n.id, activeSessionId)}
                >
                  Pin to Context
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
