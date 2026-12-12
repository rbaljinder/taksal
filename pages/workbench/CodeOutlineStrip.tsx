/**
 * Lightweight Client Code Symbol Outline Strip (`pages/workbench/CodeOutlineStrip.tsx`).
 *
 * Wave 28: Extracts functions, classes, interfaces, types, and exported declarations
 * directly from the active Code pane file so developers can scan file structure and
 * 1-click Find References across the worktree.
 */
import { useMemo } from 'react';
import { extractCodeOutlineSymbols } from '../workbenchHelpers.ts';

export interface SymbolDefinitionUi {
  readonly name: string;
  readonly kind: string;
  readonly path: string;
  readonly line: number;
  readonly exported: boolean;
  readonly signature: string;
  readonly doc?: string;
  readonly importedBy: readonly string[];
  readonly priority: 'direct_import' | 'exported' | 'local';
}

export function CodeOutlineStrip({
  content,
  onFindReferences,
  onInspectSymbol,
  inspectedSymbol,
  inspectLoading,
  onClearInspected,
  onJumpToDefinition,
}: {
  readonly content: string;
  readonly onFindReferences: (symbolName: string) => void;
  readonly onInspectSymbol?: (symbolName: string) => void;
  readonly inspectedSymbol?: SymbolDefinitionUi | null;
  readonly inspectLoading?: boolean;
  readonly onClearInspected?: () => void;
  readonly onJumpToDefinition?: (path: string, line: number) => void;
}) {
  const symbols = useMemo(() => extractCodeOutlineSymbols(content, 20), [content]);
  if (symbols.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '4px 10px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--surface)',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: 10,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            color: 'var(--ink-muted)',
            flexShrink: 0,
          }}
        >
          Outline ({symbols.length})
        </span>
        {symbols.map((sym) => (
          <button
            key={`${sym.kind}-${sym.name}-${sym.line}`}
            type="button"
            className="tk-ghost tk-ghost-xs"
            style={{ fontFamily: 'var(--mono)', fontSize: 10.5, flexShrink: 0 }}
            data-active={inspectedSymbol?.name === sym.name ? 'true' : undefined}
            onClick={() => (onInspectSymbol ? onInspectSymbol(sym.name) : onFindReferences(sym.name))}
            title={`Line ${sym.line} · Click for Hover Signature, Go-to-Definition & Callers`}
          >
            <span style={{ color: 'var(--accent)', opacity: 0.85 }}>{sym.kind}</span>
            <span>{sym.name}</span>
            <span style={{ color: 'var(--ink-muted)' }}>:{sym.line}</span>
          </button>
        ))}
      </div>
      {(inspectLoading || inspectedSymbol) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '7px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11.5,
            flexWrap: 'wrap',
          }}
        >
          {inspectLoading ? (
            <span style={{ color: 'var(--ink-muted)' }}>Resolving symbol definition &amp; caller graph…</span>
          ) : inspectedSymbol ? (
            <>
              <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, fontWeight: 600, color: 'var(--accent)' }}>
                    {inspectedSymbol.kind} {inspectedSymbol.name}
                  </span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {inspectedSymbol.path}:{inspectedSymbol.line}
                  </span>
                  <span
                    style={{
                      fontSize: 10,
                      padding: '0 5px',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--line)',
                      color: 'var(--status-good)',
                    }}
                  >
                    {inspectedSymbol.exported ? 'exported' : 'local'}
                  </span>
                  {inspectedSymbol.importedBy.length > 0 && (
                    <span
                      style={{
                        fontSize: 10,
                        padding: '0 5px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink-muted)',
                      }}
                      title={`Imported by: ${inspectedSymbol.importedBy.join(', ')}`}
                    >
                      imported by {inspectedSymbol.importedBy.length}
                    </span>
                  )}
                </div>
                <code style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {inspectedSymbol.signature}
                </code>
                {inspectedSymbol.doc && (
                  <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{inspectedSymbol.doc}</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                {onJumpToDefinition && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => onJumpToDefinition(inspectedSymbol.path, inspectedSymbol.line)}
                  >
                    Jump to Def
                  </button>
                )}
                <button
                  type="button"
                  className="tk-ghost tk-ghost-xs"
                  onClick={() => onFindReferences(inspectedSymbol.name)}
                >
                  Find Refs
                </button>
                {onClearInspected && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={onClearInspected}
                    title="Close hover intelligence"
                  >
                    ×
                  </button>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
