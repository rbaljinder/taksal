/**
 * Workbench Composer Submission, Follow-Up Queue & Auto-Verify Turn Settle Flow
 * (`pages/workbench/useWorkbenchTurnFlow.ts`).
 *
 * Extracted cleanly in Wave 117 from `pages/workbench.page.tsx`.
 */
import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { ComposerAttachment, ModelOption } from '@mistriwork/agent-ui';
import { saveLocal } from './continuity.ts';
import { composePrompt, promptError } from './sessionWorkflow.ts';
import {
  fireDesktopTurnAlert,
  playTurnCompleteChime,
  type NotifyChimePref,
} from './audioChime.ts';
import type { ComposerImageAttachment, QueuedFollowupItem } from './ComposerDock.tsx';
import type { DiagnosticItemView, DiagnosticsReportView } from './DiagnosticsStrip.tsx';
import { buildAutoVerifyFixPrompt } from './dailyWorkflowHelpers.ts';
import type { BottomTab, MainTab, ModalKind, ReviewPane } from './uiPrimitives.tsx';

interface CommandRunner {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (target: any, input: any, opts?: any) => Promise<any>;
}

export interface UseWorkbenchTurnFlowArgs<TSession extends {
  readonly id: number;
  readonly title: string;
  readonly status: string;
  readonly archived?: boolean | number | null;
  readonly last_error?: string | null;
  readonly model_override?: string | null;
  readonly provider_account_id?: number | null;
}, TWorkspace extends { readonly id: number }> {
  readonly scope: string;
  readonly sid: number;
  readonly activeSession: TSession | undefined;
  readonly focusedWorkspace: TWorkspace | undefined;
  readonly isMultiRepoSession: boolean;
  readonly draftConflict: boolean;
  readonly taskLoading: boolean;
  readonly isRunning: boolean;
  readonly busy: boolean;
  readonly activeSessionApprovalsLength: number;
  readonly attachments: readonly ComposerAttachment[];
  readonly imageAttachments: readonly ComposerImageAttachment[];
  readonly modelOptions: readonly ModelOption[];
  readonly queuedPromptsBySession: Readonly<Record<number, readonly QueuedFollowupItem[]>>;
  readonly autoVerifyBySession: Readonly<Record<number, boolean>>;
  readonly autoVerifyRunning: boolean;
  readonly totalDiffFiles: number;
  readonly notifyChimePref: NotifyChimePref;
  readonly queuePaused: MutableRefObject<Set<number>>;
  readonly prevRunningStateRef: MutableRefObject<Record<number, boolean>>;
  readonly autoVerifyAttemptsRef: MutableRefObject<Record<number, number>>;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly markUpdate: (id: number, status?: 'Ready' | 'Check draft') => void;
  readonly clearComposer: () => void;
  readonly setSessionAccess: (mode: 'plan' | 'ask' | 'auto' | 'full') => Promise<boolean | undefined>;
  readonly openForkModal: (session: TSession | undefined) => void;
  readonly openAttachRepoModal: () => void;
  readonly openPrModal: (multiRepo: boolean) => void;
  readonly openMergeModal: (workspace: TWorkspace | undefined) => void;
  readonly handleOpenContextSkills: (tab: 'context' | 'skills' | 'plugins') => Promise<void>;
  readonly handleCaptureViewports: () => Promise<void>;
  readonly handleRunVerification: () => Promise<void>;
  readonly handleRunDoctor: (silent?: boolean) => Promise<void>;
  readonly handleOpenCheckpoints: (focusId?: string) => Promise<void>;
  readonly setComposerText: Dispatch<SetStateAction<string>>;
  readonly setAttachments: Dispatch<SetStateAction<ComposerAttachment[]>>;
  readonly setImageAttachments: Dispatch<SetStateAction<ComposerImageAttachment[]>>;
  readonly setSetupAccount: Dispatch<SetStateAction<number | null>>;
  readonly setOptimisticTurn: Dispatch<SetStateAction<{
    readonly sessionId: number;
    readonly prompt: string;
    readonly modelLabel: string;
    readonly startedAt: number;
  } | null>>;
  readonly setModal: Dispatch<SetStateAction<ModalKind>>;
  readonly setMainTab: Dispatch<SetStateAction<MainTab>>;
  readonly setShowDiffPane: Dispatch<SetStateAction<boolean>>;
  readonly setReviewPane: Dispatch<SetStateAction<ReviewPane>>;
  readonly setBottomTab: Dispatch<SetStateAction<BottomTab>>;
  readonly setBottomCollapsed: Dispatch<SetStateAction<boolean>>;
  readonly setDoctorOpen: Dispatch<SetStateAction<boolean>>;
  readonly setSubRole: Dispatch<SetStateAction<string>>;
  readonly setSubTitle: Dispatch<SetStateAction<string>>;
  readonly setSubPrompt: Dispatch<SetStateAction<string>>;
  readonly setQueuedPromptsBySession: Dispatch<SetStateAction<Record<number, QueuedFollowupItem[]>>>;
  readonly setAutoVerifyRunning: Dispatch<SetStateAction<boolean>>;
  readonly setDiagnosticsByWs: Dispatch<SetStateAction<Record<number, DiagnosticsReportView>>>;
  readonly commands: {
    readonly cmdSteerSession: CommandRunner;
    readonly cmdRenameSession: CommandRunner;
    readonly cmdSendPrompt: CommandRunner;
    readonly cmdCancelTurn: CommandRunner;
    readonly cmdInspectDiagnostics: CommandRunner;
  };
}

export function useWorkbenchTurnFlow<
  TSession extends {
    readonly id: number;
    readonly title: string;
    readonly status: string;
    readonly archived?: boolean | number | null;
    readonly last_error?: string | null;
    readonly model_override?: string | null;
    readonly provider_account_id?: number | null;
  },
  TWorkspace extends { readonly id: number },
>(args: UseWorkbenchTurnFlowArgs<TSession, TWorkspace>) {
  const {
    scope,
    sid,
    activeSession,
    focusedWorkspace,
    isMultiRepoSession,
    draftConflict,
    taskLoading,
    isRunning,
    busy,
    activeSessionApprovalsLength,
    attachments,
    imageAttachments,
    modelOptions,
    queuedPromptsBySession,
    autoVerifyBySession,
    autoVerifyRunning,
    totalDiffFiles,
    notifyChimePref,
    queuePaused,
    prevRunningStateRef,
    autoVerifyAttemptsRef,
    notify,
    runAction,
    markUpdate,
    clearComposer,
    setSessionAccess,
    openForkModal,
    openAttachRepoModal,
    openPrModal,
    openMergeModal,
    handleOpenContextSkills,
    handleCaptureViewports,
    handleRunVerification,
    handleRunDoctor,
    handleOpenCheckpoints,
    setComposerText,
    setAttachments,
    setImageAttachments,
    setSetupAccount,
    setOptimisticTurn,
    setModal,
    setMainTab,
    setShowDiffPane,
    setReviewPane,
    setBottomTab,
    setBottomCollapsed,
    setDoctorOpen,
    setSubRole,
    setSubTitle,
    setSubPrompt,
    setQueuedPromptsBySession,
    setAutoVerifyRunning,
    setDiagnosticsByWs,
    commands,
  } = args;

  const activeQueuedPrompts = activeSession ? queuedPromptsBySession[activeSession.id] ?? [] : [];
  const activeAutoVerifyEnabled = activeSession ? Boolean(autoVerifyBySession[activeSession.id]) : false;

  async function dispatchPrompt(fullText: string, draft?: string, reattach = false): Promise<boolean> {
    if (!activeSession) return false;
    const id = activeSession.id;
    if (isRunning) {
      return Boolean(await runAction(() => commands.cmdSteerSession.run({ id }, { directive: fullText })));
    }
    queuePaused.current.delete(id);
    setSetupAccount(null);
    const pendingKey = scope + 'pending.' + id;
    if (draft !== undefined) saveLocal(pendingKey, JSON.stringify({ draft, reattach }));
    setOptimisticTurn({
      sessionId: id,
      prompt: fullText,
      modelLabel:
        activeSession.model_override ||
        modelOptions.find((m) => Number(m.id) === activeSession.provider_account_id)?.label ||
        'assistant',
      startedAt: Date.now(),
    });
    try {
      const result = await runAction(
        async () => {
          const response = await commands.cmdSendPrompt.run({ id }, { prompt: fullText }, { quiet: true });
          if (response.status === 'refused' && /needs sign-in|is unavailable/.test(response.message)) {
            setSetupAccount(activeSession.provider_account_id ?? null);
          }
          return response;
        },
        undefined,
        id,
      );
      const confirmed = result?.status === 'applied' && typeof result.output?.awaiting_approval === 'boolean';
      if (!confirmed || result.output.awaiting_approval || result.output.cancelled) queuePaused.current.add(id);
      if (!confirmed) markUpdate(id, 'Check draft');
      else if (!result.output.awaiting_approval && !result.output.cancelled) markUpdate(id, 'Ready');
      if (result && !confirmed) notify('info', 'No turn result received. Check the conversation before resending.');
      return confirmed;
    } finally {
      if (draft !== undefined) saveLocal(pendingKey, null);
      setOptimisticTurn(null);
    }
  }

  async function handleComposerSubmit(raw: string, fromComposer = false) {
    if (draftConflict) return notify('info', 'Compare drafts before sending.');
    if (activeSession?.archived || taskLoading) return;
    if (!activeSession) {
      notify('bad', 'Select or start a session first.');
      return;
    }
    const text = raw.trim();
    if (!text && !attachments.length) return;

    const access = /^\/(plan|ask|sandbox|auto|full-access)(?:\s+|$)/.exec(text);
    if (access) {
      const mode =
        access[1] === 'full-access' ? 'full' : access[1] === 'plan' ? 'plan' : access[1] === 'ask' ? 'ask' : 'auto';
      if (await setSessionAccess(mode)) {
        setComposerText((current) => (current.trim() === text ? text.slice(access[0].length) : current));
      }
      return;
    }
    if (text.startsWith('/steer ')) {
      const directive = text.slice('/steer '.length).trim();
      if (directive.length >= 3) {
        setComposerText('');
        await runAction(() => commands.cmdSteerSession.run({ id: activeSession.id }, { directive }));
      }
      return;
    }
    if (text === '/fork') {
      setComposerText('');
      openForkModal(activeSession);
      return;
    }
    if (text === '/add-repo') {
      setComposerText('');
      openAttachRepoModal();
      return;
    }
    if (text === '/pr') {
      setComposerText('');
      openPrModal(isMultiRepoSession);
      return;
    }
    if (text.startsWith('/rename ')) {
      const nextTitle = text.slice('/rename '.length).trim();
      if (nextTitle) {
        setComposerText('');
        await runAction(() => commands.cmdRenameSession.run({ id: activeSession.id }, { title: nextTitle }));
      }
      return;
    }
    if (text === '/commit') {
      setComposerText('');
      setModal('commit');
      return;
    }
    if (text === '/merge') {
      setComposerText('');
      openMergeModal(focusedWorkspace);
      return;
    }
    if (text === '/context' || text === '/skills') {
      setComposerText('');
      void handleOpenContextSkills(text === '/skills' ? 'skills' : 'context');
      return;
    }
    if (text === '/capture') {
      setComposerText('');
      setMainTab('workspace');
      setShowDiffPane(true);
      setReviewPane('preview');
      void handleCaptureViewports();
      return;
    }
    if (text === '/verify') {
      setComposerText('');
      setBottomTab('verify');
      setBottomCollapsed(false);
      void handleRunVerification();
      return;
    }
    if (text === '/routines') {
      setComposerText('');
      setMainTab('routines');
      return;
    }
    if (text === '/github') {
      setComposerText('');
      setMainTab('github');
      return;
    }
    if (text === '/connectors') {
      setComposerText('');
      setMainTab('connectors');
      return;
    }
    if (text === '/cluster' || text === '/observe') {
      setComposerText('');
      setMainTab('observe');
      return;
    }
    if (text === '/doctor' || text === '/env' || text === '/setup') {
      setComposerText('');
      setDoctorOpen(true);
      void handleRunDoctor();
      return;
    }
    if (text === '/rewind' || text === '/checkpoints') {
      setComposerText('');
      void handleOpenCheckpoints();
      return;
    }
    if (text.startsWith('/spawn ') || text.startsWith('/review ')) {
      const isReview = text.startsWith('/review ');
      const brief = text.replace(/^\/(spawn|review)\s+/, '').trim();
      setSubRole(isReview ? 'reviewer' : 'coder');
      setSubTitle(isReview ? 'Diff review sub-agent' : 'Delegated coder sub-agent');
      setSubPrompt(brief);
      setComposerText('');
      setModal('subagent');
      return;
    }

    if (activeSession.status === 'awaiting_approval' || activeSessionApprovalsLength) {
      notify('info', 'Review the pending action first. Your draft is saved.');
      return;
    }
    const fullText = fromComposer ? composePrompt(text, attachments, imageAttachments) : text;
    const error = promptError(fullText, isRunning);
    if (error) return notify('bad', error);
    if (fromComposer) clearComposer();
    const accepted = await dispatchPrompt(
      fullText,
      fromComposer ? raw : undefined,
      !!(attachments.length || imageAttachments.length),
    );
    if (!accepted && fromComposer) {
      setComposerText((next) => [raw, next].filter(Boolean).join('\n'));
      setAttachments((next) => [...attachments, ...next]);
      setImageAttachments((next) => [...imageAttachments, ...next]);
    }
  }

  async function handleCancelActiveTurn() {
    if (!activeSession) return;
    queuePaused.current.add(activeSession.id);
    const out = await runAction(() => commands.cmdCancelTurn.run({ id: activeSession.id }, {}));
    if (out?.status === 'applied' && out.output?.cancelled) {
      setOptimisticTurn(null);
    }
  }

  const handleQueueFollowup = (text: string) => {
    if (draftConflict) return notify('info', 'Compare drafts before sending.');
    if (!activeSession || !text.trim()) return;
    if (activeQueuedPrompts.length >= 8) return notify('bad', 'Queue full. Remove a follow-up to add another.');
    const prompt = composePrompt(text, attachments, imageAttachments);
    const error = promptError(prompt);
    if (error) return notify('bad', error);
    const item: QueuedFollowupItem = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: prompt,
      draft: text,
      reattach: !!(attachments.length || imageAttachments.length),
    };
    setQueuedPromptsBySession((prev) => ({
      ...prev,
      [activeSession.id]: [...(prev[activeSession.id] ?? []), item],
    }));
    clearComposer();
  };

  const handleRemoveQueuedFollowup = (id: string) => {
    if (!activeSession) return;
    setQueuedPromptsBySession((prev) => ({
      ...prev,
      [activeSession.id]: (prev[activeSession.id] ?? []).filter((q) => q.id !== id),
    }));
  };

  const handleMoveQueuedFollowupUp = (id: string) => {
    if (!activeSession) return;
    setQueuedPromptsBySession((prev) => {
      const list = [...(prev[activeSession.id] ?? [])];
      const idx = list.findIndex((q) => q.id === id);
      if (idx <= 0) return prev;
      const tmp = list[idx - 1]!;
      list[idx - 1] = list[idx]!;
      list[idx] = tmp;
      return { ...prev, [activeSession.id]: list };
    });
  };

  const runQueuedFollowup = async (id: string) => {
    const target = activeQueuedPrompts.find((q) => q.id === id);
    if (!activeSession || !target || taskLoading || activeSession.archived) return;
    if (target.review) {
      setComposerText((text) => [text, target.text].filter(Boolean).join('\n'));
      handleRemoveQueuedFollowup(id);
      if (target.reattach) notify('info', 'Select your attachments again before sending.');
      return;
    }
    const error = promptError(target.text, isRunning);
    if (error) return notify('bad', error);
    handleRemoveQueuedFollowup(id);
    if (!(await dispatchPrompt(target.text, target.draft, target.reattach))) {
      setQueuedPromptsBySession((prev) => ({
        ...prev,
        [sid]: [target, ...(prev[sid] ?? [])],
      }));
    }
  };

  // A submitted turn may finish in one response without ever publishing 'running'.
  useEffect(() => {
    if (!activeSession) return;
    const currentSid = activeSession.id;
    if (isRunning) {
      prevRunningStateRef.current[currentSid] = true;
      return;
    }
    if (busy || !prevRunningStateRef.current[currentSid]) return;
    prevRunningStateRef.current[currentSid] = false;

    if (queuePaused.current.has(currentSid) && activeSession.status !== 'awaiting_approval') return;
    const needsApproval = activeSession.status === 'awaiting_approval';
    if (notifyChimePref.audioEnabled) {
      playTurnCompleteChime(needsApproval ? 'approval' : 'done');
    }
    if (notifyChimePref.desktopEnabled) {
      fireDesktopTurnAlert(
        needsApproval ? `Needs Approval — ${activeSession.title}` : `Turn Complete — ${activeSession.title}`,
        needsApproval
          ? 'An agent action is waiting for your approval in Taksal.'
          : 'Your coding turn finished and is ready to review.',
      );
    }

    if (activeSession.status !== 'idle' || activeSession.last_error || queuePaused.current.has(currentSid)) return;
    const nextItem = queuedPromptsBySession[currentSid]?.[0];
    if (nextItem?.review) return;
    if (nextItem) {
      autoVerifyAttemptsRef.current[currentSid] = 0;
      void runQueuedFollowup(nextItem.id);
      return;
    }

    if (autoVerifyBySession[currentSid] && focusedWorkspace && totalDiffFiles > 0 && !autoVerifyRunning) {
      const attempts = autoVerifyAttemptsRef.current[currentSid] ?? 0;
      if (attempts >= 2) return;
      setAutoVerifyRunning(true);
      void (async () => {
        try {
          const out = await commands.cmdInspectDiagnostics.run({ id: focusedWorkspace.id }, {});
          if (out.status === 'applied' && out.output) {
            let items: DiagnosticItemView[] = [];
            try {
              const parsed = JSON.parse(out.output.items_json || '[]') as unknown;
              if (Array.isArray(parsed)) items = parsed as DiagnosticItemView[];
            } catch {
              items = [];
            }
            setDiagnosticsByWs((prev) => ({
              ...prev,
              [focusedWorkspace.id]: {
                ok: Boolean(out.output.ok),
                command: out.output.command,
                exitCode: out.output.exit_code,
                durationMs: out.output.duration_ms,
                errorCount: out.output.error_count,
                warningCount: out.output.warning_count,
                items,
                summary: out.output.summary,
              },
            }));
            if (out.output.ok) {
              autoVerifyAttemptsRef.current[currentSid] = 0;
              notify('good', `Auto-Verify passed: ${out.output.summary}`);
            } else {
              const nextAttempt = attempts + 1;
              autoVerifyAttemptsRef.current[currentSid] = nextAttempt;
              const excerpt =
                items.length > 0
                  ? items
                      .slice(0, 12)
                      .map((it) => `${it.file}:${it.line} [${it.severity}] ${it.message}`)
                      .join('\n')
                  : out.output.summary;
              notify(
                'info',
                `Auto-Verify caught ${out.output.error_count} error(s) — launching self-heal pass ${nextAttempt}/2…`,
              );
              await commands.cmdSendPrompt.run(
                { id: currentSid },
                {
                  prompt: buildAutoVerifyFixPrompt({
                    summary: out.output.summary,
                    diagnosticsExcerpt: excerpt,
                    attempt: nextAttempt,
                    maxAttempts: 2,
                  }),
                },
              );
            }
          }
        } finally {
          setAutoVerifyRunning(false);
        }
      })();
    }
  }, [
    activeSession?.id,
    activeSession?.status,
    busy,
    isRunning,
    queuedPromptsBySession,
    autoVerifyBySession,
    focusedWorkspace?.id,
    totalDiffFiles,
    autoVerifyRunning,
  ]);

  return {
    activeQueuedPrompts,
    activeAutoVerifyEnabled,
    dispatchPrompt,
    handleComposerSubmit,
    handleCancelActiveTurn,
    handleQueueFollowup,
    handleRemoveQueuedFollowup,
    handleMoveQueuedFollowupUp,
    runQueuedFollowup,
  };
}
