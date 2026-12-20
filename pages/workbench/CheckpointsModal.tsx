import { DialogLayer } from './DialogLayer.tsx';
/**
 * Per-Turn Worktree Checkpoints, Turn Diff Inspector & 1-Click Undo Modal (`pages/workbench/CheckpointsModal.tsx`).
 *
 * Displays lightweight Git tree snapshots captured automatically before every agent turn,
 * lets operators inspect the exact patch delta of any single turn, and undo/rewind in 1 click.
 */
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

export interface TurnCheckpointDiffView {
  readonly ok: boolean;
  readonly checkpointId: string;
  readonly undoCheckpointId: string;
  readonly label: string;
  readonly files: readonly string[];
  readonly insertions: number;
  readonly deletions: number;
  readonly patch: string;
  readonly summary: string;
}

export interface AcpTurnSummaryView {
  readonly turnIndex: number;
  readonly prompt: string;
  readonly assistantPreview: string;
  readonly stopReason: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number;
  readonly completedAt: string;
  readonly toolCount: number;
}

export interface CheckpointsModalProps {
  readonly sessionTitle: string;
  readonly branchName: string;
  readonly checkpoints: readonly WorktreeCheckpointView[];
  readonly acpTurns?: readonly AcpTurnSummaryView[];
  readonly loading: boolean;
  readonly rewindingId: string | null;
  readonly selectedCheckpointId?: string | null;
  readonly checkpointDiff?: TurnCheckpointDiffView | null;
  readonly loadingDiff?: boolean;
  readonly onInspectDiff?: (checkpointId: string) => void;
  readonly onForkFromCheckpoint?: (checkpoint: WorktreeCheckpointView) => void;
  readonly onForkAtAcpTurn?: (turn: AcpTurnSummaryView) => void;
  readonly forkingId?: string | null;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
  readonly onRewind: (checkpointId: string) => void;
}

export function CheckpointsModal({
  sessionTitle,
  branchName,
  checkpoints,
  acpTurns = [],
  loading,
  rewindingId,
  selectedCheckpointId,
  checkpointDiff,
  loadingDiff,
  onInspectDiff,
  onForkFromCheckpoint,
  onForkAtAcpTurn,
  forkingId,
  onClose,
  onRefresh,
  onRewind,
}: CheckpointsModalProps) {
  const showDiffPane = Boolean(selectedCheckpointId || checkpointDiff || loadingDiff);

  return (
    <DialogLayer title="Checkpoints" onDismiss={onClose}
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
    >
      <section
        aria-label={`Worktree Turn Checkpoints and Rewind — ${sessionTitle}`}
        className="tk-modal-card"
        style={{
          width: showDiffPane ? 'min(980px, 95vw)' : 'min(660px, 94vw)',
          maxHeight: '85vh',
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
              Turn Diff Inspector &amp; Checkpoints
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <code>{branchName}</code> · Click any turn to inspect its exact diff, fork at any durable ACP turn, or undo in 1 click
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

        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: showDiffPane ? 'minmax(260px, 320px) minmax(0, 1fr)' : '1fr',
            gap: 12,
          }}
        >
          {/* Left: Checkpoints & Durable ACP Turn Timeline */}
          <div style={{ minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 7, paddingRight: 2 }}>
            {loading && checkpoints.length === 0 && acpTurns.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '16px 4px' }}>
                Loading worktree snapshots…
              </div>
            ) : checkpoints.length === 0 && acpTurns.length === 0 ? (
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
              <>
                {checkpoints.map((cp) => {
                  const isBackup = cp.kind === 'pre_rewind';
                  const isBusy = rewindingId === cp.id;
                  const isSelected = selectedCheckpointId === cp.id;
                  return (
                    <div
                      key={cp.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        padding: '9px 11px',
                        borderRadius: 'var(--radius)',
                        border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'}`,
                        borderLeft: `3px solid ${isBackup ? 'var(--status-warning)' : isSelected ? 'var(--accent)' : 'var(--line-strong)'}`,
                        background: isSelected
                          ? 'color-mix(in srgb, var(--accent) 6%, var(--raised))'
                          : 'var(--raised)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                          {isBackup ? 'undo backup' : `turn #${cp.turnNumber}`}
                        </span>
                        <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                          {cp.createdAt.slice(11, 19)} UTC
                        </span>
                      </div>
                      <strong
                        style={{
                          fontSize: 12,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: 'var(--ink)',
                        }}
                        title={cp.label}
                      >
                        {cp.label}
                      </strong>
                      <div className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span>{cp.treeOid.slice(0, 7)}</span>
                        <span>{cp.filesChanged} dirty</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, flexWrap: 'wrap' }}>
                        {onInspectDiff && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            data-active={isSelected ? 'true' : undefined}
                            onClick={() => onInspectDiff(cp.id)}
                          >
                            Inspect Diff
                          </button>
                        )}
                        {onForkFromCheckpoint && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={Boolean(forkingId || rewindingId)}
                            onClick={() => onForkFromCheckpoint(cp)}
                            title="Branch a parallel session in a new isolated worktree from this checkpoint"
                          >
                            {forkingId === cp.id ? 'Forking…' : 'Fork Here'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="tk-btn-secondary"
                          style={{ fontSize: 11, height: 22, padding: '0 8px', marginLeft: 'auto' }}
                          disabled={Boolean(rewindingId)}
                          onClick={() => onRewind(cp.id)}
                        >
                          {isBusy ? 'Undoing…' : isBackup ? 'Restore Backup' : 'Undo Turn'}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {acpTurns.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: checkpoints.length > 0 ? 8 : 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: 10.5,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        color: 'var(--ink-muted)',
                        padding: '2px 2px 0',
                      }}
                    >
                      <span>Durable ACP Turn Timeline</span>
                      <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 9.5 }}>
                        {acpTurns.length} turn{acpTurns.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {acpTurns.map((turn) => {
                      const turnKey = `acp-turn-${turn.turnIndex}`;
                      return (
                        <div
                          key={turnKey}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 5,
                            padding: '8px 11px',
                            borderRadius: 'var(--radius)',
                            border: '1px solid var(--line)',
                            borderLeft: '3px solid var(--accent)',
                            background: 'var(--raised)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                              ACP turn #{turn.turnIndex}
                            </span>
                            <span className="tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                              {turn.tokensIn + turn.tokensOut} tok{turn.toolCount > 0 ? ` · ${turn.toolCount} tools` : ''}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: 'var(--ink)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={turn.prompt}
                          >
                            {turn.prompt || '(empty prompt)'}
                          </div>
                          {turn.assistantPreview && (
                            <div
                              style={{
                                fontSize: 11,
                                color: 'var(--ink-muted)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={turn.assistantPreview}
                            >
                              {turn.assistantPreview}
                            </div>
                          )}
                          {onForkAtAcpTurn && (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginTop: 1 }}>
                              <button
                                type="button"
                                className="tk-btn-secondary"
                                style={{ fontSize: 10.5, height: 22, padding: '0 8px' }}
                                disabled={Boolean(forkingId || rewindingId)}
                                onClick={() => onForkAtAcpTurn(turn)}
                                title={`Atomically fork this session and its durable ACP SQLite history up to turn #${turn.turnIndex}`}
                              >
                                {forkingId === turnKey ? 'Forking…' : `Fork at Turn #${turn.turnIndex}`}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right: Per-Turn Diff Drawer */}
          {showDiffPane && (
            <div
              style={{
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--ground)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '9px 12px',
                  borderBottom: '1px solid var(--line)',
                  background: 'var(--tk-diff-bar-bg, var(--raised))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}>
                    {checkpointDiff?.label || 'Per-Turn Patch Delta'}
                  </div>
                  <div className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    {loadingDiff
                      ? 'Computing turn diff…'
                      : checkpointDiff?.summary || 'Select a checkpoint on the left to inspect its diff.'}
                  </div>
                </div>
                {checkpointDiff?.ok && (
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{
                      fontSize: 11.5,
                      height: 25,
                      padding: '0 10px',
                      color: 'var(--status-warning)',
                      borderColor: 'color-mix(in srgb, var(--status-warning) 40%, var(--line))',
                    }}
                    disabled={Boolean(rewindingId)}
                    onClick={() => onRewind(checkpointDiff.undoCheckpointId)}
                    title="Rewind worktree files to the snapshot captured immediately before this turn"
                  >
                    {rewindingId === checkpointDiff.undoCheckpointId ? 'Undoing…' : 'Undo This Turn'}
                  </button>
                )}
              </div>

              {checkpointDiff && checkpointDiff.files.length > 0 && (
                <div
                  style={{
                    padding: '6px 12px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    background: 'var(--surface)',
                  }}
                >
                  {checkpointDiff.files.map((f) => (
                    <span
                      key={f}
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 10.5,
                        padding: '1px 6px',
                        borderRadius: 4,
                        border: '1px solid var(--line)',
                        background: 'var(--tk-chip-bg, var(--raised))',
                        color: 'var(--ink)',
                      }}
                    >
                      {f}
                    </span>
                  ))}
                  <span className="tk-num" style={{ marginLeft: 'auto', fontFamily: 'var(--mono)', fontSize: 11 }}>
                    <span style={{ color: 'var(--status-good)' }}>+{checkpointDiff.insertions}</span>{' '}
                    <span style={{ color: 'var(--status-critical)' }}>-{checkpointDiff.deletions}</span>
                  </span>
                </div>
              )}

              <div
                style={{
                  flex: 1,
                  minHeight: 180,
                  overflow: 'auto',
                  padding: '8px 0',
                  fontFamily: 'var(--mono)',
                  fontSize: 11.25,
                  lineHeight: 1.5,
                  background: 'var(--surface)',
                }}
              >
                {loadingDiff ? (
                  <div style={{ padding: '14px 12px', color: 'var(--ink-muted)' }}>Loading unified diff…</div>
                ) : !checkpointDiff || !checkpointDiff.patch.trim() ? (
                  <div style={{ padding: '14px 12px', color: 'var(--ink-muted)' }}>
                    No file patch delta between this checkpoint and its neighboring turn.
                  </div>
                ) : (
                  checkpointDiff.patch.split('\n').map((line, i) => {
                    const isAdd = line.startsWith('+') && !line.startsWith('+++');
                    const isDel = line.startsWith('-') && !line.startsWith('---');
                    const isHunk = line.startsWith('@@') || line.startsWith('diff --git');
                    return (
                      <div
                        key={i}
                        style={{
                          padding: '0 12px',
                          whiteSpace: 'pre',
                          background: isAdd
                            ? 'color-mix(in srgb, var(--status-good) 12%, transparent)'
                            : isDel
                              ? 'color-mix(in srgb, var(--status-critical) 12%, transparent)'
                              : isHunk
                                ? 'var(--raised)'
                                : 'transparent',
                          color: isAdd
                            ? 'var(--status-good)'
                            : isDel
                              ? 'var(--status-critical)'
                              : isHunk
                                ? 'var(--ink-muted)'
                                : 'var(--ink)',
                          fontWeight: isHunk ? 600 : 400,
                        }}
                      >
                        {line || ' '}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </DialogLayer>
  );
}
