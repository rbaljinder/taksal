/**
 * Worktree Git, Merge, Race & Patch Modals (`pages/workbench/PatchAndMergeModals.tsx`).
 */
import { TextArea, TextField } from '@mistriwork/mistri/page';
import { ModalFooter, ModalShell } from './ModalPrimitives.tsx';

export interface CommitWorktreeModalProps {
  readonly branch: string;
  readonly baseBranch: string;
  readonly commitMsg: string;
  readonly stashCount: number;
  readonly busy: boolean;
  readonly onCommitMsgChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onGitOp: (op: 'stage' | 'unstage' | 'stash' | 'stash_pop' | 'amend' | 'rebase') => void;
  readonly onConfirmCommit: () => void;
}

export function CommitWorktreeModal({
  branch,
  baseBranch,
  commitMsg,
  stashCount,
  busy,
  onCommitMsgChange,
  onClose,
  onGitOp,
  onConfirmCommit,
}: CommitWorktreeModalProps) {
  return (
    <ModalShell title={`Commit Worktree (${branch})`} onClose={onClose}>
      <TextField
        label="Commit message"
        value={commitMsg}
        onValueChange={onCommitMsgChange}
        placeholder="feat: implement isolated worktree diff review"
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('stage')}>
          Stage All
        </button>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('unstage')}>
          Unstage All
        </button>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('stash')}>
          Stash
        </button>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('stash_pop')}>
          Pop Stash{stashCount > 0 ? ` (${stashCount})` : ''}
        </button>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('amend')}>
          Amend Last
        </button>
        <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onGitOp('rebase')}>
          Rebase onto {baseBranch || 'main'}
        </button>
      </div>
      <ModalFooter
        busy={busy}
        confirmLabel="Commit"
        disabled={commitMsg.trim().length < 3}
        onCancel={onClose}
        onConfirm={onConfirmCommit}
      />
    </ModalShell>
  );
}

export interface MergeWorktreeModalProps {
  readonly targetBranch: string;
  readonly commitMsg: string;
  readonly busy: boolean;
  readonly onTargetBranchChange: (val: string) => void;
  readonly onCommitMsgChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onConfirmMerge: () => void;
}

export function MergeWorktreeModal({
  targetBranch,
  commitMsg,
  busy,
  onTargetBranchChange,
  onCommitMsgChange,
  onClose,
  onConfirmMerge,
}: MergeWorktreeModalProps) {
  return (
    <ModalShell title="Merge Worktree Branch" onClose={onClose}>
      <TextField label="Target base branch" value={targetBranch} onValueChange={onTargetBranchChange} placeholder="main" />
      <TextField label="Auto-commit message (if dirty)" value={commitMsg} onValueChange={onCommitMsgChange} />
      <ModalFooter
        busy={busy}
        confirmLabel="Merge Branch"
        onCancel={onClose}
        onConfirm={onConfirmMerge}
      />
    </ModalShell>
  );
}

export interface LaunchRaceModalProps {
  readonly repoName: string;
  readonly title: string;
  readonly prompt: string;
  readonly busy: boolean;
  readonly onTitleChange: (val: string) => void;
  readonly onPromptChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onConfirmLaunch: () => void;
}

export function LaunchRaceModal({
  repoName,
  title,
  prompt,
  busy,
  onTitleChange,
  onPromptChange,
  onClose,
  onConfirmLaunch,
}: LaunchRaceModalProps) {
  return (
    <ModalShell title={`Launch Parallel Race on ${repoName}`} onClose={onClose}>
      <TextField label="Task title" value={title} onValueChange={onTitleChange} placeholder="Refactor auth middleware" />
      <TextArea label="Shared prompt" value={prompt} onValueChange={onPromptChange} rows={4} />
      <ModalFooter
        busy={busy}
        confirmLabel="Launch Race"
        disabled={title.trim().length < 3 || prompt.trim().length < 5}
        onCancel={onClose}
        onConfirm={onConfirmLaunch}
      />
    </ModalShell>
  );
}

export interface ApplyPatchModalProps {
  readonly branch: string;
  readonly patchText: string;
  readonly checkNote: { readonly ok: boolean; readonly text: string } | null;
  readonly busy: boolean;
  readonly onPatchTextChange: (val: string) => void;
  readonly onDryRunCheck: () => void;
  readonly onApplyPatch: () => void;
  readonly onClose: () => void;
}

export function ApplyPatchModal({
  branch,
  patchText,
  checkNote,
  busy,
  onPatchTextChange,
  onDryRunCheck,
  onApplyPatch,
  onClose,
}: ApplyPatchModalProps) {
  return (
    <ModalShell title={`Apply Unified Patch to ${branch}`} onClose={onClose}>
      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
        Paste a unified diff (<code>diff --git ...</code> / <code>@@ ... @@</code>). Taksal runs{' '}
        <code>git apply --check</code> first so broken patches never leave partial edits.
      </div>
      <TextArea
        label="Unified patch text"
        value={patchText}
        onValueChange={onPatchTextChange}
        rows={8}
        placeholder="diff --git a/src/app.ts b/src/app.ts&#10;--- a/src/app.ts&#10;+++ b/src/app.ts&#10;@@ -1,3 +1,3 @@"
      />
      {checkNote && (
        <div
          style={{
            padding: '6px 10px',
            borderRadius: 6,
            border: `1px solid ${checkNote.ok ? 'var(--status-good)' : 'var(--status-critical)'}`,
            background: 'var(--raised)',
            color: checkNote.ok ? 'var(--status-good)' : 'var(--status-critical)',
            fontSize: 11.5,
            fontFamily: 'var(--mono)',
          }}
        >
          {checkNote.text}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
        <button
          type="button"
          className="tk-btn-secondary"
          disabled={busy || patchText.trim().length < 8}
          onClick={onDryRunCheck}
        >
          Dry-Run (--check)
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="tk-btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="tk-primary-cta"
            disabled={busy || patchText.trim().length < 8}
            onClick={onApplyPatch}
          >
            Apply Patch
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
