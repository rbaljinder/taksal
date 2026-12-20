import { Select } from '@mistriwork/mistri/page';
import { shortcut } from './desktopLayout.ts';
/**
 * Memoized Diff & Review Top Header Bar (`pages/workbench/DiffReviewHeaderBar.tsx`).
 *
 * Wave 57: Extracted out of `pages/workbench.page.tsx` (~530 lines) and wrapped in
 * `React.memo` so typing in the chat composer or streaming tokens never re-evaluates
 * the multi-repo diff toolbar, GitHub PR controls, or overflow popover menu.
 */
import { memo, useEffect, useState } from 'react';
import { ciToneColor, UiIcon, type AttachedWorkspaceItem, type ReviewPane } from './uiPrimitives.tsx';

export interface DiffReviewHeaderBarProps {
  readonly filesRailOpen: boolean;
  readonly floatingTree: boolean;
  readonly viewedFileCount: number;
  readonly totalFilePatchCount: number;
  readonly reviewProgress: { readonly viewed: number; readonly total: number; readonly pct: number };
  readonly activeAttached: readonly AttachedWorkspaceItem[];
  readonly isMultiRepoSession: boolean;
  readonly scopedWorkspaceId: 'all' | number;
  readonly hasActiveSession: boolean;
  readonly focusedWorkspace?: {
    readonly id: number;
    readonly branch: string;
    readonly base_branch: string;
    readonly status: string;
    readonly files_changed?: number | null;
  } | null;
  readonly focusedPrUrl: string;
  readonly focusedPrNumber: number | null;
  readonly focusedPrState?: {
    readonly ciOverall: string;
    readonly ciPassed: number;
    readonly ciFailed: number;
    readonly checks: readonly { readonly name: string; readonly conclusion?: string | null; readonly state?: string | null }[];
  };
  readonly checksExpanded: boolean;
  readonly activeBranchSnapshot?: {
    readonly behindBase: number;
    readonly stashes: readonly unknown[];
  } | null;
  readonly overlapCount: number;
  readonly reviewPane: ReviewPane;
  readonly activeProcessCount: number;
  readonly diffStyle: 'unified' | 'split';
  readonly busy: boolean;
  readonly runningAiReview: boolean;
  readonly shippingPr: boolean;
  readonly syncingPr: boolean;
  readonly commitHistoryOpen: boolean;
  readonly diffMoreOpen: boolean;
  readonly autoWatchDiff: boolean;
  readonly watchConnected?: boolean;
  readonly watchPaused?: boolean;
  readonly lastWatchChangeAt?: number | null;
  readonly onToggleWatchPaused?: () => void;
  readonly onOpenFilesRail: () => void;
  readonly onSelectScopeWorkspace: (scope: 'all' | number) => void;
  readonly onDetachWorkspace: (workspaceId: number) => void;
  readonly onToggleChecksExpanded: () => void;
  readonly onOpenBranchDrawer: () => void;
  readonly onOpenConflicts: () => void;
  readonly onTogglePreviewPane: () => void;
  readonly onToggleDiffStyle: () => void;
  readonly onAskAgentFixCi: () => void;
  readonly onToggleCommitHistory: () => void;
  readonly onRunAiDiffReview: (mode?: 'fast' | 'deep') => void;
  readonly onOpenCommitModal: () => void;
  readonly onOpenPrModal: () => void;
  readonly onToggleDiffMore: () => void;
  readonly onCloseDiffMore: () => void;
  readonly onRunDiagnostics: (workspaceId: number) => void;
  readonly onShipPr: () => void;
  readonly onOpenExternalEditor: (editor: 'vscode' | 'cursor' | 'zed' | 'terminal') => void;
  readonly onOpenAttachRepoModal: () => void;
  readonly onOpenMergeModal: () => void;
  readonly onDownloadPatch: () => void;
  readonly onOpenApplyPatchModal: () => void;
  readonly onToggleAutoWatchDiff: () => void;
  readonly onSyncGithubPr: (workspaceId: number) => void;
}

export const DiffReviewHeaderBar = memo(function DiffReviewHeaderBar(p: DiffReviewHeaderBarProps) {
  const [syncedPulse, setSyncedPulse] = useState(false);

  useEffect(() => {
    if (!p.lastWatchChangeAt || p.watchPaused) return;
    setSyncedPulse(true);
    const timer = window.setTimeout(() => setSyncedPulse(false), 2400);
    return () => window.clearTimeout(timer);
  }, [p.lastWatchChangeAt, p.watchPaused]);

  return (
    <div className="tk-review-header" style={{ display: 'flex', flexDirection: 'column', borderBottom: '1px solid var(--line)', background: 'var(--surface)', flexShrink: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '0 12px',
          minHeight: 40,
          overflow: 'visible',
          position: 'relative',
        }}
      >
        {/* Left: Compact Segmented Repo Scope + PR link (zero clipping) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flex: '1 1 auto',
            minWidth: 0,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            paddingRight: 6,
          }}
        >
          {(!p.filesRailOpen || p.floatingTree) && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-file-picker-trigger=""
              aria-expanded={p.filesRailOpen}
              onClick={p.onOpenFilesRail}
              title={shortcut("Toggle File Tree Browser (⌘⇧E)")}
            >
              Files ({p.viewedFileCount > 0 ? `${p.viewedFileCount}/${p.totalFilePatchCount}` : p.totalFilePatchCount})
            </button>
          )}

          {p.isMultiRepoSession && (
            <div className="tk-repo-select">
              <Select label="Repository scope" labelHidden value={String(p.scopedWorkspaceId)}
                onValueChange={value => p.onSelectScopeWorkspace(value === 'all' ? 'all' : Number(value))}
                options={[{ value: 'all', label: `All (${p.activeAttached.length})` }, ...p.activeAttached.map(a =>
                  ({ value: String(a.workspaceId), label: `${a.shortLabel} · ${a.branch}` }))]} />
            </div>
          )}
          {p.activeAttached.length > 0 && (
            <div className="tk-seg-track tk-repos"  style={{ flexShrink: 0 }}>
              {p.isMultiRepoSession && (
                <button
                  type="button"
                  className="tk-seg"
                  data-active={p.scopedWorkspaceId === 'all' ? 'true' : undefined}
                  onClick={() => p.onSelectScopeWorkspace('all')}
                >
                  All ({p.activeAttached.length})
                </button>
              )}
              {p.activeAttached.map((att) => {
                const isScoped = p.scopedWorkspaceId === att.workspaceId || (!p.isMultiRepoSession && att.role === 'primary');
                return (
                  <div key={att.workspaceId} style={{ display: 'inline-flex', alignItems: 'center', minWidth: 0 }}>
                    <button
                      type="button"
                      className="tk-seg tk-repo-seg"
                      data-active={isScoped ? 'true' : undefined}
                      onClick={() => p.onSelectScopeWorkspace(att.workspaceId)}
                      title={`${att.alias} · branch ${att.branch} (+${att.insertions}/-${att.deletions})`}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                        {att.shortLabel}
                      </span>
                    </button>
                    {att.role === 'secondary' && p.hasActiveSession && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        style={{ padding: '2px 3px' }}
                        title={`Detach ${att.alias} from session`}
                        aria-label={`Detach ${att.alias}`}
                        onClick={() => p.onDetachWorkspace(att.workspaceId)}
                      >
                        <UiIcon name="close" size={10} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {p.focusedWorkspace && p.focusedPrUrl && !p.isMultiRepoSession && (
            <a
              href={p.focusedPrUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: 'var(--accent)',
                fontWeight: 600,
                textDecoration: 'none',
                fontSize: 11.5,
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                flexShrink: 0,
              }}
              title={`${p.focusedWorkspace.branch} → ${p.focusedWorkspace.base_branch}`}
            >
              <span className="tk-num">PR #{p.focusedPrNumber ?? 'open'}</span>
              <UiIcon name="external" size={11} />
            </a>
          )}

          {p.focusedPrState && p.focusedPrState.ciOverall !== 'none' && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm tk-num"
              style={{ color: ciToneColor(p.focusedPrState.ciOverall), fontWeight: 600, flexShrink: 0 }}
              onClick={p.onToggleChecksExpanded}
            >
              <span>CI</span>
              <UiIcon name="check" size={11} />
              <span>{p.focusedPrState.ciPassed}</span>
              <UiIcon name="close" size={10} />
              <span>{p.focusedPrState.ciFailed}</span>
            </button>
          )}
          {!p.filesRailOpen && p.reviewProgress.total > 0 && (
            <span
              className="tk-review-progress tk-num"
              title={`${p.reviewProgress.viewed} of ${p.reviewProgress.total} changed file(s) marked reviewed (${p.reviewProgress.pct}%)`}
            >
              <span>
                {p.reviewProgress.viewed}/{p.reviewProgress.total}
              </span>
              <span className="tk-review-progress-track" aria-hidden="true">
                <span className="tk-review-progress-fill" style={{ width: `${p.reviewProgress.pct}%` }} />
              </span>
            </span>
          )}

          {p.focusedWorkspace && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm tk-num"
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 11,
                fontWeight: 500,
                letterSpacing: '-0.01em',
                flexShrink: 0,
                color: p.activeBranchSnapshot && p.activeBranchSnapshot.behindBase > 0 ? 'var(--status-warning)' : 'var(--ink-muted)',
              }}
              onClick={p.onOpenBranchDrawer}
              title={`Branches & Stashes (${shortcut('⌘⇧B')}) · ${p.focusedWorkspace.branch} vs ${p.focusedWorkspace.base_branch}${p.activeBranchSnapshot?.stashes.length ? ` · ${p.activeBranchSnapshot.stashes.length} stash(es)` : ''}`}
            >
              <span>{p.focusedWorkspace.branch}</span>
              {p.activeBranchSnapshot && p.activeBranchSnapshot.behindBase > 0 && (
                <span style={{ fontWeight: 700 }}>↓{p.activeBranchSnapshot.behindBase}</span>
              )}
              {p.activeBranchSnapshot && p.activeBranchSnapshot.stashes.length > 0 && (
                <span style={{ opacity: 0.8 }}>· {p.activeBranchSnapshot.stashes.length}st</span>
              )}
            </button>
          )}

          {p.focusedWorkspace && p.onToggleWatchPaused && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={p.onToggleWatchPaused}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 10.5,
                fontFamily: 'var(--mono)',
                flexShrink: 0,
                padding: '0 6px',
                borderRadius: 999,
                background: syncedPulse && !p.watchPaused
                  ? 'color-mix(in srgb, var(--status-good) 14%, transparent)'
                  : undefined,
                color: p.watchPaused
                  ? 'var(--ink-muted)'
                  : p.watchConnected || syncedPulse
                    ? 'var(--status-good)'
                    : 'var(--ink-muted)',
              }}
              title={
                p.watchPaused
                  ? 'Live worktree fs.watch paused · Click to resume'
                  : p.lastWatchChangeAt
                    ? `Live worktree fs.watch active · Last disk sync ${new Date(p.lastWatchChangeAt).toLocaleTimeString()} · Click to pause`
                    : 'Live worktree fs.watch active · Click to pause'
              }
            >
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: p.watchPaused
                    ? 'var(--line-strong)'
                    : p.watchConnected || syncedPulse
                      ? 'var(--status-good)'
                      : 'var(--status-warning)',
                  boxShadow: syncedPulse && !p.watchPaused ? '0 0 0 3px color-mix(in srgb, var(--status-good) 28%, transparent)' : undefined,
                  display: 'inline-block',
                }}
              />
              <span>{p.watchPaused ? 'Paused' : syncedPulse ? 'Synced' : 'Live'}</span>
            </button>
          )}

          {p.overlapCount > 0 && (
            <button
              type="button"
              className="tk-overlap-pill tk-num"
              onClick={p.onOpenConflicts}
              title={`${p.overlapCount} file(s) also changed in another workspace. Inspect overlapping changes.`}
            >
              <span>⚡{p.overlapCount}</span>
            </button>
          )}
        </div>

        {/* Right: Clean Primary View Controls + Single Primary CTA + Overflow Menu */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            data-active={p.reviewPane === 'preview' ? 'true' : undefined}
            onClick={p.onTogglePreviewPane}
            title="Toggle Built-In Browser Preview for session test apps & Docker web services"
          >
            {p.activeProcessCount > 0 && (
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 'var(--radius)',
                  background: 'var(--status-good)',
                  display: 'inline-block',
                }}
              />
            )}
            <span>Preview</span>
          </button>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            data-active={p.reviewPane === 'diff' && p.diffStyle === 'split' ? 'true' : undefined}
            onClick={p.onToggleDiffStyle}
            title={p.diffStyle === 'split' ? 'Switch to Unified diff' : 'Switch to Side-by-Side Split diff'}
          >
            {p.diffStyle === 'split' ? 'Split' : 'Unified'}
          </button>

          {p.focusedWorkspace && (
            <>
              <span className="tk-sep" />
              {p.focusedPrState && p.focusedPrState.ciFailed > 0 && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ color: 'var(--status-critical)', fontWeight: 600 }}
                  disabled={p.busy}
                  onClick={p.onAskAgentFixCi}
                >
                  Fix CI
                </button>
              )}
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ padding: '0 5px' }}
                data-active={p.commitHistoryOpen ? 'true' : undefined}
                disabled={p.busy}
                onClick={p.onToggleCommitHistory}
                title="Commit History — inspect commits, diffs, cherry-pick & squash"
                aria-label="Commit History"
              >
                <UiIcon name="history" size={12.5} />
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={p.busy || p.runningAiReview || (p.focusedWorkspace.files_changed ?? 0) === 0}
                onClick={() => p.onRunAiDiffReview()}
                title="Run pre-PR diff audit and pin findings to Pierre gutter comments"
              >
                {p.runningAiReview ? 'Reviewing…' : 'Review'}
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={p.busy || (p.focusedWorkspace.files_changed ?? 0) === 0}
                onClick={p.onOpenCommitModal}
              >
                Commit
              </button>
              <button
                type="button"
                className="tk-subtle-accent-btn"
                disabled={p.busy}
                onClick={p.onOpenPrModal}
                title={p.isMultiRepoSession ? `Open linked GitHub PRs for all ${p.activeAttached.length} attached repos` : undefined}
              >
                {p.isMultiRepoSession
                  ? `PRs (${p.activeAttached.length})`
                  : p.focusedPrUrl
                    ? 'Update PR'
                    : 'Open PR'}
              </button>
              <div className="tk-popover-wrap">
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ padding: '4px 5px' }}
                  data-active={p.diffMoreOpen ? 'true' : undefined}
                  onClick={p.onToggleDiffMore}
                  title="More worktree & Git actions"
                  aria-label="More worktree actions"
                >
                  <UiIcon name="more" size={13} />
                </button>
                {p.diffMoreOpen && (
                  <div className="tk-popover-menu">
                    {p.activeAttached.filter(a => a.role === 'secondary').map(a =>
                      <button type="button" key={a.workspaceId} className="tk-popover-item"
                        onClick={() => p.onDetachWorkspace(a.workspaceId)}>Detach {a.alias}</button>)}
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onToggleCommitHistory();
                      }}
                    >
                      <span>{p.commitHistoryOpen ? 'Hide Commit History' : 'Commit History…'}</span>
                      <UiIcon name="history" size={11} />
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onRunDiagnostics(p.focusedWorkspace!.id);
                      }}
                    >
                      <span>Run Code Diagnostics (tsc/lint)</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy || p.shippingPr}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onShipPr();
                      }}
                    >
                      <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                        {p.shippingPr ? 'Preparing PR…' : 'Ship PR (Proof + Auto-Commit)…'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onOpenConflicts();
                      }}
                    >
                      <span>Check Merge Conflicts…</span>
                    </button>
                    <div
                      style={{
                        borderTop: '1px solid var(--line)',
                        margin: '4px 0',
                        paddingTop: 4,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                        paddingLeft: 8,
                        paddingRight: 8,
                      }}
                    >
                      <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>Open in:</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        {(['vscode', 'cursor', 'zed', 'terminal'] as const).map((ed) => (
                          <button
                            key={ed}
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            style={{ fontSize: 10.5 }}
                            onClick={() => {
                              p.onCloseDiffMore();
                              p.onOpenExternalEditor(ed);
                            }}
                          >
                            {ed === 'vscode' ? 'VS Code' : ed === 'cursor' ? 'Cursor' : ed === 'zed' ? 'Zed' : 'Term'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {p.focusedPrUrl && (
                      <a
                        href={p.focusedPrUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tk-popover-item"
                        style={{ textDecoration: 'none', color: 'var(--accent)' }}
                        onClick={p.onCloseDiffMore}
                      >
                        <span>Open PR #{p.focusedPrNumber ?? 'open'} on GitHub</span>
                        <UiIcon name="external" size={11} />
                      </a>
                    )}
                    {p.hasActiveSession && (
                      <button
                        type="button"
                        className="tk-popover-item"
                        onClick={() => {
                          p.onCloseDiffMore();
                          p.onOpenAttachRepoModal();
                        }}
                      >
                        <span>Attach Repository…</span>
                        <UiIcon name="plus" size={11} />
                      </button>
                    )}
                    {['ready', 'running', 'needs_review'].includes(p.focusedWorkspace.status) && (
                      <button
                        type="button"
                        className="tk-popover-item"
                        disabled={p.busy}
                        onClick={() => {
                          p.onCloseDiffMore();
                          p.onOpenMergeModal();
                        }}
                      >
                        <span>Merge Branch…</span>
                      </button>
                    )}
                    <div className="tk-popover-sep" />
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy || p.runningAiReview}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onRunAiDiffReview('deep');
                      }}
                    >
                      <span>Deep Pre-PR Review (Hybrid)</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.totalFilePatchCount === 0}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onDownloadPatch();
                      }}
                    >
                      <span>Download .patch</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.busy}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onOpenApplyPatchModal();
                      }}
                    >
                      <span>Apply Pasted Patch…</span>
                    </button>
                    <div className="tk-popover-sep" />
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onToggleAutoWatchDiff();
                      }}
                    >
                      <span>Auto-Watch Diff</span>
                      <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: p.autoWatchDiff ? 'var(--status-good)' : 'var(--ink-muted)' }}>
                        {p.autoWatchDiff ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      disabled={p.syncingPr || p.busy}
                      onClick={() => {
                        p.onCloseDiffMore();
                        p.onSyncGithubPr(p.focusedWorkspace!.id);
                      }}
                    >
                      <span>Sync GitHub PR &amp; CI</span>
                      <UiIcon name="refresh" size={11} />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Expandable CI Check Runs list */}
      {p.checksExpanded && p.focusedPrState && p.focusedPrState.checks.length > 0 && (
        <div
          style={{
            padding: '6px 14px',
            borderTop: '1px solid var(--line)',
            background: 'var(--raised)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          {p.focusedPrState.checks.map((chk, idx) => (
            <span
              key={`${chk.name}-${idx}`}
              style={{
                fontSize: 11,
                padding: '2px 7px',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--line)',
                background: 'var(--surface)',
              }}
            >
              {chk.name}: <strong>{chk.conclusion || chk.state}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
