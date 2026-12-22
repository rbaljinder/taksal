/**
 * Clean Editorial Streaming Chat Thread (`pages/workbench/ChatThreadView.tsx`).
 *
 * Replaces stacked bordered reasoning/tool boxes with:
 * - Full GFM Markdown rendered directly to structured React JSX from `marked.lexer` tokens
 *   (zero `dangerouslySetInnerHTML`, full headings, lists, tables, blockquotes, links,
 *   clickable `file:line` chips, and syntax-highlighted code/Mermaid blocks) that formats
 *   cleanly even mid-stream (auto-closing unclosed code fences and trailing inline tokens).
 * - One whisper-quiet, borderless single-line disclosure per turn for combined reasoning +
 *   tool steps (`▸ Thought process · 3 steps` / `● Thinking…`), zero boxes inside boxes.
 * - Sticky auto-scroll that respects manual user scroll-up.
 */
import { readPoint, saveLocal, type ReadingPoint } from './continuity.ts';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Checkbox, TextArea } from '@mistriwork/mistri/page';
import { marked, type Token, type Tokens } from 'marked';
import {
  normalizeStreamingMarkdown,
  parseFileReference,
  parseStreamingMarkdownSegments,
  type AgentThreadMessage,
  type CodeSelectionSnippet,
} from '@mistriwork/agent-ui';
import {
  extractTurnCitations,
  splitTextWithCitations,
  type KnowledgeCitationSeed,
  type ResolvedAgentCitation,
} from '../../shared/agentCitations.ts';
import type { MessageArtifactRef } from '../../shared/sessionArtifacts.ts';
import { sanitizePreviewHref } from '../workbenchHelpers.ts';
import { extractFencedFileCodeBlocks } from './chatPatchHelpers.ts';
import { AgentCodeBlockRenderer } from './RichPreviewSurface.tsx';
import { TurnElapsedLabel } from './TurnElapsedLabel.tsx';

function renderTextWithCitations(
  text: string,
  citations: readonly ResolvedAgentCitation[] | undefined,
  onCitationClick: ((citation: ResolvedAgentCitation) => void) | undefined,
  keyPrefix: string,
): ReactNode {
  if (!citations || citations.length === 0) return text;
  const byIdx = new Map(citations.map((c) => [c.index, c]));
  const maxIdx = Math.max(...citations.map((c) => c.index));
  const parts = splitTextWithCitations(text, maxIdx);
  if (parts.length === 1 && parts[0]?.kind === 'text') return text;
  return parts.map((part, idx) => {
    if (part.kind === 'text') return <Fragment key={`${keyPrefix}-t${idx}`}>{part.value}</Fragment>;
    const cite = byIdx.get(part.index);
    if (!cite) return <Fragment key={`${keyPrefix}-c${idx}`}>[{part.index}]</Fragment>;
    return (
      <button
        key={`${keyPrefix}-c${idx}`}
        type="button"
        className="kit-agent-cite-pill"
        title={cite.excerpt ? `${cite.label} — ${cite.excerpt}` : cite.label}
        onClick={() => onCitationClick?.(cite)}
      >
        {part.index}
      </button>
    );
  });
}

function renderInlineTokens(
  tokens: readonly Token[] | undefined,
  onOpenFileRef: (rawRef: string) => void,
  keyPrefix: string,
  citations?: readonly ResolvedAgentCitation[],
  onCitationClick?: (citation: ResolvedAgentCitation) => void,
): ReactNode[] {
  if (!tokens || tokens.length === 0) return [];
  const out: ReactNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const key = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case 'strong': {
        const t = tok as Tokens.Strong;
        out.push(<strong key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</strong>);
        break;
      }
      case 'em': {
        const t = tok as Tokens.Em;
        out.push(<em key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</em>);
        break;
      }
      case 'del': {
        const t = tok as Tokens.Del;
        out.push(<del key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</del>);
        break;
      }
      case 'codespan': {
        const t = tok as Tokens.Codespan;
        const fileRef = parseFileReference(t.text);
        if (fileRef) {
          const refAttr = fileRef.line ? `${fileRef.path}:${fileRef.line}` : fileRef.path;
          out.push(
            <button
              key={key}
              type="button"
              className="tk-file-ref-btn"
              data-file-ref="true"
              data-tk-file-ref={refAttr}
              title={`Open ${refAttr}`}
              onClick={() => onOpenFileRef(refAttr)}
            >
              <span>{t.text}</span>
              <span className="tk-file-ref-arrow" aria-hidden="true">→</span>
            </button>,
          );
        } else {
          out.push(<code key={key}>{t.text}</code>);
        }
        break;
      }
      case 'link': {
        const t = tok as Tokens.Link;
        const safeHref = sanitizePreviewHref(t.href || '');
        const label = t.tokens?.length
          ? renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)
          : t.text || t.href;
        if (safeHref) {
          out.push(
            <a
              key={key}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              title={t.title ?? undefined}
            >
              {label}
            </a>,
          );
        } else {
          out.push(<Fragment key={key}>{label}</Fragment>);
        }
        break;
      }
      case 'image': {
        const t = tok as Tokens.Image;
        const safeSrc = sanitizePreviewHref(t.href || '');
        if (safeSrc) {
          out.push(
            <img
              key={key}
              src={safeSrc}
              alt={t.text || ''}
              title={t.title ?? undefined}
              style={{ maxWidth: '100%', borderRadius: 6 }}
            />,
          );
        } else {
          out.push(<Fragment key={key}>{t.text || ''}</Fragment>);
        }
        break;
      }
      case 'br':
        out.push(<br key={key} />);
        break;
      case 'escape': {
        const t = tok as Tokens.Escape;
        out.push(<Fragment key={key}>{t.text}</Fragment>);
        break;
      }
      case 'text': {
        const t = tok as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          out.push(
            <Fragment key={key}>
              {renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}
            </Fragment>,
          );
        } else {
          out.push(
            <Fragment key={key}>
              {renderTextWithCitations(t.text, citations, onCitationClick, key)}
            </Fragment>,
          );
        }
        break;
      }
      default: {
        const fallback = 'text' in tok && typeof tok.text === 'string' ? tok.text : tok.raw ?? '';
        if (fallback) {
          out.push(
            <Fragment key={key}>
              {renderTextWithCitations(fallback, citations, onCitationClick, key)}
            </Fragment>,
          );
        }
        break;
      }
    }
  }
  return out;
}

function renderBlockTokens(
  tokens: readonly Token[],
  onOpenFileRef: (rawRef: string) => void,
  keyPrefix: string,
  citations?: readonly ResolvedAgentCitation[],
  onCitationClick?: (citation: ResolvedAgentCitation) => void,
): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const key = `${keyPrefix}-b${i}`;
    switch (tok.type) {
      case 'space':
        break;
      case 'heading': {
        const t = tok as Tokens.Heading;
        const children = renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick);
        if (t.depth === 1) out.push(<h1 key={key}>{children}</h1>);
        else if (t.depth === 2) out.push(<h2 key={key}>{children}</h2>);
        else if (t.depth === 3) out.push(<h3 key={key}>{children}</h3>);
        else out.push(<h4 key={key}>{children}</h4>);
        break;
      }
      case 'paragraph': {
        const t = tok as Tokens.Paragraph;
        out.push(<p key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</p>);
        break;
      }
      case 'blockquote': {
        const t = tok as Tokens.Blockquote;
        out.push(<blockquote key={key}>{renderBlockTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</blockquote>);
        break;
      }
      case 'list': {
        const t = tok as Tokens.List;
        const ListTag = t.ordered ? 'ol' : 'ul';
        out.push(
          <ListTag key={key} start={t.ordered && typeof t.start === 'number' && t.start !== 1 ? t.start : undefined}>
            {t.items.map((item, idx) => {
              const itemKey = `${key}-li${idx}`;
              const isSimpleTight =
                item.tokens.length === 1 && item.tokens[0]?.type === 'text' && !t.loose;
              const inner = isSimpleTight
                ? renderInlineTokens(
                    (item.tokens[0] as Tokens.Text).tokens ?? [item.tokens[0]!],
                    onOpenFileRef,
                    itemKey,
                    citations,
                    onCitationClick,
                  )
                : renderBlockTokens(item.tokens, onOpenFileRef, itemKey, citations, onCitationClick);
              return (
                <li key={itemKey}>
                  {item.task && (
                    <span
                      aria-hidden="true"
                      style={{
                        display: 'inline-block',
                        width: 14,
                        marginRight: 5,
                        fontFamily: 'var(--mono)',
                        fontSize: 11,
                        color: item.checked ? 'var(--status-good)' : 'var(--ink-muted)',
                      }}
                    >
                      {item.checked ? '✓' : '○'}
                    </span>
                  )}
                  {inner}
                </li>
              );
            })}
          </ListTag>,
        );
        break;
      }
      case 'table': {
        const t = tok as Tokens.Table;
        out.push(
          <table key={key}>
            <thead>
              <tr>
                {t.header.map((cell, ci) => (
                  <th key={`${key}-h${ci}`} style={{ textAlign: t.align[ci] ?? undefined }}>
                    {renderInlineTokens(cell.tokens, onOpenFileRef, `${key}-h${ci}`, citations, onCitationClick)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((row, ri) => (
                <tr key={`${key}-r${ri}`}>
                  {row.map((cell, ci) => (
                    <td key={`${key}-r${ri}-c${ci}`} style={{ textAlign: t.align[ci] ?? undefined }}>
                      {renderInlineTokens(cell.tokens, onOpenFileRef, `${key}-r${ri}-c${ci}`, citations, onCitationClick)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>,
        );
        break;
      }
      case 'hr':
        out.push(<hr key={key} />);
        break;
      case 'code': {
        const t = tok as Tokens.Code;
        out.push(
          <pre key={key}>
            <code>{t.text}</code>
          </pre>,
        );
        break;
      }
      case 'text': {
        const t = tok as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          out.push(<p key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key, citations, onCitationClick)}</p>);
        } else if (t.text.trim()) {
          out.push(<p key={key}>{renderTextWithCitations(t.text, citations, onCitationClick, key)}</p>);
        }
        break;
      }
      default: {
        const fallback = 'text' in tok && typeof tok.text === 'string' ? tok.text : tok.raw ?? '';
        if (fallback.trim()) out.push(<p key={key}>{renderTextWithCitations(fallback, citations, onCitationClick, key)}</p>);
        break;
      }
    }
  }
  return out;
}

const MarkdownProseBlock = memo(function MarkdownProseBlock({
  text,
  streaming,
  onOpenFileRef,
  citations,
  onCitationClick,
}: {
  readonly text: string;
  readonly streaming: boolean;
  readonly onOpenFileRef: (rawRef: string) => void;
  readonly citations?: readonly ResolvedAgentCitation[];
  readonly onCitationClick?: (citation: ResolvedAgentCitation) => void;
}) {
  const [copiedFp, setCopiedFp] = useState<string | null>(null);
  const tokens = useMemo(() => {
    const prepared = streaming ? normalizeStreamingMarkdown(text) : text;
    return marked.lexer(prepared, { gfm: true, breaks: true });
  }, [text, streaming]);

  const fileBlocks = useMemo(
    () => (streaming ? [] : extractFencedFileCodeBlocks(text)),
    [text, streaming],
  );

  return (
    <div className="tk-md">
      {renderBlockTokens(tokens, onOpenFileRef, 'md', citations, onCitationClick)}
      {fileBlocks.length > 0 && (
        <div
          style={{
            marginTop: 8,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            paddingTop: 6,
            borderTop: '1px solid var(--line)',
          }}
        >
          {fileBlocks.slice(0, 4).map((blk) => (
            <div
              key={`${blk.filePath}:${blk.snippetFingerprint}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 7px',
                borderRadius: 6,
                border: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 11,
                fontFamily: 'var(--mono)',
              }}
            >
              <span style={{ color: 'var(--ink)' }}>{blk.filePath}</span>
              <span style={{ color: 'var(--ink-muted)', fontSize: 10 }}>
                {blk.lineCount}L · #{blk.snippetFingerprint.slice(0, 6)}
              </span>
              <button
                type="button"
                className="tk-ghost tk-ghost-xs"
                onClick={() => onOpenFileRef(blk.filePath)}
                title={`Open ${blk.filePath} in code editor`}
              >
                Open
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-xs"
                onClick={() => {
                  try {
                    void navigator.clipboard?.writeText(blk.content);
                    setCopiedFp(blk.snippetFingerprint);
                    window.setTimeout(() => setCopiedFp(null), 1600);
                  } catch {
                    // ignore clipboard errors
                  }
                }}
                title="Copy verified snippet content"
              >
                {copiedFp === blk.snippetFingerprint ? 'Copied ✓' : 'Copy'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

interface TurnToolItem {
  readonly id: string;
  readonly name: string;
  readonly label?: string;
  readonly status: string;
  readonly output?: string;
  readonly input?: Record<string, unknown>;
}

export interface InlineToolDiffPreview {
  readonly filePath: string;
  readonly addedCount: number;
  readonly removedCount: number;
  readonly lines: readonly { readonly kind: 'add' | 'del' | 'ctx'; readonly text: string }[];
}

export function extractInlineToolDiff(tool: TurnToolItem): InlineToolDiffPreview | null {
  const name = String(tool.name || '').toLowerCase();
  const input = tool.input ?? {};
  const pathVal =
    (typeof input.path === 'string' && input.path.trim()) ||
    (typeof input.file_path === 'string' && input.file_path.trim()) ||
    (typeof input.target_file === 'string' && input.target_file.trim()) ||
    '';

  if (
    (name.includes('edit') || name.includes('replace')) &&
    typeof input.old_text === 'string' &&
    typeof input.new_text === 'string'
  ) {
    const oldLines = input.old_text.split('\n');
    const newLines = input.new_text.split('\n');
    const preview: Array<{ kind: 'add' | 'del' | 'ctx'; text: string }> = [
      ...oldLines.slice(0, 14).map((l) => ({ kind: 'del' as const, text: l })),
      ...newLines.slice(0, 14).map((l) => ({ kind: 'add' as const, text: l })),
    ];
    return {
      filePath: pathVal || tool.label || tool.name,
      addedCount: newLines.length,
      removedCount: oldLines.length,
      lines: preview,
    };
  }

  if (name.includes('write') && typeof input.content === 'string') {
    const lines = input.content.split('\n');
    return {
      filePath: pathVal || tool.label || tool.name,
      addedCount: lines.length,
      removedCount: 0,
      lines: lines.slice(0, 20).map((l) => ({ kind: 'add' as const, text: l })),
    };
  }

  const patchSource =
    (typeof input.patch === 'string' && input.patch) ||
    (typeof input.diff === 'string' && input.diff) ||
    (typeof tool.output === 'string' && tool.output.includes('@@') ? tool.output : '');

  if (patchSource && (patchSource.includes('@@') || patchSource.includes('+++ '))) {
    let added = 0;
    let removed = 0;
    let detectedPath = pathVal;
    const lines: Array<{ kind: 'add' | 'del' | 'ctx'; text: string }> = [];
    for (const raw of patchSource.split('\n')) {
      if (raw.startsWith('+++ b/')) {
        if (!detectedPath) detectedPath = raw.slice(6).trim();
        continue;
      }
      if (raw.startsWith('--- ') || raw.startsWith('diff --git ') || raw.startsWith('index ')) continue;
      if (raw.startsWith('+')) {
        added += 1;
        if (lines.length < 24) lines.push({ kind: 'add', text: raw.slice(1) });
      } else if (raw.startsWith('-')) {
        removed += 1;
        if (lines.length < 24) lines.push({ kind: 'del', text: raw.slice(1) });
      } else if (lines.length < 24 && raw.trim()) {
        lines.push({ kind: 'ctx', text: raw });
      }
    }
    if (added > 0 || removed > 0) {
      return {
        filePath: detectedPath || tool.label || tool.name,
        addedCount: added,
        removedCount: removed,
        lines,
      };
    }
  }

  return null;
}

const TurnActivityTrace = memo(function TurnActivityTrace({
  reasoning,
  toolCalls,
  streaming,
  defaultExpanded,
  turnStartedAt,
  onOpenFileRef,
}: {
  readonly reasoning?: string;
  readonly toolCalls?: readonly TurnToolItem[];
  readonly streaming?: boolean;
  readonly defaultExpanded?: boolean;
  readonly turnStartedAt?: number | null;
  readonly onOpenFileRef?: (rawRef: string) => void;
}) {
  const [open, setOpen] = useState(Boolean(defaultExpanded));
  const [openToolId, setOpenToolId] = useState<string | null>(null);

  useEffect(() => {
    setOpen(Boolean(defaultExpanded));
  }, [defaultExpanded]);

  const tools = toolCalls ?? [];
  const hasReasoning = Boolean(reasoning && reasoning.trim().length > 0);
  const hasTools = tools.length > 0;
  if (!hasReasoning && !hasTools && !streaming) return null;

  const inlineDiffs = tools
    .map((tool) => ({ tool, diff: extractInlineToolDiff(tool) }))
    .filter((x): x is { tool: TurnToolItem; diff: InlineToolDiffPreview } => Boolean(x.diff));

  const runningTool = [...tools].reverse().find((t) => t.status === 'running');
  let summaryLabel = 'Thought process';
  if (streaming) {
    if (runningTool) {
      summaryLabel = `Running ${runningTool.label ?? runningTool.name}`;
    } else if (hasReasoning) {
      summaryLabel = 'Thinking';
    } else {
      summaryLabel = 'Working';
    }
    if (hasTools) {
      summaryLabel += ` · ${tools.length} step${tools.length === 1 ? '' : 's'}`;
    }
  } else if (hasReasoning && hasTools) {
    summaryLabel = `Thought process · ${tools.length} step${tools.length === 1 ? '' : 's'}`;
  } else if (hasTools) {
    summaryLabel = `${tools.length} tool step${tools.length === 1 ? '' : 's'}`;
  }

  return (
    <div className="tk-turn-trace" data-open={open ? 'true' : undefined}>
      <button
        type="button"
        className="tk-turn-trace-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {streaming ? (
          <span className="tk-thinking-dot" aria-hidden="true" />
        ) : (
          <span className="tk-trace-chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        )}
        <span className="tk-trace-label">{summaryLabel}</span>
        {inlineDiffs.length > 0 && (
          <span
            className="tk-num"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10.5,
              color: 'var(--status-good)',
              marginLeft: 4,
            }}
          >
            ±{inlineDiffs.length} file{inlineDiffs.length === 1 ? '' : 's'}
          </span>
        )}
        {streaming && turnStartedAt && (
          <TurnElapsedLabel
            startedAt={turnStartedAt}
            decimals={1}
            style={{ fontFamily: 'var(--mono)', fontSize: 10.5, opacity: 0.72 }}
          />
        )}
      </button>

      {/* Wave 88: Compact inline live step diff chips directly in the thread */}
      {inlineDiffs.length > 0 && !open && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
          {inlineDiffs.slice(0, 4).map(({ tool, diff }) => {
            const expanded = openToolId === `inline-${tool.id}`;
            return (
              <div key={tool.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: '100%' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-num"
                    onClick={() => setOpenToolId(expanded ? null : `inline-${tool.id}`)}
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 10.5,
                      padding: '1px 7px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      color: 'var(--ink)',
                    }}
                  >
                    ± {diff.filePath}{' '}
                    <span style={{ color: 'var(--status-good)' }}>+{diff.addedCount}</span>
                    {diff.removedCount > 0 && (
                      <span style={{ color: 'var(--status-critical)', marginLeft: 3 }}>-{diff.removedCount}</span>
                    )}
                  </button>
                  {onOpenFileRef && diff.filePath && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      onClick={() => onOpenFileRef(diff.filePath)}
                      style={{ fontSize: 10.5, padding: '1px 5px', color: 'var(--accent)' }}
                      title={`Open ${diff.filePath}`}
                    >
                      Open →
                    </button>
                  )}
                </div>
                {expanded && (
                  <pre
                    style={{
                      margin: 0,
                      padding: '6px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                      fontFamily: 'var(--mono)',
                      fontSize: 10.5,
                      lineHeight: 1.45,
                      maxHeight: 180,
                      overflow: 'auto',
                    }}
                  >
                    {diff.lines.map((line, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '0 4px',
                          background:
                            line.kind === 'add'
                              ? 'color-mix(in srgb, var(--status-good) 12%, transparent)'
                              : line.kind === 'del'
                                ? 'color-mix(in srgb, var(--status-critical) 12%, transparent)'
                                : 'transparent',
                          color:
                            line.kind === 'add'
                              ? 'var(--status-good)'
                              : line.kind === 'del'
                                ? 'var(--status-critical)'
                                : 'var(--ink-muted)',
                        }}
                      >
                        {line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}
                        {line.text}
                      </div>
                    ))}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}

      {open && (hasReasoning || hasTools) && (
        <div className="tk-turn-trace-body">
          {hasReasoning && <div className="tk-trace-reasoning">{reasoning!.trim()}</div>}
          {hasTools && (
            <div className="tk-trace-tools">
              {tools.map((tool) => {
                const expanded = openToolId === tool.id;
                const inlineDiff = extractInlineToolDiff(tool);
                const hasOutput = Boolean((tool.output && tool.output.trim().length > 0) || inlineDiff);
                const glyph =
                  tool.status === 'running'
                    ? '●'
                    : tool.status === 'failed' || tool.status === 'denied'
                      ? '×'
                      : '✓';
                return (
                  <div key={tool.id} className="tk-trace-tool-row">
                    <button
                      type="button"
                      className="tk-trace-tool-btn"
                      onClick={() => hasOutput && setOpenToolId(expanded ? null : tool.id)}
                      style={{ cursor: hasOutput ? 'pointer' : 'default' }}
                    >
                      <span
                        className="tk-trace-tool-glyph"
                        data-status={tool.status}
                        aria-hidden="true"
                      >
                        {glyph}
                      </span>
                      <span className="tk-trace-tool-name">{tool.label ?? tool.name}</span>
                      {inlineDiff && (
                        <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, marginLeft: 4 }}>
                          <span style={{ color: 'var(--status-good)' }}>+{inlineDiff.addedCount}</span>
                          {inlineDiff.removedCount > 0 && (
                            <span style={{ color: 'var(--status-critical)', marginLeft: 3 }}>-{inlineDiff.removedCount}</span>
                          )}
                        </span>
                      )}
                      {hasOutput && (
                        <span className="tk-trace-tool-hint">{expanded ? 'hide' : inlineDiff ? 'diff' : 'output'}</span>
                      )}
                    </button>
                    {expanded && inlineDiff && (
                      <pre className="tk-trace-tool-out">
                        {inlineDiff.lines.map((line, idx) => (
                          <div
                            key={idx}
                            style={{
                              padding: '0 4px',
                              background:
                                line.kind === 'add'
                                  ? 'color-mix(in srgb, var(--status-good) 12%, transparent)'
                                  : line.kind === 'del'
                                    ? 'color-mix(in srgb, var(--status-critical) 12%, transparent)'
                                    : 'transparent',
                              color:
                                line.kind === 'add'
                                  ? 'var(--status-good)'
                                  : line.kind === 'del'
                                    ? 'var(--status-critical)'
                                    : 'var(--ink-muted)',
                            }}
                          >
                            {line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}
                            {line.text}
                          </div>
                        ))}
                      </pre>
                    )}
                    {expanded && !inlineDiff && tool.output && (
                      <pre className="tk-trace-tool-out">{tool.output.slice(0, 3000)}</pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

const ChatMessageRow = memo(function ChatMessageRow({
  msg,
  themeMode,
  compactMeta,
  defaultExpandReasoning,
  turnStartedAt,
  onAddToChat,
  onOpenFileRef,
  onApprove,
  onDeny,
  onStop,
  onEditAndFork,
  onEditMessage,
  onRegenerate,
  onForkTurn,
  onFeedback,
  feedbackRating,
  knowledgeCitations,
  onCitationClick,
  messageArtifacts,
  onOpenArtifact,
  turnDiffBadge,
  onInspectTurnDiff,
  onApplyPatchBlock,
  onApplyVerifiedPatch,
}: {
  readonly msg: AgentThreadMessage;
  readonly themeMode: 'dark' | 'light';
  readonly compactMeta?: boolean;
  readonly defaultExpandReasoning?: boolean;
  readonly turnStartedAt?: number | null;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onOpenFileRef: (rawRef: string) => void;
  readonly onApprove: (approvalId: string) => void;
  readonly onDeny: (approvalId: string) => void;
  readonly onStop?: () => void;
  readonly onEditAndFork?: (
    messageId: number,
    editedPrompt: string,
    createWorktree: boolean,
  ) => Promise<void> | void;
  readonly onEditMessage?: (msg: AgentThreadMessage) => void;
  readonly onRegenerate?: (msg: AgentThreadMessage) => void;
  readonly onForkTurn?: (msg: AgentThreadMessage) => void;
  readonly onFeedback?: (messageId: string, rating: 'up' | 'down', model?: string) => void;
  readonly feedbackRating?: 'up' | 'down';
  readonly knowledgeCitations?: readonly KnowledgeCitationSeed[];
  readonly onCitationClick?: (citation: ResolvedAgentCitation) => void;
  readonly messageArtifacts?: readonly MessageArtifactRef[];
  readonly onOpenArtifact?: (artifactId: string, versionId?: string) => void;
  readonly turnDiffBadge?: { readonly checkpointId: string; readonly filesChanged: number; readonly label: string } | null;
  readonly onInspectTurnDiff?: (checkpointId: string) => void;
  readonly onApplyPatchBlock?: (patchText: string) => void;
  readonly onApplyVerifiedPatch?: (block: {
    readonly filePath: string;
    readonly content: string;
    readonly snippetFingerprint: string;
  }) => Promise<boolean> | void;
}) {
  const [copied, setCopied] = useState(false);
  const [copiedFileFp, setCopiedFileFp] = useState<string | null>(null);
  const [applyingFileFp, setApplyingFileFp] = useState<string | null>(null);
  const [appliedFileFp, setAppliedFileFp] = useState<string | null>(null);
  const [editingFork, setEditingFork] = useState(false);
  const [forkDraft, setForkDraft] = useState('');
  const [forkWorktree, setForkWorktree] = useState(true);
  const [forkSubmitting, setForkSubmitting] = useState(false);
  const isStreaming = Boolean(msg.streaming);
  const segments = useMemo(() => parseStreamingMarkdownSegments(msg.content || ''), [msg.content]);
  const fencedFileBlocks = useMemo(
    () => (isStreaming ? [] : extractFencedFileCodeBlocks(msg.content || '')),
    [msg.content, isStreaming],
  );
  const resolvedCitations = useMemo(
    () => (msg.role === 'assistant' ? extractTurnCitations(msg.content || '', knowledgeCitations) : []),
    [msg.role, msg.content, knowledgeCitations],
  );

  const handleCopy = () => {
    if (!msg.content || !navigator.clipboard) return;
    void navigator.clipboard.writeText(msg.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  };

  if (msg.role === 'user' || msg.role === 'steer') {
    const isSteer = msg.role === 'steer';
    const numericId = Number(msg.id);
    const canEditFork = !isSteer && Boolean(onEditAndFork) && Number.isFinite(numericId) && numericId > 0;
    return (
      <article data-message-id={msg.id} className={`tk-chat-row ${isSteer ? 'tk-chat-steer' : 'tk-chat-user'}`} data-role={msg.role}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, width: '100%' }}>
          {editingFork ? (
            <div
              className="tk-fork-turn-editor"
              style={{
                width: 'min(100%, 560px)',
                border: '1px solid color-mix(in srgb, var(--accent) 55%, var(--line))',
                borderRadius: 10,
                background: 'var(--surface)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
                <strong style={{ color: 'var(--accent)', fontWeight: 600 }}>
                  Edit &amp; Fork from this turn
                </strong>
                <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  Keeps original thread intact
                </span>
              </div>
              <TextArea
                label="Edited prompt for forked session"
                labelHidden
                value={forkDraft}
                onValueChange={setForkDraft}
                rows={3}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <Checkbox
                  label="Isolate in new worktree branch"
                  checked={forkWorktree}
                  onCheckedChange={setForkWorktree}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    disabled={forkSubmitting}
                    onClick={() => setEditingFork(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
                    disabled={forkSubmitting || forkDraft.trim().length === 0}
                    onClick={async () => {
                      if (!onEditAndFork || !forkDraft.trim()) return;
                      setForkSubmitting(true);
                      try {
                        await onEditAndFork(numericId, forkDraft.trim(), forkWorktree);
                        setEditingFork(false);
                      } finally {
                        setForkSubmitting(false);
                      }
                    }}
                  >
                    {forkSubmitting ? 'Forking…' : 'Fork & Run'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="tk-chat-user-bubble">
                {isSteer && <div className="tk-chat-steer-kicker">Follow-up</div>}
                <div className="tk-chat-user-text">{msg.content}</div>
              </div>
              <div className="tk-chat-user-actions">
                {onEditMessage && !isSteer && msg.content && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => onEditMessage(msg)}
                    title="Load this prompt into the composer to edit and resend"
                  >
                    Edit
                  </button>
                )}
                {canEditFork && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => {
                      setForkDraft(msg.content || '');
                      setForkWorktree(true);
                      setEditingFork(true);
                    }}
                    title="Branch a new session from right before this message with an edited prompt"
                  >
                    Edit &amp; Fork
                  </button>
                )}
                {msg.content && (
                  <button type="button" className="tk-ghost tk-ghost-xs" onClick={handleCopy}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </article>
    );
  }

  if (msg.role === 'system') {
    return (
      <article data-message-id={msg.id}
        className="tk-chat-row tk-chat-system"
        data-role="system"
        style={{
          fontSize: 12,
          color: 'var(--ink-muted)',
          padding: '4px 0 4px 10px',
          borderLeft: '1.5px solid var(--line)',
        }}
      >
        <MarkdownProseBlock text={msg.content || ''} streaming={false} onOpenFileRef={onOpenFileRef} />
      </article>
    );
  }

  const trimmedContent = (msg.content || '').trim();
  const speakerRoleTag = /^\*\*Reviewer audit\b|^Reviewer audit\b/i.test(trimmedContent)
    ? 'Reviewer'
    : /^\*\*Researcher\b|^Researcher\b/i.test(trimmedContent)
      ? 'Researcher'
      : /^\*\*Coder\b|^Coder\b/i.test(trimmedContent)
        ? 'Coder'
        : null;

  return (
    <article data-message-id={msg.id} className="tk-chat-row tk-chat-assistant" data-role={msg.role} data-streaming={isStreaming ? 'true' : undefined}>
      <header className="tk-chat-head">
        <div className="tk-chat-head-left">
          <span className="tk-chat-speaker">{speakerRoleTag ?? 'Taksal'}</span>
          {speakerRoleTag && (
            <span
              className="tk-badge"
              style={{
                fontSize: 9.5,
                fontFamily: 'var(--mono)',
                letterSpacing: '0.02em',
                padding: '0 5px',
                lineHeight: 1.45,
              }}
            >
              sub-agent
            </span>
          )}
          {!compactMeta && msg.model && <span className="tk-chat-model">{msg.model}</span>}
          {!compactMeta && msg.timestamp && !isStreaming && (
            <span className="tk-chat-time">{msg.timestamp}</span>
          )}
        </div>
        <div className="tk-chat-head-actions">
          {!isStreaming && turnDiffBadge && onInspectTurnDiff && (
            <button
              type="button"
              className="tk-ghost tk-ghost-xs tk-num"
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                color: 'var(--status-good)',
                padding: '1px 6px',
                borderRadius: 999,
                border: '1px solid color-mix(in srgb, var(--status-good) 32%, var(--line))',
                background: 'color-mix(in srgb, var(--status-good) 8%, transparent)',
              }}
              onClick={() => onInspectTurnDiff(turnDiffBadge.checkpointId)}
              title={`Turn checkpoint: ${turnDiffBadge.label} (${turnDiffBadge.filesChanged} file(s) changed) — click to inspect or rewind`}
            >
              {turnDiffBadge.filesChanged}f · diff
            </button>
          )}
          {isStreaming && onStop && (
            <button
              type="button"
              className="tk-ghost tk-ghost-xs"
              style={{ color: 'var(--status-critical)', fontWeight: 600 }}
              onClick={onStop}
            >
              Stop
            </button>
          )}
          {!isStreaming && msg.content && onRegenerate && (
            <button
              type="button"
              className="tk-ghost tk-ghost-xs tk-chat-copy-btn"
              onClick={() => onRegenerate(msg)}
              title="Regenerate this response"
            >
              Retry
            </button>
          )}
          {!isStreaming && msg.content && onForkTurn && (
            <button
              type="button"
              className="tk-ghost tk-ghost-xs tk-chat-copy-btn"
              onClick={() => onForkTurn(msg)}
              title="Fork a new session branching from this turn"
            >
              Fork
            </button>
          )}
          {!isStreaming && msg.content && onFeedback && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-xs tk-chat-copy-btn"
                aria-label="Helpful response"
                aria-pressed={feedbackRating === 'up'}
                style={
                  feedbackRating === 'up'
                    ? { opacity: 1, color: 'var(--status-good)', fontWeight: 600 }
                    : undefined
                }
                onClick={() => onFeedback(String(msg.id), 'up', msg.model)}
                title="Mark turn helpful (feeds Analytics scorecard)"
              >
                ↑
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-xs tk-chat-copy-btn"
                aria-label="Needs improvement"
                aria-pressed={feedbackRating === 'down'}
                style={
                  feedbackRating === 'down'
                    ? { opacity: 1, color: 'var(--status-critical)', fontWeight: 600 }
                    : undefined
                }
                onClick={() => onFeedback(String(msg.id), 'down', msg.model)}
                title="Flag turn for improvement (feeds Analytics scorecard)"
              >
                ↓
              </button>
            </span>
          )}
          {!isStreaming && msg.content && (
            <button
              type="button"
              className="tk-ghost tk-ghost-xs tk-chat-copy-btn"
              onClick={handleCopy}
              title="Copy Markdown response"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      </header>

      <TurnActivityTrace
        reasoning={msg.reasoning}
        toolCalls={msg.toolCalls as readonly TurnToolItem[] | undefined}
        streaming={isStreaming && segments.length === 0}
        defaultExpanded={defaultExpandReasoning}
        turnStartedAt={turnStartedAt}
        onOpenFileRef={onOpenFileRef}
      />

      {segments.length > 0 && (
        <div className="tk-chat-body">
          {segments.map((seg, idx) =>
            seg.kind === 'code' ? (
              <div key={idx} className="tk-chat-code-slot">
                {onApplyPatchBlock && (seg.lang === 'diff' || seg.lang === 'patch') && seg.code.includes('@@') && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 22, fontSize: 11, padding: '0 8px' }}
                      onClick={() => onApplyPatchBlock(seg.code)}
                      title="Checkpoint worktree and apply this unified diff patch directly"
                    >
                      Apply Patch to Worktree
                    </button>
                  </div>
                )}
                <AgentCodeBlockRenderer
                  block={{ messageId: String(msg.id), index: idx, lang: seg.lang, code: seg.code }}
                  themeMode={themeMode}
                  onAddToChat={onAddToChat}
                />
              </div>
            ) : (
              <MarkdownProseBlock
                key={idx}
                text={seg.text}
                streaming={isStreaming && idx === segments.length - 1}
                onOpenFileRef={onOpenFileRef}
                citations={resolvedCitations}
                onCitationClick={onCitationClick}
              />
            ),
          )}
          {isStreaming && <span className="tk-stream-caret" aria-hidden="true" />}
          {!isStreaming && resolvedCitations.length > 0 && (
            <div className="kit-agent-citations" role="region" aria-label="Turn citations" style={{ marginTop: 8 }}>
              {resolvedCitations.map((cite) => (
                <button
                  key={cite.id}
                  type="button"
                  className="kit-agent-citation-card"
                  onClick={() => onCitationClick?.(cite)}
                  title={cite.excerpt || cite.source || cite.label}
                >
                  <span className="kit-agent-cite-pill">{cite.index}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {cite.label}
                  </span>
                </button>
              ))}
            </div>
          )}
          {!isStreaming && messageArtifacts && messageArtifacts.length > 0 && onOpenArtifact && (
            <div
              role="region"
              aria-label="Session artifacts"
              style={{
                marginTop: 8,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                paddingTop: 6,
                borderTop: '1px solid var(--line)',
              }}
            >
              {messageArtifacts.map((art) => (
                <button
                  key={art.versionId}
                  type="button"
                  className="tk-btn-secondary"
                  style={{
                    height: 24,
                    fontSize: 11,
                    padding: '0 9px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontFamily: 'var(--mono)',
                  }}
                  onClick={() => onOpenArtifact(art.artifactId, art.versionId)}
                  title={`Open ${art.title} (${art.kind}, ${art.versionLabel}) in ArtifactViewer`}
                >
                  <span style={{ color: 'var(--ink-muted)', textTransform: 'uppercase', fontSize: 9.5 }}>
                    {art.kind}
                  </span>
                  <span style={{ color: 'var(--ink)', fontFamily: 'var(--sans)', fontWeight: 500 }}>
                    {art.title}
                  </span>
                  <span style={{ color: 'var(--accent)', fontSize: 10 }}>{art.versionLabel} →</span>
                </button>
              ))}
            </div>
          )}
          {!isStreaming && fencedFileBlocks.length > 0 && (
            <div
              style={{
                marginTop: 8,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                paddingTop: 6,
                borderTop: '1px solid var(--line)',
              }}
            >
              {fencedFileBlocks.slice(0, 4).map((blk) => (
                <div
                  key={`${blk.filePath}:${blk.snippetFingerprint}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '2px 7px',
                    borderRadius: 6,
                    border: '1px solid var(--line)',
                    background: 'var(--raised)',
                    fontSize: 11,
                    fontFamily: 'var(--mono)',
                  }}
                >
                  <span style={{ color: 'var(--ink)' }}>{blk.filePath}</span>
                  <span style={{ color: 'var(--ink-muted)', fontSize: 10 }}>
                    {blk.lineCount}L · #{blk.snippetFingerprint.slice(0, 6)}
                  </span>
                  {onApplyVerifiedPatch && (
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 20, fontSize: 10.5, padding: '0 6px' }}
                      disabled={applyingFileFp === blk.snippetFingerprint}
                      onClick={async () => {
                        setApplyingFileFp(blk.snippetFingerprint);
                        try {
                          const ok = await onApplyVerifiedPatch({
                            filePath: blk.filePath,
                            content: blk.content,
                            snippetFingerprint: blk.snippetFingerprint,
                          });
                          if (ok !== false) {
                            setAppliedFileFp(blk.snippetFingerprint);
                            window.setTimeout(() => setAppliedFileFp(null), 2400);
                          }
                        } finally {
                          setApplyingFileFp(null);
                        }
                      }}
                      title={`Checkpoint worktree & safely apply verified snippet to ${blk.filePath}`}
                    >
                      {applyingFileFp === blk.snippetFingerprint
                        ? 'Applying…'
                        : appliedFileFp === blk.snippetFingerprint
                          ? 'Applied ✓'
                          : 'Apply to Worktree'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => onOpenFileRef(blk.filePath)}
                    title={`Open ${blk.filePath} in code editor`}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => {
                      try {
                        void navigator.clipboard?.writeText(blk.content);
                        setCopiedFileFp(blk.snippetFingerprint);
                        window.setTimeout(() => setCopiedFileFp(null), 1600);
                      } catch {
                        // ignore clipboard errors
                      }
                    }}
                    title="Copy verified snippet content"
                  >
                    {copiedFileFp === blk.snippetFingerprint ? 'Copied ✓' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {msg.approvals && msg.approvals.length > 0 && (
        <div className="tk-chat-approvals">
          {msg.approvals.map((approval) => (
            <div key={approval.id} className="tk-chat-approval-bar" role="region" aria-label="Approval required">
              <div className="tk-chat-approval-info">
                <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
                <strong style={{ color: 'var(--status-warning)' }}>Needs You</strong>
                <code>{approval.tool}</code>
                <span style={{ color: 'var(--ink-muted)' }}>{approval.summary}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ height: 24, padding: '0 10px', fontSize: 11.5 }}
                  onClick={() => onApprove(approval.id)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  onClick={() => onDeny(approval.id)}
                >
                  Deny
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
});

export interface HistoryPage {
  key: string;
  more: boolean;
  loading: boolean;
  failed: boolean;
  load: () => void;
}

function readingPoint(el: HTMLElement): ReadingPoint | undefined {
  const top = el.scrollTop;
  for (const row of el.querySelectorAll<HTMLElement>('[data-message-id]')) {
    if (row.offsetTop + row.offsetHeight > top && row.dataset.messageId) return { id: row.dataset.messageId, offset: row.offsetTop - top };
  }
}

export function ChatThreadView({
  history,
  messages,
  themeMode,
  compactMeta,
  defaultExpandReasoning,
  turnStartedAt,
  onAddToChat,
  onOpenFileRef,
  onApprove,
  onDeny,
  onStop,
  onEditAndFork,
  onEditMessage,
  onRegenerate,
  onForkTurn,
  onFeedback,
  feedbackByMessage,
  knowledgeCitations,
  onCitationClick,
  artifactsByMessageId,
  onOpenArtifact,
  turnDiffByMessageId,
  onInspectTurnDiff,
  onApplyPatchBlock,
  onApplyVerifiedPatch,
  emptyContext,
  onPickStarter,
}: {
  readonly history: HistoryPage;
  readonly messages: readonly AgentThreadMessage[];
  readonly themeMode: 'dark' | 'light';
  readonly compactMeta?: boolean;
  readonly defaultExpandReasoning?: boolean;
  readonly turnStartedAt?: number | null;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onOpenFileRef: (rawRef: string) => void;
  readonly onApprove: (approvalId: string) => void;
  readonly onDeny: (approvalId: string) => void;
  readonly onStop?: () => void;
  readonly onEditAndFork?: (
    messageId: number,
    editedPrompt: string,
    createWorktree: boolean,
  ) => Promise<void> | void;
  readonly onEditMessage?: (msg: AgentThreadMessage) => void;
  readonly onRegenerate?: (msg: AgentThreadMessage) => void;
  readonly onForkTurn?: (msg: AgentThreadMessage) => void;
  readonly onFeedback?: (messageId: string, rating: 'up' | 'down', model?: string) => void;
  readonly feedbackByMessage?: Readonly<Record<string, 'up' | 'down'>>;
  readonly knowledgeCitations?: readonly KnowledgeCitationSeed[];
  readonly onCitationClick?: (citation: ResolvedAgentCitation) => void;
  readonly artifactsByMessageId?: Readonly<Record<string, readonly MessageArtifactRef[]>>;
  readonly onOpenArtifact?: (artifactId: string, versionId?: string) => void;
  readonly turnDiffByMessageId?: Readonly<
    Record<string, { readonly checkpointId: string; readonly filesChanged: number; readonly label: string }>
  >;
  readonly onInspectTurnDiff?: (checkpointId: string) => void;
  readonly onApplyPatchBlock?: (patchText: string) => void;
  readonly onApplyVerifiedPatch?: (block: {
    readonly filePath: string;
    readonly content: string;
    readonly snippetFingerprint: string;
  }) => Promise<boolean> | void;
  readonly emptyContext?: {
    readonly repoName?: string;
    readonly branch?: string;
    readonly runtimeLabel?: string;
    readonly starters?: readonly { readonly label: string; readonly prompt: string }[];
  };
  readonly onPickStarter?: (prompt: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinnedToBottomRef = useRef(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);
  const [initial] = useState(() => readPoint(history.key));
  const anchor = useRef(initial);
  const requested = useRef<string | undefined>(undefined);
  const oldest = String(messages[0]?.id ?? '');
  const loadEarlier = () => {
    if (history.loading || !history.more || !scrollRef.current) return;
    anchor.current = readingPoint(scrollRef.current);
    requested.current = oldest;
    history.load();
  };

  // Keep the same message under the reader's eye when the list grows upwards.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const point = anchor.current;
    if (!el || !point || !oldest || history.loading || history.failed) return;
    if (requested.current === oldest) return;
    const target = Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]')).find(row => row.dataset.messageId === point.id);
    if (!target && history.more && Number(oldest) > Number(point.id)) {
      requested.current = oldest;
      history.load();
      return;
    }
    anchor.current = undefined;
    if (!target) { saveLocal(history.key, null); return; }
    pinnedToBottomRef.current = false;
    el.scrollTop = target.offsetTop - point.offset;
    setShowJumpBtn(true);
  }, [oldest, history]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || anchor.current) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
    pinnedToBottomRef.current = nearBottom;
    const point = nearBottom ? undefined : readingPoint(el);
    saveLocal(history.key, point ? JSON.stringify(point) : null);
    setShowJumpBtn(!nearBottom);
  }, [history.key]);

  const lastMsg = messages[messages.length - 1];
  const scrollSignal = `${lastMsg?.id}:${messages.length}:${lastMsg?.content?.length ?? 0}:${lastMsg?.reasoning?.length ?? 0}:${lastMsg?.toolCalls?.length ?? 0}`;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || anchor.current || !pinnedToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [scrollSignal]);

  return (
    <div style={{ position: 'relative', flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div
        ref={scrollRef}
        className="tk-thread-scroll tk-chat-list"
        onScroll={handleScroll}
      >
        {messages.length === 0 && (
          <div
            style={{
              margin: 'auto',
              maxWidth: 520,
              width: '100%',
              padding: '32px 20px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {emptyContext?.repoName && (
                <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                  {emptyContext.repoName}
                </span>
              )}
              {emptyContext?.branch && (
                <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--accent)' }}>
                  {emptyContext.branch}
                </span>
              )}
              {emptyContext?.runtimeLabel && (
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{emptyContext.runtimeLabel}</span>
              )}
            </div>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 19,
                  fontWeight: 620,
                  letterSpacing: '-0.025em',
                  color: 'var(--ink)',
                  lineHeight: 1.25,
                }}
              >
                Ready in isolated worktree
              </h2>
              <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                Describe a change, paste a trace, or use <code>/</code> templates and <code>@</code> to attach files, diffs, or PRs.
              </p>
            </div>
            {onPickStarter && emptyContext?.starters && emptyContext.starters.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                {emptyContext.starters.slice(0, 4).map((st) => (
                  <button
                    key={st.label}
                    type="button"
                    className="tk-btn-secondary"
                    style={{ fontSize: 11.5, padding: '5px 10px', height: 'auto', textAlign: 'left' }}
                    onClick={() => onPickStarter(st.prompt)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {history.more && (
          <div className="tk-history-more">
            <button type="button" className="tk-btn-secondary" disabled={history.loading} onClick={loadEarlier}>
              {history.loading ? 'Loading…' : history.failed ? 'Retry earlier messages' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {messages.map((msg) => (
          <ChatMessageRow
            key={msg.id}
            msg={msg}
            themeMode={themeMode}
            compactMeta={compactMeta}
            defaultExpandReasoning={defaultExpandReasoning}
            turnStartedAt={msg.streaming ? turnStartedAt : null}
            onAddToChat={onAddToChat}
            onOpenFileRef={onOpenFileRef}
            onApprove={onApprove}
            onDeny={onDeny}
            onStop={msg.streaming ? onStop : undefined}
            onEditAndFork={onEditAndFork}
            onEditMessage={onEditMessage}
            onRegenerate={onRegenerate}
            onForkTurn={onForkTurn}
            onFeedback={onFeedback}
            feedbackRating={feedbackByMessage?.[String(msg.id)]}
            knowledgeCitations={knowledgeCitations}
            onCitationClick={onCitationClick}
            messageArtifacts={artifactsByMessageId?.[String(msg.id)]}
            onOpenArtifact={onOpenArtifact}
            turnDiffBadge={turnDiffByMessageId?.[String(msg.id)] ?? null}
            onInspectTurnDiff={onInspectTurnDiff}
            onApplyPatchBlock={onApplyPatchBlock}
            onApplyVerifiedPatch={onApplyVerifiedPatch}
          />
        ))}
      </div>

      {showJumpBtn && (
        <button
          type="button"
          className="tk-jump-latest"
          onClick={() => {
            const el = scrollRef.current;
            if (!el) return;
            anchor.current = undefined;
            saveLocal(history.key, null);
            pinnedToBottomRef.current = true;
            setShowJumpBtn(false);
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          }}
        >
          Jump to latest ↓
        </button>
      )}
    </div>
  );
}
