import { memo, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { DiffSurface, type CodeSelectionSnippet, type DiffAnnotation } from '@mistriwork/agent-ui';
import { extractPatchHunks, PatchReviewBar, type PatchHunkDecision } from '@mistriwork/agent-ui/agent-dag';
import { parseUnifiedDiff } from '@mistriwork/agent-ui/diff-parser';
import { Select, TextArea, TextField } from '@mistriwork/mistri/page';
import { splitFilePatchIntoHunks } from '../workbenchHelpers.ts';
import { parseGithubSuggestionBlocks } from '../../shared/prSuggestions.ts';
import { buildBatchReviewThreadsPrompt, buildHunkAiPrompt } from './dailyWorkflowHelpers.ts';
import { type WorktreeBranchStashSnapshot } from './GitBranchStashModal.tsx';
import { UiIcon, type MultiRepoFilePatch, type PendingLineComment } from './uiPrimitives.tsx';

export interface DraftPrCommentUiItem {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly body: string;
}

export interface DiffCommentRowUi {
  readonly id: number;
  readonly workspace_id: number;
  readonly file_path: string;
  readonly line_number: number;
  readonly status: string;
  readonly body: string;
}

export interface PierreDiffReviewListProps {
  readonly focusedWorkspace: { readonly id: number; readonly branch: string } | undefined;
  readonly focusedRepo: { readonly id: number; readonly name: string } | undefined;
  readonly activeSessionId: number | undefined;
  readonly scopedWorkspaceId: number | 'all';
  readonly isMultiRepoSession: boolean;
  readonly activeBranchSnapshot: WorktreeBranchStashSnapshot | null;
  readonly branchBusyOp: string | null;
  readonly spendBudget: { readonly status: 'ok' | 'warn' | 'exceeded'; readonly headline: string };
  readonly prDraftComments: readonly DraftPrCommentUiItem[];
  readonly matchingOpenPrForBranch: { readonly repo_slug: string; readonly pr_number: number } | null;
  readonly prDraftEvent: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';
  readonly prDraftSummary: string;
  readonly submittingPrDraft: boolean;
  readonly pendingComment: PendingLineComment | null;
  readonly commentBody: string;
  readonly busy: boolean;
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly diffShowAllStacked: boolean;
  readonly activeDiffSelection: MultiRepoFilePatch | null;
  readonly viewedFiles: Readonly<Record<string, boolean>>;
  readonly collapsedDiffFiles: Readonly<Record<string, boolean>>;
  readonly selectedDiffFile: string | null | undefined;
  readonly expandedHunksByFile: Readonly<Record<string, boolean>>;
  readonly stagedFilesByWs: Readonly<Record<number, readonly string[]>>;
  readonly fileOverlapsByKey: Readonly<
    Record<string, { readonly otherSessions: readonly { readonly sessionTitle: string }[] }>
  >;
  readonly activeHunkCursor: { readonly fileKey: string; readonly hunkIndex: number } | null;
  readonly diffStyle: 'unified' | 'split';
  readonly diffCommentList: readonly DiffCommentRowUi[];
  readonly lineTarget?: { key: string; line: number };
  readonly onBackToMessage?: () => void;
  readonly onRevealComment: (comment: DiffCommentRowUi) => void;
  readonly scopedComments: readonly DiffCommentRowUi[];
  readonly annotationsForPatchFile: (workspaceId: number, filePath: string) => DiffAnnotation[];
  readonly onOpenBranchDrawer: () => void;
  readonly onRebaseBase: () => void;
  readonly onOpenSettings: () => void;
  readonly onClearPrDraft: () => void;
  readonly onRemovePrDraftComment: (id: string) => void;
  readonly onChangePrDraftEvent: (ev: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES') => void;
  readonly onChangePrDraftSummary: (val: string) => void;
  readonly onSubmitLocalPrReviewDraft: () => void;
  readonly onDismissPendingComment: () => void;
  readonly onChangeCommentBody: (val: string) => void;
  readonly onAddPrDraftFromPending: (item: DraftPrCommentUiItem) => void;
  readonly onQueuePendingCommentInComposer: (snippet: string, file: string, line: number) => void;
  readonly onSubmitLineComment: (sendImmediately: boolean) => void;
  readonly onBrowseCode: () => void;
  readonly onWriteMcpConfig: () => void;
  readonly onPromptAgent: () => void;
  readonly onScanRepoGenerateSpec: () => void;
  readonly onSyncGithubCockpit: () => void;
  readonly onOpenConnectors: () => void;
  readonly onSpawnResearcher: () => void;
  readonly onToggleCollapsedDiffFile: (fileKey: string) => void;
  readonly onOpenConflicts: () => void;
  readonly onToggleExpandedHunks: (fileKey: string) => void;
  readonly onStageOrUnstageFile: (workspaceId: number, filePath: string, isStaged: boolean) => void;
  readonly onToggleViewedFile: (fileKey: string) => void;
  readonly onStartComment: (comment: PendingLineComment) => void;
  readonly onOpenFileInCodeEditor: (workspaceId: number, filePath: string) => void;
  readonly onRevertFile: (workspaceId: number, filePath: string) => void;
  readonly onSelectHunk: (fileKey: string, hunkIndex: number) => void;
  readonly onStageHunk: (workspaceId: number, patch: string) => void;
  readonly onRevertHunk: (workspaceId: number, patch: string) => void;
  readonly onRunHunkAiPrompt: (prompt: string) => void;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onSendSavedComment: (commentId: number) => void;
  readonly onApplyPrSuggestion?: (args: {
    readonly workspaceId: number;
    readonly filePath: string;
    readonly startLine: number;
    readonly replacement: string;
  }) => Promise<void> | void;
  readonly setPendingComment?: Dispatch<SetStateAction<PendingLineComment | null>>;
}

export const PierreDiffReviewList = memo(function PierreDiffReviewList({
  focusedWorkspace,
  focusedRepo,
  activeSessionId,
  scopedWorkspaceId,
  isMultiRepoSession,
  activeBranchSnapshot,
  branchBusyOp,
  spendBudget,
  prDraftComments,
  matchingOpenPrForBranch,
  prDraftEvent,
  prDraftSummary,
  submittingPrDraft,
  pendingComment,
  commentBody,
  busy,
  multiRepoFilePatches,
  diffShowAllStacked,
  activeDiffSelection,
  viewedFiles,
  collapsedDiffFiles,
  selectedDiffFile,
  expandedHunksByFile,
  stagedFilesByWs,
  fileOverlapsByKey,
  activeHunkCursor,
  diffStyle,
  diffCommentList,
  lineTarget,
  onBackToMessage,
  onRevealComment,
  scopedComments,
  annotationsForPatchFile,
  onOpenBranchDrawer,
  onRebaseBase,
  onOpenSettings,
  onClearPrDraft,
  onRemovePrDraftComment,
  onChangePrDraftEvent,
  onChangePrDraftSummary,
  onSubmitLocalPrReviewDraft,
  onDismissPendingComment,
  onChangeCommentBody,
  onAddPrDraftFromPending,
  onQueuePendingCommentInComposer,
  onSubmitLineComment,
  onBrowseCode,
  onWriteMcpConfig,
  onPromptAgent,
  onScanRepoGenerateSpec,
  onSyncGithubCockpit,
  onOpenConnectors,
  onSpawnResearcher,
  onToggleCollapsedDiffFile,
  onOpenConflicts,
  onToggleExpandedHunks,
  onStageOrUnstageFile,
  onToggleViewedFile,
  onStartComment,
  onOpenFileInCodeEditor,
  onRevertFile,
  onSelectHunk,
  onStageHunk,
  onRevertHunk,
  onRunHunkAiPrompt,
  onAddToChat,
  onSendSavedComment,
  onApplyPrSuggestion,
}: PierreDiffReviewListProps) {
  const [applyingSuggestionKey, setApplyingSuggestionKey] = useState<string | null>(null);
  const visiblePatches = diffShowAllStacked
    ? multiRepoFilePatches
    : activeDiffSelection
      ? [activeDiffSelection]
      : [];

  const [currentThread, setCurrentThread] = useState<number>();
  const [staleLine, setStaleLine] = useState(false);
  const [hunkDecisions, setHunkDecisions] = useState<Record<string, PatchHunkDecision>>({});
  const [selectedThreadIds, setSelectedThreadIds] = useState<Record<number, boolean>>({});
  const open = scopedComments.filter(c => c.status === 'open');
  const selectedOpenThreads = open.filter((c) => selectedThreadIds[c.id]);
  const toggleThreadSelection = (id: number) =>
    setSelectedThreadIds((prev) => ({ ...prev, [id]: !prev[id] }));
  const parsedFilesByKey = useMemo(() => {
    const out = new Map<string, ReturnType<typeof parseUnifiedDiff>>();
    for (const item of visiblePatches) {
      if (!expandedHunksByFile[item.key]) continue;
      out.set(item.key, parseUnifiedDiff(item.patch));
    }
    return out;
  }, [visiblePatches, expandedHunksByFile]);
  const reveal = (comment: DiffCommentRowUi) => {
    setCurrentThread(comment.id);
    onRevealComment(comment);
  };
  useEffect(() => {
    setStaleLine(false);
    if (!lineTarget) return;
    const card = document.getElementById(`tk-diff-file-${lineTarget.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest' });
    if (!lineTarget.line) return;
    // Pierre renders asynchronously inside an open shadow root.
    let attempts = 0;
    const timer = window.setInterval(() => {
      const root = card.querySelector('diffs-container')?.shadowRoot;
      const row = root?.querySelector<HTMLElement>(`[data-line="${lineTarget.line}"]:not([data-line-type="change-deletion"])`);
      if (!row && ++attempts < 20) return;
      window.clearInterval(timer);
      if (!row) { setStaleLine(true); return; }
      row.scrollIntoView({ block: 'center' });
      row.animate([{ backgroundColor: 'var(--accent)' }, { backgroundColor: 'transparent' }],
        { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1600 });
    }, 75);
    return () => window.clearInterval(timer);
  }, [lineTarget]);

  return (
    <div className="tk-review-stack">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0, minWidth: 0 }}>
      {(onBackToMessage || open.length > 0) && <div className="tk-discussion-nav" style={{ margin: '8px 14px 4px' }}>
        {onBackToMessage && <button type="button" className="tk-ghost tk-ghost-xs" onClick={onBackToMessage}>← Back to message</button>}
        {open.length > 0 && <button type="button" className="tk-ghost tk-ghost-xs tk-num"
          style={{ color: 'var(--ink)', fontWeight: 500 }}
          onClick={() => reveal(open[(open.findIndex(c => c.id === currentThread) + 1) % open.length])}>
          <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
          Next thread · {open.length} open
        </button>}
        {staleLine && <span role="status" style={{ color: 'var(--ink-muted)', fontSize: 11 }}>Line {lineTarget?.line} is outside this patch.</span>}
      </div>}
      {/* Wave 42.2 — Auto-Rebase Drift Banner */}
      {focusedWorkspace && activeBranchSnapshot && activeBranchSnapshot.behindBase > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '8px 12px',
            borderRadius: 'var(--radius)',
            border: '1px solid color-mix(in srgb, var(--status-warning) 38%, var(--line))',
            background: 'color-mix(in srgb, var(--status-warning) 8%, var(--surface))',
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
            <span>
              <strong>
                {activeBranchSnapshot.behindBase} commit{activeBranchSnapshot.behindBase === 1 ? '' : 's'} behind
              </strong>{' '}
              <code>{activeBranchSnapshot.baseBranch}</code>
              {activeBranchSnapshot.aheadBase > 0 && ` (↑${activeBranchSnapshot.aheadBase} ahead)`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onOpenBranchDrawer}>
              Branches
            </button>
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11.5, height: 24, padding: '0 10px' }}
              disabled={branchBusyOp === 'rebase_base'}
              onClick={onRebaseBase}
            >
              {branchBusyOp === 'rebase_base' ? 'Rebasing…' : `Rebase onto ${activeBranchSnapshot.baseBranch}`}
            </button>
          </div>
        </div>
      )}

      {/* Wave 42.4 — Daily & Per-Repo Spend Cap Alert Banner */}
      {spendBudget.status !== 'ok' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '7px 12px',
            borderRadius: 'var(--radius)',
            border: `1px solid color-mix(in srgb, ${spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)'} 42%, var(--line))`,
            background: `color-mix(in srgb, ${spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)'} 8%, var(--surface))`,
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span
              className="tk-dot"
              style={{ background: spendBudget.status === 'exceeded' ? 'var(--status-critical)' : 'var(--status-warning)' }}
            />
            <span className="tk-num">{spendBudget.headline}</span>
          </div>
          <button type="button" className="tk-ghost tk-ghost-xs" onClick={onOpenSettings}>
            Spend Caps
          </button>
        </div>
      )}

      {/* Wave 42.1 — Batched Local Diff -> GitHub PR Review Draft Tray */}
      {prDraftComments.length > 0 && (
        <div
          style={{
            border: '1px solid color-mix(in srgb, var(--accent) 45%, var(--line))',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <strong style={{ fontSize: 12 }}>
                GitHub PR Review Draft ({prDraftComments.length} comment{prDraftComments.length === 1 ? '' : 's'})
              </strong>
              {matchingOpenPrForBranch && (
                <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                  {matchingOpenPrForBranch.repo_slug}#{matchingOpenPrForBranch.pr_number}
                </span>
              )}
            </div>
            <button type="button" className="tk-ghost tk-ghost-xs" onClick={onClearPrDraft}>
              Clear Draft
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {prDraftComments.map((c) => (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 6,
                  background: 'var(--raised)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <code style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--accent)' }}>
                    {c.file}:{c.line}
                  </code>{' '}
                  <span style={{ color: 'var(--ink)' }}>{c.body}</span>
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-xs"
                  aria-label="Remove drafted PR comment"
                  onClick={() => onRemovePrDraftComment(c.id)}
                >
                  <UiIcon name="close" size={10} />
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ width: 165 }}>
              <Select
                label="Review event"
                labelHidden
                value={prDraftEvent}
                onValueChange={(v) => onChangePrDraftEvent(v as 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES')}
                options={[
                  { value: 'COMMENT', label: 'Comment' },
                  { value: 'APPROVE', label: 'Approve' },
                  { value: 'REQUEST_CHANGES', label: 'Request Changes' },
                ]}
              />
            </div>
            <div style={{ flex: '1 1 200px', minWidth: 160 }}>
              <TextField
                label="Review summary"
                labelHidden
                value={prDraftSummary}
                onValueChange={onChangePrDraftSummary}
                placeholder="Optional top-level PR review summary…"
              />
            </div>
            <button
              type="button"
              className="tk-primary-cta"
              disabled={submittingPrDraft || !matchingOpenPrForBranch}
              onClick={onSubmitLocalPrReviewDraft}
            >
              {submittingPrDraft
                ? 'Submitting…'
                : matchingOpenPrForBranch
                  ? `Submit PR #${matchingOpenPrForBranch.pr_number} Review`
                  : 'Sync PR to Submit'}
            </button>
          </div>
        </div>
      )}

      {pendingComment && (
        <div
          style={{
            border: '1px solid var(--accent)',
            borderRadius: 'var(--radius)',
            padding: 12,
            background: 'var(--raised)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <strong style={{ color: 'var(--accent)' }}>
              Review comment on {pendingComment.file}:{pendingComment.line}
            </strong>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              aria-label="Dismiss comment editor"
              onClick={onDismissPendingComment}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>
          {pendingComment.code && (
            <code
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 11,
                padding: '4px 8px',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pendingComment.code}
            </code>
          )}
          <TextArea
            label="Review comment"
            labelHidden
            value={commentBody}
            onValueChange={onChangeCommentBody}
            rows={2}
            placeholder="Describe the change you want the agent to make on this line…"
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={commentBody.trim().length < 2}
              onClick={() => {
                onAddPrDraftFromPending({
                  id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  file: pendingComment.file,
                  line: pendingComment.line,
                  body: commentBody.trim(),
                });
              }}
            >
              + Draft PR Comment
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={commentBody.trim().length < 2}
              onClick={() => {
                const snippet = `- \`${pendingComment.file}:${pendingComment.line}\`: ${commentBody.trim()}`;
                onQueuePendingCommentInComposer(snippet, pendingComment.file, pendingComment.line);
              }}
            >
              Queue in Composer
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={busy || commentBody.trim().length < 2}
              onClick={() => onSubmitLineComment(false)}
            >
              Save Open
            </button>
            <button
              type="button"
              className="tk-primary-cta"
              disabled={busy || commentBody.trim().length < 2}
              onClick={() => onSubmitLineComment(true)}
            >
              Send to Agent
            </button>
          </div>
        </div>
      )}

      {multiRepoFilePatches.length === 0 ? (
        <div
          style={{
            padding: '24px 22px',
            border: '1px dashed var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                Clean working tree · {scopedWorkspaceId === 'all' ? 'attached repos' : focusedWorkspace?.branch ?? 'workspace'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                No uncommitted diffs yet. Kick off your first workflow in one click:
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="tk-btn-secondary" onClick={onBrowseCode}>
                Browse &amp; Edit Code
              </button>
              {focusedWorkspace && (
                <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={onWriteMcpConfig}>
                  Write .mcp.json
                </button>
              )}
              <button type="button" className="tk-ghost tk-ghost-sm" onClick={onPromptAgent}>
                Prompt Agent
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            {[
              {
                key: 'spec',
                tag: 'SPEC & VERIFY',
                title: 'Scan Repo & Generate SPEC.md',
                desc: 'Inspect the repository structure and draft a verification-ready SPEC.md with build & test checks.',
                disabled: busy || !activeSessionId,
                onClick: onScanRepoGenerateSpec,
              },
              {
                key: 'github',
                tag: 'GITHUB COCKPIT',
                title: 'Sync GitHub PRs & CI',
                desc: 'Pull open PRs, review queue items, and GitHub Actions check rollups directly into Taksal.',
                disabled: busy || !focusedRepo,
                onClick: onSyncGithubCockpit,
              },
              {
                key: 'connectors',
                tag: 'CONNECTORS HUB',
                title: 'Start from Jira / Slack',
                desc: 'Pull Jira tickets, Confluence RFCs, or Slack/Teams threads and spin up an isolated worktree.',
                disabled: false,
                onClick: onOpenConnectors,
              },
              {
                key: 'researcher',
                tag: 'SUB-AGENT',
                title: 'Spawn Researcher to Map Codebase',
                desc: 'Launch a read-only researcher sub-agent to map architecture, entrypoints, and hot files.',
                disabled: busy || !activeSessionId,
                onClick: onSpawnResearcher,
              },
            ].map((card) => (
              <button
                key={card.key}
                type="button"
                disabled={card.disabled}
                onClick={card.onClick}
                style={{
                  textAlign: 'left',
                  padding: '12px 13px',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  cursor: card.disabled ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  opacity: card.disabled ? 0.6 : 1,
                }}
              >
                <span style={{ fontSize: 10, fontFamily: 'var(--mono)', fontWeight: 700, color: 'var(--accent)', letterSpacing: '0.04em' }}>
                  {card.tag}
                </span>
                <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>{card.title}</strong>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.4 }}>{card.desc}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '4px 14px',
              borderBottom: '1px solid var(--line)',
              background: 'var(--ground)',
              fontSize: 10.5,
              color: 'var(--ink-muted)',
              fontFamily: 'var(--mono)',
              flexWrap: 'wrap',
            }}
          >
            <span>
              Diff keys: <kbd className="tk-kbd">j</kbd>/<kbd className="tk-kbd">k</kbd> file ·{' '}
              <kbd className="tk-kbd">[</kbd>/<kbd className="tk-kbd">]</kbd> hunk ·{' '}
              <kbd className="tk-kbd">a</kbd> accept · <kbd className="tk-kbd">x</kbd> revert ·{' '}
              <kbd className="tk-kbd">c</kbd> comment · <kbd className="tk-kbd">r</kbd> review
            </span>
            <span>{visiblePatches.length} file{visiblePatches.length === 1 ? '' : 's'}</span>
          </div>
          {visiblePatches.map((fileItem) => {
          const isViewed = Boolean(viewedFiles[fileItem.key]);
          const isCollapsed = Boolean(collapsedDiffFiles[fileItem.key]);
          const isFocusedFile = selectedDiffFile === fileItem.key || selectedDiffFile === fileItem.path;
          const fileHunks = splitFilePatchIntoHunks(fileItem.patch);
          const hunksExpanded = Boolean(expandedHunksByFile[fileItem.key]);
          const totalDelta = Math.max(1, fileItem.additions + fileItem.deletions);
          const addPct = Math.round((fileItem.additions / totalDelta) * 100);
          const delPct = 100 - addPct;
          const openFileCommentCount = diffCommentList.filter(
            (c) => c.workspace_id === fileItem.workspaceId && c.file_path === fileItem.path && c.status === 'open',
          ).length;
          const overlap = fileOverlapsByKey[fileItem.key];
          const isStaged = (stagedFilesByWs[fileItem.workspaceId] ?? []).includes(fileItem.path);

          return (
            <div
              key={fileItem.key}
              id={`tk-diff-file-${fileItem.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
              className="tk-diff-card"
              style={{
                border: 'none',
                borderBottom: '1px solid var(--line)',
                borderRadius: 0,
                overflow: 'hidden',
                background: 'var(--surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  rowGap: 4,
                  columnGap: 8,
                  padding: '6px 14px',
                  minHeight: 36,
                  borderBottom: isCollapsed ? 'none' : '1px solid var(--line)',
                  background: isFocusedFile ? 'color-mix(in srgb, var(--raised) 55%, var(--surface))' : 'var(--surface)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 160px', minWidth: 0, overflow: 'hidden' }}>
                  <button
                    type="button"
                    className="tk-tree-caret"
                    onClick={() => onToggleCollapsedDiffFile(fileItem.key)}
                    title={isCollapsed ? 'Expand file diff' : 'Collapse file diff'}
                    aria-label={isCollapsed ? `Expand ${fileItem.path}` : `Collapse ${fileItem.path}`}
                  >
                    <UiIcon name="chevron" size={11} open={!isCollapsed} />
                  </button>
                  <code
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11.5,
                      fontWeight: 600,
                      letterSpacing: '-0.014em',
                      color: isViewed ? 'var(--ink-muted)' : 'var(--ink)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={isMultiRepoSession ? `${fileItem.shortRepo} · ${fileItem.path}` : fileItem.path}
                  >
                    {fileItem.path}
                  </code>
                  <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', flexShrink: 0, opacity: 0.9 }}>
                    <span style={{ color: 'var(--status-good)' }}>+{fileItem.additions}</span>{' '}
                    <span style={{ color: 'var(--status-critical)' }}>-{fileItem.deletions}</span>
                  </span>
                  <span
                    className="tk-diff-secondary-action"
                    title={`Change density: +${fileItem.additions} / -${fileItem.deletions} across ${fileHunks.length} hunk(s)${openFileCommentCount > 0 ? ` · ${openFileCommentCount} open comment(s)` : ''}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 34,
                        height: 5,
                        borderRadius: 999,
                        overflow: 'hidden',
                        display: 'inline-flex',
                        background: 'var(--line)',
                      }}
                    >
                      {addPct > 0 && (
                        <span style={{ width: `${addPct}%`, background: 'var(--status-good)', display: 'block' }} />
                      )}
                      {delPct > 0 && (
                        <span style={{ width: `${delPct}%`, background: 'var(--status-critical)', display: 'block' }} />
                      )}
                    </span>
                    {openFileCommentCount > 0 && (
                      <span
                        className="tk-dot"
                        style={{ width: 6, height: 6, background: 'var(--status-warning)' }}
                      />
                    )}
                  </span>
                  {overlap && (
                    <button
                      type="button"
                      className="tk-overlap-pill tk-num tk-diff-secondary-action"
                      style={{ flexShrink: 0, padding: '0 5px' }}
                      onClick={onOpenConflicts}
                      title={`Overlap warning: also edited in ${overlap.otherSessions.map((s) => s.sessionTitle).join(', ')} — click to inspect conflicts`}
                    >
                      <span>⚡{overlap.otherSessions.length}</span>
                    </button>
                  )}
                </div>
                <div className="tk-diff-card-actions" style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                  {fileHunks.length > 0 && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs tk-num"
                      data-active={hunksExpanded ? 'true' : undefined}
                      onClick={() => onToggleExpandedHunks(fileItem.key)}
                      title="Toggle per-hunk Accept / Revert / Comment controls ([ / ] to step hunks)"
                    >
                      Hunks ({fileHunks.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                    data-active={isStaged ? 'true' : undefined}
                    disabled={busy}
                    onClick={() => onStageOrUnstageFile(fileItem.workspaceId, fileItem.path, isStaged)}
                    title={isStaged ? `Unstage ${fileItem.path}` : `Stage ${fileItem.path} for commit`}
                  >
                    <span style={{ color: isStaged ? 'var(--accent)' : undefined }}>
                      {isStaged ? 'Staged' : 'Stage'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                    data-active={isViewed ? 'true' : undefined}
                    onClick={() => onToggleViewedFile(fileItem.key)}
                    title={isViewed ? 'Mark file unviewed and expand' : 'Mark file viewed and collapse'}
                    aria-label={isViewed ? `Mark ${fileItem.path} unviewed` : `Mark ${fileItem.path} viewed`}
                  >
                    <span style={{ color: isViewed ? 'var(--status-good)' : 'var(--ink-muted)', display: 'inline-flex' }}>
                      <UiIcon name={isViewed ? 'check' : 'circle'} size={11} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs tk-diff-secondary-action"
                    onClick={() => onStartComment({ workspaceId: fileItem.workspaceId, file: fileItem.path, line: 1, code: '' })}
                    title={`Add review comment on ${fileItem.path}`}
                    aria-label={`Comment on ${fileItem.path}`}
                  >
                    <UiIcon name="plus" size={11} />
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    onClick={() => onOpenFileInCodeEditor(fileItem.workspaceId, fileItem.path)}
                    title={`Open ${fileItem.path} in code editor`}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    disabled={busy}
                    onClick={() => onRevertFile(fileItem.workspaceId, fileItem.path)}
                    title={`Revert ${fileItem.path}`}
                    aria-label={`Revert ${fileItem.path}`}
                  >
                    <UiIcon name="restore" size={11} />
                  </button>
                </div>
              </div>
              {!isCollapsed && hunksExpanded && fileHunks.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '6px 8px',
                    borderBottom: '1px solid var(--line)',
                    background: 'var(--ground)',
                  }}
                >
                  {(parsedFilesByKey.get(fileItem.key)?.length ?? 0) > 0 && (
                    <PatchReviewBar
                      files={parsedFilesByKey.get(fileItem.key)!}
                      decisions={hunkDecisions}
                      onDecisionChange={(hunkId, decision) =>
                        setHunkDecisions((prev) => ({ ...prev, [hunkId]: decision }))
                      }
                      onBulkDecision={(decision) => {
                        const parsed = parsedFilesByKey.get(fileItem.key) ?? [];
                        setHunkDecisions((prev) => {
                          const next = { ...prev };
                          for (const h of extractPatchHunks(parsed)) {
                            next[h.id] = decision;
                          }
                          return next;
                        });
                      }}
                      onApply={({ accepted, rejected }) => {
                        const acceptedIdx = new Set(
                          accepted
                            .map((id) => Number(id.split('#').pop()))
                            .filter((n) => Number.isInteger(n)),
                        );
                        const rejectedIdx = new Set(
                          rejected
                            .map((id) => Number(id.split('#').pop()))
                            .filter((n) => Number.isInteger(n)),
                        );
                        for (const hk of fileHunks) {
                          if (acceptedIdx.has(hk.index)) onStageHunk(fileItem.workspaceId, hk.patch);
                          else if (rejectedIdx.has(hk.index)) onRevertHunk(fileItem.workspaceId, hk.patch);
                        }
                        setHunkDecisions({});
                      }}
                      labels={{
                        title: `Batch Hunk Review · ${fileItem.path}`,
                        acceptHunk: 'Keep',
                        rejectHunk: 'Drop',
                        applyReviewed: 'Apply Reviewed Hunks',
                      }}
                    />
                  )}
                  {fileHunks.map((hk) => {
                    const isHunkFocused =
                      activeHunkCursor?.fileKey === fileItem.key && activeHunkCursor?.hunkIndex === hk.index;
                    return (
                      <div
                        key={`${fileItem.key}:hunk:${hk.index}`}
                        id={`tk-hunk-${fileItem.key.replace(/[^a-zA-Z0-9_-]/g, '_')}-${hk.index}`}
                        className="tk-hunk-row"
                        data-active={isHunkFocused ? 'true' : undefined}
                        onClick={() => onSelectHunk(fileItem.key, hk.index)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                          <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)' }}>
                            Hunk {hk.index + 1}/{fileHunks.length} · L{hk.newStart}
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
                            {hk.header}
                          </code>
                          <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, flexShrink: 0 }}>
                            <span style={{ color: 'var(--status-good)' }}>+{hk.additions}</span>{' '}
                            <span style={{ color: 'var(--status-critical)' }}>-{hk.deletions}</span>
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="tk-hunk-accept-btn"
                            disabled={busy}
                            title="Accept (Stage) this hunk (shortcut: a)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onStageHunk(fileItem.workspaceId, hk.patch);
                            }}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Revert this hunk (shortcut: x)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onRevertHunk(fileItem.workspaceId, hk.patch);
                            }}
                          >
                            Revert
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Ask agent to explain this hunk in plain language"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onRunHunkAiPrompt(
                                buildHunkAiPrompt('explain', {
                                  file: fileItem.path,
                                  startLine: hk.newStart,
                                  header: hk.header,
                                  patch: hk.patch,
                                }),
                              );
                            }}
                          >
                            Explain
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            disabled={busy}
                            title="Ask agent to generate focused unit tests for this hunk"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onRunHunkAiPrompt(
                                buildHunkAiPrompt('test', {
                                  file: fileItem.path,
                                  startLine: hk.newStart,
                                  header: hk.header,
                                  patch: hk.patch,
                                }),
                              );
                            }}
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-xs"
                            title="Add inline review comment on this hunk (shortcut: c)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onStartComment({
                                workspaceId: fileItem.workspaceId,
                                file: fileItem.path,
                                line: hk.newStart,
                                code: hk.header,
                              });
                            }}
                          >
                            Comment
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!isCollapsed && (
                <DiffSurface
                  patch={fileItem.patch}
                  selectedFile={fileItem.path}
                  diffStyle={diffStyle}
                  maxLinesPerFile={400}
                  annotations={annotationsForPatchFile(fileItem.workspaceId, fileItem.path)}
                  onLineComment={(file, line, content) =>
                    onStartComment({ workspaceId: fileItem.workspaceId, file: file || fileItem.path, line, code: content })
                  }
                  onAddToChat={onAddToChat}
                />
              )}
            </div>
          );
        })}
        </>
      )}

      </div>
      {/* Inline & Imported GitHub PR Review Comments */}
      {scopedComments.length > 0 && (
        <div className="tk-threads" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              marginBottom: 8,
            }}
          >
            <div className="tk-section-kicker">
              Review Comments &amp; PR Threads ({scopedComments.length})
            </div>
            {open.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {open.length > 1 && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    style={{ fontSize: 10.5 }}
                    onClick={() => {
                      const allSelected = selectedOpenThreads.length === open.length;
                      if (allSelected) {
                        setSelectedThreadIds({});
                      } else {
                        const next: Record<number, boolean> = {};
                        for (const item of open) next[item.id] = true;
                        setSelectedThreadIds(next);
                      }
                    }}
                  >
                    {selectedOpenThreads.length === open.length ? 'Clear' : `Select all (${open.length})`}
                  </button>
                )}
                <button
                  type="button"
                  className={selectedOpenThreads.length > 0 ? 'tk-primary-cta' : 'tk-btn-secondary'}
                  style={{ height: 22, padding: '0 9px', fontSize: 11 }}
                  disabled={busy}
                  onClick={() => {
                    const targets = selectedOpenThreads.length > 0 ? selectedOpenThreads : open;
                    const prompt = buildBatchReviewThreadsPrompt(targets);
                    if (prompt) {
                      onRunHunkAiPrompt(prompt);
                      setSelectedThreadIds({});
                    }
                  }}
                >
                  {selectedOpenThreads.length > 0
                    ? `Address ${selectedOpenThreads.length} Thread${selectedOpenThreads.length === 1 ? '' : 's'} with Agent`
                    : `Address All ${open.length} Open Thread${open.length === 1 ? '' : 's'}`}
                </button>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {scopedComments.map((c) => {
              const isGh = c.body.startsWith('[GH @');
              const isChecked = Boolean(selectedThreadIds[c.id]);
              return (
                <div
                  key={c.id}
                  style={{
                    fontSize: 12,
                    padding: '9px 12px',
                    border: isChecked ? '1px solid var(--accent)' : '1px solid var(--line)',
                    borderLeft: isGh ? '2.5px solid var(--status-info)' : '2.5px solid var(--accent)',
                    borderRadius: 8,
                    background: isChecked
                      ? 'color-mix(in srgb, var(--accent) 7%, var(--surface))'
                      : 'var(--surface)',
                    boxShadow: 'var(--tk-shadow-sm)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      {c.status === 'open' && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-label={`Select review thread at ${c.file_path}:${c.line_number}`}
                          onClick={() => toggleThreadSelection(c.id)}
                          style={{
                            width: 15,
                            height: 15,
                            borderRadius: 4,
                            border: isChecked ? '1px solid var(--accent)' : '1px solid var(--line-strong)',
                            background: isChecked ? 'var(--accent)' : 'var(--raised)',
                            color: 'var(--surface)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 10,
                            fontWeight: 700,
                            padding: 0,
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          {isChecked ? '✓' : ''}
                        </button>
                      )}
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-xs"
                        aria-pressed={currentThread === c.id}
                        style={{
                          whiteSpace: 'normal',
                          overflowWrap: 'anywhere',
                          height: 'auto',
                          padding: '1px 4px',
                          marginLeft: -4,
                          fontFamily: 'var(--mono)',
                          fontSize: 11,
                          fontWeight: 600,
                          color: 'var(--ink)',
                        }}
                        onClick={() => reveal(c)}
                      >
                        <span>{c.file_path}:{c.line_number}</span>
                        <span style={{ color: c.status === 'open' ? 'var(--status-warning)' : 'var(--ink-muted)', fontWeight: 500 }}>
                          · {c.status}
                        </span>
                      </button>
                    </div>
                    {c.status === 'open' && (
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ height: 22, padding: '0 8px', fontSize: 11, flexShrink: 0 }}
                        disabled={busy}
                        onClick={() => onSendSavedComment(c.id)}
                      >
                        Send to agent
                      </button>
                    )}
                  </div>
                  <div style={{ marginTop: 5, whiteSpace: 'pre-wrap', lineHeight: 1.5, color: 'color-mix(in srgb, var(--ink) 88%, var(--ink-muted))' }}>
                    {c.body}
                  </div>
                  {(() => {
                    const suggestions = parseGithubSuggestionBlocks(c.body);
                    if (suggestions.length === 0) return null;
                    return (
                      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {suggestions.map((sg) => {
                          const sgKey = `${c.id}:${sg.index}`;
                          return (
                            <div
                              key={sgKey}
                              style={{
                                border: '1px solid color-mix(in srgb, var(--status-good) 35%, var(--line))',
                                borderRadius: 6,
                                background: 'var(--raised)',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  padding: '4px 8px',
                                  borderBottom: '1px solid var(--line)',
                                  fontSize: 10.5,
                                  fontFamily: 'var(--mono)',
                                }}
                              >
                                <span style={{ color: 'var(--status-good)', fontWeight: 600 }}>
                                  Suggested change · L{c.line_number} ({sg.lineCount}L)
                                </span>
                                {onApplyPrSuggestion && (
                                  <button
                                    type="button"
                                    className="tk-primary-cta"
                                    style={{ height: 21, padding: '0 8px', fontSize: 10.5 }}
                                    disabled={busy || applyingSuggestionKey === sgKey}
                                    onClick={async () => {
                                      setApplyingSuggestionKey(sgKey);
                                      try {
                                        await onApplyPrSuggestion({
                                          workspaceId: c.workspace_id,
                                          filePath: c.file_path,
                                          startLine: c.line_number,
                                          replacement: sg.replacement,
                                        });
                                      } finally {
                                        setApplyingSuggestionKey(null);
                                      }
                                    }}
                                  >
                                    {applyingSuggestionKey === sgKey ? 'Applying…' : 'Apply suggestion'}
                                  </button>
                                )}
                              </div>
                              <pre
                                style={{
                                  margin: 0,
                                  padding: '6px 9px',
                                  fontSize: 11,
                                  fontFamily: 'var(--mono)',
                                  overflowX: 'auto',
                                  color: 'var(--ink)',
                                }}
                              >
                                {sg.replacement}
                              </pre>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
