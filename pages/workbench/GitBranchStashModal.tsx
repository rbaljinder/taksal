import { shortcut } from './desktopLayout.ts';
import { DialogLayer } from './DialogLayer.tsx';
/**
 * Interactive Stash & Branch Switcher Drawer Modal (`pages/workbench/GitBranchStashModal.tsx`).
 *
 * Triggered by `⌘B` / `Ctrl+B` or clicking the active branch badge in the workspace header.
 * Supports filtering local/remote branches, creating & switching branches, stashing WIP changes,
 * inspecting inline stash diffs, and popping/dropping stashes cleanly.
 */
import { useEffect, useMemo, useState } from 'react';
import { TextField } from '@mistriwork/mistri/ui';
import { UiIcon } from './uiPrimitives.tsx';

export interface WorktreeBranchItem {
  readonly name: string;
  readonly isCurrent: boolean;
  readonly isRemote: boolean;
  readonly shortSha: string;
  readonly subject: string;
}

export interface WorktreeStashItem {
  readonly ref: string;
  readonly message: string;
  readonly relTime: string;
}

export interface WorktreeBranchStashSnapshot {
  readonly currentBranch: string;
  readonly baseBranch: string;
  readonly aheadBase: number;
  readonly behindBase: number;
  readonly branches: readonly WorktreeBranchItem[];
  readonly stashes: readonly WorktreeStashItem[];
}

export interface GitBranchStashModalProps {
  readonly open: boolean;
  readonly workspaceName: string;
  readonly snapshot: WorktreeBranchStashSnapshot | null;
  readonly loading: boolean;
  readonly busyOp: string | null;
  readonly previewStashRef: string | null;
  readonly previewStashDiff: string;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
  readonly onCheckoutBranch: (branchName: string) => void;
  readonly onCreateBranch: (branchName: string) => void;
  readonly onStashPush: (message: string) => void;
  readonly onStashPop: (ref: string) => void;
  readonly onStashDrop: (ref: string) => void;
  readonly onPreviewStash: (ref: string) => void;
  readonly onRebaseBase: () => void;
  readonly attachedReposCount?: number;
  readonly onMultiRepoCommitAll?: (commitMessage: string) => void;
  readonly onMultiRepoBranchAll?: (branchName: string) => void;
}

export function GitBranchStashModal({
  open,
  workspaceName,
  snapshot,
  loading,
  busyOp,
  previewStashRef,
  previewStashDiff,
  onClose,
  onRefresh,
  onCheckoutBranch,
  onCreateBranch,
  onStashPush,
  onStashPop,
  onStashDrop,
  onPreviewStash,
  onRebaseBase,
  attachedReposCount = 1,
  onMultiRepoCommitAll,
  onMultiRepoBranchAll,
}: GitBranchStashModalProps) {
  const [tab, setTab] = useState<'branches' | 'stashes'>('branches');
  const [filter, setFilter] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [stashMessage, setStashMessage] = useState('');
  const [multiCommitMsg, setMultiCommitMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredBranches = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = snapshot?.branches ?? [];
    if (!q) return list;
    return list.filter((b) => b.name.toLowerCase().includes(q) || b.subject.toLowerCase().includes(q));
  }, [snapshot?.branches, filter]);

  if (!open) return null;

  return (
    <DialogLayer title="Branches and stashes" onDismiss={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 82,
        background: 'color-mix(in srgb, var(--ink) 44%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <section
        aria-label="Git Branches and Stash Drawer"
        className="tk-modal-card"
        style={{
          width: 'min(760px, 95vw)',
          maxHeight: '84vh',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          className="tk-chrome-rail"
          style={{
            padding: '11px 16px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13.5, fontWeight: 600 }}>Branches &amp; Stash Drawer</strong>
              <kbd className="tk-kbd">{shortcut('⌘⇧B')}</kbd>
              {snapshot && (
                <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                  {snapshot.currentBranch}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {workspaceName}
              {snapshot && (
                <>
                  {' · '}base <code>{snapshot.baseBranch}</code>
                  {snapshot.aheadBase > 0 && ` · ↑${snapshot.aheadBase}`}
                  {snapshot.behindBase > 0 && ` · ↓${snapshot.behindBase} behind`}
                </>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {snapshot && snapshot.behindBase > 0 && (
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11.5, height: 26, padding: '0 10px' }}
                disabled={Boolean(busyOp)}
                onClick={onRebaseBase}
              >
                {busyOp === 'rebase_base' ? 'Rebasing…' : `Rebase onto ${snapshot.baseBranch}`}
              </button>
            )}
            <button type="button" className="tk-ghost tk-ghost-sm" disabled={loading} onClick={onRefresh}>
              <UiIcon name="refresh" size={12} />
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close branch drawer">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div style={{ padding: '0 16px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div className="tk-underline-tabs">
            <button
              type="button"
              className="tk-underline-tab tk-num"
              data-active={tab === 'branches' ? 'true' : undefined}
              onClick={() => setTab('branches')}
            >
              Branches ({snapshot?.branches.length ?? 0})
            </button>
            <button
              type="button"
              className="tk-underline-tab tk-num"
              data-active={tab === 'stashes' ? 'true' : undefined}
              onClick={() => setTab('stashes')}
            >
              Stashes ({snapshot?.stashes.length ?? 0})
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {attachedReposCount > 1 && (onMultiRepoCommitAll || onMultiRepoBranchAll) && (
            <div
              style={{
                border: '1px solid color-mix(in srgb, var(--accent) 32%, var(--line))',
                borderRadius: 'var(--radius)',
                background: 'color-mix(in srgb, var(--accent) 5%, var(--raised))',
                padding: '9px 11px',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 11.5 }}>
                  Multi-Repo Git Sync ({attachedReposCount} attached repos)
                </strong>
                <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  Commit or branch all worktrees in this session atomically
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {onMultiRepoCommitAll && (
                  <>
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <TextField
                        label="Multi-repo commit message"
                        labelHidden
                        value={multiCommitMsg}
                        onValueChange={setMultiCommitMsg}
                        placeholder="feat: synchronized multi-repo update…"
                      />
                    </div>
                    <button
                      type="button"
                      className="tk-primary-cta"
                      style={{ height: 28, fontSize: 11, padding: '0 10px' }}
                      disabled={Boolean(busyOp)}
                      onClick={() => {
                        onMultiRepoCommitAll(multiCommitMsg.trim() || 'chore: synchronized multi-repo commit');
                        setMultiCommitMsg('');
                      }}
                    >
                      {busyOp === 'multi_commit_all' ? 'Committing…' : `Commit All (${attachedReposCount})`}
                    </button>
                  </>
                )}
                {onMultiRepoBranchAll && newBranch.trim() && (
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ height: 28, fontSize: 11, padding: '0 10px' }}
                    disabled={Boolean(busyOp)}
                    onClick={() => {
                      onMultiRepoBranchAll(newBranch.trim());
                      setNewBranch('');
                    }}
                  >
                    {busyOp === 'multi_branch_all' ? 'Syncing…' : `Branch All → ${newBranch.trim()}`}
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'branches' ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
                <TextField
                  label="Filter branches"
                  labelHidden
                  value={filter}
                  onValueChange={setFilter}
                  placeholder="Filter local & remote branches…"
                />
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <TextField
                      label="New branch name"
                      labelHidden
                      value={newBranch}
                      onValueChange={setNewBranch}
                      placeholder="feat/new-branch…"
                    />
                  </div>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ fontSize: 11.5, height: 30, padding: '0 10px', flexShrink: 0 }}
                    disabled={Boolean(busyOp) || !newBranch.trim()}
                    onClick={() => {
                      if (!newBranch.trim()) return;
                      onCreateBranch(newBranch.trim());
                      setNewBranch('');
                    }}
                  >
                    + Create
                  </button>
                </div>
              </div>

              {loading && !snapshot ? (
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '14px 2px' }}>Loading worktree branches…</div>
              ) : filteredBranches.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '14px 2px' }}>No branches match "{filter}".</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {filteredBranches.map((br) => (
                    <div
                      key={`${br.isRemote ? 'rem' : 'loc'}:${br.name}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '7px 10px',
                        borderRadius: 'var(--radius)',
                        border: `1px solid ${br.isCurrent ? 'var(--accent)' : 'var(--line)'}`,
                        background: br.isCurrent ? 'color-mix(in srgb, var(--accent) 6%, var(--raised))' : 'var(--raised)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}>{br.name}</code>
                          {br.isCurrent && (
                            <span className="tk-badge" style={{ fontSize: 10, color: 'var(--status-good)' }}>
                              current
                            </span>
                          )}
                          {br.isRemote && (
                            <span className="tk-badge" style={{ fontSize: 10 }}>
                              remote
                            </span>
                          )}
                          <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>{br.shortSha}</span>
                        </div>
                        {br.subject && (
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {br.subject}
                          </div>
                        )}
                      </div>
                      {!br.isCurrent && (
                        <button
                          type="button"
                          className="tk-btn-secondary"
                          style={{ fontSize: 11, height: 24, padding: '0 9px', flexShrink: 0 }}
                          disabled={Boolean(busyOp)}
                          onClick={() => onCheckoutBranch(br.name)}
                        >
                          Switch
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <TextField
                    label="Stash message"
                    labelHidden
                    value={stashMessage}
                    onValueChange={setStashMessage}
                    placeholder="Optional stash note (e.g. WIP auth middleware)…"
                  />
                </div>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ height: 30, fontSize: 11.5, flexShrink: 0 }}
                  disabled={Boolean(busyOp)}
                  onClick={() => {
                    onStashPush(stashMessage.trim() || 'taksal wip stash');
                    setStashMessage('');
                  }}
                >
                  {busyOp === 'stash_push' ? 'Stashing…' : 'Stash WIP'}
                </button>
              </div>

              {(snapshot?.stashes ?? []).length === 0 ? (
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
                  No stashes in this repository yet. Click <strong>Stash WIP</strong> above to tuck away uncommitted edits.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(snapshot?.stashes ?? []).map((st) => {
                    const isPreview = previewStashRef === st.ref;
                    return (
                      <div
                        key={st.ref}
                        style={{
                          border: `1px solid ${isPreview ? 'var(--accent)' : 'var(--line)'}`,
                          borderRadius: 'var(--radius)',
                          background: 'var(--raised)',
                          overflow: 'hidden',
                        }}
                      >
                        <div style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <code style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent)' }}>{st.ref}</code>
                              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{st.relTime}</span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--ink)', marginTop: 2 }}>{st.message}</div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-xs"
                              data-active={isPreview ? 'true' : undefined}
                              onClick={() => onPreviewStash(st.ref)}
                            >
                              Diff
                            </button>
                            <button
                              type="button"
                              className="tk-btn-secondary"
                              style={{ fontSize: 11, height: 22, padding: '0 8px' }}
                              disabled={Boolean(busyOp)}
                              onClick={() => onStashPop(st.ref)}
                            >
                              Pop
                            </button>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-xs"
                              style={{ color: 'var(--status-critical)' }}
                              disabled={Boolean(busyOp)}
                              onClick={() => onStashDrop(st.ref)}
                            >
                              Drop
                            </button>
                          </div>
                        </div>
                        {isPreview && (
                          <div
                            style={{
                              borderTop: '1px solid var(--line)',
                              background: 'var(--surface)',
                              maxHeight: 220,
                              overflow: 'auto',
                              padding: '6px 0',
                              fontFamily: 'var(--mono)',
                              fontSize: 11,
                              lineHeight: 1.48,
                            }}
                          >
                            {previewStashDiff
                              ? previewStashDiff.split('\n').map((line, i) => {
                                  const isAdd = line.startsWith('+') && !line.startsWith('+++');
                                  const isDel = line.startsWith('-') && !line.startsWith('---');
                                  return (
                                    <div
                                      key={i}
                                      style={{
                                        padding: '0 10px',
                                        whiteSpace: 'pre',
                                        color: isAdd ? 'var(--status-good)' : isDel ? 'var(--status-critical)' : 'var(--ink)',
                                        background: isAdd
                                          ? 'color-mix(in srgb, var(--status-good) 10%, transparent)'
                                          : isDel
                                            ? 'color-mix(in srgb, var(--status-critical) 10%, transparent)'
                                            : 'transparent',
                                      }}
                                    >
                                      {line || ' '}
                                    </div>
                                  );
                                })
                              : <div style={{ padding: '6px 10px', color: 'var(--ink-muted)' }}>Loading stash diff…</div>}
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
      </section>
    </DialogLayer>
  );
}
