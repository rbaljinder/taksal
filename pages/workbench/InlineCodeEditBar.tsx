/**
 * Floating Inline Code Edit (`⌘I`) Bar (`pages/workbench/InlineCodeEditBar.tsx`).
 *
 * Wave 78:
 * - Select a 1-indexed line range `[startLine, endLine]` directly inside the Code pane,
 *   describe a focused edit or paste a replacement snippet, preview the unified diff in place,
 *   and either Accept & Save directly to the worktree or dispatch as a scoped surgical turn.
 */
import { useMemo, useState } from 'react';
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
          <span style={{ fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--accent)' }}>⌘I Inline Edit</span>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>{path}</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--ink-muted)' }}>
            L
            <input
              type="number"
              min={1}
              max={totalLines}
              value={startLine}
              onChange={(e) => {
                const v = Math.max(1, Math.min(totalLines, Number(e.target.value) || 1));
                setStartLine(v);
                if (endLine < v) setEndLine(v);
              }}
              style={{
                width: 48,
                height: 22,
                padding: '0 4px',
                borderRadius: 5,
                border: '1px solid var(--line)',
                background: 'var(--raised)',
                color: 'var(--ink)',
                fontFamily: 'var(--mono)',
                fontSize: 11,
              }}
            />
            –
            <input
              type="number"
              min={startLine}
              max={totalLines}
              value={endLine}
              onChange={(e) => setEndLine(Math.max(startLine, Math.min(totalLines, Number(e.target.value) || startLine)))}
              style={{
                width: 48,
                height: 22,
                padding: '0 4px',
                borderRadius: 5,
                border: '1px solid var(--line)',
                background: 'var(--raised)',
                color: 'var(--ink)',
                fontFamily: 'var(--mono)',
                fontSize: 11,
              }}
            />
          </label>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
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
          <input
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleDispatch();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Describe surgical edit for this range (e.g. convert callbacks to async/await, add null guard)…"
            aria-label="Inline edit instruction"
            style={{
              flex: 1,
              minWidth: 0,
              height: 28,
              padding: '0 9px',
              borderRadius: 7,
              border: '1px solid var(--line-strong)',
              background: 'var(--raised)',
              color: 'var(--ink)',
              fontSize: 12,
            }}
          />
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
          <textarea
            value={replacementText}
            onChange={(e) => setReplacementText(e.target.value)}
            rows={5}
            aria-label="Replacement code slice"
            style={{
              width: '100%',
              padding: '7px 9px',
              borderRadius: 7,
              border: '1px solid var(--line-strong)',
              background: 'var(--raised)',
              color: 'var(--ink)',
              fontFamily: 'var(--mono)',
              fontSize: 11.5,
              resize: 'vertical',
            }}
          />
          {preview && (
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
