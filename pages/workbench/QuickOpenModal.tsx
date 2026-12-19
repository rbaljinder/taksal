import { useMemo, useState } from 'react';
import { shortcut } from './desktopLayout.ts';
import { DialogLayer } from './DialogLayer.tsx';
/**
 * Quick-Open File & Symbol Modal (`⌘P` / `⌘⇧P` `@` Go-to-Symbol) extracted from `pages/workbench.page.tsx`.
 */
import { TextField } from '@mistriwork/mistri/page';
import { UiIcon } from './uiPrimitives.tsx';

export interface QuickOpenSymbolItem {
  readonly workspaceId: number;
  readonly repoAlias: string;
  readonly path: string;
  readonly name: string;
  readonly kind: string;
  readonly line: number;
}

export interface QuickOpenFileItem {
  readonly workspaceId: number;
  readonly repoAlias: string;
  readonly path: string;
}

export interface QuickOpenModalProps {
  readonly query: string;
  readonly symbols: readonly QuickOpenSymbolItem[];
  readonly files: readonly QuickOpenFileItem[];
  readonly busy: boolean;
  readonly onQueryChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onOpenTarget: (workspaceId: number, path: string) => void;
  readonly onPinContext: (payload: { kind: string; ref: string; title: string; enabled: boolean }) => void;
}

export function QuickOpenModal({
  query,
  symbols,
  files,
  busy,
  onQueryChange,
  onClose,
  onOpenTarget,
  onPinContext,
}: QuickOpenModalProps) {
  const [kindFilter, setKindFilter] = useState<string>('all');
  const symbolOnly = query.trimStart().startsWith('@');
  const cleanNeedle = (symbolOnly ? query.trimStart().slice(1) : query).trim().toLowerCase();

  const filteredSymbols = useMemo(() => {
    return symbols.filter((sym) => {
      if (kindFilter !== 'all' && sym.kind.toLowerCase() !== kindFilter) return false;
      if (!cleanNeedle) return true;
      return (
        sym.name.toLowerCase().includes(cleanNeedle) ||
        sym.path.toLowerCase().includes(cleanNeedle) ||
        sym.kind.toLowerCase().includes(cleanNeedle)
      );
    });
  }, [symbols, kindFilter, cleanNeedle]);

  return (
    <DialogLayer title="Quick open file or symbol" onDismiss={onClose}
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
        aria-label="Quick-Open File or Symbol"
        className="tk-modal-card"
        style={{
          width: 'min(580px, 94vw)',
          maxHeight: '80vh',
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
          <strong style={{ fontSize: 13.5, color: 'var(--ink)' }}>
            {shortcut(symbolOnly ? 'Go-to-Symbol (@ · ⌘⇧P)' : 'Quick-Open File or Symbol (⌘P)')}
          </strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={symbolOnly ? 'true' : undefined}
              onClick={() => onQueryChange(symbolOnly ? cleanNeedle : `@${cleanNeedle}`)}
              title="Toggle @ symbols-only mode"
            >
              @ Symbols
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close Quick-Open">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>
        <div className="tk-compact-field">
          <TextField
            label="Filter files and symbols"
            labelHidden
            value={query}
            onValueChange={onQueryChange}
            placeholder="Type a file path, or prefix with @ to filter functions, types & classes…"
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {(['all', 'function', 'type', 'interface', 'class', 'const'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className="tk-ghost tk-ghost-xs"
              data-active={kindFilter === k ? 'true' : undefined}
              onClick={() => setKindFilter(k)}
              style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}
            >
              {k === 'all' ? 'All Kinds' : k}
            </button>
          ))}
        </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '56vh', overflow: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Symbols ({filteredSymbols.length})
          </div>
          {filteredSymbols.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '2px 0' }}>
              No matching symbols.
            </div>
          ) : (
            filteredSymbols.slice(0, 18).map((sym, idx) => (
              <div
                key={`${sym.workspaceId}:${sym.path}:${sym.line}:${sym.name}:${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--line)',
                  background: 'var(--raised)',
                  fontSize: 12,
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
                    alignItems: 'center',
                    gap: 6,
                  }}
                  onClick={() => onOpenTarget(sym.workspaceId, sym.path)}
                >
                  <span
                    style={{
                      fontSize: 10,
                      fontFamily: 'var(--mono)',
                      padding: '1px 5px',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                      color: 'var(--accent)',
                      flexShrink: 0,
                    }}
                  >
                    {sym.kind}
                  </span>
                  <strong style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--ink)' }}>
                    {sym.name}
                  </strong>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {sym.path}:{sym.line}
                  </span>
                </button>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() =>
                    onPinContext({
                      kind: 'file',
                      ref: `${sym.path}:${Math.max(1, sym.line - 5)}-${sym.line + 45}`,
                      title: `${sym.name} (${sym.path}:L${sym.line})`,
                      enabled: true,
                    })
                  }
                  title="Pin this symbol's code slice into live session context"
                >
                  Pin
                </button>
              </div>
            ))
          )}
        </div>

        {!symbolOnly && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Files ({files.length})
          </div>
          {files.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '2px 0' }}>
              No matching files.
            </div>
          ) : (
            files.slice(0, 24).map((f, idx) => (
              <div
                key={`${f.workspaceId}:${f.path}:${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--line)',
                  background: 'var(--surface)',
                  fontSize: 12,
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
                    fontFamily: 'var(--mono)',
                    fontSize: 11.5,
                    color: 'var(--accent)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => onOpenTarget(f.workspaceId, f.path)}
                >
                  [{f.repoAlias}] {f.path}
                </button>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() =>
                    onPinContext({
                      kind: f.path.toLowerCase().endsWith('.md') ? 'spec' : 'file',
                      ref: f.path,
                      title: f.path,
                      enabled: true,
                    })
                  }
                  title="Pin live worktree file into session context"
                >
                  Pin
                </button>
              </div>
            ))
          )}
        </div>
        )}
      </div>
      </section>
    </DialogLayer>
  );
}
