/**
 * Lightweight Client Code Symbol Outline Strip (`pages/workbench/CodeOutlineStrip.tsx`).
 *
 * Wave 28: Extracts functions, classes, interfaces, types, and exported declarations
 * directly from the active Code pane file so developers can scan file structure and
 * 1-click Find References across the worktree.
 */
import { useMemo, useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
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

export interface SymbolRenamePreviewUi {
  readonly oldName: string;
  readonly newName: string;
  readonly filesAffected: number;
  readonly totalOccurrences: number;
  readonly hunks: readonly { readonly path: string; readonly line: number; readonly before: string; readonly after: string }[];
  readonly applied: boolean;
}

export interface InlineCompletionUi {
  readonly insertText: string;
  readonly label: string;
  readonly source: 'symbol-index' | 'structural-heuristic';
}

export function CodeOutlineStrip({
  content,
  onFindReferences,
  onInspectSymbol,
  inspectedSymbol,
  inspectLoading,
  onClearInspected,
  onJumpToDefinition,
  renamePreview,
  onPreviewRename,
  onApplyRename,
  editing = false,
  inlineCompletion,
  onRequestInlineComplete,
  onAcceptInlineComplete,
  onDismissInlineComplete,
}: {
  readonly content: string;
  readonly onFindReferences: (symbolName: string) => void;
  readonly onInspectSymbol?: (symbolName: string) => void;
  readonly inspectedSymbol?: SymbolDefinitionUi | null;
  readonly inspectLoading?: boolean;
  readonly onClearInspected?: () => void;
  readonly onJumpToDefinition?: (path: string, line: number) => void;
  readonly renamePreview?: SymbolRenamePreviewUi | null;
  readonly onPreviewRename?: (oldName: string, newName: string) => void;
  readonly onApplyRename?: (oldName: string, newName: string) => void;
  readonly editing?: boolean;
  readonly inlineCompletion?: InlineCompletionUi | null;
  readonly onRequestInlineComplete?: () => void;
  readonly onAcceptInlineComplete?: (insertText: string) => void;
  readonly onDismissInlineComplete?: () => void;
}) {
  const symbols = useMemo(() => extractCodeOutlineSymbols(content, 20), [content]);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  if (symbols.length === 0 && !editing) return null;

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
        {editing && onRequestInlineComplete && (
          <button
            type="button"
            className="tk-ghost tk-ghost-xs"
            style={{ color: 'var(--accent)', fontWeight: 600, flexShrink: 0 }}
            onClick={onRequestInlineComplete}
            title="Suggest symbol-index or structural inline Tab completion at end of draft"
          >
            Tab Suggest
          </button>
        )}
        {symbols.map((sym) => (
          <button
            key={`${sym.kind}-${sym.name}-${sym.line}`}
            type="button"
            className="tk-ghost tk-ghost-xs"
            style={{ fontFamily: 'var(--mono)', fontSize: 10.5, flexShrink: 0 }}
            data-active={inspectedSymbol?.name === sym.name ? 'true' : undefined}
            onClick={() => {
              setRenameOpen(false);
              setRenameDraft(sym.name);
              if (onInspectSymbol) onInspectSymbol(sym.name);
              else onFindReferences(sym.name);
            }}
            title={`Line ${sym.line} · Click for Hover Signature, Go-to-Definition, Callers & Rename`}
          >
            <span style={{ color: 'var(--accent)', opacity: 0.85 }}>{sym.kind}</span>
            <span>{sym.name}</span>
            <span style={{ color: 'var(--ink-muted)' }}>:{sym.line}</span>
          </button>
        ))}
      </div>
      {editing && inlineCompletion && inlineCompletion.insertText && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '5px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--status-good)', flexShrink: 0 }}>
              {inlineCompletion.label}
            </span>
            <code
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                color: 'var(--ink-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {inlineCompletion.insertText.replace(/\n/g, ' ↵ ')}
            </code>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {onAcceptInlineComplete && (
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '1px 8px', fontSize: 10.5 }}
                onClick={() => onAcceptInlineComplete(inlineCompletion.insertText)}
              >
                Insert (Tab)
              </button>
            )}
            {onDismissInlineComplete && (
              <button type="button" className="tk-ghost tk-ghost-xs" onClick={onDismissInlineComplete}>
                ×
              </button>
            )}
          </div>
        </div>
      )}
      {(inspectLoading || inspectedSymbol) && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '7px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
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
                  {onPreviewRename && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      data-active={renameOpen ? 'true' : undefined}
                      onClick={() => {
                        setRenameDraft(inspectedSymbol.name);
                        setRenameOpen((v) => !v);
                      }}
                    >
                      Rename
                    </button>
                  )}
                  {onClearInspected && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      onClick={() => {
                        setRenameOpen(false);
                        onClearInspected();
                      }}
                      title="Close hover intelligence"
                    >
                      ×
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </div>
          {renameOpen && inspectedSymbol && onPreviewRename && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid var(--line)' }}>
              <div className="tk-compact-field" style={{ width: 200 }}>
                <TextField
                  label="New symbol name"
                  labelHidden
                  value={renameDraft}
                  onValueChange={setRenameDraft}
                  placeholder={`Rename ${inspectedSymbol.name}…`}
                />
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-xs"
                disabled={!renameDraft.trim() || renameDraft.trim() === inspectedSymbol.name}
                onClick={() => onPreviewRename(inspectedSymbol.name, renameDraft.trim())}
              >
                Preview Rename
              </button>
              {renamePreview && renamePreview.oldName === inspectedSymbol.name && (
                <>
                  <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {renamePreview.totalOccurrences} hit(s) across {renamePreview.filesAffected} file(s)
                  </span>
                  {onApplyRename && renamePreview.filesAffected > 0 && (
                    <button
                      type="button"
                      className="tk-primary-cta"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => {
                        onApplyRename(renamePreview.oldName, renamePreview.newName);
                        setRenameOpen(false);
                      }}
                    >
                      Apply Rename
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
