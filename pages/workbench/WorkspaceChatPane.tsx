/**
 * Memoized Co-Primary Workspace Chat / Agent Pane (`pages/workbench/WorkspaceChatPane.tsx`).
 *
 * Wave 79:
 * - Extracted from `pages/workbench.page.tsx` to isolate high-frequency chat streaming &
 *   composer re-renders from the Diff/Code surface and secondary tabs.
 * - Integrates `<TraceWaterfallPanel />` (Turn & Tool Latency Waterfall with Mistri 1.14
 *   `<Badge dot />` and loop detection) directly above `<ToolCallInspector />` in the `Tools` sub-tab.
 */
import { memo, useMemo, type ReactNode } from 'react';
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
import type { CheckoutStatus } from '../../shared/checkout.ts';
import { SessionWelcome } from './SessionWelcome.tsx';
import { ChatThreadView, type HistoryPage } from './ChatThreadView.tsx';
import {
  ComposerDock,
  type ComposerDockProps,
  type ComposerImageAttachment,
  type ComposerMentionCandidate,
  type QueuedFollowupItem,
} from './ComposerDock.tsx';
import { TraceWaterfallPanel } from './TraceWaterfallPanel.tsx';
import { TurnElapsedLabel } from './TurnElapsedLabel.tsx';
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
  readonly checkoutStatus?: CheckoutStatus | null;
  readonly onRefreshCheckout: () => void;
  readonly onReviewCheckout: () => void;
  readonly history: HistoryPage;
  readonly archived: boolean;
  readonly taskLoading: boolean;
  readonly doctorLoading: boolean;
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
  readonly repoPath?: string;
  readonly onCreateWorktree: () => void;
  readonly focusedWorkspace: { readonly id: number; readonly branch: string; readonly base_branch?: string | null; readonly worktree_path?: string | null } | null;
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
  readonly draftNotice?: ReactNode;
  readonly interrupted?: { draft: string; reattach: boolean };
  readonly onDismissInterrupted: () => void;
  readonly onRestoreTask: () => void;
  readonly needsSetup: boolean;
  readonly demoMode: boolean;
  readonly onOpenDoctor: () => void;
  readonly onBrowseCodeAndDiff: () => void;
  readonly onOpenGithubTab: () => void;
  readonly onOpenAttachRepo: () => void;
  readonly threadMessages: readonly AgentThreadMessage[];
  readonly sessionTurns: readonly SessionTurnLite[];
  readonly resolvedTheme: 'light' | 'dark';
  readonly compactChatMeta: boolean;
  readonly expandReasoningByDefault: boolean;
  readonly turnStartedAt: number | null;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onOpenThreadRawFileRef: (rawRef: string) => void;
  readonly onApproveFromChat: (approvalId: number) => void;
  readonly onDenyFromChat: (approvalId: number) => void;
  readonly onCancelActiveTurn: () => void;
  readonly onEditAndForkMessage: (messageId: number, editedPrompt: string, createWorktree: boolean) => Promise<void>;
  readonly onEditMessage?: (msg: AgentThreadMessage) => void;
  readonly onRegenerateMessage?: (msg: AgentThreadMessage) => void;
  readonly onForkTurnMessage?: (msg: AgentThreadMessage) => void;
  readonly onFeedbackMessage?: (messageId: string, rating: 'up' | 'down', model?: string) => void;
  readonly feedbackByMessage?: Readonly<Record<string, 'up' | 'down'>>;
  readonly knowledgeCitations?: readonly import('../../shared/agentCitations.ts').KnowledgeCitationSeed[];
  readonly onCitationClick?: (citation: import('../../shared/agentCitations.ts').ResolvedAgentCitation) => void;
  readonly artifactsByMessageId?: Readonly<Record<string, readonly import('../../shared/sessionArtifacts.ts').MessageArtifactRef[]>>;
  readonly onOpenArtifact?: (artifactId: string, versionId?: string) => void;
  readonly turnDiffByMessageId: Readonly<Record<string, TurnDiffBadge>>;
  readonly onApplyPatchBlock?: (patchText: string) => void;
  readonly onApplyVerifiedPatch?: (block: {
    readonly filePath: string;
    readonly content: string;
    readonly snippetFingerprint: string;
  }) => Promise<boolean> | void;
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
  readonly onChangeAccess: ComposerDockProps['onChangeAccess'];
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
  readonly onCheckoutGithubRef?: ComposerDockProps['onCheckoutGithubRef'];
  readonly contextSummary: NonNullable<ComposerDockProps['contextSummary']>;
  readonly onOpenContextSkills: (tab?: 'context' | 'skills' | 'plugins') => void;
  readonly onCompactAndContinue?: () => void;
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
    repoPath,
    onCreateWorktree,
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
    turnStartedAt,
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
    onChangeAccess,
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
    onCheckoutGithubRef,
    contextSummary,
    onOpenContextSkills,
    onCompactAndContinue,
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

  const selectedModel = activeSession?.provider_account_id
    ? modelOptions.find(m => m.id === String(activeSession.provider_account_id)) : modelOptions[0];
  const location = focusedWorkspace?.worktree_path;
  const checkout = focusedWorkspace?.base_branch === '' ? 'Local folder' : !location || !repoPath ? 'Workspace' : location === repoPath ? 'Current checkout' : 'Separate workspace';
  const insertStarter = (prompt: string) => {
    const field = document.querySelector<HTMLTextAreaElement>('.tk-composer-card textarea');
    const point = field?.selectionEnd ?? composerText.length;
    const before = composerText.slice(0, point);
    const after = composerText.slice(point);
    const inserted = (before ? '\n\n' : '') + prompt;
    onComposerTextChange(before + inserted + (after ? '\n\n' : '') + after);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(point + inserted.length, point + inserted.length);
    });
  };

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
      <div className="tk-chat-title"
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
          <div className="tk-task-heading">
            <strong
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
              }}
              title={`${activeSession?.title ?? 'Agent Chat'} · ${checkout} · ${location ?? 'path unavailable'}`}
            >
              {activeSession?.title ?? 'Agent Chat'}
            </strong>
            {location && <small title={location}><bdi dir="ltr">{location.split(/[\\/]/).filter(Boolean).slice(-2).join('/')}</bdi></small>}
          </div>
          <div className="tk-chat-subtabs" style={{ flexShrink: 0 }}>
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
                className="tk-chat-subtab tk-num"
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
            maxWidth: 820, margin: '0 auto', width: '100%',
          }}
        >
          {!threadMessages.some((m) => m.role === 'user' || m.role === 'assistant') ? (
            <div className="tk-start-scroll">
              <SessionWelcome repo={focusedRepoName ?? 'Workspace'} branch={focusedWorkspace?.branch ?? 'Unknown branch'}
                path={location} checkout={checkout} status={props.checkoutStatus} model={selectedModel}
                alternative={modelOptions.find(m => m.tier === 'ready' && !m.disabled)}
                checking={props.doctorLoading && !doctorReport} busy={busy}
                onRefresh={props.onRefreshCheckout} onSetup={onOpenDoctor} onSwitch={onSwitchModel}
                onReview={props.onReviewCheckout} onBrowse={onBrowseCodeAndDiff}
                onWorktree={onCreateWorktree} onAttach={onOpenAttachRepo} onGithub={onOpenGithubTab} onInsert={insertStarter}/>
              {threadMessages.length > 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                  {threadMessages[threadMessages.length - 1]?.content}
                </div>
              )}
            </div>
          ) : (
            <ChatThreadView key={activeSession?.id}
              history={props.history}
              messages={threadMessages}
              themeMode={resolvedTheme}
              compactMeta={compactChatMeta}
              defaultExpandReasoning={expandReasoningByDefault}
              turnStartedAt={turnStartedAt}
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
              onEditAndFork={onEditAndForkMessage}
              onEditMessage={props.onEditMessage}
              onRegenerate={props.onRegenerateMessage}
              onForkTurn={props.onForkTurnMessage}
              onFeedback={props.onFeedbackMessage}
              feedbackByMessage={props.feedbackByMessage}
              knowledgeCitations={props.knowledgeCitations}
              onCitationClick={props.onCitationClick}
              artifactsByMessageId={props.artifactsByMessageId}
              onOpenArtifact={props.onOpenArtifact}
              turnDiffByMessageId={turnDiffByMessageId}
              onInspectTurnDiff={(cpId) => onOpenCheckpoints(cpId)}
              onApplyPatchBlock={onApplyPatchBlock}
              onApplyVerifiedPatch={props.onApplyVerifiedPatch}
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
              onPickStarter={insertStarter}
            />
          )}
        </div>
      ) : (
        <div style={{ flex: '1 1 0%', minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
          <div style={{ maxWidth: 820, margin: '0 auto', width: '100%' }}>
            {chatSubTab === 'plan' && !planViewSteps.length && <p className="tk-session-hint">No plan yet. Choose Plan in the composer and describe the change to outline it before editing.</p>}
            {chatSubTab === 'tools' && !toolCallItems.length && <p className="tk-session-hint">Tool activity will appear here as the agent reads files, makes changes or runs checks.</p>}
            {chatSubTab === 'plan' && planViewSteps.length > 0 && (
              <PlanView
                title={activeSession ? `Plan — ${activeSession.title}` : 'Plan'}
                steps={planViewSteps}
              />
            )}
            {chatSubTab === 'tools' && toolCallItems.length > 0 && (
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
      <div className="tk-chat-dock" data-task-id={activeSession?.id}
        style={{
          flexShrink: 0,
          maxWidth: 820, margin: '0 auto', width: '100%',
        }}
      >
        {(isStreamingTurn || activeSession?.status === 'running') && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 10px', fontSize: 12 }}>
            <span role="status">{toolCallItems.find(t => t.status === 'running')?.name || 'Working…'}</span>
            <TurnElapsedLabel startedAt={turnStartedAt} style={{ color: 'var(--ink-muted)' }} />
            <button type="button" style={{ marginLeft: 'auto' }} className="tk-ghost tk-ghost-sm" onClick={onCancelActiveTurn}>Stop turn</button>
          </div>
        )}
        {!props.archived && !props.taskLoading && props.draftNotice}
        {props.interrupted && !props.archived && !props.taskLoading && <div role="status" className="tk-history-state">
          Delivery unconfirmed. Check the thread before resending. {props.interrupted.reattach && 'Select attachments again.'}
          <button type="button" className="tk-btn-secondary" onClick={() => {
            const draft = props.interrupted?.draft;
            if (draft && draft !== composerText) onComposerTextChange([draft, composerText].filter(Boolean).join('\n'));
            props.onDismissInterrupted();
          }}>Review draft</button>
          <button type="button" className="tk-ghost" onClick={props.onDismissInterrupted}>Dismiss</button>
        </div>}
        {props.needsSetup && <div role="status" className="tk-history-state">
          {selectedModel?.label || 'The selected agent'} needs setup. Your draft is still here. <button type="button" className="tk-btn-secondary" onClick={onOpenDoctor}>Set up agent</button>
        </div>}
        {props.archived || props.taskLoading ? (
          <div role="status" className="tk-history-state">{props.archived ? <>Archived task · Restore this session to reply. <button className="tk-btn-secondary" type="button" disabled={busy} onClick={props.onRestoreTask}>Restore task</button></> : 'Opening workspace…'}</div>
        ) : <ComposerDock key={activeSession?.id}
          demoMode={props.demoMode}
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
          onChangeAccess={onChangeAccess}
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
          onCheckoutGithubRef={onCheckoutGithubRef}
          onForkSession={onOpenForkModal}
          contextSummary={contextSummary}
          onOpenContextSkills={onOpenContextSkills}
          onCompactAndContinue={onCompactAndContinue}
          retryBanner={retryBanner}
          onRetryLastTurn={onRetryLastTurn}
          onResumeInterruptedTurn={onResumeInterruptedTurn}
        />}
      </div>
    </section>
  );
});
