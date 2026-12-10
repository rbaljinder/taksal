/**
 * Sandbox-first Agent Composer Dock:
 * - Pinned inline `Needs You` approval banner with `@starting-style` entrance
 * - Docked ModelPicker + Think effort + tabular session token/cost telemetry
 * - Minimal Plan (Shift+Tab) + Sandbox / Full Access permission switch beside Send/Steer
 */
import { useMemo, useState } from 'react';
import {
  AgentComposer,
  ModelPicker,
  type ComposerAttachment,
  type ModelOption,
} from '@mistriwork/agent-ui';
import { formatTokens, validateImageAttachment } from '../workbenchHelpers.ts';
import {
  estimateSessionCost,
  SLASH_COMMANDS,
  type AttachedWorkspaceItem,
  type ReasoningEffort,
} from './uiPrimitives.tsx';

export interface ComposerImageAttachment {
  readonly id: string;
  readonly label: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly dataUrl: string;
}

export interface ComposerApprovalBannerItem {
  readonly id: string;
  readonly tool: string;
  readonly summary: string;
  readonly risk: 'low' | 'medium' | 'high';
}

export interface ComposerMentionCandidate {
  readonly id: string;
  readonly kind: 'diff' | 'pr' | 'verify' | 'process' | 'file' | 'skill';
  readonly token: string;
  readonly label: string;
  readonly detail: string;
  readonly ref?: string;
}

export interface ComposerDockProps {
  readonly activeSession?: {
    readonly id: number;
    readonly title: string;
    readonly status: string;
    readonly permission_mode: string;
    readonly full_access?: boolean | number | null;
    readonly provider_account_id?: number | null;
    readonly tokens_used?: number | null;
    readonly model_override?: string | null;
  };
  readonly activeAttached: readonly AttachedWorkspaceItem[];
  readonly activeSessionApprovals: readonly ComposerApprovalBannerItem[];
  readonly modelOptions: readonly ModelOption[];
  readonly reasoningEffort: ReasoningEffort;
  readonly isStreamingTurn: boolean;
  readonly composerText: string;
  readonly attachments: readonly ComposerAttachment[];
  readonly imageAttachments?: readonly ComposerImageAttachment[];
  readonly mentionCandidates?: readonly ComposerMentionCandidate[];
  readonly busy: boolean;
  readonly onComposerTextChange: (value: string) => void;
  readonly onSubmit: (text: string) => Promise<void>;
  readonly onRemoveAttachment: (id: string) => void;
  readonly onAddImageAttachments?: (images: readonly ComposerImageAttachment[]) => void;
  readonly onRemoveImageAttachment?: (id: string) => void;
  readonly onImageError?: (reason: string) => void;
  readonly onPickMention?: (candidate: ComposerMentionCandidate) => void;
  readonly onSwitchModel: (accountId: number) => void;
  readonly onCycleReasoning: () => void;
  readonly onTogglePlan: () => void;
  readonly onToggleFullAccess: () => void;
  readonly onStopSession: () => void;
  readonly onApprove: (approvalId: number) => void;
  readonly onDeny: (approvalId: number) => void;
  readonly contextSummary?: {
    readonly utilizationPct: number;
    readonly pinnedCount: number;
    readonly skillsCount: number;
    readonly status: 'healthy' | 'warn' | 'critical';
  };
  readonly onOpenContextSkills?: (tab?: 'context' | 'skills' | 'plugins') => void;
  readonly retryBanner?: {
    readonly reason: string;
    readonly lastPrompt: string;
    readonly interruptedStep?: number;
  } | null;
  readonly onRetryLastTurn?: () => void;
  readonly onResumeInterruptedTurn?: () => void;
}

export function ComposerDock({
  activeSession,
  activeAttached,
  activeSessionApprovals,
  modelOptions,
  reasoningEffort,
  isStreamingTurn,
  composerText,
  attachments,
  imageAttachments = [],
  mentionCandidates = [],
  busy,
  onComposerTextChange,
  onSubmit,
  onRemoveAttachment,
  onAddImageAttachments,
  onRemoveImageAttachment,
  onImageError,
  onPickMention,
  onSwitchModel,
  onCycleReasoning,
  onTogglePlan,
  onToggleFullAccess,
  onStopSession,
  onApprove,
  onDeny,
  contextSummary,
  onOpenContextSkills,
  retryBanner,
  onRetryLastTurn,
  onResumeInterruptedTurn,
}: ComposerDockProps) {
  const [dragOverImage, setDragOverImage] = useState(false);
  const isPlanMode = activeSession?.permission_mode === 'plan';
  const isFullAccess = !isPlanMode && Boolean(activeSession?.full_access);
  const isActiveRunning = activeSession?.status === 'running' || isStreamingTurn;

  const ingestImageFiles = (files: readonly File[]) => {
    if (!onAddImageAttachments || files.length === 0) return;
    const accepted: File[] = [];
    for (const f of files.slice(0, 4)) {
      const check = validateImageAttachment({ name: f.name || 'pasted-screenshot.png', mimeType: f.type, sizeBytes: f.size });
      if (!check.ok) {
        onImageError?.(check.reason ?? 'Invalid image attachment.');
        continue;
      }
      accepted.push(f);
    }
    if (accepted.length === 0) return;
    Promise.all(
      accepted.map(
        (file) =>
          new Promise<ComposerImageAttachment | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = typeof reader.result === 'string' ? reader.result : '';
              if (!dataUrl.startsWith('data:image/')) {
                resolve(null);
                return;
              }
              const check = validateImageAttachment({
                name: file.name || 'screenshot.png',
                mimeType: file.type,
                sizeBytes: file.size,
              });
              resolve({
                id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                label: check.safeName,
                mimeType: file.type,
                sizeBytes: file.size,
                dataUrl,
              });
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          }),
      ),
    ).then((loaded) => {
      const valid = loaded.filter((x): x is ComposerImageAttachment => x !== null);
      if (valid.length > 0) onAddImageAttachments(valid);
    });
  };

  const activeMentionQuery = useMemo(() => {
    const m = /(?:^|\s)@([A-Za-z0-9_./:-]*)$/.exec(composerText);
    return m ? m[1]!.toLowerCase() : null;
  }, [composerText]);

  const filteredMentions = useMemo(() => {
    if (activeMentionQuery === null || mentionCandidates.length === 0) return [];
    return mentionCandidates
      .filter(
        (c) =>
          !activeMentionQuery ||
          c.token.toLowerCase().includes(activeMentionQuery) ||
          c.label.toLowerCase().includes(activeMentionQuery) ||
          c.detail.toLowerCase().includes(activeMentionQuery),
      )
      .slice(0, 7);
  }, [activeMentionQuery, mentionCandidates]);

  const handleSelectMention = (cand: ComposerMentionCandidate) => {
    const replaced = composerText.replace(/(^|\s)@[A-Za-z0-9_./:-]*$/, `$1${cand.token} `);
    onComposerTextChange(replaced);
    onPickMention?.(cand);
  };

  const reasoningLabel =
    reasoningEffort === 'off'
      ? 'Think: Off'
      : reasoningEffort === 'low'
        ? 'Think: Low'
        : reasoningEffort === 'medium'
          ? 'Think: Med'
          : 'Think: High';

  return (
    <div className="tk-composer-shell">
      {filteredMentions.length > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: 'calc(100% - 4px)',
            zIndex: 25,
            border: '1px solid var(--line)',
            borderRadius: 10,
            background: 'var(--surface)',
            boxShadow: '0 8px 24px color-mix(in srgb, var(--ink) 14%, transparent)',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '5px 10px', borderBottom: '1px solid var(--line)', fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', background: 'var(--raised)' }}>
            Attach repo context (@diff, @pr, @file, @process, @skill)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', maxHeight: 190, overflow: 'auto' }}>
            {filteredMentions.map((cand) => (
              <button
                key={cand.id}
                type="button"
                className="tk-ghost"
                style={{
                  justifyContent: 'space-between',
                  borderRadius: 0,
                  padding: '6px 10px',
                  fontSize: 11.5,
                  gap: 8,
                }}
                onClick={() => handleSelectMention(cand)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className="tk-badge">{cand.kind}</span>
                  <strong style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{cand.token}</strong>
                </span>
                <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {cand.detail}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeSession && activeSessionApprovals.length > 0 && (
        <div
          className="tk-approval-banner"
          style={{
            marginBottom: 8,
            border: '1px solid var(--line-strong)',
            borderRadius: 9,
            background: 'var(--raised)',
            padding: '7px 11px',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          {activeSessionApprovals.slice(0, 2).map((ap) => (
            <div
              key={ap.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 12,
                letterSpacing: '-0.008em',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: 'var(--ink)',
                  }}
                  title={`${ap.tool}: ${ap.summary}`}
                >
                  <strong style={{ fontWeight: 600, color: 'var(--status-warning)' }}>Needs You</strong>{' '}
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--ink)' }}>{ap.summary}</span>
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ padding: '0 10px', height: 24, fontSize: 11.5 }}
                  disabled={busy}
                  onClick={() => {
                    const numId = Number(ap.id);
                    if (Number.isFinite(numId)) onApprove(numId);
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() => {
                    const numId = Number(ap.id);
                    if (Number.isFinite(numId)) onDeny(numId);
                  }}
                >
                  Deny
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeSession && !isActiveRunning && activeSessionApprovals.length === 0 && retryBanner && (
        <div
          className="tk-approval-banner"
          style={{
            marginBottom: 8,
            border: '1px solid var(--line-strong)',
            borderRadius: 9,
            background: 'var(--raised)',
            padding: '7px 11px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontSize: 12,
            letterSpacing: '-0.008em',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="tk-dot" style={{ background: 'var(--status-critical)' }} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--ink)',
              }}
              title={retryBanner.reason}
            >
              <strong style={{ fontWeight: 600, color: 'var(--status-critical)' }}>Turn interrupted:</strong>{' '}
              {retryBanner.reason}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            {retryBanner.interruptedStep != null && retryBanner.interruptedStep > 0 && onResumeInterruptedTurn && (
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '0 9px', height: 24, fontSize: 11 }}
                disabled={busy}
                onClick={onResumeInterruptedTurn}
              >
                Resume Step #{retryBanner.interruptedStep}
              </button>
            )}
            {onRetryLastTurn && (
              <button
                type="button"
                className="tk-btn-secondary"
                disabled={busy}
                onClick={onRetryLastTurn}
              >
                Retry Turn
              </button>
            )}
          </div>
        </div>
      )}

      {imageAttachments.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '0 2px' }}>
          {imageAttachments.map((img) => (
            <div
              key={img.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 7px 3px 4px',
                borderRadius: 7,
                border: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 11,
              }}
            >
              <img
                src={img.dataUrl}
                alt={img.label}
                style={{ width: 22, height: 22, objectFit: 'cover', borderRadius: 4, display: 'block' }}
              />
              <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {img.label}
              </span>
              <span style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                {Math.max(1, Math.round(img.sizeBytes / 1024))}KB
              </span>
              {onRemoveImageAttachment && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ padding: '0 3px', height: 18 }}
                  aria-label={`Remove ${img.label}`}
                  onClick={() => onRemoveImageAttachment(img.id)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div
        className="tk-composer-card"
        style={
          dragOverImage
            ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent)' }
            : undefined
        }
        onPaste={(ev) => {
          const items = Array.from(ev.clipboardData?.items ?? []);
          const imgFiles = items
            .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
            .map((item) => item.getAsFile())
            .filter((f): f is File => f !== null);
          if (imgFiles.length > 0) {
            ev.preventDefault();
            ingestImageFiles(imgFiles);
          }
        }}
        onDragOver={(ev) => {
          if (Array.from(ev.dataTransfer?.items ?? []).some((i) => i.kind === 'file')) {
            ev.preventDefault();
            setDragOverImage(true);
          }
        }}
        onDragLeave={() => setDragOverImage(false)}
        onDrop={(ev) => {
          setDragOverImage(false);
          const files = Array.from(ev.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
          if (files.length > 0) {
            ev.preventDefault();
            ingestImageFiles(files);
          }
        }}
        onKeyDownCapture={(ev) => {
          const trimmed = composerText.trim();
          const isExactZeroArgSlash = SLASH_COMMANDS.some(
            (c) => `/${c.name}` === trimmed && c.insertText && !c.insertText.endsWith(' '),
          );
          const isIncompleteSlashMenu =
            trimmed.startsWith('/') && !trimmed.includes(' ') && !trimmed.includes('\n') && !isExactZeroArgSlash;
          if (
            ev.key === 'Enter' &&
            !ev.shiftKey &&
            !ev.altKey &&
            !ev.metaKey &&
            !ev.ctrlKey &&
            !ev.nativeEvent.isComposing &&
            filteredMentions.length === 0 &&
            !isIncompleteSlashMenu &&
            (trimmed.length > 0 || attachments.length > 0 || imageAttachments.length > 0) &&
            !busy &&
            activeSession &&
            activeSession.status !== 'stopped'
          ) {
            ev.preventDefault();
            void onSubmit(composerText);
          }
        }}
      >
        <AgentComposer
          value={composerText}
          onValueChange={onComposerTextChange}
          onSubmit={onSubmit}
          submitLabel={isActiveRunning ? 'Steer ↵' : 'Send ↵'}
          busy={busy}
          rows={2}
          disabled={!activeSession || activeSession.status === 'stopped'}
          attachments={attachments}
          onRemoveAttachment={onRemoveAttachment}
          placeholder={
            activeSession
              ? isActiveRunning
                ? `Steer "${activeSession.title}" mid-flight… (Enter to steer)`
                : isPlanMode
                  ? `Plan architecture read-only (${activeAttached.map((a) => a.shortLabel).join(' + ')})…`
                  : `Ask anything or describe a change… (Enter to send · Shift+Enter newline · @file)`
              : 'Select or start a coding session…'
          }
          slashCommands={SLASH_COMMANDS}
          onStop={activeSession && isActiveRunning ? onStopSession : undefined}
          slots={
            activeSession ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 5, width: '100%', flexWrap: 'nowrap', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, flexWrap: 'nowrap', overflow: 'hidden' }}>
                  {modelOptions.length > 0 && (
                    <div style={{ minWidth: 108, maxWidth: 168, flexShrink: 1 }}>
                      <ModelPicker
                        value={String(activeSession.provider_account_id ?? modelOptions[0]!.id)}
                        models={modelOptions}
                        disabled={busy}
                        onValueChange={(accountId) => onSwitchModel(Number(accountId))}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ padding: '2px 6px', fontSize: 11, flexShrink: 0 }}
                    data-active={reasoningEffort !== 'off' ? 'true' : undefined}
                    onClick={onCycleReasoning}
                    title={`Reasoning effort: ${reasoningEffort} (click to cycle Off / Low / Med / High)`}
                  >
                    <span className="tk-composer-think-prefix">Think: </span>
                    {reasoningLabel.replace(/^Think:\s*/, '')}
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ padding: '2px 6px', fontSize: 11, flexShrink: 0 }}
                    data-active={isPlanMode ? 'true' : undefined}
                    disabled={busy}
                    onClick={onTogglePlan}
                    title="Toggle Plan mode (read-only spec & architecture · Shift+Tab)"
                  >
                    <span
                      className="tk-dot"
                      style={{ background: isPlanMode ? 'var(--accent)' : 'var(--line-strong)' }}
                    />
                    Plan
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ padding: '2px 6px', fontSize: 11, flexShrink: 0 }}
                    data-active={!isPlanMode ? 'true' : undefined}
                    disabled={busy}
                    onClick={onToggleFullAccess}
                    title={
                      isFullAccess
                        ? 'Full Access armed: autonomous execution without approval pauses (click to return to Sandbox)'
                        : 'Sandbox-first: local worktree edits & tests run automatically; external/destructive actions pause for approval (click to arm Full Access)'
                    }
                  >
                    <span
                      className="tk-dot"
                      style={{
                        background: isPlanMode
                          ? 'var(--line-strong)'
                          : isFullAccess
                            ? 'var(--status-warning)'
                            : 'var(--status-good)',
                      }}
                    />
                    {isFullAccess ? 'Full' : 'Sandbox'}
                  </button>
                </div>

                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm tk-num tk-composer-ctx-btn"
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: 10.5,
                    padding: '2px 6px',
                    flexShrink: 0,
                    color:
                      contextSummary?.status === 'critical'
                        ? 'var(--status-critical)'
                        : contextSummary?.status === 'warn'
                          ? 'var(--status-warning)'
                          : 'var(--ink-muted)',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => onOpenContextSkills?.('context')}
                  title={`Context (${contextSummary?.utilizationPct ?? 0}%), ${contextSummary?.skillsCount ?? 0} skills & Prompt Inspector · Usage: ${formatTokens(activeSession.tokens_used)} (${estimateSessionCost(activeSession.tokens_used, activeSession.model_override)})`}
                >
                  {contextSummary
                    ? `Ctx ${contextSummary.utilizationPct}%`
                    : `${formatTokens(activeSession.tokens_used)}`}
                </button>
              </div>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
