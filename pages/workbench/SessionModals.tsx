import { useState } from 'react';
import { UiIcon } from './uiPrimitives.tsx';
import { FolderIcon, LocalFolderPicker, type FolderSessionActions } from './LocalFolderPicker.tsx';
/**
 * Session, Worktree, Multi-Repo Attach & GitHub PR Modals (`pages/workbench/SessionModals.tsx`).
 */
import { Checkbox, Select, TextArea, TextField } from '@mistriwork/mistri/page';
import { ModalFooter, ModalShell } from './ModalPrimitives.tsx';

export interface SelectOptionItem {
  readonly path?: string | null;
  readonly repoId?: number;
  readonly branch?: string;
  readonly value: string;
  readonly label: string;
}

export interface RepoCheckboxItem {
  readonly id: number;
  readonly name: string;
}

export function RenameSessionModal({
  title,
  role,
  busy,
  onTitleChange,
  onRoleChange,
  onClose,
  onConfirm,
}: {
  readonly title: string;
  readonly role: string;
  readonly busy: boolean;
  readonly onTitleChange: (val: string) => void;
  readonly onRoleChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell title="Rename Session / Sub-Agent" onClose={onClose}>
      <TextField
        label="Display name"
        value={title}
        onValueChange={onTitleChange}
        placeholder="e.g. Auth middleware reviewer"
      />
      <Select
        label="Agent role"
        value={role}
        onValueChange={onRoleChange}
        options={[
          { value: 'lead', label: 'Lead' },
          { value: 'coder', label: 'Coder' },
          { value: 'reviewer', label: 'Reviewer' },
          { value: 'researcher', label: 'Researcher' },
          { value: 'cli_worker', label: 'CLI Worker' },
        ]}
      />
      <ModalFooter
        busy={busy}
        confirmLabel="Save Name"
        disabled={!title.trim()}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}

export function AttachRepoModal({
  sessionTitle,
  repoId,
  workspaceId,
  branch,
  alias,
  repoOptions,
  workspaceOptions,
  busy,
  onRepoIdChange,
  onWorkspaceIdChange,
  onBranchChange,
  onAliasChange,
  onClose,
  onConfirm,
}: {
  readonly sessionTitle: string;
  readonly repoId: string;
  readonly workspaceId: string;
  readonly branch: string;
  readonly alias: string;
  readonly repoOptions: readonly SelectOptionItem[];
  readonly workspaceOptions: readonly SelectOptionItem[];
  readonly busy: boolean;
  readonly onRepoIdChange: (val: string) => void;
  readonly onWorkspaceIdChange: (val: string) => void;
  readonly onBranchChange: (val: string) => void;
  readonly onAliasChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell title={`Attach Repository to "${sessionTitle}"`} onClose={onClose}>
      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
        Add another repository to this session mid-flight. You can spin up a coordinated worktree on a registered repo or attach an existing worktree.
      </div>
      <Select
        label="Registered repository (provisions coordinated worktree)"
        value={repoId}
        onValueChange={(val) => {
          onRepoIdChange(val);
          onWorkspaceIdChange('');
        }}
        options={[...repoOptions]}
      />
      <Select
        label="Or attach an existing workspace directly"
        value={workspaceId}
        onValueChange={onWorkspaceIdChange}
        options={[
          { value: '', label: '— Create / reuse coordinated worktree from repo above —' },
          ...workspaceOptions,
        ]}
      />
      {!workspaceId && (
        <TextField
          label="Coordinated branch name (optional)"
          value={branch}
          onValueChange={onBranchChange}
          placeholder="feat/shared-auth"
        />
      )}
      <TextField
        label="Short alias (optional)"
        value={alias}
        onValueChange={onAliasChange}
        placeholder="e.g. api, web, sdk"
      />
      <ModalFooter
        busy={busy}
        confirmLabel="Attach Repository"
        disabled={!repoId && !workspaceId}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}

export function OpenPrModal({
  branch,
  isMultiRepoSession,
  attachedCount,
  prMultiRepo,
  prTitle,
  prBaseBranch,
  prBody,
  prDraft,
  prAutoCommit,
  busy,
  onPrMultiRepoChange,
  onPrTitleChange,
  onPrBaseBranchChange,
  onPrBodyChange,
  onPrDraftChange,
  onPrAutoCommitChange,
  onClose,
  onConfirm,
}: {
  readonly branch: string;
  readonly isMultiRepoSession: boolean;
  readonly attachedCount: number;
  readonly prMultiRepo: boolean;
  readonly prTitle: string;
  readonly prBaseBranch: string;
  readonly prBody: string;
  readonly prDraft: boolean;
  readonly prAutoCommit: boolean;
  readonly busy: boolean;
  readonly onPrMultiRepoChange: (v: boolean) => void;
  readonly onPrTitleChange: (v: string) => void;
  readonly onPrBaseBranchChange: (v: string) => void;
  readonly onPrBodyChange: (v: string) => void;
  readonly onPrDraftChange: (v: boolean) => void;
  readonly onPrAutoCommitChange: (v: boolean) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell
      title={prMultiRepo ? `Open Linked Multi-Repo PRs (${attachedCount} repos)` : `Open GitHub PR — ${branch}`}
      onClose={onClose}
    >
      {isMultiRepoSession && (
        <Checkbox
          label={`Create cross-linked PRs across all ${attachedCount} attached repositories`}
          checked={prMultiRepo}
          onCheckedChange={onPrMultiRepoChange}
        />
      )}
      <TextField label="Pull request title" value={prTitle} onValueChange={onPrTitleChange} />
      {!prMultiRepo && (
        <TextField label="Base branch" value={prBaseBranch} onValueChange={onPrBaseBranchChange} placeholder="main" />
      )}
      <TextArea label="Description (Markdown)" value={prBody} onValueChange={onPrBodyChange} rows={5} />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <Checkbox label="Open as Draft PR" checked={prDraft} onCheckedChange={onPrDraftChange} />
        <Checkbox label="Auto-commit uncommitted changes before push" checked={prAutoCommit} onCheckedChange={onPrAutoCommitChange} />
      </div>
      <ModalFooter
        busy={busy}
        confirmLabel={prMultiRepo ? `Open ${attachedCount} Linked PRs` : 'Push & Open PR'}
        disabled={prTitle.trim().length < 3}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}

export function NewSessionModal({
  folderSession,
  title,
  wsId,
  extraRepoIds,
  role,
  mode,
  runtime,
  providerId,
  workspaceOptions,
  repoItems,
  providerOptions,
  busy,
  onTitleChange,
  onWsIdChange,
  onToggleExtraRepo,
  onRoleChange,
  onModeChange,
  onProvisionWorkspace,
  onProviderIdChange,
  onClose,
  onConfirm,
}: {
  readonly folderSession?: FolderSessionActions;
  readonly title: string;
  readonly wsId: string;
  readonly extraRepoIds: readonly number[];
  readonly role: string;
  readonly mode: string;
  readonly runtime: string;
  readonly providerId: string;
  readonly workspaceOptions: readonly SelectOptionItem[];
  readonly repoItems: readonly RepoCheckboxItem[];
  readonly providerOptions: readonly SelectOptionItem[];
  readonly busy: boolean;
  readonly onTitleChange: (v: string) => void;
  readonly onWsIdChange: (v: string) => void;
  readonly onToggleExtraRepo: (repoId: number, checked: boolean) => void;
  readonly onRoleChange: (v: string) => void;
  readonly onModeChange: (v: string) => void;
  readonly onProvisionWorkspace: () => void;
  readonly onProviderIdChange: (v: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [previous, setPrevious] = useState(wsId === 'folder' ? workspaceOptions[0]?.value : wsId);
  const [filter, setFilter] = useState('');
  const [initialWorkspace] = useState(wsId);
  const choices = workspaceOptions.filter(w => [w.label, w.path, w.branch].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
  const initialIndex = choices.findIndex(w => w.value === initialWorkspace);
  if (initialIndex > 0) choices.unshift(...choices.splice(initialIndex, 1));
  const local = wsId === 'folder' && folderSession;
  const selected = workspaceOptions.find(option => option.value === wsId);
  const extras = repoItems.filter(r => r.id !== selected?.repoId);
  const invalidTitle = title.trim().length === 1 || title.trim().length > 140;
  const disabled = busy || pending || invalidTitle || !providerId ||
    (local ? !path.trim() : !selected || !choices.includes(selected));
  const start = async () => {
    if (disabled) return;
    if (!local) return onConfirm();
    setError('');
    setPending(true);
    try { await local.start(path); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start a session.'); }
    finally { setPending(false); }
  };
  return (
    <ModalShell title="New coding session" onClose={() => { if (!pending) onClose(); }}>
      {folderSession && <div className="tk-seg-track tk-destination" role="group" aria-label="Session location">
        <button type="button" className="tk-seg" data-active={!local} aria-pressed={!local}
          disabled={pending || !workspaceOptions.length} onClick={() => { if (local) onWsIdChange(previous || workspaceOptions[0]!.value); }}>
          Existing workspace
        </button>
        <button type="button" className="tk-seg" data-active={!!local} aria-pressed={!!local} disabled={pending}
          onClick={() => { if (!local) { setPrevious(wsId); onWsIdChange('folder'); } }}>
          Open folder
        </button>
      </div>}
      {local ? <LocalFolderPicker path={path} onChange={setPath} browse={local.browse}
        error={error} onError={setError} busy={pending} onBusy={setPending}/> : <>
        {workspaceOptions.length > 4 && <TextField label="Find a workspace" labelHidden
          placeholder="Search projects, branches or paths" value={filter} onValueChange={setFilter}/>}
        <div className="tk-workspaces" role="group" aria-label="Recent workspaces">
          {choices.map(w => <button type="button" key={w.value} aria-pressed={wsId === w.value}
            title={w.path || w.label} onClick={() => { if (wsId !== w.value) onWsIdChange(w.value); }}>
            <FolderIcon/>
            <span><strong>{w.label}</strong><small>{w.path}</small></span>
            <code>{w.branch}</code>
            {wsId === w.value && <UiIcon name="check" size={15}/>}
          </button>)}
          {!choices.length && <p className="tk-session-hint">No matching workspaces</p>}
        </div>
        {selected && !choices.includes(selected) && <p className="tk-session-hint">Selected folder · {selected.path || selected.label}</p>}
        {selected && selected.branch !== 'Local folder' && <button type="button" className="tk-ghost tk-ghost-sm"
          style={{ alignSelf: 'flex-start', color: 'var(--accent)' }} onClick={onProvisionWorkspace}>+ Create isolated worktree</button>}
      </>}
      <div onKeyDown={e => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void start(); }
      }}>
        <TextField label="Session title (optional)" value={title} onValueChange={onTitleChange}
          placeholder="What will this session work on?"/>
        {invalidTitle && <p role="alert" className="tk-session-hint">Use 2–140 characters or leave the title blank.</p>}
      </div>
      <details className="tk-session-settings">
        <summary>
          <UiIcon name="settings" size={15}/>
          <span>{providerOptions.find(p => p.value === providerId)?.label ?? 'Choose an agent'}</span>
          <strong>{mode === 'ask' ? 'Supervised (ask)' : mode === 'auto' ? 'Sandbox (auto)' : 'Plan (read-only)'}</strong>
          <UiIcon name="chevron"/>
        </summary>
        <div className="tk-session-controls">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <Select
              label="Agent role"
              value={role}
              onValueChange={onRoleChange}
              options={[
                { value: 'lead', label: 'Lead' },
                { value: 'coder', label: 'Coder' },
                { value: 'researcher', label: 'Researcher' },
                { value: 'reviewer', label: 'Reviewer' },
              ]}
            />
            <Select
              label="Permissions"
              value={mode}
              onValueChange={onModeChange}
              options={[
                { value: 'auto', label: 'Sandbox (auto)' },
                { value: 'plan', label: 'Plan (read-only)' },
                { value: 'ask', label: 'Supervised (ask)' },
              ]}
            />
          </div>
          <p className="tk-session-hint">{mode === 'plan' ? 'Read files and propose a plan without editing.' :
            mode === 'ask' ? 'Ask for approval before running actions that need permission.' :
            'Run permitted actions automatically within sandbox limits.'}</p>
          <Select label="Agent and model" value={providerId} onValueChange={onProviderIdChange} options={[...providerOptions]} />
          <p className="tk-session-hint">{runtime === 'native' ? 'Direct API' : 'Local CLI'} · You can switch models from the composer.</p>
          {!local && extras.length > 0 && <fieldset>
            <legend>Additional repositories (optional)</legend>
            {extras.map(r => <Checkbox key={r.id} label={r.name} checked={extraRepoIds.includes(r.id)}
              onCheckedChange={next => onToggleExtraRepo(r.id, next)}/>)}
          </fieldset>}
        </div>
      </details>
      {!!extraRepoIds.length && !local && <span className="tk-session-hint">Also attached · {extras.filter(r => extraRepoIds.includes(r.id)).map(r => r.name).join(', ')}</span>}
      <ModalFooter
        busy={busy || pending}
        confirmLabel="Start Session"
        disabled={disabled}
        onCancel={() => { if (!pending) onClose(); }}
        onConfirm={() => void start()}
      />
    </ModalShell>
  );
}

export function NewWorktreeModal({
  repoId,
  name,
  branch,
  repoOptions,
  busy,
  onRepoIdChange,
  onNameChange,
  onBranchChange,
  onClose,
  onConfirm,
}: {
  readonly repoId: string;
  readonly name: string;
  readonly branch: string;
  readonly repoOptions: readonly SelectOptionItem[];
  readonly busy: boolean;
  readonly onRepoIdChange: (v: string) => void;
  readonly onNameChange: (v: string) => void;
  readonly onBranchChange: (v: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell title="Provision Isolated Git Worktree" onClose={onClose}>
      <Select label="Repository" value={repoId} onValueChange={onRepoIdChange} options={[...repoOptions]} />
      <TextField label="Workspace name" value={name} onValueChange={onNameChange} placeholder="Add rate limiter" />
      <TextField label="Git branch" value={branch} onValueChange={onBranchChange} placeholder="feat/rate-limiter" />
      <ModalFooter
        busy={busy}
        confirmLabel="Provision Worktree"
        disabled={!repoId || !name.trim() || !branch.trim()}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}

export function SpawnSubagentModal({
  sessionTitle,
  title,
  role,
  prompt,
  busy,
  onTitleChange,
  onRoleChange,
  onPromptChange,
  onClose,
  onConfirm,
}: {
  readonly sessionTitle: string;
  readonly title: string;
  readonly role: string;
  readonly prompt: string;
  readonly busy: boolean;
  readonly onTitleChange: (v: string) => void;
  readonly onRoleChange: (v: string) => void;
  readonly onPromptChange: (v: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell title={`Spawn Sub-Agent under "${sessionTitle}"`} onClose={onClose}>
      <TextField label="Sub-agent name / task" value={title} onValueChange={onTitleChange} placeholder="Audit auth middleware diff" />
      <Select
        label="Role"
        value={role}
        onValueChange={onRoleChange}
        options={[
          { value: 'reviewer', label: 'Reviewer (read-only)' },
          { value: 'researcher', label: 'Researcher (read-only)' },
          { value: 'coder', label: 'Coder' },
          { value: 'cli_worker', label: 'CLI Worker' },
        ]}
      />
      <TextArea label="Delegated prompt" value={prompt} onValueChange={onPromptChange} rows={4} />
      <ModalFooter
        busy={busy}
        confirmLabel="Spawn Sub-Agent"
        disabled={!title.trim() || prompt.trim().length < 4}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}

export function ForkSessionModal({
  sessionTitle,
  title,
  createWorktree,
  branch,
  runtime,
  mode,
  providerId,
  providerOptions,
  busy,
  onTitleChange,
  onCreateWorktreeChange,
  onBranchChange,
  onRuntimeChange,
  onModeChange,
  onProviderIdChange,
  onClose,
  onConfirm,
}: {
  readonly sessionTitle: string;
  readonly title: string;
  readonly createWorktree: boolean;
  readonly branch: string;
  readonly runtime: string;
  readonly mode: string;
  readonly providerId: string;
  readonly providerOptions: readonly SelectOptionItem[];
  readonly busy: boolean;
  readonly onTitleChange: (v: string) => void;
  readonly onCreateWorktreeChange: (v: boolean) => void;
  readonly onBranchChange: (v: string) => void;
  readonly onRuntimeChange: (v: string) => void;
  readonly onModeChange: (v: string) => void;
  readonly onProviderIdChange: (v: string) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ModalShell title={`Fork Session — ${sessionTitle}`} onClose={onClose}>
      <TextField label="Fork title" value={title} onValueChange={onTitleChange} />
      <Checkbox label="Create isolated sibling Git worktree branch" checked={createWorktree} onCheckedChange={onCreateWorktreeChange} />
      {createWorktree && (
        <TextField label="Sibling branch name (optional)" value={branch} onValueChange={onBranchChange} placeholder="fork/alt-approach" />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <Select
          label="Runtime"
          value={runtime}
          onValueChange={onRuntimeChange}
          options={[
            { value: 'native', label: 'Native Mistri' },
            { value: 'acp_claude', label: 'ACP Claude CLI' },
            { value: 'acp_codex', label: 'ACP Codex CLI' },
            { value: 'acp_gemini', label: 'ACP Gemini CLI' },
          ]}
        />
        <Select
          label="Permissions"
          value={mode}
          onValueChange={onModeChange}
          options={[
            { value: 'auto', label: 'Sandbox (auto)' },
            { value: 'plan', label: 'Plan (read-only)' },
            { value: 'ask', label: 'Supervised (ask)' },
          ]}
        />
      </div>
      <Select label="Provider account" value={providerId} onValueChange={onProviderIdChange} options={[...providerOptions]} />
      <ModalFooter
        busy={busy}
        confirmLabel="Fork Session"
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </ModalShell>
  );
}
