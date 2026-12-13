/**
 * Memoized Co-Primary Workspace Chat / Agent Pane (`pages/workbench/WorkspaceChatPane.tsx`).
 *
 * Wave 79:
 * - Extracted from `pages/workbench.page.tsx` to isolate high-frequency chat streaming &
 *   composer re-renders from the Diff/Code surface and secondary tabs.
 * - Integrates `<TraceWaterfallPanel />` (Turn & Tool Latency Waterfall with Mistri 1.14
 *   `<Badge dot />` and loop detection) directly above `<ToolCallInspector />` in the `Tools` sub-tab.
 */
import { memo, useMemo } from 'react';
import {
  PlanView,
  ToolCallInspector,
  type AgentThreadMessage,
  type CodeSelectionSnippet,
  type ComposerAttachment,
  type ModelOption,
  type PlanStep,
  type ToolCallRecord,
} from '@mistriwork/agent-ui';
import { ChatThreadView } from './ChatThreadView.tsx';
import {
  ComposerDock,
  type ComposerDockProps,
  type ComposerImageAttachment,
  type ComposerMentionCandidate,
  type QueuedFollowupItem,
} from './ComposerDock.tsx';
import { TraceWaterfallPanel } from './TraceWaterfallPanel.tsx';
import { buildSessionTraceSpans, type SessionTurnLite } from './traceWaterfallHelpers.ts';
import type { EnvironmentDoctorViewReport } from './EnvironmentDoctorModal.tsx';
import {
  expandPromptTemplateClient,
  type ParsedTracebackFrame,
  type PromptTemplateUiItem,
  type TurnDiffBadge,
} from './dailyWorkflowHelpers.ts';
import { UiIcon, type ChatSubTab, type ReasoningEffort } from './uiPrimitives.tsx';

export interface WorkspaceChatPaneProps {
  readonly showDiffPane: boolean;
  readonly chatRatio: number;
  readonly chatPosition: 'center' | 'right';
  readonly activeSession: (ComposerDockProps['activeSession'] & {
    readonly title: string;
    readonly status: string;
    readonly agent_role: string;
    readonly runtime_kind?: string | null;
    readonly last_error?: string | null;
  }) | null;
  readonly activeAttached: ComposerDockProps['activeAttached'];
  readonly focusedRepoName?: string;
  readonly focusedWorkspace: { readonly id: number; readonly branch: string } | null;
  readonly chatSubTab: ChatSubTab;
  readonly onChangeChatSubTab: (tab: ChatSubTab) => void;
  readonly chatMoreOpen: boolean;
  readonly onToggleChatMore: () => void;
  readonly onCloseChatMore: () => void;
  readonly showInlineTools: boolean;
  readonly onToggleInlineTools: () => void;
  readonly onSwapSides: () => void;
  readonly onOpenCheckpoints: (checkpointId?: string) => void;
  readonly onOpenSubagentModal: () => void;
  readonly onOpenRenameModal: () => void;
  readonly onOpenForkModal: () => void;
  readonly onHandoffSession: () => void;
  readonly onExportSessionMarkdown: () => void;
  readonly onExportReplayHtml: () => void;
  readonly doctorReport: EnvironmentDoctorViewReport | null;
  readonly onOpenDoctor: () => void;
  readonly onBrowseCodeAndDiff: () => void;
  readonly onOpenGithubTab: () => void;
  readonly onOpenAttachRepo: () => void;
  readonly threadMessages: readonly AgentThreadMessage[];
  readonly sessionTurns: readonly SessionTurnLite[];
  readonly resolvedTheme: 'light' | 'dark';
  readonly compactChatMeta: boolean;
  readonly expandReasoningByDefault: boolean;
  readonly turnElapsedSec: number | null;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onOpenThreadRawFileRef: (rawRef: string) => void;
  readonly onApproveFromChat: (approvalId: number) => void;
  readonly onDenyFromChat: (approvalId: number) => void;
  readonly onCancelActiveTurn: () => void;
  readonly onEditAndForkMessage: (messageId: number, editedPrompt: string, createWorktree: boolean) => Promise<void>;
  readonly turnDiffByMessageId: Readonly<Record<string, TurnDiffBadge>>;
  readonly onApplyPatchBlock?: (patchText: string) => void;
  readonly promptTemplates: readonly PromptTemplateUiItem[];
  readonly activeDiffFile: string | null;
  readonly planViewSteps: readonly PlanStep[];
  readonly toolCallItems: readonly ToolCallRecord[];
  // Composer props
  readonly activeSessionApprovals: ComposerDockProps['activeSessionApprovals'];
  readonly modelOptions: readonly ModelOption[];
  readonly reasoningEffort: ReasoningEffort;
  readonly isStreamingTurn: boolean;
  readonly composerText: string;
  readonly onComposerTextChange: (text: string) => void;
  readonly attachments: readonly ComposerAttachment[];
  readonly onRemoveAttachment: (id: string) => void;
  readonly imageAttachments: readonly ComposerImageAttachment[];
  readonly onAddImageAttachments: (imgs: readonly ComposerImageAttachment[]) => void;
  readonly onRemoveImageAttachment: (id: string) => void;
  readonly onImageError: (reason: string) => void;
  readonly mentionCandidates: readonly ComposerMentionCandidate[];
  readonly onPickMention: (cand: ComposerMentionCandidate) => void;
  readonly busy: boolean;
  readonly onSubmitComposer: (raw: string) => Promise<void>;
  readonly onSwitchModel: (accountId: number) => void;
  readonly onCycleReasoning: () => void;
  readonly onTogglePlan: () => void;
  readonly onToggleFullAccess: () => void;
  readonly onApproveFromComposer: (id: number, editedCommand?: string) => void;
  readonly onDenyFromComposer: (id: number) => void;
  readonly queuedPrompts: readonly QueuedFollowupItem[];
  readonly onQueuePrompt: (text: string) => void;
  readonly onRemoveQueuedPrompt: (id: string) => void;
  readonly onMoveQueuedPromptUp: (id: string) => void;
  readonly onSteerQueuedPrompt: (id: string) => void;
  readonly autoVerifyEnabled: boolean;
  readonly autoVerifyRunning: boolean;
  readonly onToggleAutoVerify: () => void;
  readonly onPinTracebackFrames: (frames: readonly ParsedTracebackFrame[]) => void;
  readonly onSavePromptTemplate: (input: { readonly name: string; readonly description: string; readonly body: string }) => Promise<void>;
  readonly relatedImportFiles: readonly string[];
  readonly onPinRelatedFile: (filePath: string) => void;
  readonly presencePeerEditing: boolean;
  readonly presenceViewerCount: number;
  readonly steeringNotes: NonNullable<ComposerDockProps['steeringNotes']>;
  readonly onPostSteeringNote: (body: string) => void;
  readonly onAckSteeringNote: (noteId: string) => void;
  readonly contextSummary: NonNullable<ComposerDockProps['contextSummary']>;
  readonly onOpenContextSkills: (tab?: 'context' | 'skills' | 'plugins') => void;
  readonly retryBanner: ComposerDockProps['retryBanner'];
  readonly onRetryLastTurn: () => void;
  readonly onResumeInterruptedTurn: () => void;
}

export const WorkspaceChatPane = memo(function WorkspaceChatPane(props: WorkspaceChatPaneProps) {
  const {
    showDiffPane,
    chatRatio,
    chatPosition,
    activeSession,
    activeAttached,
    focusedRepoName,
    focusedWorkspace,
    chatSubTab,
    onChangeChatSubTab,
    chatMoreOpen,
    onToggleChatMore,
    onCloseChatMore,
    showInlineTools,
    onToggleInlineTools,
    onSwapSides,
    onOpenCheckpoints,
    onOpenSubagentModal,
    onOpenRenameModal,
    onOpenForkModal,
    onHandoffSession,
    onExportSessionMarkdown,
    onExportReplayHtml,
    doctorReport,
    onOpenDoctor,
    onBrowseCodeAndDiff,
    onOpenGithubTab,
    onOpenAttachRepo,
    threadMessages,
    sessionTurns,
    resolvedTheme,
    compactChatMeta,
    expandReasoningByDefault,
    turnElapsedSec,
    onAddToChat,
    onOpenThreadRawFileRef,
    onApproveFromChat,
    onDenyFromChat,
    onCancelActiveTurn,
    onEditAndForkMessage,
    turnDiffByMessageId,
    onApplyPatchBlock,
    promptTemplates,
    activeDiffFile,
    planViewSteps,
    toolCallItems,
    activeSessionApprovals,
    modelOptions,
    reasoningEffort,
    isStreamingTurn,
    composerText,
    onComposerTextChange,
    attachments,
    onRemoveAttachment,
    imageAttachments,
    onAddImageAttachments,
    onRemoveImageAttachment,
    onImageError,
    mentionCandidates,
    onPickMention,
    busy,
    onSubmitComposer,
    onSwitchModel,
    onCycleReasoning,
    onTogglePlan,
    onToggleFullAccess,
    onApproveFromComposer,
    onDenyFromComposer,
    queuedPrompts,
    onQueuePrompt,
    onRemoveQueuedPrompt,
    onMoveQueuedPromptUp,
    onSteerQueuedPrompt,
    autoVerifyEnabled,
    autoVerifyRunning,
    onToggleAutoVerify,
    onPinTracebackFrames,
    onSavePromptTemplate,
    relatedImportFiles,
    onPinRelatedFile,
    presencePeerEditing,
    presenceViewerCount,
    steeringNotes,
    onPostSteeringNote,
    onAckSteeringNote,
    contextSummary,
    onOpenContextSkills,
    retryBanner,
    onRetryLastTurn,
    onResumeInterruptedTurn,
  } = props;

  const waterfallSpans = useMemo(
    () =>
      buildSessionTraceSpans(
        toolCallItems.map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          durationMs: c.durationMs ?? null,
        })),
        sessionTurns,
      ),
    [toolCallItems, sessionTurns],
  );

  return (
    <section
      style={{
        flex: showDiffPane ? chatRatio : 1,
        order: chatPosition === 'center' ? 1 : 3,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        background: 'var(--surface)',
        overflow: 'hidden',
      }}
    >
      {/* Clean 40px Co-Primary Chat Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '0 14px',
          height: 40,
          borderBottom: '1px solid var(--line)',
          background: 'var(--surface)',
          flexShrink: 0,
          position: 'relative',
          zIndex: 2,
          overflow: 'visible',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
          <strong
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
            title={activeSession?.title}
          >
            {activeSession?.title ?? 'Agent Chat'}
          </strong>
          <div className="tk-seg-track" style={{ flexShrink: 0 }}>
            {(
              [
                ['chat', 'Chat'],
                ['plan', planViewSteps.length > 0 ? `Plan ${planViewSteps.length}` : 'Plan'],
                ['tools', toolCallItems.length > 0 ? `Tools ${toolCallItems.length}` : 'Tools'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="tk-seg tk-num"
                data-active={chatSubTab === id ? 'true' : undefined}
                onClick={() => onChangeChatSubTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {activeSession && (
            <>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                onClick={() => {
                  onCloseChatMore();
                  onOpenCheckpoints();
                }}
                title="Per-turn worktree checkpoints & 1-click rewind (/rewind)"
              >
                Rewind
              </button>
              <div className="tk-popover-wrap">
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ padding: '4px 5px' }}
                  data-active={chatMoreOpen ? 'true' : undefined}
                  onClick={onToggleChatMore}
                  title="Session actions (Sub-agent, Rename, Fork, Swap sides)"
                  aria-label="More session actions"
                >
                  <UiIcon name="more" size={13} />
                </button>
                {chatMoreOpen && (
                  <div className="tk-popover-menu">
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onOpenSubagentModal();
                      }}
                    >
                      <span>Spawn Sub-Agent…</span>
                      <UiIcon name="plus" size={11} />
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onOpenRenameModal();
                      }}
                    >
                      <span>Rename Session…</span>
                      <UiIcon name="pencil" size={11} />
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onOpenForkModal();
                      }}
                    >
                      <span>Fork Thread…</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onHandoffSession();
                      }}
                    >
                      <span>Hand Off to Fresh Session</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onToggleInlineTools();
                      }}
                    >
                      <span>{showInlineTools ? 'Hide Inline Tool Steps' : 'Show Inline Tool Steps'}</span>
                      {showInlineTools && <UiIcon name="check" size={11} />}
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onExportSessionMarkdown();
                      }}
                    >
                      <span>Export Session (.md)</span>
                    </button>
                    <button
                      type="button"
                      className="tk-popover-item"
                      onClick={() => {
                        onCloseChatMore();
                        onExportReplayHtml();
                      }}
                    >
                      <span>Export Replay Report (.html)</span>
                    </button>
                    {showDiffPane && (
                      <>
                        <div className="tk-popover-sep" />
                        <button
                          type="button"
                          className="tk-popover-item"
                          onClick={() => {
                            onCloseChatMore();
                            onSwapSides();
                          }}
                        >
                          <span>Swap Chat &amp; Diff Sides</span>
                          <UiIcon name="swap" size={11} />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Chat / Plan / Tools Body (Front & Center, 820px editorial reading width when focused) */}
      {chatSubTab === 'chat' ? (
        <div
          style={{
            flex: '1 1 0%',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            ...(!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : {}),
          }}
        >
          {!threadMessages.some((m) => m.role === 'user' || m.role === 'assistant') ? (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflow: 'auto',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '24px 20px 12px',
                gap: 18,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 99,
                      background: 'var(--raised)',
                      border: '1px solid var(--line)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {focusedRepoName ?? 'workspace'} · {focusedWorkspace?.branch ?? 'main'}
                  </span>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{
                      fontSize: 11,
                      color: doctorReport && !doctorReport.canRunLiveAi ? 'var(--status-warning)' : 'var(--status-good)',
                    }}
                    onClick={onOpenDoctor}
                    title="Inspect API keys, bundled ACP harnesses, and CLI login status"
                  >
                    <span
                      className="tk-dot"
                      style={{
                        background: doctorReport && !doctorReport.canRunLiveAi ? 'var(--status-warning)' : 'var(--status-good)',
                      }}
                    />
                    <span>
                      {doctorReport
                        ? doctorReport.canRunLiveAi
                          ? `Live AI ready (${doctorReport.readyCount}/${doctorReport.totalCount})`
                          : 'Configure API Key or Sign In →'
                        : 'Env & Keys'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ fontSize: 11 }}
                    onClick={onBrowseCodeAndDiff}
                  >
                    Browse Code &amp; Diff →
                  </button>
                </div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                  What are we building in {focusedRepoName ?? 'this workspace'}?
                </h2>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                  Isolated Git worktree ready. Ask the assistant to implement a feature, audit code, verify against <code>SPEC.md</code>, or triage GitHub PRs.
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {[
                  {
                    title: 'Map codebase architecture',
                    desc: 'Summarize entrypoints, data model, and hot files',
                    prompt: 'Map this repository architecture: summarize key entrypoints, schema, commands, and test coverage.',
                  },
                  {
                    title: 'Generate & verify SPEC.md',
                    desc: 'Draft verification checks and run the test suite',
                    prompt: 'Inspect the repo structure and draft a verification-ready SPEC.md with build, lint, and test checks.',
                  },
                  {
                    title: 'Review uncommitted changes',
                    desc: 'Inspect current worktree diff for bugs and regressions',
                    prompt: 'Inspect git diff across the current worktree and review all changes for edge cases, security issues, or missing tests.',
                  },
                  {
                    title: 'Triage GitHub PRs & CI',
                    desc: 'Sync open PRs, review threads, and failing workflows',
                    action: onOpenGithubTab,
                  },
                ].map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    className="tk-welcome-chip"
                    onClick={() => {
                      if (card.action) {
                        card.action();
                      } else if (card.prompt) {
                        onComposerTextChange(card.prompt);
                      }
                    }}
                  >
                    <strong style={{ fontSize: 12.5, fontWeight: 600 }}>{card.title}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{card.desc}</span>
                  </button>
                ))}
              </div>

              {doctorReport && (
                <div
                  style={{
                    border: doctorReport.canRunLiveAi
                      ? '1px solid var(--line)'
                      : '1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line))',
                    borderRadius: 'var(--radius)',
                    background: doctorReport.canRunLiveAi
                      ? 'var(--raised)'
                      : 'color-mix(in srgb, var(--status-warning) 7%, var(--surface))',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--ink-muted)' }}>
                      {doctorReport.canRunLiveAi ? (
                        <>
                          <strong style={{ color: 'var(--ink)' }}>Quick-start ready:</strong>{' '}
                          {doctorReport.readyCount}/{doctorReport.totalCount} providers &amp; local tools detected.
                        </>
                      ) : (
                        <>
                          <strong style={{ color: 'var(--ink)' }}>10-second setup:</strong> Export an API key or sign in to a local CLI (Claude Code / Codex / Gemini) for live edits.
                        </>
                      )}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button type="button" className="tk-ghost tk-ghost-xs" onClick={onOpenAttachRepo}>
                        + Attach Repo
                      </button>
                      <button type="button" className="tk-btn-secondary" onClick={onOpenDoctor}>
                        Env &amp; Keys
                      </button>
                    </div>
                  </div>
                  {doctorReport.items.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {doctorReport.items.slice(0, 6).map((chk) => (
                        <span
                          key={chk.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 11,
                            padding: '2px 7px',
                            borderRadius: 999,
                            border: '1px solid var(--line)',
                            background: 'var(--surface)',
                            color: chk.status === 'ready' ? 'var(--ink)' : 'var(--ink-muted)',
                          }}
                          title={chk.detail}
                        >
                          <span
                            className="tk-dot"
                            style={{
                              background:
                                chk.status === 'ready'
                                  ? 'var(--status-good)'
                                  : chk.status === 'warning'
                                    ? 'var(--status-warning)'
                                    : 'var(--ink-muted)',
                            }}
                          />
                          <span>{chk.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {threadMessages.length > 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                  {threadMessages[threadMessages.length - 1]?.content}
                </div>
              )}
            </div>
          ) : (
            <ChatThreadView
              messages={threadMessages}
              themeMode={resolvedTheme}
              compactMeta={compactChatMeta}
              defaultExpandReasoning={expandReasoningByDefault}
              elapsedSec={turnElapsedSec ?? undefined}
              onAddToChat={onAddToChat}
              onOpenFileRef={onOpenThreadRawFileRef}
              onApprove={(approvalId) => {
                const numId = Number(approvalId);
                if (Number.isFinite(numId)) onApproveFromChat(numId);
              }}
              onDeny={(approvalId) => {
                const numId = Number(approvalId);
                if (Number.isFinite(numId)) onDenyFromChat(numId);
              }}
              onStop={onCancelActiveTurn}
              onEditAndFork={onEditAndForkMessage}
              turnDiffByMessageId={turnDiffByMessageId}
              onInspectTurnDiff={(cpId) => onOpenCheckpoints(cpId)}
              onApplyPatchBlock={onApplyPatchBlock}
              emptyContext={{
                repoName: focusedRepoName,
                branch: focusedWorkspace?.branch,
                runtimeLabel: activeSession?.runtime_kind ? `Runtime: ${activeSession.runtime_kind}` : undefined,
                starters:
                  promptTemplates.length > 0
                    ? promptTemplates.slice(0, 4).map((t) => ({
                        label: `/${t.slug} — ${t.name}`,
                        prompt: expandPromptTemplateClient(t.body, {
                          file: activeDiffFile,
                          branch: focusedWorkspace?.branch ?? null,
                          repo: focusedRepoName ?? null,
                        }),
                      }))
                    : [
                        { label: 'Review current diff', prompt: 'Review the current diff for bugs, regressions, and missing edge-case tests.' },
                        { label: 'Write unit tests', prompt: 'Write focused unit tests covering the recent changes and verify they pass.' },
                        { label: 'Explain architecture', prompt: 'Summarize the architecture and key entry points of this repository.' },
                      ],
              }}
              onPickStarter={onComposerTextChange}
            />
          )}
        </div>
      ) : (
        <div style={{ flex: '1 1 0%', minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
          <div style={!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : undefined}>
            {chatSubTab === 'plan' && (
              <PlanView
                title={activeSession ? `Plan — ${activeSession.title}` : 'Plan'}
                steps={planViewSteps}
              />
            )}
            {chatSubTab === 'tools' && (
              <>
                <TraceWaterfallPanel
                  title="Turn & Tool Latency Waterfall"
                  spans={waterfallSpans}
                />
                <ToolCallInspector
                  calls={toolCallItems}
                  title="Agent Tool Telemetry"
                  initialVisibleCount={50}
                  loadMoreStep={50}
                  maxOutputChars={8000}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Unified Clip-Proof Composer Dock (flexShrink: 0 guarantees it NEVER clips off-screen) */}
      <div
        style={{
          flexShrink: 0,
          ...(!showDiffPane ? { maxWidth: 820, margin: '0 auto', width: '100%' } : {}),
        }}
      >
        <ComposerDock
          activeSession={activeSession ?? undefined}
          activeAttached={activeAttached}
          activeSessionApprovals={activeSessionApprovals}
          modelOptions={modelOptions}
          reasoningEffort={reasoningEffort}
          isStreamingTurn={isStreamingTurn}
          composerText={composerText}
          attachments={attachments}
          imageAttachments={imageAttachments}
          mentionCandidates={mentionCandidates}
          busy={busy}
          onComposerTextChange={onComposerTextChange}
          onSubmit={onSubmitComposer}
          onRemoveAttachment={onRemoveAttachment}
          onAddImageAttachments={onAddImageAttachments}
          onRemoveImageAttachment={onRemoveImageAttachment}
          onImageError={onImageError}
          onPickMention={onPickMention}
          onSwitchModel={onSwitchModel}
          onCycleReasoning={onCycleReasoning}
          onTogglePlan={onTogglePlan}
          onToggleFullAccess={onToggleFullAccess}
          onStopSession={onCancelActiveTurn}
          onApprove={onApproveFromComposer}
          onDeny={onDenyFromComposer}
          queuedPrompts={queuedPrompts}
          onQueuePrompt={onQueuePrompt}
          onRemoveQueuedPrompt={onRemoveQueuedPrompt}
          onMoveQueuedPromptUp={onMoveQueuedPromptUp}
          onSteerQueuedPrompt={onSteerQueuedPrompt}
          autoVerifyEnabled={autoVerifyEnabled}
          autoVerifyRunning={autoVerifyRunning}
          onToggleAutoVerify={onToggleAutoVerify}
          onPinTracebackFrames={onPinTracebackFrames}
          promptTemplates={promptTemplates}
          activeDiffFile={activeDiffFile}
          activeBranch={focusedWorkspace?.branch ?? null}
          activeRepoName={focusedRepoName ?? null}
          onSavePromptTemplate={onSavePromptTemplate}
          relatedImportFiles={relatedImportFiles}
          onPinRelatedFile={onPinRelatedFile}
          presencePeerEditing={presencePeerEditing}
          presenceViewerCount={presenceViewerCount}
          steeringNotes={steeringNotes}
          onPostSteeringNote={onPostSteeringNote}
          onAckSteeringNote={onAckSteeringNote}
          onForkSession={onOpenForkModal}
          contextSummary={contextSummary}
          onOpenContextSkills={onOpenContextSkills}
          retryBanner={retryBanner}
          onRetryLastTurn={onRetryLastTurn}
          onResumeInterruptedTurn={onResumeInterruptedTurn}
        />
      </div>
    </section>
  );
});
