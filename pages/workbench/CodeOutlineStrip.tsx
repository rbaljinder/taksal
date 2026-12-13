import { shortcut } from './desktopLayout.ts';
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

import type { DiagnosticItemView } from './DiagnosticsStrip.tsx';
import { stepDiagnosticCursor } from './editorTabsHelpers.ts';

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
  autoInlineSuggest = true,
  onToggleAutoInlineSuggest,
  inlineCompletion,
  onRequestInlineComplete,
  onAcceptInlineComplete,
  onDismissInlineComplete,
  fileDiagnostics = [],
  onFixFileDiagnostics,
  onQuickFixDiagnostic,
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
  readonly autoInlineSuggest?: boolean;
  readonly onToggleAutoInlineSuggest?: () => void;
  readonly inlineCompletion?: InlineCompletionUi | null;
  readonly onRequestInlineComplete?: () => void;
  readonly onAcceptInlineComplete?: (insertText: string) => void;
  readonly onDismissInlineComplete?: () => void;
  readonly fileDiagnostics?: readonly DiagnosticItemView[];
  readonly onFixFileDiagnostics?: () => void;
  readonly onQuickFixDiagnostic?: (diag: DiagnosticItemView) => void;
}) {
  const symbols = useMemo(() => extractCodeOutlineSymbols(content, 20), [content]);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [diagIdx, setDiagIdx] = useState(0);
  const diagErrors = useMemo(() => fileDiagnostics.filter((d) => d.severity === 'error').length, [fileDiagnostics]);
  const diagWarnings = useMemo(() => fileDiagnostics.filter((d) => d.severity !== 'error').length, [fileDiagnostics]);
  const activeDiag = fileDiagnostics.length > 0 ? fileDiagnostics[Math.min(diagIdx, fileDiagnostics.length - 1)] : null;
  if (symbols.length === 0 && !editing && fileDiagnostics.length === 0) return null;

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
            title="Suggest symbol-index or structural inline Tab completion (Alt+\\)"
          >
            Tab Suggest
          </button>
        )}
        {editing && onToggleAutoInlineSuggest && (
          <button
            type="button"
            className="tk-ghost tk-ghost-xs"
            data-active={autoInlineSuggest ? 'true' : undefined}
            style={{ fontSize: 10, flexShrink: 0 }}
            onClick={onToggleAutoInlineSuggest}
            title="Automatically surface live ghost-text Tab suggestions as you edit"
          >
            <span
              className="tk-dot"
              style={{ background: autoInlineSuggest ? 'var(--status-good)' : 'var(--line-strong)' }}
            />
            Auto-Tab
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
        <span
          style={{
            marginLeft: 'auto',
            fontSize: 10,
            fontFamily: 'var(--mono)',
            color: 'var(--ink-muted)',
            opacity: 0.8,
            flexShrink: 0,
          }}
          title={shortcut('⌘Click a symbol for its definition · ⌘⇧Click to find references')}
        >
          {shortcut('⌘Click for definition')}
        </span>
      </div>
      {fileDiagnostics.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '5px 10px',
            borderBottom: '1px solid var(--line)',
            background:
              diagErrors > 0
                ? 'color-mix(in srgb, var(--status-critical) 7%, var(--surface))'
                : 'color-mix(in srgb, var(--status-warning) 8%, var(--surface))',
            fontSize: 11,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0, flex: 1 }}>
            <span
              className="tk-badge tk-num"
              style={{
                fontSize: 10,
                fontFamily: 'var(--mono)',
                fontWeight: 600,
                color: diagErrors > 0 ? 'var(--status-critical)' : 'var(--status-warning)',
              }}
            >
              LSP · {diagErrors} err · {diagWarnings} warn
            </span>
            {fileDiagnostics.length > 1 && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ height: 20, padding: '0 5px', fontSize: 10 }}
                  onClick={() => setDiagIdx((i) => stepDiagnosticCursor(fileDiagnostics.length, i, 'prev'))}
                  title="Previous diagnostic"
                >
                  ↑
                </button>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-muted)' }}>
                  {Math.min(diagIdx, fileDiagnostics.length - 1) + 1}/{fileDiagnostics.length}
                </span>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ height: 20, padding: '0 5px', fontSize: 10 }}
                  onClick={() => setDiagIdx((i) => stepDiagnosticCursor(fileDiagnostics.length, i, 'next'))}
                  title="Next diagnostic"
                >
                  ↓
                </button>
              </div>
            )}
            {activeDiag && (
              <span
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 10.5,
                  color: 'var(--ink)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: 420,
                }}
                title={`Line ${activeDiag.line}: ${activeDiag.message}`}
              >
                <strong style={{ color: activeDiag.severity === 'error' ? 'var(--status-critical)' : 'var(--status-warning)' }}>
                  L{activeDiag.line}
                </strong>{' '}
                {activeDiag.message}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            {activeDiag && onQuickFixDiagnostic && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 10.5, height: 22, padding: '0 8px', color: 'var(--accent)', fontWeight: 600 }}
                onClick={() => onQuickFixDiagnostic(activeDiag)}
                title={shortcut('Open Inline Edit (⌘I) with this diagnostic')}
              >
                {shortcut('Quick Fix (⌘I)')}
              </button>
            )}
            {onFixFileDiagnostics && (
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 10.5, height: 22, padding: '0 8px', flexShrink: 0 }}
                onClick={onFixFileDiagnostics}
              >
                Fix with Agent →
              </button>
            )}
          </div>
        </div>
      )}
      {editing && inlineCompletion && inlineCompletion.insertText && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'color-mix(in srgb, var(--accent) 7%, var(--raised))',
            fontSize: 11,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
            <span
              className="tk-badge"
              style={{
                fontSize: 9.5,
                fontFamily: 'var(--mono)',
                color: 'var(--status-good)',
                flexShrink: 0,
              }}
            >
              {inlineCompletion.label}
            </span>
            <code
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 11,
                color: 'var(--ink-muted)',
                fontStyle: 'italic',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {inlineCompletion.insertText.replace(/\n/g, ' ↵ ')}
            </code>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            {onAcceptInlineComplete && (
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '1px 8px', height: 22, fontSize: 10.5 }}
                onClick={() => onAcceptInlineComplete(inlineCompletion.insertText)}
              >
                Accept (Tab)
              </button>
            )}
            {onDismissInlineComplete && (
              <button type="button" className="tk-ghost tk-ghost-xs" onClick={onDismissInlineComplete} title="Dismiss (Esc)">
                Esc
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
