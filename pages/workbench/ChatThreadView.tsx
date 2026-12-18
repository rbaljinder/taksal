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
import { sanitizePreviewHref } from '../workbenchHelpers.ts';
import { AgentCodeBlockRenderer } from './RichPreviewSurface.tsx';
import { TurnElapsedLabel } from './TurnElapsedLabel.tsx';

function renderInlineTokens(
  tokens: readonly Token[] | undefined,
  onOpenFileRef: (rawRef: string) => void,
  keyPrefix: string,
): ReactNode[] {
  if (!tokens || tokens.length === 0) return [];
  const out: ReactNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const key = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case 'strong': {
        const t = tok as Tokens.Strong;
        out.push(<strong key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</strong>);
        break;
      }
      case 'em': {
        const t = tok as Tokens.Em;
        out.push(<em key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</em>);
        break;
      }
      case 'del': {
        const t = tok as Tokens.Del;
        out.push(<del key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</del>);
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
          ? renderInlineTokens(t.tokens, onOpenFileRef, key)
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
          out.push(<Fragment key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</Fragment>);
        } else {
          out.push(<Fragment key={key}>{t.text}</Fragment>);
        }
        break;
      }
      default: {
        const fallback = 'text' in tok && typeof tok.text === 'string' ? tok.text : tok.raw ?? '';
        if (fallback) out.push(<Fragment key={key}>{fallback}</Fragment>);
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
        const children = renderInlineTokens(t.tokens, onOpenFileRef, key);
        if (t.depth === 1) out.push(<h1 key={key}>{children}</h1>);
        else if (t.depth === 2) out.push(<h2 key={key}>{children}</h2>);
        else if (t.depth === 3) out.push(<h3 key={key}>{children}</h3>);
        else out.push(<h4 key={key}>{children}</h4>);
        break;
      }
      case 'paragraph': {
        const t = tok as Tokens.Paragraph;
        out.push(<p key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</p>);
        break;
      }
      case 'blockquote': {
        const t = tok as Tokens.Blockquote;
        out.push(<blockquote key={key}>{renderBlockTokens(t.tokens, onOpenFileRef, key)}</blockquote>);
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
                ? renderInlineTokens((item.tokens[0] as Tokens.Text).tokens ?? [item.tokens[0]!], onOpenFileRef, itemKey)
                : renderBlockTokens(item.tokens, onOpenFileRef, itemKey);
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
                    {renderInlineTokens(cell.tokens, onOpenFileRef, `${key}-h${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((row, ri) => (
                <tr key={`${key}-r${ri}`}>
                  {row.map((cell, ci) => (
                    <td key={`${key}-r${ri}-c${ci}`} style={{ textAlign: t.align[ci] ?? undefined }}>
                      {renderInlineTokens(cell.tokens, onOpenFileRef, `${key}-r${ri}-c${ci}`)}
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
          out.push(<p key={key}>{renderInlineTokens(t.tokens, onOpenFileRef, key)}</p>);
        } else if (t.text.trim()) {
          out.push(<p key={key}>{t.text}</p>);
        }
        break;
      }
      default: {
        const fallback = 'text' in tok && typeof tok.text === 'string' ? tok.text : tok.raw ?? '';
        if (fallback.trim()) out.push(<p key={key}>{fallback}</p>);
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
}: {
  readonly text: string;
  readonly streaming: boolean;
  readonly onOpenFileRef: (rawRef: string) => void;
}) {
  const tokens = useMemo(() => {
    const prepared = streaming ? normalizeStreamingMarkdown(text) : text;
    return marked.lexer(prepared, { gfm: true, breaks: true });
  }, [text, streaming]);

  return <div className="tk-md">{renderBlockTokens(tokens, onOpenFileRef, 'md')}</div>;
});

interface TurnToolItem {
  readonly id: string;
  readonly name: string;
  readonly label?: string;
  readonly status: string;
  readonly output?: string;
  readonly input?: Record<string, unknown>;
}

const TurnActivityTrace = memo(function TurnActivityTrace({
  reasoning,
  toolCalls,
  streaming,
  defaultExpanded,
  turnStartedAt,
}: {
  readonly reasoning?: string;
  readonly toolCalls?: readonly TurnToolItem[];
  readonly streaming?: boolean;
  readonly defaultExpanded?: boolean;
  readonly turnStartedAt?: number | null;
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
        {streaming && turnStartedAt && (
          <TurnElapsedLabel
            startedAt={turnStartedAt}
            decimals={1}
            style={{ fontFamily: 'var(--mono)', fontSize: 10.5, opacity: 0.72 }}
          />
        )}
      </button>

      {open && (hasReasoning || hasTools) && (
        <div className="tk-turn-trace-body">
          {hasReasoning && <div className="tk-trace-reasoning">{reasoning!.trim()}</div>}
          {hasTools && (
            <div className="tk-trace-tools">
              {tools.map((tool) => {
                const expanded = openToolId === tool.id;
                const hasOutput = Boolean(tool.output && tool.output.trim().length > 0);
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
                      {hasOutput && (
                        <span className="tk-trace-tool-hint">{expanded ? 'hide' : 'output'}</span>
                      )}
                    </button>
                    {expanded && hasOutput && (
                      <pre className="tk-trace-tool-out">{tool.output!.slice(0, 3000)}</pre>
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
  turnDiffBadge,
  onInspectTurnDiff,
  onApplyPatchBlock,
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
  readonly turnDiffBadge?: { readonly checkpointId: string; readonly filesChanged: number; readonly label: string } | null;
  readonly onInspectTurnDiff?: (checkpointId: string) => void;
  readonly onApplyPatchBlock?: (patchText: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [editingFork, setEditingFork] = useState(false);
  const [forkDraft, setForkDraft] = useState('');
  const [forkWorktree, setForkWorktree] = useState(true);
  const [forkSubmitting, setForkSubmitting] = useState(false);
  const isStreaming = Boolean(msg.streaming);
  const segments = useMemo(() => parseStreamingMarkdownSegments(msg.content || ''), [msg.content]);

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
              />
            ),
          )}
          {isStreaming && <span className="tk-stream-caret" aria-hidden="true" />}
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
  turnDiffByMessageId,
  onInspectTurnDiff,
  onApplyPatchBlock,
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
  readonly turnDiffByMessageId?: Readonly<
    Record<string, { readonly checkpointId: string; readonly filesChanged: number; readonly label: string }>
  >;
  readonly onInspectTurnDiff?: (checkpointId: string) => void;
  readonly onApplyPatchBlock?: (patchText: string) => void;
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
            turnDiffBadge={turnDiffByMessageId?.[String(msg.id)] ?? null}
            onInspectTurnDiff={onInspectTurnDiff}
            onApplyPatchBlock={onApplyPatchBlock}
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
