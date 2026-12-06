/**
 * Sandbox-first Agent Composer Dock:
 * - Pinned inline `Needs You` approval banner with `@starting-style` entrance
 * - Docked ModelPicker + Think effort + tabular session token/cost telemetry
 * - Minimal Plan (Shift+Tab) + Sandbox / Full Access permission switch beside Send/Steer
 */
import {
  AgentComposer,
  ModelPicker,
  type ComposerAttachment,
  type ModelOption,
} from '@mistriwork/agent-ui';
import { formatTokens } from '../workbenchHelpers.ts';
import {
  estimateSessionCost,
  SLASH_COMMANDS,
  type AttachedWorkspaceItem,
  type ReasoningEffort,
} from './uiPrimitives.tsx';

export interface ComposerApprovalBannerItem {
  readonly id: string;
  readonly tool: string;
  readonly summary: string;
  readonly risk: 'low' | 'medium' | 'high';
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
  readonly busy: boolean;
  readonly onComposerTextChange: (value: string) => void;
  readonly onSubmit: (text: string) => Promise<void>;
  readonly onRemoveAttachment: (id: string) => void;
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
  busy,
  onComposerTextChange,
  onSubmit,
  onRemoveAttachment,
  onSwitchModel,
  onCycleReasoning,
  onTogglePlan,
  onToggleFullAccess,
  onStopSession,
  onApprove,
  onDeny,
  contextSummary,
  onOpenContextSkills,
}: ComposerDockProps) {
  const isPlanMode = activeSession?.permission_mode === 'plan';
  const isFullAccess = !isPlanMode && Boolean(activeSession?.full_access);
  const isActiveRunning = activeSession?.status === 'running' || isStreamingTurn;

  const reasoningLabel =
    reasoningEffort === 'off'
      ? 'Think: Off'
      : reasoningEffort === 'low'
        ? 'Think: Low'
        : reasoningEffort === 'medium'
          ? 'Think: Med'
          : 'Think: High';

  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '8px 12px', background: 'var(--surface)', flexShrink: 0 }}>
      {activeSession && activeSessionApprovals.length > 0 && (
        <div
          className="tk-approval-banner"
          style={{
            marginBottom: 8,
            border: '1px solid var(--line)',
            borderLeft: '2px solid var(--status-warning)',
            borderRadius: 'var(--radius)',
            background: 'var(--raised)',
            padding: '6px 8px',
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
                fontSize: 11.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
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
                  <strong style={{ fontWeight: 600 }}>Needs You:</strong> {ap.summary}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ padding: '2px 8px', fontSize: 11 }}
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

      {activeSession && (
        <div className="tk-composer-meta">
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flexWrap: 'wrap' }}>
            {modelOptions.length > 0 && (
              <div style={{ maxWidth: 210, minWidth: 0 }}>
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
              data-active={reasoningEffort !== 'off' ? 'true' : undefined}
              onClick={onCycleReasoning}
              title={`Reasoning effort: ${reasoningEffort} (click to cycle Off / Low / Med / High)`}
            >
              {reasoningLabel}
            </button>
          </div>

          <button
            type="button"
            className="tk-ghost tk-ghost-sm tk-num"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10.5,
              color:
                contextSummary?.status === 'critical'
                  ? 'var(--status-critical)'
                  : contextSummary?.status === 'warn'
                    ? 'var(--status-warning)'
                    : 'var(--ink-muted)',
              whiteSpace: 'nowrap',
            }}
            onClick={() => onOpenContextSkills?.('context')}
            title={`Context & Skills · Usage: ${formatTokens(activeSession.tokens_used)} (${estimateSessionCost(activeSession.tokens_used, activeSession.model_override)})`}
          >
            {contextSummary
              ? `Ctx ${contextSummary.utilizationPct}% · ${contextSummary.skillsCount} skills · ${formatTokens(activeSession.tokens_used)}`
              : `${formatTokens(activeSession.tokens_used)} · ${estimateSessionCost(activeSession.tokens_used, activeSession.model_override)}`}
          </button>
        </div>
      )}

      <AgentComposer
        value={composerText}
        onValueChange={onComposerTextChange}
        onSubmit={onSubmit}
        submitLabel={isActiveRunning ? 'Steer' : 'Send'}
        busy={busy}
        disabled={!activeSession || activeSession.status === 'stopped'}
        attachments={attachments}
        onRemoveAttachment={onRemoveAttachment}
        placeholder={
          activeSession
            ? isActiveRunning
              ? `Steer "${activeSession.title}" mid-flight…`
              : isPlanMode
                ? `Plan architecture read-only (${activeAttached.map((a) => a.shortLabel).join(' + ')})…`
                : `Ask or instruct agent (${activeAttached.map((a) => a.shortLabel).join(' + ')})… (/plan, /add-repo, /pr)`
            : 'Select or start a coding session…'
        }
        slashCommands={SLASH_COMMANDS}
        onStop={activeSession && isActiveRunning ? onStopSession : undefined}
        slots={
          activeSession ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={isPlanMode ? 'true' : undefined}
                disabled={busy}
                onClick={onTogglePlan}
                title="Toggle Plan mode (read-only spec & architecture · Shift+Tab)"
              >
                <span
                  className="tk-dot"
                  style={{ background: isPlanMode ? 'var(--accent)' : 'var(--line)' }}
                />
                Plan
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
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
                      ? 'var(--line)'
                      : isFullAccess
                        ? 'var(--status-warning)'
                        : 'var(--status-good)',
                  }}
                />
                {isFullAccess ? 'Full Access' : 'Sandbox'}
              </button>
            </div>
          ) : undefined
        }
      />
    </div>
  );
}
