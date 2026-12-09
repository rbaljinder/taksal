/**
 * Inline Git Merge Conflict Resolver Panel (`pages/workbench/ConflictResolverPanel.tsx`).
 *
 * Wave 28: Surfaces automatically inside the Diff pane whenever unmerged conflict markers
 * exist in the active worktree, offering 1-click Accept Ours / Accept Theirs / Accept Both
 * or Ask Agent to Resolve per conflict hunk.
 */
export type ConflictResolutionStrategyView = 'ours' | 'theirs' | 'both' | 'custom';

export interface ParsedConflictBlockView {
  readonly index: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly oursLabel: string;
  readonly theirsLabel: string;
  readonly ours: string;
  readonly base?: string;
  readonly theirs: string;
}

export interface ConflictedFileView {
  readonly path: string;
  readonly blocks: readonly ParsedConflictBlockView[];
}

export interface ConflictResolverPanelProps {
  readonly conflicts: readonly ConflictedFileView[];
  readonly busy: boolean;
  readonly onResolve: (filePath: string, blockIndex: number, strategy: ConflictResolutionStrategyView) => void;
  readonly onAskAgentResolve: (filePath: string, blockIndex: number) => void;
  readonly onRefresh: () => void;
  readonly onClose?: () => void;
}

export function ConflictResolverPanel({
  conflicts,
  busy,
  onResolve,
  onAskAgentResolve,
  onRefresh,
  onClose,
}: ConflictResolverPanelProps) {
  const totalHunks = conflicts.reduce((sum, f) => sum + f.blocks.length, 0);

  return (
    <div
      style={{
        marginBottom: 12,
        padding: '10px 12px',
        borderRadius: 'var(--radius)',
        border: '1px solid color-mix(in srgb, var(--status-warning) 45%, var(--line))',
        background: 'var(--raised)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span
            className="tk-dot"
            style={{ background: totalHunks > 0 ? 'var(--status-warning)' : 'var(--status-good)' }}
          />
          <strong style={{ fontSize: 12 }}>
            {totalHunks > 0
              ? `Merge Conflicts (${totalHunks} hunk${totalHunks === 1 ? '' : 's'} across ${conflicts.length} file${conflicts.length === 1 ? '' : 's'})`
              : 'Merge Conflicts · All Clean'}
          </strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={onRefresh}>
            Rescan
          </button>
          {onClose && (
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>

      {conflicts.length === 0 ? (
        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
          No Git conflict markers detected in this worktree.
        </div>
      ) : (
        conflicts.map((file) => (
          <div
            key={file.path}
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '6px 10px',
                borderBottom: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontFamily: 'var(--mono)',
                fontSize: 11.5,
              }}
            >
              <strong style={{ color: 'var(--ink)' }}>{file.path}</strong>
              <span style={{ fontSize: 10.5, color: 'var(--status-warning)' }}>
                {file.blocks.length} conflict{file.blocks.length === 1 ? '' : 's'}
              </span>
            </div>

            {file.blocks.map((blk) => (
              <div
                key={`${file.path}-${blk.index}`}
                style={{
                  padding: '8px 10px',
                  borderBottom: blk.index < file.blocks.length - 1 ? '1px solid var(--line)' : undefined,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    Hunk #{blk.index + 1} · L{blk.startLine}–L{blk.endLine}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                      disabled={busy}
                      onClick={() => onResolve(file.path, blk.index, 'ours')}
                    >
                      Accept Ours ({blk.oursLabel})
                    </button>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                      disabled={busy}
                      onClick={() => onResolve(file.path, blk.index, 'theirs')}
                    >
                      Accept Theirs ({blk.theirsLabel})
                    </button>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() => onResolve(file.path, blk.index, 'both')}
                    >
                      Both
                    </button>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ color: 'var(--accent)', fontWeight: 600 }}
                      disabled={busy}
                      onClick={() => onAskAgentResolve(file.path, blk.index)}
                    >
                      Ask Agent
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                  <div
                    style={{
                      border: '1px solid color-mix(in srgb, var(--status-good) 30%, var(--line))',
                      borderRadius: 6,
                      background: 'var(--raised)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        padding: '3px 7px',
                        fontSize: 10,
                        fontFamily: 'var(--mono)',
                        color: 'var(--status-good)',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      OURS · {blk.oursLabel}
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        padding: '6px 8px',
                        fontSize: 11,
                        fontFamily: 'var(--mono)',
                        overflow: 'auto',
                        maxHeight: 140,
                      }}
                    >
                      {blk.ours || '(empty)'}
                    </pre>
                  </div>
                  <div
                    style={{
                      border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--line))',
                      borderRadius: 6,
                      background: 'var(--raised)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        padding: '3px 7px',
                        fontSize: 10,
                        fontFamily: 'var(--mono)',
                        color: 'var(--accent)',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      THEIRS · {blk.theirsLabel}
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        padding: '6px 8px',
                        fontSize: 11,
                        fontFamily: 'var(--mono)',
                        overflow: 'auto',
                        maxHeight: 140,
                      }}
                    >
                      {blk.theirs || '(empty)'}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
