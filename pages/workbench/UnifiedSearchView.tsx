import { useEffect, useRef, useState } from 'react';
import { shortcut } from './desktopLayout.ts';
/**
 * Unified Cross-Repo Ripgrep & Session History Search View (`pages/workbench/UnifiedSearchView.tsx`).
 *
 * Triggered by `⌘⇧F` or the Top Bar search button.
 */
import { TextField } from '@mistriwork/mistri/page';
import type { SearchHit } from './uiPrimitives.tsx';

export type SearchScopeMode = 'attached' | 'all_registered' | 'semantic' | 'history';

export interface UnifiedHistoryHit {
  readonly kind: string;
  readonly id: number;
  readonly sessionId: number | null;
  readonly title: string;
  readonly snippet: string;
}

export interface SemanticHitUi {
  readonly path: string;
  readonly score: number;
  readonly line: number;
  readonly matchedSymbols: readonly {
    readonly name: string;
    readonly kind: string;
    readonly line: number;
    readonly signature: string;
  }[];
  readonly imports: readonly string[];
  readonly importedBy: readonly string[];
  readonly snippet: string;
}

export interface SemanticIndexStatsUi {
  readonly filesIndexed: number;
  readonly cachedHits: number;
  readonly reparsed: number;
  readonly totalSymbols: number;
  readonly totalEdges: number;
  readonly durationMs: number;
}

export interface UnifiedSearchViewProps {
  readonly searchQuery: string;
  readonly searchGlob: string;
  readonly searchRegex: boolean;
  readonly searchCaseSensitive: boolean;
  readonly searchScope: SearchScopeMode;
  readonly searchLoading: boolean;
  readonly searchMeta: { readonly total: number; readonly label: string; readonly truncated: boolean } | null;
  readonly readPreview: (hit: SearchHit) => Promise<string | undefined>;
  readonly searchHits: readonly SearchHit[];
  readonly historyHits: readonly UnifiedHistoryHit[];
  readonly semanticHits?: readonly SemanticHitUi[];
  readonly semanticStats?: SemanticIndexStatsUi | null;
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
  readonly onOpenSemanticHit?: (hit: SemanticHitUi) => void;
  readonly onPinSemanticHit?: (hit: SemanticHitUi) => void;
  readonly onAddSemanticHitToChat?: (hit: SemanticHitUi) => void;
}

export function UnifiedSearchView({
  searchQuery,
  searchGlob,
  searchRegex,
  searchCaseSensitive,
  searchScope,
  searchLoading,
  searchMeta,
  readPreview,
  searchHits,
  historyHits,
  semanticHits = [],
  semanticStats,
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
  onOpenSemanticHit,
  onPinSemanticHit,
  onAddSemanticHitToChat,
}: UnifiedSearchViewProps) {
  const [selection, setSelection] = useState<SearchHit>();
  const selected = searchScope === 'attached' || searchScope === 'all_registered'
    ? (selection && searchHits.includes(selection) ? selection : searchHits[0]) : undefined;
  const [preview, setPreview] = useState<{ hit: SearchHit; lines?: string[] }>();
  const reader = useRef(readPreview);
  reader.current = readPreview;
  useEffect(() => {
    if (!selected || !selected.workspaceId || selected.attached === false) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const text = await reader.current(selected).catch(() => undefined);
      if (!cancelled) setPreview({ hit: selected, lines: text?.split(/\r?\n/) });
    }, 120);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [selected]);
  const firstLine = Math.max(1, (selected?.line ?? 1) - 10);
  const lines = preview?.hit === selected ? preview?.lines : undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: '16px 20px', gap: 12 }}>
      <form
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          maxWidth: 1150,
          padding: '9px 11px',
          borderRadius: 10,
          border: '1px solid var(--line)',
          background: 'var(--surface)',
        }}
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
              searchScope === 'semantic'
                ? '@codebase conceptual query (BM25 + symbols + import graph)…'
                : searchScope === 'all_registered'
                  ? `Ripgrep across all ${repoCount} registered repos… (${shortcut('⌘⇧F')})`
                  : isMultiRepoAllScope
                    ? `Ripgrep across all ${attachedCount} attached repos… (${shortcut('⌘⇧F')})`
                    : `Ripgrep across ${focusedBranch || 'worktree'}… (${shortcut('⌘⇧F')})`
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
            data-active={searchScope === 'semantic' ? 'true' : undefined}
            onClick={() => {
              onSelectScope('semantic');
              if (searchQuery.trim()) onSubmitSearch(searchQuery, 'semantic');
            }}
          >
            Semantic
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

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', maxWidth: 1150, fontSize: 11.5, color: 'var(--ink-muted)' }}>
        <span className="tk-num">
          {searchScope === 'semantic' && semanticStats
            ? `${semanticHits.length} ranked file(s) · ${semanticStats.filesIndexed} indexed · ${semanticStats.totalSymbols} symbols · ${semanticStats.totalEdges} import edges (${semanticStats.durationMs}ms)`
            : searchMeta
              ? `${searchMeta.total} match(es) across ${searchMeta.label}${searchMeta.truncated ? ' (truncated)' : ''}`
              : `${attachedCount} attached worktree${attachedCount === 1 ? '' : 's'} · ${repoCount} registered repo${repoCount === 1 ? '' : 's'}`}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)', opacity: 0.75 }}>Quick:</span>
          {(searchScope === 'semantic'
            ? ['merge queue conflict probe', 'pty ghostty terminal snapshot', 'worktree docker sandbox']
            : ['createWorktreeSandbox', 'defineCommand', 'session_workspace']
          ).map((q) => (
            <button
              key={q}
              type="button"
              className="tk-ghost tk-ghost-xs"
              style={{ fontFamily: 'var(--mono)', fontSize: 11 }}
              onClick={() => {
                onSearchQueryChange(q);
                onSubmitSearch(q, searchScope);
              }}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="tk-search-results">
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {!searchMeta && searchHits.length === 0 && historyHits.length === 0 && semanticHits.length === 0 ? (
          <div
            style={{
              marginTop: 6,
              border: '1px solid var(--line)',
              borderRadius: 10,
              background: 'var(--surface)',
              boxShadow: 'var(--tk-shadow-sm)',
              padding: '20px 22px',
              maxWidth: 1150,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <strong style={{ fontSize: 14.5, fontWeight: 620, letterSpacing: '-0.018em', color: 'var(--ink)' }}>
                Search code, symbols &amp; session transcripts
              </strong>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.48 }}>
                Ripgrep across attached or registered repos, Semantic BM25 + import-graph ranking, or unified session history.
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
              {[
                { label: 'Semantic · Merge Queue', query: 'merge queue conflict probe', desc: 'BM25 + import centrality', scope: 'semantic' as const },
                { label: 'Semantic · PTY Ghostty', query: 'pty ghostty terminal snapshot', desc: 'VT100 terminal engine', scope: 'semantic' as const },
                { label: 'Ripgrep · Commands', query: 'defineCommand', desc: 'Server actions & hooks', scope: 'attached' as const },
              ].map((item) => (
                <button
                  key={item.query}
                  type="button"
                  className="tk-welcome-chip"
                  style={{ padding: '9px 11px', gap: 3 }}
                  onClick={() => {
                    onSelectScope(item.scope);
                    onSearchQueryChange(item.query);
                    onSubmitSearch(item.query, item.scope);
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 620, letterSpacing: '-0.01em', color: 'var(--ink)' }}>{item.label}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)' }}>{item.query}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{item.desc}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 11, color: 'var(--ink-muted)', paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <span><span className="tk-kbd">↵</span> Run search</span>
              <span><span className="tk-kbd">{shortcut('⌘P')}</span> Quick-open file</span>
              <span><span className="tk-kbd">{shortcut('⌘⇧F')}</span> Toggle code search</span>
            </div>
          </div>
        ) : searchScope === 'semantic'
          ? semanticHits.length === 0
            ? (
                <div style={{ padding: '18px 14px', fontSize: 12, color: 'var(--ink-muted)' }}>
                  No semantic matches yet. Enter a natural-language concept (e.g. &ldquo;worktree merge conflict probe&rdquo;) and press Enter.
                </div>
              )
            : (
                <div
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    background: 'var(--surface)',
                    overflow: 'hidden',
                  }}
                >
                  {semanticHits.map((sh, idx) => (
                    <div
                      key={sh.path}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '11px 14px',
                        borderTop: idx > 0 ? '1px solid var(--line)' : 'none',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              cursor: 'pointer',
                              fontFamily: 'var(--mono)',
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--accent)',
                            }}
                            onClick={() => onOpenSemanticHit?.(sh)}
                          >
                            {sh.path}:{sh.line}
                          </button>
                          <span
                            className="tk-badge tk-num"
                            style={{
                              fontSize: 10,
                              fontFamily: 'var(--mono)',
                              color: 'var(--status-good)',
                              background: 'color-mix(in srgb, var(--status-good) 10%, var(--surface))',
                              borderColor: 'color-mix(in srgb, var(--status-good) 32%, var(--line))',
                            }}
                          >
                            BM25 {sh.score.toFixed(2)}
                          </span>
                          {sh.importedBy.length > 0 && (
                            <span
                              className="tk-badge tk-num"
                              style={{
                                fontSize: 10,
                                fontFamily: 'var(--mono)',
                                color: 'var(--ink-muted)',
                              }}
                              title={`Imported by: ${sh.importedBy.join(', ')}`}
                            >
                              imported by {sh.importedBy.length}
                            </span>
                          )}
                          {sh.imports.length > 0 && (
                            <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                              → {sh.imports.length} dep(s)
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                          {sh.snippet}
                        </span>
                        {sh.matchedSymbols.length > 0 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {sh.matchedSymbols.slice(0, 4).map((sym) => (
                              <span
                                key={`${sym.kind}:${sym.name}:${sym.line}`}
                                className="tk-badge"
                                style={{
                                  fontFamily: 'var(--mono)',
                                  fontSize: 10.5,
                                  color: 'var(--ink)',
                                }}
                                title={sym.signature}
                              >
                                <span style={{ color: 'var(--accent)' }}>{sym.kind}</span> {sym.name}:{sym.line}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        {onOpenSemanticHit && (
                          <button
                            type="button"
                            className="tk-btn-secondary"
                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                            onClick={() => onOpenSemanticHit(sh)}
                          >
                            Open
                          </button>
                        )}
                        {hasActiveSession && onPinSemanticHit && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            disabled={busy}
                            onClick={() => onPinSemanticHit(sh)}
                          >
                            Pin
                          </button>
                        )}
                        {onAddSemanticHitToChat && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            onClick={() => onAddSemanticHitToChat(sh)}
                          >
                            + Chat
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
          : searchScope === 'history'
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
          : !searchHits.length ? <p role="status">{searchLoading ? 'Searching…' : 'No matching lines. Try a different scope or file pattern.'}</p>
          : searchHits.map((hit, idx) => (
              <div
                className={hit === selected ? "tk-current-hit" : undefined}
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
                  data-search-result={idx}
                  aria-pressed={hit === selected}
                  onFocus={() => setSelection(hit)}
                  onClick={() => setSelection(hit)}
                  onDoubleClick={() => onOpenCodeHit(hit)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); onOpenCodeHit(hit); return; }
                    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
                    e.preventDefault();
                    const next = idx + (e.key === 'ArrowDown' ? 1 : -1);
                    document.querySelector<HTMLElement>(`[data-search-result="${next}"]`)?.focus();
                  }}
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
      {selected && <aside className="tk-code-preview" aria-label="Search preview">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ overflowWrap: 'anywhere' }}>{selected.repoAlias} · {selected.path}:{selected.line}</strong>
          <button type="button" className="tk-primary-cta" style={{ flexShrink: 0 }}
            disabled={selected.attached === false || !selected.workspaceId}
            onClick={() => onOpenCodeHit(selected)}>Open file</button>
        </div>
        <p>{selected.attached === false ? 'Attach this repository for full context.' : preview?.hit !== selected && selected.workspaceId
          ? 'Loading source…' : lines?.[selected.line - 1] === undefined ? 'Source unavailable. Showing the matching excerpt.' : '↑ ↓ Select a result · Enter opens the file'}</p>
        <pre>{lines?.[selected.line - 1] === undefined ? selected.preview :
          lines.slice(firstLine - 1, selected.line + 10).map((line, i) =>
            <span key={i} data-current={i + firstLine === selected.line}>{String(i + firstLine).padStart(5)}   {line}{'\n'}</span>)}</pre>
      </aside>}
      </div>
    </div>
  );
}
