import { shortcut } from './desktopLayout.ts';
/**
 * Sandbox-first Agent Composer Dock:
 * - Pinned inline `Needs You` approval banner with `@starting-style` entrance
 * - Docked ModelPicker + Think effort + tabular session token/cost telemetry
 * - Explicit session access beside Send/Steer
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Select, TextArea, TextField } from '@mistriwork/mistri/ui';
import {
  AgentComposer,
  ModelPicker,
  type ComposerAttachment,
  type ComposerSlashCommand,
  type ModelOption,
} from '@mistriwork/agent-ui';
import { formatTokens, validateImageAttachment, verifyAttachmentMagicBytes } from '../workbenchHelpers.ts';
import {
  buildGithubUrlPrompt,
  expandPromptTemplateClient,
  extractGithubUrlRefs,
  extractTracebackFrames,
  type ParsedGithubUrlRef,
  type ParsedTracebackFrame,
  type PromptTemplateUiItem,
} from './dailyWorkflowHelpers.ts';
import {
  estimateSessionCost,
  SLASH_COMMANDS,
  type AttachedWorkspaceItem,
  type ReasoningEffort,
} from './uiPrimitives.tsx';

export interface QueuedFollowupItem {
  readonly draft?: string;
  readonly review?: boolean;
  readonly reattach?: boolean;
  readonly id: string;
  readonly text: string;
}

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
  readonly input?: unknown;
  readonly risk: 'low' | 'medium' | 'high';
}

function ApprovalDetails({ request }: { request: ComposerApprovalBannerItem }) {
  const input = request.input as Record<string, unknown> | undefined;
  if (input == null) return null;
  const write = request.tool === 'write_file' && typeof input.content === 'string';
  const edit = request.tool === 'edit_file' && typeof input.old_text === 'string' && typeof input.new_text === 'string';
  return (
    <details className="tk-request-details">
      <summary>{write ? 'Preview file' : edit ? 'Preview changes' : 'Request details'}</summary>
      {write ? <pre>{String(input.content)}</pre> : edit ? (
        <>
          <strong>Before</strong><pre>{String(input.old_text)}</pre>
          <strong>After</strong><pre>{String(input.new_text)}</pre>
        </>
      ) : <pre>{JSON.stringify(input, null, 2)}</pre>}
      {(write || edit) && <details><summary>Request details</summary><pre>{JSON.stringify(input, null, 2)}</pre></details>}
    </details>
  );
}

export interface ComposerMentionCandidate {
  readonly id: string;
  readonly kind: 'diff' | 'pr' | 'verify' | 'process' | 'file' | 'skill' | 'codebase' | 'spec';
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
  readonly demoMode?: boolean;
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
  readonly onChangeAccess: (mode: 'plan' | 'ask' | 'auto' | 'full') => void;
  readonly onStopSession: () => void;
  readonly onApprove: (approvalId: number, editedCommand?: string) => void;
  readonly onDeny: (approvalId: number) => void;
  readonly contextSummary?: {
    readonly utilizationPct: number;
    readonly pinnedCount: number;
    readonly skillsCount: number;
    readonly stalePinnedCount?: number;
    readonly status: 'healthy' | 'warn' | 'critical';
  };
  readonly onOpenContextSkills?: (tab?: 'context' | 'skills' | 'plugins') => void;
  readonly onCompactAndContinue?: () => void;
  readonly retryBanner?: {
    readonly reason: string;
    readonly lastPrompt: string;
    readonly interruptedStep?: number;
  } | null;
  readonly onRetryLastTurn?: () => void;
  readonly onResumeInterruptedTurn?: () => void;
  readonly queuedPrompts?: readonly QueuedFollowupItem[];
  readonly onQueuePrompt?: (text: string) => void;
  readonly onRemoveQueuedPrompt?: (id: string) => void;
  readonly onMoveQueuedPromptUp?: (id: string) => void;
  readonly onSteerQueuedPrompt?: (id: string) => void;
  readonly autoVerifyEnabled?: boolean;
  readonly autoVerifyRunning?: boolean;
  readonly onToggleAutoVerify?: () => void;
  readonly onPinTracebackFrames?: (frames: readonly ParsedTracebackFrame[]) => void;
  readonly promptTemplates?: readonly PromptTemplateUiItem[];
  readonly activeDiffFile?: string | null;
  readonly activeBranch?: string | null;
  readonly activeRepoName?: string | null;
  readonly onSavePromptTemplate?: (input: { readonly name: string; readonly description: string; readonly body: string }) => Promise<void>;
  readonly relatedImportFiles?: readonly string[];
  readonly onPinRelatedFile?: (filePath: string) => void;
  /** Wave 51: Mistri 1.11.0 collaborative soft-lock warning when a peer tab/teammate edits this session. */
  readonly presencePeerEditing?: boolean;
  readonly presenceViewerCount?: number;
  readonly onForkSession?: () => void;
  /** Wave 65: Multiplayer collaborative steering notes queued for the next agent turn. */
  readonly steeringNotes?: readonly {
    readonly id: string;
    readonly author: string;
    readonly kind: 'steer' | 'constraint' | 'approval_note';
    readonly body: string;
    readonly consumedAt?: string;
  }[];
  readonly onPostSteeringNote?: (body: string) => void;
  readonly onAckSteeringNote?: (noteId: string) => void;
  readonly onCheckoutGithubRef?: (ref: ParsedGithubUrlRef) => void;
}

export function ComposerDock({
  activeSession,
  activeAttached,
  activeSessionApprovals,
  modelOptions,
  reasoningEffort,
  isStreamingTurn,
  demoMode = false,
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
  onChangeAccess,
  onStopSession,
  onApprove,
  onDeny,
  contextSummary,
  onOpenContextSkills,
  onCompactAndContinue,
  retryBanner,
  onRetryLastTurn,
  onResumeInterruptedTurn,
  queuedPrompts = [],
  onQueuePrompt,
  onRemoveQueuedPrompt,
  onMoveQueuedPromptUp,
  onSteerQueuedPrompt,
  autoVerifyEnabled = false,
  autoVerifyRunning = false,
  onToggleAutoVerify,
  onPinTracebackFrames,
  promptTemplates = [],
  activeDiffFile,
  activeBranch,
  activeRepoName,
  onSavePromptTemplate,
  relatedImportFiles = [],
  onPinRelatedFile,
  presencePeerEditing = false,
  presenceViewerCount = 0,
  onForkSession,
  steeringNotes = [],
  onPostSteeringNote,
  onAckSteeringNote,
  onCheckoutGithubRef,
}: ComposerDockProps) {
  const [dragOverImage, setDragOverImage] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editedApprovalText, setEditedApprovalText] = useState('');
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const voiceRecRef = useRef<{ stop: () => void } | null>(null);
  const composerTextRef = useRef(composerText);
  composerTextRef.current = composerText;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const w = window as unknown as Record<string, unknown>;
    setVoiceSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      try {
        voiceRecRef.current?.stop();
      } catch {
        // ignore stop error
      }
      voiceRecRef.current = null;
    };
  }, []);

  const toggleVoiceDictation = () => {
    if (typeof window === 'undefined') return;
    if (voiceListening && voiceRecRef.current) {
      try {
        voiceRecRef.current.stop();
      } catch {
        // ignore
      }
      voiceRecRef.current = null;
      setVoiceListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => Record<string, unknown>;
      webkitSpeechRecognition?: new () => Record<string, unknown>;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    try {
      const rec = new Ctor() as {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onresult = (ev) => {
        const chunks: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const r = ev.results[i];
          if (r?.isFinal && r[0]?.transcript) {
            chunks.push(r[0].transcript.trim());
          }
        }
        const spoken = chunks.join(' ').trim();
        if (spoken) {
          const base = composerTextRef.current.trimEnd();
          onComposerTextChange(base ? `${base} ${spoken}` : spoken);
        }
      };
      rec.onerror = () => {
        setVoiceListening(false);
        voiceRecRef.current = null;
      };
      rec.onend = () => {
        setVoiceListening(false);
        voiceRecRef.current = null;
      };
      voiceRecRef.current = rec;
      setVoiceListening(true);
      rec.start();
    } catch {
      setVoiceListening(false);
      voiceRecRef.current = null;
    }
  };

  const isPlanMode = activeSession?.permission_mode === 'plan';
  const isFullAccess = !isPlanMode && Boolean(activeSession?.full_access);
  const waiting = activeSession?.status === 'awaiting_approval' || activeSessionApprovals.length > 0;
  const isActiveRunning = activeSession?.status === 'running' || isStreamingTurn;
  const detectedTracebackFrames = useMemo(() => extractTracebackFrames(composerText, 5), [composerText]);
  const detectedGithubRefs = useMemo(() => extractGithubUrlRefs(composerText, 2), [composerText]);

  const mergedSlashCommands = useMemo<readonly ComposerSlashCommand[]>(() => {
    const existingNames = new Set(SLASH_COMMANDS.map((c) => c.name));
    const templateSlash: ComposerSlashCommand[] = promptTemplates
      .filter((t) => !existingNames.has(t.slug))
      .map((t) => ({
        name: t.slug,
        description: `[${t.source}] ${t.description}`,
        insertText: expandPromptTemplateClient(t.body, {
          file: activeDiffFile,
          branch: activeBranch,
          repo: activeRepoName,
        }),
      }));
    return [...SLASH_COMMANDS, ...templateSlash];
  }, [promptTemplates, activeDiffFile, activeBranch, activeRepoName]);

  const ingestImageFiles = (files: readonly File[]) => {
    if (!onAddImageAttachments || files.length === 0) return;
    const accepted: File[] = [];
    for (const f of files.slice(0, 4)) {
      const check = validateImageAttachment({
        name: f.name || (f.type === 'application/pdf' ? 'document.pdf' : 'pasted-screenshot.png'),
        mimeType: f.type,
        sizeBytes: f.size,
      });
      if (!check.ok) {
        onImageError?.(check.reason ?? 'Invalid attachment.');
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
              if (!verifyAttachmentMagicBytes(dataUrl, file.type)) {
                onImageError?.(`Attachment "${file.name || 'file'}" failed magic-byte signature verification.`);
                resolve(null);
                return;
              }
              const check = validateImageAttachment({
                name: file.name || (file.type === 'application/pdf' ? 'document.pdf' : 'screenshot.png'),
                mimeType: file.type,
                sizeBytes: file.size,
              });
              resolve({
                id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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

  const [activeMentionIdx, setActiveMentionIdx] = useState(0);
  const [dismissedMentionText, setDismissedMentionText] = useState<string | null>(null);

  const activeMentionQuery = useMemo(() => {
    const m = /(?:^|\s)@([A-Za-z0-9_./:-]*)$/.exec(composerText);
    return m ? m[1]!.toLowerCase() : null;
  }, [composerText]);

  const filteredMentions = useMemo(() => {
    if (activeMentionQuery === null || mentionCandidates.length === 0) return [];
    if (dismissedMentionText === composerText) return [];
    return mentionCandidates
      .filter(
        (c) =>
          !activeMentionQuery ||
          c.token.toLowerCase().includes(activeMentionQuery) ||
          c.label.toLowerCase().includes(activeMentionQuery) ||
          c.detail.toLowerCase().includes(activeMentionQuery),
      )
      .slice(0, 7);
  }, [activeMentionQuery, mentionCandidates, dismissedMentionText, composerText]);

  useEffect(() => {
    setActiveMentionIdx(0);
  }, [activeMentionQuery, filteredMentions.length]);

  const safeMentionIdx =
    filteredMentions.length > 0 ? Math.min(activeMentionIdx, filteredMentions.length - 1) : 0;

  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    shell.current?.querySelector('.tk-mention-row[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [safeMentionIdx, filteredMentions.length]);

  const handleSelectMention = (cand: ComposerMentionCandidate) => {
    const replaced = composerText.replace(/(^|\s)@[A-Za-z0-9_./:-]*$/, `$1${cand.token} `);
    setDismissedMentionText(null);
    setActiveMentionIdx(0);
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
    <div ref={shell} className="tk-composer-shell">
      {filteredMentions.length > 0 && (
        <div
          aria-label="Attach repository context"
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: 'calc(100% - 2px)',
            zIndex: 25,
            border: '1px solid var(--line-strong)',
            borderRadius: 10,
            background: 'var(--surface)',
            boxShadow: '0 10px 28px color-mix(in srgb, var(--ink) 14%, transparent)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '6px 10px',
              borderBottom: '1px solid var(--line)',
              fontSize: 10.5,
              fontFamily: 'var(--mono)',
              color: 'var(--ink-muted)',
              background: 'var(--raised)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Attach repo context (@codebase, @spec, @diff, @pr, @file, @process, @skill)
            </span>
            <span style={{ flexShrink: 0, fontSize: 10, opacity: 0.85 }}>↑↓ · ↵</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 4, maxHeight: 212, overflow: 'auto' }}>
            {filteredMentions.map((cand, idx) => {
              const isSelected = idx === safeMentionIdx;
              const detailColor = /\b(passed|ok|ready)\b/i.test(cand.detail)
                ? 'var(--status-good)'
                : /(:\d{2,5}\b|\bport\b|\brunning\b)/i.test(cand.detail)
                  ? 'var(--status-warning)'
                  : 'var(--ink-muted)';
              return (
                <button
                  key={cand.id}
                  type="button"
                  className="tk-mention-row"
                  data-active={isSelected ? 'true' : undefined}
                  onMouseEnter={() => setActiveMentionIdx(idx)}
                  onMouseDown={ev => ev.preventDefault()}
                  onClick={() => handleSelectMention(cand)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span
                      className="tk-badge"
                      style={{
                        fontSize: 9.5,
                        fontFamily: 'var(--mono)',
                        color:
                          cand.kind === 'codebase' || cand.kind === 'spec'
                            ? 'var(--accent)'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {cand.kind}
                    </span>
                    <strong style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{cand.token}</strong>
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      color: detailColor,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {cand.detail}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Docked approvals render fused onto the top rim of .tk-composer-dock-unit below */}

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

      {relatedImportFiles.length > 0 && onPinRelatedFile && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            flexWrap: 'wrap',
            marginBottom: 6,
            padding: '4px 8px',
            borderRadius: 7,
            border: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11,
          }}
        >
          <span style={{ color: 'var(--ink-muted)', fontWeight: 500, flexShrink: 0 }}>Related imports:</span>
          {relatedImportFiles.slice(0, 5).map((relPath) => {
            const shortName = relPath.split('/').pop() ?? relPath;
            return (
              <button
                key={relPath}
                type="button"
                className="tk-ghost tk-ghost-xs"
                style={{ fontFamily: 'var(--mono)', fontSize: 10.5, padding: '1px 6px' }}
                onClick={() => onPinRelatedFile(relPath)}
                title={`Pin ${relPath} into session context`}
              >
                + {shortName}
              </button>
            );
          })}
        </div>
      )}

      {/* Wave 51 + Wave 65: Collaborative Presence & Multiplayer Steering Queue */}
      {presencePeerEditing && activeSession && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 6,
            padding: '4px 10px',
            borderRadius: 7,
            border: '1px solid var(--line)',
            borderLeft: '2.5px solid var(--status-warning)',
            background: 'var(--raised)',
            fontSize: 11.5,
          }}
        >
          <span style={{ color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="tk-dot" style={{ background: 'var(--status-warning)', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Another window ({Math.max(1, presenceViewerCount)} peer) editing — queue a note or fork.
            </span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {onPostSteeringNote && composerText.trim() && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ color: 'var(--status-good)', fontWeight: 600 }}
                onClick={() => {
                  onPostSteeringNote(composerText.trim());
                  onComposerTextChange('');
                }}
              >
                Queue Steer Note
              </button>
            )}
            {onForkSession && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ color: 'var(--accent)', fontWeight: 600 }}
                onClick={onForkSession}
              >
                Fork Session
              </button>
            )}
          </div>
        </div>
      )}

      {activeSession &&
        contextSummary &&
        (contextSummary.utilizationPct >= 70 || (contextSummary.stalePinnedCount ?? 0) > 0) &&
        onCompactAndContinue && (
          <div
            role="status"
            aria-label="Context hygiene notice"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 6,
              padding: '4px 10px',
              borderRadius: 7,
              border: '1px solid var(--line)',
              borderLeft: `2.5px solid ${contextSummary.status === 'critical' ? 'var(--status-critical)' : 'var(--status-warning)'}`,
              background: 'var(--raised)',
              fontSize: 11.5,
            }}
          >
            <span style={{ color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span
                className="tk-dot"
                style={{
                  background:
                    contextSummary.status === 'critical' ? 'var(--status-critical)' : 'var(--status-warning)',
                  flexShrink: 0,
                }}
              />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Context at <strong style={{ color: 'var(--ink)', fontFamily: 'var(--mono)' }}>{contextSummary.utilizationPct}%</strong>
                {(contextSummary.stalePinnedCount ?? 0) > 0
                  ? ` · ${contextSummary.stalePinnedCount} stale pinned file${contextSummary.stalePinnedCount === 1 ? '' : 's'}`
                  : ' — distill into a fresh linked thread before quality drifts.'}
              </span>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                style={{ color: 'var(--accent)', fontWeight: 600 }}
                onClick={onCompactAndContinue}
              >
                Compact &amp; Continue →
              </button>
            </div>
          </div>
        )}

      {steeringNotes.filter((n) => !n.consumedAt).length > 0 && activeSession && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: '6px 10px',
            borderRadius: 8,
            border: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11,
          }}
        >
          <div style={{ fontWeight: 600, color: 'var(--accent)' }}>
            Co-Reviewer Steering Queue ({steeringNotes.filter((n) => !n.consumedAt).length} pending for next turn)
          </div>
          {steeringNotes
            .filter((n) => !n.consumedAt)
            .slice(0, 3)
            .map((note) => (
              <div key={note.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>@{note.author}</strong> [{note.kind}]: {note.body}
                </span>
                {onAckSteeringNote && (
                  <button type="button" className="tk-ghost tk-ghost-xs" onClick={() => onAckSteeringNote(note.id)}>
                    Dismiss
                  </button>
                )}
              </div>
            ))}
        </div>
      )}

      {imageAttachments.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '0 2px' }}>
          <small>Only file names, types and sizes are sent.</small>
          {imageAttachments.map((img) => {
            const isPdf = img.mimeType === 'application/pdf';
            return (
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
                {isPdf ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 26,
                      height: 20,
                      borderRadius: 4,
                      background: 'color-mix(in srgb, var(--accent) 15%, var(--surface))',
                      color: 'var(--accent)',
                      fontFamily: 'var(--mono)',
                      fontSize: 9.5,
                      fontWeight: 700,
                    }}
                  >
                    PDF
                  </span>
                ) : (
                  <img
                    src={img.dataUrl}
                    alt={img.label}
                    style={{ width: 22, height: 22, objectFit: 'cover', borderRadius: 4, display: 'block' }}
                  />
                )}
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
            );
          })}
        </div>
      )}

      {/* Wave 1: Zero-Wait Queued Follow-Up Strip */}
      {queuedPrompts.length > 0 && (
        <div
          style={{
            maxHeight: '18vh', overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: '6px 9px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Follow-ups ({queuedPrompts.length}/8) · {isActiveRunning && !queuedPrompts[0]?.review ? 'Run after success' : 'Paused'}
            </span>
          </div>
          {queuedPrompts.map((item, idx) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                padding: '3px 6px',
                borderRadius: 6,
                background: 'var(--surface)',
                border: '1px solid var(--line)',
              }}
            >
              <span
                style={{
                  minWidth: 0,
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: 'var(--ink)',
                }}
                title={item.text}
              >
                <span className="tk-num" style={{ color: 'var(--ink-muted)', fontFamily: 'var(--mono)', marginRight: 5 }}>
                  #{idx + 1}
                </span>
                {item.review && item.reattach && <strong>Reattach files · </strong>}{item.text}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                {idx > 0 && onMoveQueuedPromptUp && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    title="Move earlier in queue"
                    onClick={() => onMoveQueuedPromptUp(item.id)}
                  >
                    ↑
                  </button>
                )}
                {onSteerQueuedPrompt && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    style={{ color: 'var(--accent)', fontWeight: 600 }}
                    disabled={!isActiveRunning && (busy || activeSession?.status !== 'idle')}
                    title={item.review ? 'Review recovered follow-up' : isActiveRunning ? 'Steer this turn' : 'Send this follow-up'}
                    onClick={() => onSteerQueuedPrompt(item.id)}
                  >
                    {item.review ? 'Review' : isActiveRunning ? 'Steer now' : 'Send'}
                  </button>
                )}
                {onRemoveQueuedPrompt && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    aria-label="Remove queued follow-up"
                    onClick={() => onRemoveQueuedPrompt(item.id)}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Wave 3: Smart Traceback Auto-Pin Strip */}
      {detectedTracebackFrames.length > 0 && onPinTracebackFrames && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '5px 9px',
            borderRadius: 'var(--radius)',
            border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--line))',
            background: 'color-mix(in srgb, var(--accent) 6%, var(--surface))',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontWeight: 600, color: 'var(--accent)' }}>
              Stack trace ({detectedTracebackFrames.length} file{detectedTracebackFrames.length === 1 ? '' : 's'}):
            </span>
            {detectedTracebackFrames.slice(0, 3).map((fr) => (
              <code
                key={fr.label}
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 10.5,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink)',
                }}
              >
                {fr.label}
              </code>
            ))}
          </div>
          <button
            type="button"
            className="tk-ghost tk-ghost-xs"
            style={{ color: 'var(--accent)', fontWeight: 600, flexShrink: 0 }}
            onClick={() => onPinTracebackFrames(detectedTracebackFrames)}
          >
            Pin Context
          </button>
        </div>
      )}

      {/* Wave 114: Paste-a-GitHub-URL Instant PR Review / Issue Action Strip */}
      {detectedGithubRefs.length > 0 && activeSession && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '5px 9px',
            borderRadius: 'var(--radius)',
            border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--line))',
            background: 'color-mix(in srgb, var(--accent) 6%, var(--surface))',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontWeight: 600, color: 'var(--ink)' }}>
              GitHub {detectedGithubRefs[0]!.kind === 'pull' ? 'PR' : 'Issue'} detected:
            </span>
            <code
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                padding: '1px 5px',
                borderRadius: 4,
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                color: 'var(--ink)',
              }}
            >
              {detectedGithubRefs[0]!.label}
            </code>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
            {onCheckoutGithubRef && (
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ height: 22, padding: '0 8px', fontSize: 11, fontWeight: 600 }}
                disabled={busy}
                onClick={() => onCheckoutGithubRef(detectedGithubRefs[0]!)}
              >
                {detectedGithubRefs[0]!.kind === 'pull'
                  ? `Checkout PR #${detectedGithubRefs[0]!.number} Worktree`
                  : `Start Issue #${detectedGithubRefs[0]!.number} Worktree`}
              </button>
            )}
            <button
              type="button"
              className="tk-ghost tk-ghost-xs"
              style={{ color: 'var(--accent)', fontWeight: 600, flexShrink: 0 }}
              onClick={() => onComposerTextChange(buildGithubUrlPrompt(detectedGithubRefs[0]!))}
            >
              {detectedGithubRefs[0]!.kind === 'pull'
                ? `Expand PR #${detectedGithubRefs[0]!.number} Review Prompt`
                : `Expand Issue #${detectedGithubRefs[0]!.number} Plan Prompt`}
            </button>
          </div>
        </div>
      )}

      {/* Prompt Templates & Snippets Popover (Wave 41.3) */}
      {templatesOpen && promptTemplates.length > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: 'calc(100% + 4px)',
            zIndex: 32,
            border: '1px solid var(--line-strong)',
            borderRadius: 10,
            background: 'var(--surface)',
            boxShadow: '0 10px 28px color-mix(in srgb, var(--ink) 16%, transparent)',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxHeight: 280,
            overflow: 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>
              Prompt Templates <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>· type /slug or click to insert</span>
            </div>
            <button
              type="button"
              className="tk-ghost tk-ghost-xs"
              onClick={() => setTemplatesOpen(false)}
            >
              Close
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 6 }}>
            {promptTemplates.map((tpl) => (
              <button
                key={tpl.slug}
                type="button"
                className="tk-welcome-chip"
                style={{ padding: '7px 9px' }}
                onClick={() => {
                  const expanded = expandPromptTemplateClient(tpl.body, {
                    file: activeDiffFile,
                    branch: activeBranch,
                    repo: activeRepoName,
                  });
                  onComposerTextChange(composerText.trim() ? `${composerText.trim()}\n\n${expanded}` : expanded);
                  setTemplatesOpen(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <code style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)' }}>/{tpl.slug}</code>
                  <span style={{ fontSize: 9.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                    {tpl.source}
                  </span>
                </div>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.35 }}>
                  {tpl.description}
                </span>
              </button>
            ))}
          </div>
          {onSavePromptTemplate && composerText.trim().length > 0 && (
            <div
              style={{
                borderTop: '1px solid var(--line)',
                paddingTop: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: '1 1 160px', minWidth: 140 }}>
                <TextField
                  label="Save current draft as template"
                  labelHidden
                  value={newTplName}
                  onValueChange={setNewTplName}
                  placeholder="Save draft as .taksal/prompts/name.md…"
                />
              </div>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11, height: 26, padding: '0 10px' }}
                disabled={savingTpl || !newTplName.trim()}
                onClick={async () => {
                  if (!newTplName.trim() || !composerText.trim()) return;
                  setSavingTpl(true);
                  try {
                    await onSavePromptTemplate({
                      name: newTplName.trim(),
                      description: composerText.trim().slice(0, 88),
                      body: composerText.trim(),
                    });
                    setNewTplName('');
                  } finally {
                    setSavingTpl(false);
                  }
                }}
              >
                {savingTpl ? 'Saving…' : 'Save Template'}
              </button>
            </div>
          )}
        </div>
      )}

      <div
        className="tk-composer-dock-unit"
        data-has-approval={activeSession && activeSessionApprovals.length > 0 ? 'true' : undefined}
        style={
          dragOverImage
            ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent)' }
            : undefined
        }
      >
        {activeSession && activeSessionApprovals.length > 0 && (
          <div className="tk-approval-banner tk-approval-fused">
            {activeSessionApprovals.map((ap) => {
              const isEditing = editingApprovalId === ap.id;
              const command = ap.tool === 'run_shell' && typeof ap.input === 'object' && ap.input && 'command' in ap.input && typeof ap.input.command === 'string'
                ? ap.input.command : undefined;
              return (
                <div key={ap.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      fontSize: 12,
                      letterSpacing: '-0.008em',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 180px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="tk-dot" style={{ background: 'var(--status-warning)' }} />
                        <strong
                          style={{
                            fontSize: 11,
                            fontWeight: 650,
                            letterSpacing: '-0.01em',
                            color: 'var(--status-warning)',
                          }}
                        >
                          Review required · {ap.risk} risk
                        </strong>
                      </div>
                      <span
                        className="tk-approval-cmd"
                        title={`${ap.tool}: ${ap.summary}`}
                      >
                        {ap.summary.replace(/^write_file /, 'Write ').replace(/^edit_file /, 'Edit ')}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => {
                          if (isEditing) {
                            setEditingApprovalId(null);
                          } else {
                            setEditingApprovalId(ap.id);
                            setEditedApprovalText(command ?? ap.summary);
                          }
                        }}
                        hidden={!command}
                        title="Edit command arguments before approving"
                      >
                        {isEditing ? 'Cancel' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="tk-primary-cta"
                        style={{ padding: '0 13px', height: 28, borderRadius: 9, fontSize: 12 }}
                        disabled={busy || (isEditing && !editedApprovalText.trim())}
                        onClick={() => {
                          const numId = Number(ap.id);
                          if (Number.isFinite(numId)) {
                            onApprove(numId, isEditing && editedApprovalText.trim() ? editedApprovalText.trim() : undefined);
                            setEditingApprovalId(null);
                          }
                        }}
                      >
                        {isEditing ? 'Run edited' : 'Approve once'}
                      </button>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => {
                          const numId = Number(ap.id);
                          if (Number.isFinite(numId)) {
                            onDeny(numId);
                            setEditingApprovalId(null);
                          }
                        }}
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                  <ApprovalDetails request={ap}/>
                  {isEditing && (
                    <TextArea
                      label="Edited command preview"
                      labelHidden
                      value={editedApprovalText}
                      onValueChange={setEditedApprovalText}
                      placeholder="Edit command before approving…"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

      <div
        className="tk-composer-card"
        onPaste={(ev) => {
          const items = Array.from(ev.clipboardData?.items ?? []);
          const mediaFiles = items
            .filter((item) => item.kind === 'file' && (item.type.startsWith('image/') || item.type === 'application/pdf'))
            .map((item) => item.getAsFile())
            .filter((f): f is File => f !== null);
          if (mediaFiles.length > 0) {
            ev.preventDefault();
            ingestImageFiles(mediaFiles);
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
          const files = Array.from(ev.dataTransfer?.files ?? []).filter(
            (f) => f.type.startsWith('image/') || f.type === 'application/pdf',
          );
          if (files.length > 0) {
            ev.preventDefault();
            ingestImageFiles(files);
          }
        }}
        onKeyDownCapture={(ev) => {
          if (!(ev.target instanceof HTMLTextAreaElement)) return;
          if (filteredMentions.length > 0 && !ev.nativeEvent.isComposing) {
            if (ev.key === 'ArrowDown') {
              ev.preventDefault();
              setActiveMentionIdx((idx) => (idx + 1) % filteredMentions.length);
              return;
            }
            if (ev.key === 'ArrowUp') {
              ev.preventDefault();
              setActiveMentionIdx((idx) => (idx - 1 + filteredMentions.length) % filteredMentions.length);
              return;
            }
            if ((ev.key === 'Enter' && !ev.shiftKey && !ev.altKey) || ev.key === 'Tab') {
              const target = filteredMentions[safeMentionIdx];
              if (target) {
                ev.preventDefault();
                ev.stopPropagation();
                handleSelectMention(target);
                return;
              }
            }
            if (ev.key === 'Escape') {
              ev.preventDefault();
              ev.stopPropagation();
              setDismissedMentionText(composerText);
              return;
            }
          }
          const trimmed = composerText.trim();
          const isExactZeroArgSlash = mergedSlashCommands.some(
            (c) => `/${c.name}` === trimmed && c.insertText && !c.insertText.endsWith(' '),
          );
          const isIncompleteSlashMenu =
            trimmed.startsWith('/') && !trimmed.includes(' ') && !trimmed.includes('\n') && !isExactZeroArgSlash;
          if (
            ev.key === 'Enter' &&
            !ev.shiftKey &&
            !ev.altKey &&
            !ev.nativeEvent.isComposing &&
            filteredMentions.length === 0 &&
            !isIncompleteSlashMenu &&
            (trimmed.length > 0 || attachments.length > 0 || imageAttachments.length > 0) &&
            activeSession &&
            activeSession.status !== 'stopped'
          ) {
            if (isActiveRunning && onQueuePrompt && !ev.metaKey && !ev.ctrlKey && trimmed.length > 0) {
              ev.preventDefault();
              ev.stopPropagation();
              onQueuePrompt(trimmed);
              return;
            }
            if (!busy || isActiveRunning) {
              ev.preventDefault();
              ev.stopPropagation();
              void onSubmit(composerText);
            }
          }
        }}
      >
        <AgentComposer
          variant="borderless"
          value={composerText}
          onValueChange={onComposerTextChange}
          onSubmit={async (text) => {
            if (isActiveRunning && onQueuePrompt && text.trim()) {
              onQueuePrompt(text.trim());
              return;
            }
            await onSubmit(text);
          }}
          submitLabel={waiting ? 'Review first' : isActiveRunning ? 'Queue ↵' : demoMode && !composerText.trimStart().startsWith('/') ? 'Run demo ↵' : 'Send ↵'}
          busy={busy && !isActiveRunning}
          rows={2}
          disabled={!activeSession || activeSession.status === 'stopped'}
          attachments={attachments}
          onRemoveAttachment={onRemoveAttachment}
          placeholder={
            activeSession
              ? waiting ? 'Draft a follow-up while you review the request…'
              : isActiveRunning
                ? `Type a follow-up to queue while "${activeSession.title}" runs… (Enter to queue · ${shortcut('⌘Enter')} to steer now)`
                : isPlanMode
                  ? `Plan architecture read-only (${activeAttached.map((a) => a.shortLabel).join(' + ')})…`
                  : `Describe a change…`
              : 'Select or start a coding session…'
          }
          slashCommands={mergedSlashCommands}
          onStop={activeSession && isActiveRunning ? onStopSession : undefined}
          slots={
            activeSession ? (
              <div className="tk-composer-slots-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, width: '100%', flexWrap: 'nowrap', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, flexWrap: 'nowrap', overflow: 'hidden' }}>
                  {mentionCandidates.length > 0 && (
                    <button type="button" className="tk-ghost tk-ghost-sm" style={{ padding: '0 6px', flexShrink: 0 }} aria-label="Add repository context"
                      title="Add repository context (@)" onClick={() => {
                        setDismissedMentionText(null);
                        if (!/(^|\s)@$/.test(composerText)) {
                          onComposerTextChange(composerText + (/\S$/.test(composerText) ? ' @' : '@'));
                        }
                        shell.current?.querySelector('textarea')?.focus();
                      }}>@</button>
                  )}
                  {modelOptions.length > 0 && (
                    <div className="tk-composer-model-slot" style={{ minWidth: 82, maxWidth: 168, flex: '0 1 140px' }}>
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
                    style={{ padding: '0 6px', fontSize: 11, flexShrink: 0 }}
                    data-active={reasoningEffort !== 'off' ? 'true' : undefined}
                    onClick={onCycleReasoning}
                    title={`Reasoning effort: ${reasoningEffort} (click to cycle Off / Low / Med / High)`}
                  >
                    <span className="tk-composer-think-prefix">Think: </span>
                    {reasoningLabel.replace(/^Think:\s*/, '')}
                  </button>
                  <div className="tk-composer-access-select" style={{ flexShrink: 0 }}>
                    <Select label="Session permissions" labelHidden disabled={busy}
                      value={isFullAccess ? 'full' : activeSession.permission_mode}
                      options={[{ label: 'Ask', value: 'ask' }, { label: 'Plan', value: 'plan' },
                        { label: 'Auto', value: 'auto' }, { label: 'Full access', value: 'full' }]}
                      onValueChange={mode => {
                        if (mode === 'ask' || mode === 'plan' || mode === 'auto' || mode === 'full') onChangeAccess(mode);
                      }} />
                  </div>
                  {onToggleAutoVerify && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm tk-composer-wide-only"
                      style={{ padding: '0 6px', fontSize: 11, flexShrink: 0 }}
                      aria-pressed={autoVerifyEnabled}
                      data-active={autoVerifyEnabled ? 'true' : undefined}
                      onClick={onToggleAutoVerify}
                      title={
                        autoVerifyEnabled
                          ? 'Auto-verify is on. Checks run after edits with up to two repair attempts.'
                          : 'Turn on checks and automatic repairs after edits. Use /verify to run checks once.'
                      }
                    >
                      <span
                        className="tk-dot"
                        style={{
                          background: autoVerifyRunning
                            ? 'var(--accent)'
                            : autoVerifyEnabled
                              ? 'var(--status-good)'
                              : 'var(--line-strong)',
                        }}
                      />
                      {autoVerifyRunning ? 'Verifying…' : 'Auto-verify'}
                    </button>
                  )}
                  {promptTemplates.length > 0 && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm tk-composer-wide-only"
                      style={{ padding: '0 6px', fontSize: 11, flexShrink: 0 }}
                      data-active={templatesOpen ? 'true' : undefined}
                      onClick={() => setTemplatesOpen((prev) => !prev)}
                      title="Reusable prompt templates (.taksal/prompts/*.md) with {{file}} & {{branch}} slots"
                    >
                      Prompts
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                  {voiceSupported && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm tk-composer-wide-only"
                      data-active={voiceListening ? 'true' : undefined}
                      style={{
                        fontSize: 11,
                        padding: '0 5px',
                        minWidth: 22,
                        color: voiceListening ? 'var(--status-critical)' : 'var(--ink-muted)',
                      }}
                      onClick={toggleVoiceDictation}
                      aria-label={voiceListening ? 'Stop voice dictation' : 'Voice dictation'}
                      title={voiceListening ? 'Stop voice dictation' : 'Dictate prompt with browser microphone'}
                    >
                      {voiceListening ? '●' : '🎙'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm tk-num tk-composer-ctx-btn"
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 10.5,
                      padding: '0 6px',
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
              </div>
            ) : undefined
          }
        />
      </div>
      </div>
    </div>
  );
}
