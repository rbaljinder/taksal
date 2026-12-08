/**
 * Modular Commit History Drawer & Inline Git Blame Panel (`pages/workbench/CommitHistoryPanel.tsx`).
 *
 * Extracted from `workbench.page.tsx` in Wave 21 to keep the core workbench shell focused.
 */
import { DiffSurface } from '@mistriwork/agent-ui';
import type { DiffStyleMode } from './uiPrimitives.tsx';

export interface CommitHistoryItem {
  readonly sha: string;
  readonly shortSha: string;
  readonly subject: string;
  readonly author: string;
  readonly relativeDate: string;
}

export interface SelectedCommitDiffView {
  readonly sha: string;
  readonly subject: string;
  readonly stat: string;
  readonly patch: string;
}

export interface CommitHistoryPanelProps {
  readonly branch: string;
  readonly commits: readonly CommitHistoryItem[];
  readonly loading: boolean;
  readonly selectedCommitDiff: SelectedCommitDiffView | null;
  readonly diffStyle: DiffStyleMode;
  readonly onInspectCommit: (sha: string) => void;
  readonly onCherryPick: (sha: string) => void;
  readonly onSquashLastTwo: () => void;
  readonly onRefresh: () => void;
  readonly onHideDiff: () => void;
  readonly onClose: () => void;
}

export function CommitHistoryPanel({
  branch,
  commits,
  loading,
  selectedCommitDiff,
  diffStyle,
  onInspectCommit,
  onCherryPick,
  onSquashLastTwo,
  onRefresh,
  onHideDiff,
  onClose,
}: CommitHistoryPanelProps) {
  return (
    <div
      style={{
        marginBottom: 12,
        padding: '10px 12px',
        borderRadius: 'var(--radius)',
        border: '1px solid var(--line)',
        background: 'var(--raised)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'nowrap', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 auto' }}>
          <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>
            Commit History ({commits.length})
          </span>
          <span
            className="tk-badge"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10.5,
              maxWidth: 180,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={branch}
          >
            {branch}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={loading || commits.length < 3}
            onClick={onSquashLastTwo}
            title="Soft-squash the last 2 commits on this branch (requires clean working tree)"
          >
            Squash 2
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" disabled={loading} onClick={onRefresh}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {commits.length === 0 ? (
        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
          {loading ? 'Loading branch commits…' : 'No commits found in this worktree yet.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflow: 'auto' }}>
          {commits.map((c) => {
            const isSelected = selectedCommitDiff?.sha === c.sha;
            return (
              <div
                key={c.sha}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 'var(--radius)',
                  background: isSelected ? 'var(--surface)' : 'transparent',
                  border: `1px solid ${isSelected ? 'var(--line)' : 'transparent'}`,
                }}
              >
                <button
                  type="button"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--ink)',
                  }}
                  onClick={() => onInspectCommit(c.sha)}
                  title={`${c.shortSha} ${c.subject} — Click to inspect commit diff`}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, width: '100%', minWidth: 0 }}>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 11, fontWeight: 600, color: 'var(--accent)', flexShrink: 0 }}>
                      {c.shortSha}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: isSelected ? 600 : 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      {c.subject}
                    </span>
                  </div>
                  <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', paddingLeft: 56 }}>
                    {c.author} · {c.relativeDate}
                  </span>
                </button>
                <button
                  type="button"
                  className="tk-btn-secondary"
                  style={{ height: 22, padding: '0 7px', fontSize: 10.5, flexShrink: 0 }}
                  disabled={loading}
                  onClick={() => onCherryPick(c.sha)}
                  title={`Cherry-pick ${c.shortSha} onto current branch`}
                >
                  Cherry-pick
                </button>
              </div>
            );
          })}
        </div>
      )}

      {selectedCommitDiff && (
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, fontFamily: 'var(--mono)' }}>
              {selectedCommitDiff.sha.slice(0, 8)} · {selectedCommitDiff.subject}
            </span>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onHideDiff}>
              Hide Diff
            </button>
          </div>
          {selectedCommitDiff.patch ? (
            <DiffSurface patch={selectedCommitDiff.patch} diffStyle={diffStyle} />
          ) : (
            <pre style={{ margin: 0, fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
              {selectedCommitDiff.stat || 'Empty commit diff.'}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export interface BlameLineView {
  readonly line: number;
  readonly shortSha: string;
  readonly author: string;
  readonly date: string;
  readonly summary: string;
}

export function BlameGutterPanel({
  lines,
  loading,
  onClose,
}: {
  readonly lines: readonly BlameLineView[];
  readonly loading: boolean;
  readonly onClose: () => void;
}) {
  return (
    <div
      style={{
        marginBottom: 10,
        padding: '8px 10px',
        borderRadius: 'var(--radius)',
        border: '1px solid var(--line)',
        background: 'var(--raised)',
        maxHeight: 180,
        overflow: 'auto',
        fontFamily: 'var(--mono)',
        fontSize: 10.5,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <span style={{ fontWeight: 600, fontFamily: 'var(--sans)' }}>Git Blame ({lines.length} lines)</span>
        <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose}>
          Close
        </button>
      </div>
      {loading ? (
        <div style={{ color: 'var(--ink-muted)' }}>Running git blame…</div>
      ) : lines.length === 0 ? (
        <div style={{ color: 'var(--ink-muted)' }}>No commit blame history available for this file yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {lines.slice(0, 120).map((b) => (
            <div key={b.line} style={{ display: 'flex', gap: 10, color: 'var(--ink-muted)' }}>
              <span className="tk-num" style={{ width: 32, textAlign: 'right', flexShrink: 0 }}>
                L{b.line}
              </span>
              <span style={{ color: 'var(--accent)', width: 58, flexShrink: 0 }}>{b.shortSha}</span>
              <span style={{ width: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>
                {b.author}
              </span>
              <span style={{ width: 78, flexShrink: 0 }}>{b.date}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--ink)' }}>
                {b.summary}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
