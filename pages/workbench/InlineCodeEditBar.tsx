import { shortcut } from './desktopLayout.ts';
/**
 * Floating Inline Code Edit (`⌘I`) Bar (`pages/workbench/InlineCodeEditBar.tsx`).
 *
 * Wave 78:
 * - Select a 1-indexed line range `[startLine, endLine]` directly inside the Code pane,
 *   describe a focused edit or paste a replacement snippet, preview the unified diff in place,
 *   and either Accept & Save directly to the worktree or dispatch as a scoped surgical turn.
 */
import { useMemo, useState } from 'react';
import { TextArea, TextField } from '@mistriwork/mistri/page';
import { applyLineRangeReplacement, buildInlineEditUnifiedDiff } from './editorTabsHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export interface InlineCodeEditBarProps {
  readonly path: string;
  readonly content: string;
  readonly initialStartLine?: number;
  readonly initialEndLine?: number;
  readonly initialInstruction?: string;
  readonly busy?: boolean;
  readonly onApplyInlineContent: (nextContent: string, summary: string) => void;
  readonly onDispatchScopedEdit: (prompt: string) => void;
  readonly onClose: () => void;
}

export function InlineCodeEditBar({
  path,
  content,
  initialStartLine = 1,
  initialEndLine,
  initialInstruction = '',
  busy = false,
  onApplyInlineContent,
  onDispatchScopedEdit,
  onClose,
}: InlineCodeEditBarProps) {
  const totalLines = useMemo(() => Math.max(1, content.split('\n').length), [content]);
  const [startLine, setStartLine] = useState(Math.max(1, Math.min(totalLines, initialStartLine)));
  const [endLine, setEndLine] = useState(
    Math.max(1, Math.min(totalLines, initialEndLine ?? Math.min(totalLines, initialStartLine + 12))),
  );
  const [instruction, setInstruction] = useState(initialInstruction);
  const [directMode, setDirectMode] = useState(false);
  const [diffLayout, setDiffLayout] = useState<'unified' | 'split'>('unified');
  const initialSlice = useMemo(() => {
    const lines = content.split('\n');
    return lines.slice(Math.max(0, startLine - 1), Math.min(lines.length, endLine)).join('\n');
  }, [content, startLine, endLine]);
  const [replacementText, setReplacementText] = useState(initialSlice);

  const preview = useMemo(() => {
    if (!directMode) return null;
    const applied = applyLineRangeReplacement(content, startLine, endLine, replacementText);
    return {
      nextContent: applied.nextContent,
      removedLines: applied.removedLines,
      addedLines: applied.addedLines,
      diff: buildInlineEditUnifiedDiff({
        path,
        startLine,
        removedLines: applied.removedLines,
        addedLines: applied.addedLines,
      }),
    };
  }, [directMode, content, path, startLine, endLine, replacementText]);

  const handleDispatch = () => {
    const trimmed = instruction.trim();
    if (!trimmed) return;
    const snippet = content
      .split('\n')
      .slice(Math.max(0, startLine - 1), Math.min(totalLines, endLine))
      .join('\n');
    const prompt = [
      `Inline Edit (${path}:L${startLine}-${endLine}): ${trimmed}`,
      '',
      'Target slice:',
      '```',
      snippet.slice(0, 2400),
      '```',
      '',
      'Apply a minimal, surgical edit strictly scoped to this symbol/range and keep unrelated lines intact.',
    ].join('\n');
    onDispatchScopedEdit(prompt);
    onClose();
  };

  return (
    <div
      style={{
        marginBottom: 8,
        padding: '9px 11px',
        borderRadius: 'var(--radius)',
        border: '1px solid color-mix(in srgb, var(--accent) 45%, var(--line))',
        background: 'var(--surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5 }}>
          <span style={{ fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--accent)' }}>{shortcut('⌘I Inline Edit')}</span>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>{path}</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--ink-muted)' }}>
            <span>L</span>
            <div className="tk-compact-field" style={{ width: 54 }}>
              <TextField
                label="Inline edit start line"
                labelHidden
                value={String(startLine)}
                onValueChange={(val) => {
                  const v = Math.max(1, Math.min(totalLines, Number(val) || 1));
                  setStartLine(v);
                  if (endLine < v) setEndLine(v);
                }}
              />
            </div>
            <span>–</span>
            <div className="tk-compact-field" style={{ width: 54 }}>
              <TextField
                label="Inline edit end line"
                labelHidden
                value={String(endLine)}
                onValueChange={(val) =>
                  setEndLine(Math.max(startLine, Math.min(totalLines, Number(val) || startLine)))
                }
              />
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {directMode && (
            <div className="tk-seg-track" style={{ height: 24 }}>
              <button
                type="button"
                className="tk-seg"
                data-active={diffLayout === 'unified' ? 'true' : undefined}
                onClick={() => setDiffLayout('unified')}
                style={{ fontSize: 10.5, padding: '0 7px' }}
              >
                Unified
              </button>
              <button
                type="button"
                className="tk-seg"
                data-active={diffLayout === 'split' ? 'true' : undefined}
                onClick={() => setDiffLayout('split')}
                style={{ fontSize: 10.5, padding: '0 7px' }}
              >
                Split
              </button>
            </div>
          )}
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={() => {
              if (!directMode) setReplacementText(initialSlice);
              setDirectMode((v) => !v);
            }}
          >
            {directMode ? 'Prompt Mode' : 'Direct Diff Patch'}
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" aria-label="Close Inline Edit" onClick={onClose}>
            <UiIcon name="close" size={11} />
          </button>
        </div>
      </div>

      {!directMode ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div
            className="tk-compact-field"
            style={{ flex: 1, minWidth: 0 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleDispatch();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          >
            <TextField
              label="Inline edit instruction"
              labelHidden
              value={instruction}
              onValueChange={setInstruction}
              placeholder="Describe surgical edit for this range (e.g. convert callbacks to async/await, add null guard)…"
            />
          </div>
          <button
            type="button"
            className="tk-primary-cta"
            style={{ height: 28, padding: '0 11px', fontSize: 11.5 }}
            disabled={busy || !instruction.trim()}
            onClick={handleDispatch}
          >
            Run Inline Edit
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <TextArea
            label="Replacement code slice"
            labelHidden
            value={replacementText}
            onValueChange={setReplacementText}
            rows={5}
          />
          {preview && diffLayout === 'unified' && (
            <pre
              style={{
                margin: 0,
                padding: '7px 9px',
                borderRadius: 7,
                border: '1px solid var(--line)',
                background: 'var(--bg)',
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                overflowX: 'auto',
                maxHeight: 150,
              }}
            >
              {preview.diff}
            </pre>
          )}
          {preview && diffLayout === 'split' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                maxHeight: 165,
                overflow: 'auto',
              }}
            >
              <div
                style={{
                  borderRadius: 7,
                  border: '1px solid color-mix(in srgb, var(--status-critical) 30%, var(--line))',
                  background: 'color-mix(in srgb, var(--status-critical) 5%, var(--bg))',
                  overflow: 'auto',
                }}
              >
                <div
                  style={{
                    padding: '3px 8px',
                    fontSize: 10,
                    fontFamily: 'var(--mono)',
                    color: 'var(--status-critical)',
                    borderBottom: '1px solid var(--line)',
                  }}
                >
                  Before (L{startLine}–{endLine}, −{preview.removedLines.length})
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '6px 8px',
                    fontFamily: 'var(--mono)',
                    fontSize: 10.5,
                    lineHeight: 1.45,
                  }}
                >
                  {preview.removedLines.join('\n') || '(empty)'}
                </pre>
              </div>
              <div
                style={{
                  borderRadius: 7,
                  border: '1px solid color-mix(in srgb, var(--status-good) 32%, var(--line))',
                  background: 'color-mix(in srgb, var(--status-good) 5%, var(--bg))',
                  overflow: 'auto',
                }}
              >
                <div
                  style={{
                    padding: '3px 8px',
                    fontSize: 10,
                    fontFamily: 'var(--mono)',
                    color: 'var(--status-good)',
                    borderBottom: '1px solid var(--line)',
                  }}
                >
                  After (+{preview.addedLines.length})
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '6px 8px',
                    fontFamily: 'var(--mono)',
                    fontSize: 10.5,
                    lineHeight: 1.45,
                  }}
                >
                  {preview.addedLines.join('\n') || '(empty)'}
                </pre>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose}>
              Reject
            </button>
            <button
              type="button"
              className="tk-primary-cta"
              style={{ height: 26, padding: '0 11px', fontSize: 11.5 }}
              disabled={busy || !preview}
              onClick={() => {
                if (!preview) return;
                onApplyInlineContent(preview.nextContent, `Applied inline edit to ${path}:L${startLine}-${endLine}`);
                onClose();
              }}
            >
              Accept &amp; Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
