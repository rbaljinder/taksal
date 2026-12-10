/**
 * Unified Cross-Repo Ripgrep & Session History Search View (`pages/workbench/UnifiedSearchView.tsx`).
 *
 * Triggered by `⌘⇧F` or the Top Bar search button.
 */
import { TextField } from '@mistriwork/mistri/page';
import type { SearchHit } from './uiPrimitives.tsx';

export type SearchScopeMode = 'attached' | 'all_registered' | 'history';

export interface UnifiedHistoryHit {
  readonly kind: string;
  readonly id: number;
  readonly sessionId: number | null;
  readonly title: string;
  readonly snippet: string;
}

export interface UnifiedSearchViewProps {
  readonly searchQuery: string;
  readonly searchGlob: string;
  readonly searchRegex: boolean;
  readonly searchCaseSensitive: boolean;
  readonly searchScope: SearchScopeMode;
  readonly searchLoading: boolean;
  readonly searchMeta: { readonly total: number; readonly label: string; readonly truncated: boolean } | null;
  readonly searchHits: readonly SearchHit[];
  readonly historyHits: readonly UnifiedHistoryHit[];
  readonly repoCount: number;
  readonly attachedCount: number;
  readonly isMultiRepoAllScope: boolean;
  readonly focusedBranch: string;
  readonly hasActiveSession: boolean;
  readonly busy: boolean;
  readonly onSearchQueryChange: (val: string) => void;
  readonly onSearchGlobChange: (val: string) => void;
  readonly onToggleRegex: () => void;
  readonly onToggleCaseSensitive: () => void;
  readonly onSelectScope: (scope: SearchScopeMode) => void;
  readonly onSubmitSearch: (query: string, scopeOverride?: SearchScopeMode) => void;
  readonly onOpenSession: (sessionId: number) => void;
  readonly onOpenCodeHit: (hit: SearchHit) => void;
  readonly onAttachRepo: (repoId: number) => void;
  readonly onPinCodeHit: (hit: SearchHit) => void;
  readonly onAddHitToChat: (hit: SearchHit) => void;
}

export function UnifiedSearchView({
  searchQuery,
  searchGlob,
  searchRegex,
  searchCaseSensitive,
  searchScope,
  searchLoading,
  searchMeta,
  searchHits,
  historyHits,
  repoCount,
  attachedCount,
  isMultiRepoAllScope,
  focusedBranch,
  hasActiveSession,
  busy,
  onSearchQueryChange,
  onSearchGlobChange,
  onToggleRegex,
  onToggleCaseSensitive,
  onSelectScope,
  onSubmitSearch,
  onOpenSession,
  onOpenCodeHit,
  onAttachRepo,
  onPinCodeHit,
  onAddHitToChat,
}: UnifiedSearchViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: '16px 20px', gap: 10 }}>
      <form
        style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch(searchQuery);
        }}
      >
        <div className="tk-compact-field" style={{ flex: 1, minWidth: 240 }}>
          <TextField
            label="Search across repositories"
            labelHidden
            value={searchQuery}
            onValueChange={onSearchQueryChange}
            placeholder={
              searchScope === 'all_registered'
                ? `Ripgrep across all ${repoCount} registered repos… (⌘⇧F)`
                : isMultiRepoAllScope
                  ? `Ripgrep across all ${attachedCount} attached repos… (⌘⇧F)`
                  : `Ripgrep across ${focusedBranch || 'worktree'}… (⌘⇧F)`
            }
          />
        </div>
        <div className="tk-compact-field" style={{ width: 132 }}>
          <TextField
            label="Glob filter"
            labelHidden
            value={searchGlob}
            onValueChange={onSearchGlobChange}
            placeholder="glob: *.ts"
          />
        </div>
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          style={{ fontFamily: 'var(--mono)' }}
          data-active={searchRegex ? 'true' : undefined}
          onClick={onToggleRegex}
          title="Toggle regular expression mode"
        >
          .*
        </button>
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          style={{ fontFamily: 'var(--mono)' }}
          data-active={searchCaseSensitive ? 'true' : undefined}
          onClick={onToggleCaseSensitive}
          title="Toggle case-sensitive search"
        >
          Aa
        </button>
        <div className="tk-seg-track">
          <button
            type="button"
            className="tk-seg"
            data-active={searchScope === 'attached' ? 'true' : undefined}
            onClick={() => onSelectScope('attached')}
          >
            Attached ({attachedCount})
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={searchScope === 'all_registered' ? 'true' : undefined}
            onClick={() => onSelectScope('all_registered')}
          >
            All Repos ({repoCount})
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={searchScope === 'history' ? 'true' : undefined}
            onClick={() => {
              onSelectScope('history');
              if (searchQuery.trim()) onSubmitSearch(searchQuery, 'history');
            }}
          >
            History
          </button>
        </div>
        <button type="submit" className="tk-primary-cta" disabled={searchLoading || !searchQuery.trim() || !hasActiveSession}>
          {searchLoading ? 'Searching…' : 'Search'}
        </button>
      </form>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-muted)' }}>
        <span>
          {searchMeta
            ? `${searchMeta.total} match(es) across ${searchMeta.label}${searchMeta.truncated ? ' (truncated)' : ''}`
            : 'Ripgrep-powered code search across attached/all repos, or unified history across sessions, transcripts, comments & terminals.'}
        </span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {['createWorktreeSandbox', 'defineCommand', 'session_workspace'].map((q) => (
            <button
              key={q}
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ fontFamily: 'var(--mono)' }}
              onClick={() => {
                onSearchQueryChange(q);
                onSubmitSearch(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {!searchMeta && searchHits.length === 0 && historyHits.length === 0 ? (
          <div
            style={{
              marginTop: 18,
              border: '1px solid var(--line)',
              borderRadius: 10,
              background: 'var(--surface)',
              padding: '22px 24px',
              maxWidth: 640,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <strong style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                Search code, diffs &amp; session transcripts
              </strong>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                Run instant ripgrep queries across {attachedCount} attached worktree(s) or all {repoCount} registered repositories, or switch to History to search past prompts, agent turns, and terminal logs.
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8 }}>
              {[
                { label: 'Worktree sandbox', query: 'createWorktreeSandbox', desc: 'Git worktree isolation' },
                { label: 'Command handlers', query: 'defineCommand', desc: 'Server actions & hooks' },
                { label: 'Workspace links', query: 'session_workspace', desc: 'Multi-repo bindings' },
              ].map((item) => (
                <button
                  key={item.query}
                  type="button"
                  className="tk-welcome-chip"
                  style={{ padding: '8px 10px' }}
                  onClick={() => {
                    onSearchQueryChange(item.query);
                    onSubmitSearch(item.query);
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>{item.label}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--accent)' }}>{item.query}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{item.desc}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'var(--ink-muted)', paddingTop: 4, borderTop: '1px solid var(--line)' }}>
              <span><span className="tk-kbd">↵</span> Run search</span>
              <span><span className="tk-kbd">⌘P</span> Quick-open file</span>
              <span><span className="tk-kbd">⌘⇧F</span> Toggle code search</span>
            </div>
          </div>
        ) : searchScope === 'history'
          ? historyHits.map((hh, idx) => (
              <div
                key={`${hh.kind}:${hh.id}:${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 12px',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                }}
              >
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontFamily: 'var(--mono)',
                        padding: '1px 5px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--line)',
                        color: 'var(--accent)',
                        textTransform: 'uppercase',
                      }}
                    >
                      {hh.kind}
                    </span>
                    <strong style={{ fontSize: 12, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {hh.title}
                    </strong>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hh.snippet}
                  </span>
                </div>
                {hh.sessionId && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => onOpenSession(hh.sessionId!)}
                  >
                    Open Session
                  </button>
                )}
              </div>
            ))
          : searchHits.map((hit, idx) => (
              <div
                key={`${hit.workspaceId}:${hit.path}:${hit.line}:${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 12px',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                }}
              >
                <button
                  type="button"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: 'none',
                    background: 'transparent',
                    textAlign: 'left',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                  onClick={() => onOpenCodeHit(hit)}
                >
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 12, fontWeight: 600, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>[{hit.repoAlias}] {hit.path}:{hit.line}</span>
                    {hit.attached === false && (
                      <span style={{ fontSize: 10, padding: '0 5px', border: '1px solid var(--line)', borderRadius: 'var(--radius)', color: 'var(--ink-muted)' }}>
                        unattached
                      </span>
                    )}
                  </span>
                  <code style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hit.preview}
                  </code>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {hit.attached === false && hit.repositoryId && hasActiveSession && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ color: 'var(--accent)', fontWeight: 600 }}
                      disabled={busy}
                      onClick={() => onAttachRepo(hit.repositoryId!)}
                    >
                      Attach Repo
                    </button>
                  )}
                  {hasActiveSession && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() => onPinCodeHit(hit)}
                      title="Pin live file slice around this match into session context"
                    >
                      Pin
                    </button>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => onAddHitToChat(hit)}
                  >
                    + Chat
                  </button>
                </div>
              </div>
            ))}
      </div>
    </div>
  );
}
