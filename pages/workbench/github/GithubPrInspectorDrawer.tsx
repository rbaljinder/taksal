/**
 * Wave 90: Zero-Worktree PR Inspector Drawer (`pages/workbench/github/GithubPrInspectorDrawer.tsx`).
 * Extracted cleanly from `GithubCockpitView.tsx` (Overview & Commits | Unified Diff | Threads & Batched Review).
 */
import { useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import type { GithubPrRow, PrDetailViewData } from '../GithubCockpitView.tsx';

export interface PrInlineThreadRow {
  readonly author: string;
  readonly file: string;
  readonly line: number;
  readonly body: string;
  readonly resolved?: boolean;
}

export interface GithubPrInspectorDrawerProps {
  readonly pr: GithubPrRow;
  readonly detail: PrDetailViewData | undefined;
  readonly fallbackThreads: readonly PrInlineThreadRow[];
  readonly busy: boolean;
  readonly reviewEvent: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
  readonly reviewBody: string;
  readonly onResolvePrThread?: (prId: number, resolve: boolean) => void;
  readonly onJumpToCodeFile?: (filePath: string, line?: number) => void;
  readonly onReplyPrThread?: (prId: number, body: string, file?: string, line?: number) => void;
  readonly onSubmitBatchedReview?: (
    prId: number,
    event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT',
    body: string,
    comments: readonly { path: string; line: number; body: string; suggestion?: string }[],
  ) => void;
}

export function GithubPrInspectorDrawer({
  pr,
  detail,
  fallbackThreads,
  busy,
  reviewEvent,
  reviewBody,
  onResolvePrThread,
  onJumpToCodeFile,
  onReplyPrThread,
  onSubmitBatchedReview,
}: GithubPrInspectorDrawerProps) {
  const [inspectorSubTab, setInspectorSubTab] = useState<'overview' | 'diff' | 'threads'>('overview');
  const [replyText, setReplyText] = useState('');
  const [queued, setQueued] = useState<Array<{ id: string; path: string; line: number; body: string; suggestion?: string }>>([]);
  const [draftFile, setDraftFile] = useState('server/worktree.ts');
  const [draftLine, setDraftLine] = useState('42');
  const [draftBody, setDraftBody] = useState('');
  const [draftSuggestion, setDraftSuggestion] = useState('');

  return (
    <div
      className="tk-pr-inspector"
      style={{
        borderTop: '1px solid var(--line)',
        paddingTop: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div className="tk-seg-track">
          {(
            [
              ['overview', `Overview & Commits (${detail?.commits.length ?? 0})`],
              ['diff', 'Unified Diff'],
              ['threads', `Threads (${detail?.threads.length ?? fallbackThreads.length})`],
            ] as const
          ).map(([tid, tlabel]) => (
            <button
              key={tid}
              type="button"
              className="tk-seg"
              data-active={inspectorSubTab === tid ? 'true' : undefined}
              onClick={() => setInspectorSubTab(tid)}
            >
              {tlabel}
            </button>
          ))}
        </div>
        {detail && (
          <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
            {detail.mergeable} · {detail.source === 'live' ? 'live gh' : 'local preview'}
          </span>
        )}
      </div>

      {!detail ? (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '10px 4px' }}>
          Loading PR #{pr.pr_number} details, commits, and unified diff…
        </div>
      ) : inspectorSubTab === 'overview' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 10 }}>
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--raised)',
              padding: '9px 11px',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              maxHeight: 220,
              overflow: 'auto',
            }}
          >
            {detail.body || '(No PR description provided.)'}
          </div>
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--raised)',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              maxHeight: 220,
              overflow: 'auto',
            }}
          >
            <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', fontWeight: 600 }}>
              COMMITS ({detail.commits.length})
            </div>
            {detail.commits.map((c, ci) => (
              <div key={`${c.sha}-${ci}`} style={{ fontSize: 11.5, display: 'flex', gap: 6, alignItems: 'baseline' }}>
                <span style={{ fontFamily: 'var(--mono)', color: 'var(--accent)', fontSize: 10.5 }}>{c.sha}</span>
                <span style={{ color: 'var(--ink)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {c.message}
                </span>
                <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>@{c.author}</span>
              </div>
            ))}
          </div>
        </div>
      ) : inspectorSubTab === 'diff' ? (
        <pre
          style={{
            margin: 0,
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--raised)',
            padding: '10px 12px',
            fontFamily: 'var(--mono)',
            fontSize: 11,
            lineHeight: 1.45,
            maxHeight: 280,
            overflow: 'auto',
            whiteSpace: 'pre',
          }}
        >
          {detail.diffPatch.split('\n').slice(0, 140).map((ln, idx) => (
            <div
              key={idx}
              style={{
                color: ln.startsWith('+') && !ln.startsWith('+++')
                  ? 'var(--status-good)'
                  : ln.startsWith('-') && !ln.startsWith('---')
                    ? 'var(--status-critical)'
                    : ln.startsWith('@@') || ln.startsWith('diff --git')
                      ? 'var(--accent)'
                      : 'var(--ink)',
              }}
            >
              {ln || ' '}
            </div>
          ))}
        </pre>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(detail.threads.length > 0 ? detail.threads : fallbackThreads).map((th, ti) => (
            <div
              key={`ins-th-${ti}`}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--raised)',
                padding: '7px 10px',
                fontSize: 11.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                <span style={{ color: 'var(--accent)' }}>{th.file}:{th.line} · @{th.author}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {onResolvePrThread && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ fontSize: 10.5, color: 'var(--status-good)' }}
                      disabled={busy}
                      onClick={() => onResolvePrThread(pr.id, true)}
                      title="Resolve this review thread on GitHub"
                    >
                      Resolve
                    </button>
                  )}
                  {onJumpToCodeFile && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ fontSize: 10.5 }}
                      onClick={() => onJumpToCodeFile(th.file, th.line)}
                    >
                      Jump to File
                    </button>
                  )}
                </div>
              </div>
              <div style={{ marginTop: 3, color: 'var(--ink)' }}>{th.body}</div>
            </div>
          ))}
          {onReplyPrThread && (
            <form
              style={{ display: 'flex', gap: 6, alignItems: 'center' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!replyText.trim()) return;
                const firstTh = (detail.threads.length > 0 ? detail.threads : fallbackThreads)[0];
                onReplyPrThread(pr.id, replyText.trim(), firstTh?.file, firstTh?.line);
                setReplyText('');
              }}
            >
              <div style={{ flex: 1 }}>
                <TextField
                  label="Reply to PR thread"
                  labelHidden
                  value={replyText}
                  onValueChange={setReplyText}
                  placeholder="Reply to PR review thread directly from Taksal…"
                />
              </div>
              <button type="submit" className="tk-primary-cta" disabled={busy || !replyText.trim()}>
                Reply
              </button>
            </form>
          )}

          {onSubmitBatchedReview && (
            <div
              style={{
                borderTop: '1px solid var(--line)',
                paddingTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
                <strong>Batched Inline Review Composer ({queued.length} drafted)</strong>
                {queued.length > 0 && (
                  <button
                    type="button"
                    className="tk-primary-cta"
                    disabled={busy}
                    onClick={() => {
                      onSubmitBatchedReview(
                        pr.id,
                        reviewEvent,
                        reviewBody.trim() || `Submitted ${queued.length} inline comment(s) from Taksal.`,
                        queued,
                      );
                      setQueued([]);
                    }}
                  >
                    Submit Atomic Review ({queued.length})
                  </button>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) 76px minmax(0, 2fr) auto', gap: 6, alignItems: 'center' }}>
                <TextField
                  label="File path"
                  labelHidden
                  value={draftFile}
                  onValueChange={setDraftFile}
                  placeholder="server/github.ts"
                />
                <TextField
                  label="Line"
                  labelHidden
                  value={draftLine}
                  onValueChange={setDraftLine}
                  placeholder="42"
                />
                <TextField
                  label="Inline comment"
                  labelHidden
                  value={draftBody}
                  onValueChange={setDraftBody}
                  placeholder="Inline review comment…"
                />
                <button
                  type="button"
                  className="tk-btn-secondary"
                  disabled={!draftFile.trim() || !draftBody.trim()}
                  onClick={() => {
                    const lineNum = Math.max(1, Number.parseInt(draftLine, 10) || 1);
                    setQueued((prev) => [
                      ...prev,
                      {
                        id: `${Date.now()}-${Math.random()}`,
                        path: draftFile.trim(),
                        line: lineNum,
                        body: draftBody.trim(),
                        ...(draftSuggestion.trim() ? { suggestion: draftSuggestion.trim() } : {}),
                      },
                    ]);
                    setDraftBody('');
                    setDraftSuggestion('');
                  }}
                >
                  + Queue Draft
                </button>
              </div>
              <TextField
                label="Optional GitHub suggestion block"
                labelHidden
                value={draftSuggestion}
                onValueChange={setDraftSuggestion}
                placeholder="Optional replacement code for GitHub ```suggestion``` block…"
              />
              {queued.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {queued.map((dc) => (
                    <div
                      key={dc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '4px 8px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--line)',
                        background: 'var(--surface)',
                        fontSize: 11,
                        fontFamily: 'var(--mono)',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {dc.path}:{dc.line} — {dc.body}
                        {dc.suggestion ? ' [+suggestion]' : ''}
                      </span>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        onClick={() => setQueued((prev) => prev.filter((x) => x.id !== dc.id))}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
