/**
 * Per-Turn Worktree Checkpoints & 1-Click Rewind Modal (`pages/workbench/CheckpointsModal.tsx`).
 *
 * Displays lightweight Git tree snapshots captured automatically before every agent turn
 * (plus pre-rewind safety backups) and lets operators restore any checkpoint in 1 click.
 */
import { useEffect } from 'react';
import { UiIcon } from './uiPrimitives.tsx';

export interface WorktreeCheckpointView {
  readonly id: string;
  readonly sessionId: number;
  readonly turnNumber: number;
  readonly label: string;
  readonly kind: 'turn' | 'pre_rewind' | 'manual';
  readonly treeOid: string;
  readonly headSha: string;
  readonly filesChanged: number;
  readonly createdAt: string;
}

export interface CheckpointsModalProps {
  readonly sessionTitle: string;
  readonly branchName: string;
  readonly checkpoints: readonly WorktreeCheckpointView[];
  readonly loading: boolean;
  readonly rewindingId: string | null;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
  readonly onRewind: (checkpointId: string) => void;
}

export function CheckpointsModal({
  sessionTitle,
  branchName,
  checkpoints,
  loading,
  rewindingId,
  onClose,
  onRefresh,
  onRewind,
}: CheckpointsModalProps) {
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="tk-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 75,
        background: 'color-mix(in srgb, var(--ink) 45%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        aria-label="Worktree Turn Checkpoints and Rewind"
        className="tk-modal-card"
        style={{
          width: 'min(620px, 94vw)',
          maxHeight: '82vh',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>
              Worktree Checkpoints &amp; Rewind
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sessionTitle} · <code>{branchName}</code> · Every rewind saves an undo backup automatically.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="tk-ghost tk-ghost-sm" disabled={loading} onClick={onRefresh}>
              <UiIcon name="refresh" size={12} />
              <span>Refresh</span>
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close checkpoints modal">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && checkpoints.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '16px 4px' }}>
              Loading worktree snapshots…
            </div>
          ) : checkpoints.length === 0 ? (
            <div
              style={{
                border: '1px dashed var(--line)',
                borderRadius: 'var(--radius)',
                padding: '18px 14px',
                fontSize: 12,
                color: 'var(--ink-muted)',
                textAlign: 'center',
              }}
            >
              No turn checkpoints yet. Send a prompt in this session and Taksal will automatically snapshot your tracked + untracked worktree files before each turn.
            </div>
          ) : (
            checkpoints.map((cp) => {
              const isBackup = cp.kind === 'pre_rewind';
              const isBusy = rewindingId === cp.id;
              return (
                <div
                  key={cp.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '9px 11px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--line)',
                    borderLeft: `3px solid ${isBackup ? 'var(--status-warning)' : 'var(--accent)'}`,
                    background: 'var(--raised)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                        {isBackup ? 'undo backup' : `turn #${cp.turnNumber}`}
                      </span>
                      <strong
                        style={{
                          fontSize: 12.5,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {cp.label}
                      </strong>
                    </div>
                    <div className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <span>tree {cp.treeOid.slice(0, 7)}</span>
                      <span>HEAD {cp.headSha}</span>
                      <span>{cp.filesChanged} dirty file{cp.filesChanged === 1 ? '' : 's'}</span>
                      <span>{cp.createdAt.slice(11, 19)} UTC</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ fontSize: 11.5, flexShrink: 0 }}
                    disabled={Boolean(rewindingId)}
                    onClick={() => onRewind(cp.id)}
                  >
                    {isBusy ? 'Rewinding…' : 'Rewind Here'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
