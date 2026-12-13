import type { FolderSessionActions } from './LocalFolderPicker.tsx';
/**
 * Memoized Session & Git CRUD Modal Host (`pages/workbench/SessionCrudModals.tsx`).
 *
 * Wave 52: Extracts all 11 inline CRUD modals out of `pages/workbench.page.tsx` and wraps them
 * in `React.memo` with an immediate `if (!modal) return null` bail-out so typing in the composer
 * or streaming tokens never re-evaluates inactive modal trees.
 */
import { memo } from 'react';
import {
  ApplyPatchModal,
  CommitWorktreeModal,
  LaunchRaceModal,
  MergeWorktreeModal,
} from './PatchAndMergeModals.tsx';
import {
  AttachRepoModal,
  ForkSessionModal,
  NewSessionModal,
  NewWorktreeModal,
  OpenPrModal,
  RenameSessionModal,
  SpawnSubagentModal,
} from './SessionModals.tsx';

export type WorkbenchCrudModalKind = string | null;

export interface SessionCrudModalsProps {
  readonly modal: WorkbenchCrudModalKind;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly activeSession?: { readonly id: number; readonly title: string } | null;
  readonly focusedWorkspace?: { readonly id: number; readonly branch: string; readonly base_branch?: string | null } | null;
  readonly focusedRepo?: { readonly id: number; readonly name: string } | null;
  readonly isMultiRepoSession: boolean;
  readonly activeAttachedCount: number;
  readonly repoOptions: readonly { readonly value: string; readonly label: string }[];
  readonly repoItems: readonly { readonly id: number; readonly name: string }[];
  readonly workspaceOptions: readonly { readonly value: string; readonly label: string }[];
  readonly unattachedWorkspaceOptions: readonly { readonly value: string; readonly label: string }[];
  readonly providerOptions: readonly { readonly value: string; readonly label: string }[];
  // Rename
  readonly renameTargetId: number | null;
  readonly renameTitle: string;
  readonly renameRole: string;
  readonly onRenameTitleChange: (v: string) => void;
  readonly onRenameRoleChange: (v: string) => void;
  readonly onConfirmRename: () => void;
  // Attach Repo
  readonly attachRepoId: string;
  readonly attachWorkspaceId: string;
  readonly attachBranch: string;
  readonly attachAlias: string;
  readonly onAttachRepoIdChange: (v: string) => void;
  readonly onAttachWorkspaceIdChange: (v: string) => void;
  readonly onAttachBranchChange: (v: string) => void;
  readonly onAttachAliasChange: (v: string) => void;
  readonly onConfirmAttachRepo: () => void;
  // Open PR
  readonly prMultiRepo: boolean;
  readonly prTitle: string;
  readonly prBaseBranch: string;
  readonly prBody: string;
  readonly prDraft: boolean;
  readonly prAutoCommit: boolean;
  readonly onPrMultiRepoChange: (v: boolean) => void;
  readonly onPrTitleChange: (v: string) => void;
  readonly onPrBaseBranchChange: (v: string) => void;
  readonly onPrBodyChange: (v: string) => void;
  readonly onPrDraftChange: (v: boolean) => void;
  readonly onPrAutoCommitChange: (v: boolean) => void;
  readonly onConfirmPr: () => void;
  // New Session
  readonly sessTitle: string;
  readonly folderSession?: FolderSessionActions;
  readonly sessWsId: string;
  readonly sessExtraRepoIds: readonly number[];
  readonly sessRole: string;
  readonly sessMode: string;
  readonly sessRuntime: string;
  readonly sessProviderId: string;
  readonly onSessTitleChange: (v: string) => void;
  readonly onSessWsIdChange: (v: string) => void;
  readonly onToggleSessExtraRepo: (repoId: number, checked: boolean) => void;
  readonly onSessRoleChange: (v: string) => void;
  readonly onSessModeChange: (v: string) => void;
  readonly onProvisionWorkspace: () => void;
  readonly onSessProviderIdChange: (v: string) => void;
  readonly onConfirmNewSession: () => void;
  // New Worktree
  readonly wtRepoId: string;
  readonly wtName: string;
  readonly wtBranch: string;
  readonly onWtRepoIdChange: (v: string) => void;
  readonly onWtNameChange: (v: string) => void;
  readonly onWtBranchChange: (v: string) => void;
  readonly onConfirmNewWorktree: () => void;
  // Spawn Subagent
  readonly subTitle: string;
  readonly subRole: string;
  readonly subPrompt: string;
  readonly onSubTitleChange: (v: string) => void;
  readonly onSubRoleChange: (v: string) => void;
  readonly onSubPromptChange: (v: string) => void;
  readonly onConfirmSpawnSubagent: () => void;
  // Fork Session
  readonly forkTitle: string;
  readonly forkCreateWorktree: boolean;
  readonly forkBranch: string;
  readonly forkRuntime: string;
  readonly forkMode: string;
  readonly forkProviderId: string;
  readonly onForkTitleChange: (v: string) => void;
  readonly onForkCreateWorktreeChange: (v: boolean) => void;
  readonly onForkBranchChange: (v: string) => void;
  readonly onForkRuntimeChange: (v: string) => void;
  readonly onForkModeChange: (v: string) => void;
  readonly onForkProviderIdChange: (v: string) => void;
  readonly onConfirmFork: () => void;
  // Commit
  readonly commitMsg: string;
  readonly stashCount: number;
  readonly onCommitMsgChange: (v: string) => void;
  readonly onCommitGitOp: (op: 'stash' | 'stash_pop' | 'amend' | 'rebase' | 'stage' | 'unstage') => void;
  readonly onConfirmCommit: () => void;
  // Merge
  readonly mergeWorkspaceId: number | null;
  readonly mergeTargetBranch: string;
  readonly mergeCommitMsg: string;
  readonly onMergeTargetBranchChange: (v: string) => void;
  readonly onMergeCommitMsgChange: (v: string) => void;
  readonly onConfirmMerge: () => void;
  // Race
  readonly raceTitle: string;
  readonly racePrompt: string;
  readonly onRaceTitleChange: (v: string) => void;
  readonly onRacePromptChange: (v: string) => void;
  readonly onConfirmLaunchRace: () => void;
  // Apply Patch
  readonly patchPasteText: string;
  readonly patchCheckNote: { readonly ok: boolean; readonly text: string } | null;
  readonly onPatchPasteTextChange: (v: string) => void;
  readonly onDryRunPatch: () => void;
  readonly onConfirmApplyPatch: () => void;
}

export const SessionCrudModals = memo(function SessionCrudModals(p: SessionCrudModalsProps) {
  if (!p.modal) return null;

  if (p.modal === 'rename' && p.renameTargetId != null) {
    return (
      <RenameSessionModal
        title={p.renameTitle}
        role={p.renameRole}
        busy={p.busy}
        onTitleChange={p.onRenameTitleChange}
        onRoleChange={p.onRenameRoleChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmRename}
      />
    );
  }

  if (p.modal === 'attach_repo' && p.activeSession) {
    return (
      <AttachRepoModal
        sessionTitle={p.activeSession.title}
        repoId={p.attachRepoId}
        workspaceId={p.attachWorkspaceId}
        branch={p.attachBranch}
        alias={p.attachAlias}
        repoOptions={p.repoOptions}
        workspaceOptions={p.unattachedWorkspaceOptions}
        busy={p.busy}
        onRepoIdChange={p.onAttachRepoIdChange}
        onWorkspaceIdChange={p.onAttachWorkspaceIdChange}
        onBranchChange={p.onAttachBranchChange}
        onAliasChange={p.onAttachAliasChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmAttachRepo}
      />
    );
  }

  if (p.modal === 'pr' && p.focusedWorkspace) {
    return (
      <OpenPrModal
        branch={p.focusedWorkspace.branch}
        isMultiRepoSession={p.isMultiRepoSession}
        attachedCount={p.activeAttachedCount}
        prMultiRepo={p.prMultiRepo}
        prTitle={p.prTitle}
        prBaseBranch={p.prBaseBranch}
        prBody={p.prBody}
        prDraft={p.prDraft}
        prAutoCommit={p.prAutoCommit}
        busy={p.busy}
        onPrMultiRepoChange={p.onPrMultiRepoChange}
        onPrTitleChange={p.onPrTitleChange}
        onPrBaseBranchChange={p.onPrBaseBranchChange}
        onPrBodyChange={p.onPrBodyChange}
        onPrDraftChange={p.onPrDraftChange}
        onPrAutoCommitChange={p.onPrAutoCommitChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmPr}
      />
    );
  }

  if (p.modal === 'session') {
    return (
      <NewSessionModal
        title={p.sessTitle}
        folderSession={p.folderSession}
        wsId={p.sessWsId}
        extraRepoIds={p.sessExtraRepoIds}
        role={p.sessRole}
        mode={p.sessMode}
        runtime={p.sessRuntime}
        providerId={p.sessProviderId}
        workspaceOptions={p.workspaceOptions}
        repoItems={p.repoItems}
        providerOptions={p.providerOptions}
        busy={p.busy}
        onTitleChange={p.onSessTitleChange}
        onWsIdChange={p.onSessWsIdChange}
        onToggleExtraRepo={p.onToggleSessExtraRepo}
        onRoleChange={p.onSessRoleChange}
        onModeChange={p.onSessModeChange}
        onProvisionWorkspace={p.onProvisionWorkspace}
        onProviderIdChange={p.onSessProviderIdChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmNewSession}
      />
    );
  }

  if (p.modal === 'worktree') {
    return (
      <NewWorktreeModal
        repoId={p.wtRepoId}
        name={p.wtName}
        branch={p.wtBranch}
        repoOptions={p.repoOptions}
        busy={p.busy}
        onRepoIdChange={p.onWtRepoIdChange}
        onNameChange={p.onWtNameChange}
        onBranchChange={p.onWtBranchChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmNewWorktree}
      />
    );
  }

  if (p.modal === 'subagent' && p.activeSession) {
    return (
      <SpawnSubagentModal
        sessionTitle={p.activeSession.title}
        title={p.subTitle}
        role={p.subRole}
        prompt={p.subPrompt}
        busy={p.busy}
        onTitleChange={p.onSubTitleChange}
        onRoleChange={p.onSubRoleChange}
        onPromptChange={p.onSubPromptChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmSpawnSubagent}
      />
    );
  }

  if (p.modal === 'fork' && p.activeSession) {
    return (
      <ForkSessionModal
        sessionTitle={p.activeSession.title}
        title={p.forkTitle}
        createWorktree={p.forkCreateWorktree}
        branch={p.forkBranch}
        runtime={p.forkRuntime}
        mode={p.forkMode}
        providerId={p.forkProviderId}
        providerOptions={p.providerOptions}
        busy={p.busy}
        onTitleChange={p.onForkTitleChange}
        onCreateWorktreeChange={p.onForkCreateWorktreeChange}
        onBranchChange={p.onForkBranchChange}
        onRuntimeChange={p.onForkRuntimeChange}
        onModeChange={p.onForkModeChange}
        onProviderIdChange={p.onForkProviderIdChange}
        onClose={p.onClose}
        onConfirm={p.onConfirmFork}
      />
    );
  }

  if (p.modal === 'commit' && p.focusedWorkspace) {
    return (
      <CommitWorktreeModal
        branch={p.focusedWorkspace.branch}
        baseBranch={p.focusedWorkspace.base_branch || 'main'}
        commitMsg={p.commitMsg}
        stashCount={p.stashCount}
        busy={p.busy}
        onCommitMsgChange={p.onCommitMsgChange}
        onClose={p.onClose}
        onGitOp={p.onCommitGitOp}
        onConfirmCommit={p.onConfirmCommit}
      />
    );
  }

  if (p.modal === 'merge' && p.mergeWorkspaceId != null) {
    return (
      <MergeWorktreeModal
        targetBranch={p.mergeTargetBranch}
        commitMsg={p.mergeCommitMsg}
        busy={p.busy}
        onTargetBranchChange={p.onMergeTargetBranchChange}
        onCommitMsgChange={p.onMergeCommitMsgChange}
        onClose={p.onClose}
        onConfirmMerge={p.onConfirmMerge}
      />
    );
  }

  if (p.modal === 'race' && p.focusedRepo) {
    return (
      <LaunchRaceModal
        repoName={p.focusedRepo.name}
        title={p.raceTitle}
        prompt={p.racePrompt}
        busy={p.busy}
        onTitleChange={p.onRaceTitleChange}
        onPromptChange={p.onRacePromptChange}
        onClose={p.onClose}
        onConfirmLaunch={p.onConfirmLaunchRace}
      />
    );
  }

  if (p.modal === 'apply_patch' && p.focusedWorkspace) {
    return (
      <ApplyPatchModal
        branch={p.focusedWorkspace.branch}
        patchText={p.patchPasteText}
        checkNote={p.patchCheckNote}
        busy={p.busy}
        onPatchTextChange={p.onPatchPasteTextChange}
        onDryRunCheck={p.onDryRunPatch}
        onApplyPatch={p.onConfirmApplyPatch}
        onClose={p.onClose}
      />
    );
  }

  return null;
});
