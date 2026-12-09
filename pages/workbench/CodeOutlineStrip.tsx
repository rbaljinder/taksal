/**
 * Lightweight Client Code Symbol Outline Strip (`pages/workbench/CodeOutlineStrip.tsx`).
 *
 * Wave 28: Extracts functions, classes, interfaces, types, and exported declarations
 * directly from the active Code pane file so developers can scan file structure and
 * 1-click Find References across the worktree.
 */
import { useMemo } from 'react';
import { extractCodeOutlineSymbols } from '../workbenchHelpers.ts';

export function CodeOutlineStrip({
  content,
  onFindReferences,
}: {
  readonly content: string;
  readonly onFindReferences: (symbolName: string) => void;
}) {
  const symbols = useMemo(() => extractCodeOutlineSymbols(content, 20), [content]);
  if (symbols.length === 0) return null;

  return (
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
          onClick={() => onFindReferences(sym.name)}
          title={`Line ${sym.line} · Click to find all worktree references to ${sym.name}`}
        >
          <span style={{ color: 'var(--accent)', opacity: 0.85 }}>{sym.kind}</span>
          <span>{sym.name}</span>
          <span style={{ color: 'var(--ink-muted)' }}>:{sym.line}</span>
        </button>
      ))}
    </div>
  );
}
