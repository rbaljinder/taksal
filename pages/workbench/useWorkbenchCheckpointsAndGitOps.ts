/**
 * Wave 98: Extracted Checkpoints, Rewind, Branch/Stash, Multi-Repo Sync & Local PR Review Hook
 * (`pages/workbench/useWorkbenchCheckpointsAndGitOps.ts`).
 *
 * Keeps `pages/workbench.page.tsx` leaner by encapsulating:
 * - Turn checkpoint list, per-turn diff inspection, and 1-click rewind
 * - Branch/stash drawer ops + automatic rebase conflict resolution prompt fill
 * - Session handoff, PR proof sync, multi-repo git sync, and batched PR review submission
 */
import type { Dispatch, SetStateAction } from 'react';
import type { AcpTurnSummaryView, TurnCheckpointDiffView, WorktreeCheckpointView } from './CheckpointsModal.tsx';
import type { WorktreeBranchStashSnapshot } from './GitBranchStashModal.tsx';

export interface WorkbenchCheckpointsAndGitOpsArgs {
  readonly activeSession: { readonly id: number; readonly title: string } | null | undefined;
  readonly focusedWorkspace: { readonly id: number; readonly branch: string; readonly base_branch: string } | null | undefined;
  readonly selectedCheckpointId: string | null;
  readonly rewindingCheckpointId: string | null;
  readonly setSelectedCheckpointId: Dispatch<SetStateAction<string | null>>;
  readonly setLoadingCheckpointDiff: Dispatch<SetStateAction<boolean>>;
  readonly setCheckpointDiff: Dispatch<SetStateAction<TurnCheckpointDiffView | null>>;
  readonly setCheckpointsOpen: Dispatch<SetStateAction<boolean>>;
  readonly setCheckpointsLoading: Dispatch<SetStateAction<boolean>>;
  readonly setCheckpointsList: Dispatch<SetStateAction<readonly WorktreeCheckpointView[]>>;
  readonly setAcpTurnsList?: Dispatch<SetStateAction<readonly AcpTurnSummaryView[]>>;
  readonly setRewindingCheckpointId: Dispatch<SetStateAction<string | null>>;
  readonly setInterruptedStepBySession: Dispatch<SetStateAction<Record<number, any>>>;
  readonly setBranchDrawerLoading: Dispatch<SetStateAction<boolean>>;
  readonly setBranchBusyOp: Dispatch<SetStateAction<string | null>>;
  readonly setBranchSnapshotByWs: Dispatch<SetStateAction<Record<number, WorktreeBranchStashSnapshot>>>;
  readonly setPreviewStashRef: Dispatch<SetStateAction<string | null>>;
  readonly setPreviewStashDiff: Dispatch<SetStateAction<string>>;
  readonly setBranchDrawerOpen: Dispatch<SetStateAction<boolean>>;
  readonly setComposerText: Dispatch<SetStateAction<string>>;
  readonly setSessionParam: (sessionId: number) => void;
  readonly prDraftComments: readonly { readonly file: string; readonly line: number; readonly body: string }[];
  readonly submittingPrDraft: boolean;
  readonly matchingOpenPrForBranch: { readonly id: number; readonly pr_number: number } | null | undefined;
  readonly prDraftEvent: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';
  readonly prDraftSummary: string;
  readonly setSubmittingPrDraft: Dispatch<SetStateAction<boolean>>;
  readonly setPrDraftComments: Dispatch<SetStateAction<readonly any[]>>;
  readonly setPrDraftSummary: Dispatch<SetStateAction<string>>;
  readonly notify: (tone: 'good' | 'bad' | 'info', message: string) => void;
  readonly runAction: (fn: () => Promise<any>) => Promise<void>;
  readonly commands: {
    readonly cmdInspectCheckpointDiff: { readonly run: (t: { id: number }, i: { checkpoint_id: string }) => Promise<any> };
    readonly cmdListCheckpoints: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdRewindCheckpoint: { readonly run: (t: { id: number }, i: { checkpoint_id: string }) => Promise<any> };
    readonly cmdWorktreeBranchStash: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdRefreshDiff: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdHandoffSession: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdSyncPrProofBody: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdMultiRepoGitSync: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdSubmitBatchedPrReview: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
  };
}

export function useWorkbenchCheckpointsAndGitOps(args: WorkbenchCheckpointsAndGitOpsArgs) {
  const {
    activeSession,
    focusedWorkspace,
    selectedCheckpointId,
    rewindingCheckpointId,
    setSelectedCheckpointId,
    setLoadingCheckpointDiff,
    setCheckpointDiff,
    setCheckpointsOpen,
    setCheckpointsLoading,
    setCheckpointsList,
    setAcpTurnsList,
    setRewindingCheckpointId,
    setInterruptedStepBySession,
    setBranchDrawerLoading,
    setBranchBusyOp,
    setBranchSnapshotByWs,
    setPreviewStashRef,
    setPreviewStashDiff,
    setBranchDrawerOpen,
    setComposerText,
    setSessionParam,
    prDraftComments,
    submittingPrDraft,
    matchingOpenPrForBranch,
    prDraftEvent,
    prDraftSummary,
    setSubmittingPrDraft,
    setPrDraftComments,
    setPrDraftSummary,
    notify,
    runAction,
    commands,
  } = args;

  async function handleInspectCheckpointDiff(checkpointId: string) {
    if (!activeSession || !checkpointId) return;
    setSelectedCheckpointId(checkpointId);
    setLoadingCheckpointDiff(true);
    try {
      const res = await commands.cmdInspectCheckpointDiff.run({ id: activeSession.id }, { checkpoint_id: checkpointId });
      if (res.status === 'applied' && res.output) {
        let files: string[] = [];
        try {
          const parsed = JSON.parse(res.output.files_json) as unknown;
          if (Array.isArray(parsed)) files = parsed.map(String);
        } catch {
          files = [];
        }
        setCheckpointDiff({
          ok: Boolean(res.output.ok),
          checkpointId: res.output.checkpoint_id,
          undoCheckpointId: res.output.undo_checkpoint_id,
          label: res.output.label,
          files,
          insertions: res.output.insertions,
          deletions: res.output.deletions,
          patch: res.output.patch,
          summary: res.output.summary,
        });
      }
    } finally {
      setLoadingCheckpointDiff(false);
    }
  }

  async function handleOpenCheckpoints(initialCheckpointId?: string) {
    if (!activeSession) return;
    setCheckpointsOpen(true);
    setCheckpointsLoading(true);
    try {
      const res = await commands.cmdListCheckpoints.run({ id: activeSession.id }, {});
      let loadedList: WorktreeCheckpointView[] = [];
      if (res.status === 'applied' && res.output) {
        try {
          const parsed = JSON.parse(res.output.checkpoints_json) as WorktreeCheckpointView[];
          loadedList = Array.isArray(parsed) ? parsed : [];
          setCheckpointsList(loadedList);
        } catch {
          setCheckpointsList([]);
        }
        if (setAcpTurnsList) {
          try {
            const parsedTurns = res.output.acp_turns_json
              ? (JSON.parse(res.output.acp_turns_json) as AcpTurnSummaryView[])
              : [];
            setAcpTurnsList(Array.isArray(parsedTurns) ? parsedTurns : []);
          } catch {
            setAcpTurnsList([]);
          }
        }
        try {
          const rawStep = res.output.interrupted_step_json;
          const stepParsed = rawStep ? JSON.parse(rawStep) : null;
          setInterruptedStepBySession((prev) => ({
            ...prev,
            [activeSession.id]: stepParsed && typeof stepParsed.stepNumber === 'number' ? stepParsed : null,
          }));
        } catch {
          // ignore
        }
      }
      const focusId = initialCheckpointId || selectedCheckpointId || loadedList[0]?.id || null;
      if (focusId) {
        void handleInspectCheckpointDiff(focusId);
      } else {
        setSelectedCheckpointId(null);
        setCheckpointDiff(null);
      }
    } finally {
      setCheckpointsLoading(false);
    }
  }

  async function handleRewindCheckpoint(checkpointId: string) {
    if (!activeSession || rewindingCheckpointId) return;
    setRewindingCheckpointId(checkpointId);
    try {
      const res = await commands.cmdRewindCheckpoint.run({ id: activeSession.id }, { checkpoint_id: checkpointId });
      if (res.status === 'applied' && res.output) {
        notify('good', res.output.message);
        await handleOpenCheckpoints();
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not rewind checkpoint.');
      }
    } finally {
      setRewindingCheckpointId(null);
    }
  }

  async function handleRunBranchStashOp(
    op:
      | 'list'
      | 'checkout'
      | 'create_branch'
      | 'stash_push'
      | 'stash_pop'
      | 'stash_drop'
      | 'stash_show'
      | 'rebase_base',
    opts?: { readonly branchName?: string; readonly stashRef?: string; readonly message?: string; readonly silent?: boolean },
  ) {
    if (!focusedWorkspace) return;
    const wsId = focusedWorkspace.id;
    if (op === 'list') setBranchDrawerLoading(true);
    else setBranchBusyOp(op);
    try {
      const res = await commands.cmdWorktreeBranchStash.run(
        { id: wsId },
        {
          op,
          ...(opts?.branchName ? { branch_name: opts.branchName } : {}),
          ...(opts?.stashRef ? { stash_ref: opts.stashRef } : {}),
          ...(opts?.message ? { message: opts.message } : {}),
        },
      );
      if (res.status === 'applied' && res.output) {
        try {
          const snap = JSON.parse(res.output.snapshot_json) as WorktreeBranchStashSnapshot;
          setBranchSnapshotByWs((prev) => ({ ...prev, [wsId]: snap }));
        } catch {
          // ignore snapshot parse error
        }
        if (op === 'stash_show') {
          setPreviewStashRef(opts?.stashRef ?? 'stash@{0}');
          setPreviewStashDiff(res.output.diff_preview || '(empty stash diff)');
        }
        if (!opts?.silent && op !== 'list' && op !== 'stash_show') {
          notify(res.output.ok ? 'good' : 'bad', res.output.message);
        }
        if (op === 'rebase_base' && !res.output.ok) {
          let conflicts: string[] = [];
          try {
            const parsed = JSON.parse(res.output.conflicts_json) as unknown;
            if (Array.isArray(parsed)) conflicts = parsed.map(String);
          } catch {
            conflicts = [];
          }
          if (conflicts.length > 0 && activeSession) {
            const conflictPrompt = `Rebase of \`${focusedWorkspace.branch}\` onto \`${focusedWorkspace.base_branch}\` hit conflicts in: ${conflicts.map((f) => `\`${f}\``).join(', ')}. Please rebase onto \`${focusedWorkspace.base_branch}\`, resolve those conflict hunks cleanly preserving both intents, and verify tests pass.`;
            setComposerText(conflictPrompt);
            notify('info', `Pre-filled rebase conflict resolution prompt for ${conflicts.length} file(s) in composer.`);
          }
        }
        if (op !== 'list' && op !== 'stash_show' && res.output.ok) {
          void commands.cmdRefreshDiff.run({ id: wsId }, {});
        }
      }
    } finally {
      setBranchDrawerLoading(false);
      setBranchBusyOp(null);
    }
  }

  async function handleOpenBranchDrawer() {
    if (!focusedWorkspace) {
      notify('info', 'Select a worktree session first to inspect branches & stashes.');
      return;
    }
    setBranchDrawerOpen(true);
    setPreviewStashRef(null);
    setPreviewStashDiff('');
    await handleRunBranchStashOp('list', { silent: true });
  }

  async function handleHandoffSession() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await commands.cmdHandoffSession.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output) {
        setSessionParam(out.output.new_session_id);
        notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleSyncPrProof(prId: number) {
    await runAction(async () => {
      const out = await commands.cmdSyncPrProofBody.run({ id: prId }, {});
      if (out.status === 'applied' && out.output) {
        notify(out.output.ok ? 'good' : 'info', out.output.message);
      }
      return out;
    });
  }

  async function handleMultiRepoGitSync(
    op: 'commit_all' | 'branch_all',
    opts: { readonly commitMessage?: string; readonly branchName?: string },
  ) {
    if (!activeSession) return;
    setBranchBusyOp(op === 'commit_all' ? 'multi_commit_all' : 'multi_branch_all');
    try {
      await runAction(async () => {
        const out = await commands.cmdMultiRepoGitSync.run(
          { id: activeSession.id },
          {
            op,
            commit_message: opts.commitMessage,
            branch_name: opts.branchName,
          },
        );
        if (out.status === 'applied' && out.output) {
          notify(out.output.ok ? 'good' : 'bad', out.output.message);
          if (focusedWorkspace) {
            void handleRunBranchStashOp('list', { silent: true });
            void commands.cmdRefreshDiff.run({ id: focusedWorkspace.id }, {});
          }
        }
        return out;
      });
    } finally {
      setBranchBusyOp(null);
    }
  }

  async function handleSubmitLocalPrReviewDraft() {
    if (prDraftComments.length === 0 || submittingPrDraft) return;
    const targetPr = matchingOpenPrForBranch;
    if (!targetPr) {
      notify('bad', 'No open GitHub PR matched this branch yet — sync GitHub Cockpit or open a PR first.');
      return;
    }
    setSubmittingPrDraft(true);
    try {
      const payloadComments = prDraftComments.map((c) => ({
        path: c.file,
        line: c.line,
        body: c.body,
      }));
      const res = await commands.cmdSubmitBatchedPrReview.run(
        { id: targetPr.id },
        {
          event: prDraftEvent,
          ...(prDraftSummary.trim() ? { body: prDraftSummary.trim() } : {}),
          comments_json: JSON.stringify(payloadComments),
        },
      );
      if (res.status === 'applied' && res.output) {
        notify('good', res.output.message || `Submitted ${prDraftEvent} review on PR #${targetPr.pr_number}.`);
        setPrDraftComments([]);
        setPrDraftSummary('');
      } else if (res.status === 'refused') {
        notify('bad', res.message || 'Could not submit PR review.');
      }
    } finally {
      setSubmittingPrDraft(false);
    }
  }

  return {
    handleInspectCheckpointDiff,
    handleOpenCheckpoints,
    handleRewindCheckpoint,
    handleRunBranchStashOp,
    handleOpenBranchDrawer,
    handleHandoffSession,
    handleSyncPrProof,
    handleMultiRepoGitSync,
    handleSubmitLocalPrReviewDraft,
  };
}
