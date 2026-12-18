import type { ModelOption } from '@mistriwork/agent-ui';
import type { CheckoutStatus } from '../../shared/checkout.ts';
import { UiIcon, type UiIconName } from './uiPrimitives.tsx';

interface WelcomeProps {
  repo: string;
  branch: string;
  path?: string | null;
  checkout: string;
  status?: CheckoutStatus | null;
  model?: ModelOption;
  alternative?: ModelOption;
  checking: boolean;
  busy: boolean;
  onRefresh: () => void;
  onSetup: () => void;
  onSwitch: (id: number) => void;
  onReview: () => void;
  onBrowse: () => void;
  onWorktree: () => void;
  onAttach: () => void;
  onGithub: () => void;
  onInsert: (prompt: string) => void;
}

export function SessionWelcome(p: WelcomeProps) {
  const git = p.status;
  const localFolder = p.checkout === 'Local folder' && !git;
  const dirty = !!git?.changed;
  const ready = p.model?.tier === 'ready';
  const unverified = p.model?.tier === 'unverified';
  const starters: { title: string; detail: string; icon: UiIconName; prompt?: string }[] = localFolder ? [
    { title: 'Explore this folder', detail: 'See what’s here and how it fits together', icon: 'eye',
      prompt: 'Summarize the contents of this folder and explain how the files are organized. Make no changes.' },
    { title: 'Find a file', detail: 'Search by name or contents', icon: 'history',
      prompt: 'Find files in this folder related to the following topic. List matching paths and explain each match. Topic: ' },
    { title: 'Plan a cleanup', detail: 'Identify duplicates and misplaced files', icon: 'checklist',
      prompt: 'Look for duplicate or misplaced files. Suggest an organization plan without moving or deleting anything.' },
    { title: 'Draft an overview', detail: 'Summarize key files for a teammate', icon: 'pencil',
      prompt: 'Draft a short guide to the key files here for a teammate. Show me the draft in chat.' },
  ] : [
    { title: 'Explore the codebase', detail: 'Entry points, architecture and tests', icon: 'eye',
      prompt: 'Map this repository. Explain its entry points, data flow and test coverage. Make no changes.' },
    dirty ? { title: 'Review my changes', detail: 'Find regressions and missing tests', icon: 'checklist',
      prompt: 'Review the staged, unstaged and untracked changes for bugs and missing tests. Make no changes.' }
      : { title: 'Plan a change', detail: 'Outline the files and steps involved', icon: 'pencil',
          prompt: 'Before editing, outline the implementation steps, affected files and tests for this change: ' },
    { title: 'Check test coverage', detail: 'Identify gaps in critical paths', icon: 'history',
      prompt: 'Review the existing tests and suggest three high-impact cases missing from the suite.' },
    { title: 'GitHub reviews', detail: 'Open pull requests and CI checks', icon: 'external' },
  ];
  return (
    <div className="tk-start">
      <div className="tk-start-head">
        <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="1" y="1" width="46" height="46" rx="14" fill="currentColor" fillOpacity=".09" strokeOpacity=".2"/>
          <path d="M16 17v14m0-5c0-7 15 0 15-9" strokeLinecap="round"/>
          <circle cx="16" cy="14" r="3"/><circle cx="16" cy="34" r="3"/><circle cx="31" cy="14" r="3"/>
        </svg>
        <div style={{ minWidth: 0 }}>
          <span className="tk-start-label">{p.checkout}</span>
          <h2 title={p.path ?? undefined}>{p.repo}</h2>
        </div>
        <button type="button" className="tk-ghost" onClick={p.onBrowse}>Browse files →</button>
      </div>
      {!localFolder && <div className="tk-start-git">
        <code title={p.path ?? undefined}>{git?.branch || p.branch}</code>
        <span role="status">{git === undefined ? 'Checking Git…' : !git ? 'Git status unavailable' :
          dirty ? `${git.changed} changed file${git.changed === 1 ? '' : 's'}` : 'Working tree clean'}</span>
        {dirty && <button type="button" className="tk-ghost tk-ghost-sm" onClick={p.onReview}>View changes →</button>}
        <button type="button" className="tk-ghost tk-ghost-sm" aria-label="Refresh Git status" title="Refresh Git status" onClick={p.onRefresh}>
          <UiIcon name="refresh" size={14}/>
        </button>
        {git && dirty && <span className="tk-start-counts">{git.staged} staged · {git.modified} unstaged · {git.untracked} untracked</span>}
      </div>}
      <div className="tk-start-agent" data-ready={ready}>
        <span className="tk-dot" />
        <div style={{ flex: 1 }}>
          <strong>{p.checking ? 'Checking local agents…' : ready || unverified ? p.model?.label :
            p.alternative ? 'A configured agent is available' : 'Connect a coding agent'}</strong>
          <p>{p.checking ? 'Looking for CLI logins and API keys.' : ready ? 'Local credentials detected. Describe a task below.' :
            unverified ? 'Connection unverified. Open setup to test this agent before sending your task.' :
            p.alternative ? `${p.model?.label ?? 'This model'} needs setup. You can switch without losing your draft.` :
            'Sign in with a CLI or use an API key to run live tasks. You can browse files and draft a task now.'}</p>
        </div>
        {!p.checking && !ready && !unverified && p.alternative ?
          <button type="button" className="tk-primary-cta" disabled={p.busy} onClick={() => p.onSwitch(Number(p.alternative!.id))}>Use {p.alternative.label}</button> :
          <button type="button" disabled={p.checking} className={ready ? 'tk-ghost' : 'tk-primary-cta'} onClick={p.onSetup}>{ready || unverified ? 'Check setup' : 'Set up agent'}</button>}
      </div>
      <div className="tk-start-label">Start a task</div>
      <div className="tk-starters">
        {starters.map(item => <button key={item.title} className="tk-welcome-chip" type="button"
          onClick={() => item.prompt ? p.onInsert(item.prompt) : p.onGithub()}>
          <UiIcon name={item.icon} size={17} />
          <span><strong>{item.title}</strong><small>{item.detail}</small></span>
          <span className="tk-start-action">{item.prompt ? 'Insert' : 'Open'} →</span>
        </button>)}
      </div>
      <div className="tk-start-footer">
        <code title={p.path ?? undefined}>{p.path ?? 'Workspace path unavailable'}</code>
        {!localFolder && <button type="button" className="tk-ghost tk-ghost-sm" onClick={p.onWorktree}>Create worktree</button>}
        <button type="button" className="tk-ghost tk-ghost-sm" onClick={p.onAttach}>Attach repo</button>
      </div>
    </div>
  );
}
