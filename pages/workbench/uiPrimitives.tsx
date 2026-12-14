/**
 * Shared UI types, authored 1.5px-stroke SVG icon set, formatting utilities,
 * and Emil Kowalski + Impeccable Operate-mode CSS system (canonical tokens only).
 */
import type { ComposerSlashCommand } from '@mistriwork/agent-ui';
import type { SlicedFilePatch } from '../workbenchHelpers.ts';

export type MainTab = 'workspace' | 'observe' | 'search' | 'race' | 'routines' | 'github' | 'connectors';
export type SidebarMode = 'wide' | 'thin' | 'hidden';
export type ReviewPane = 'diff' | 'code' | 'preview';
export type FileBrowserTab = 'changed' | 'all';
export type ChatSubTab = 'chat' | 'plan' | 'tools';
export type DiffStyleMode = 'unified' | 'split';
export type BottomTab = 'approvals' | 'processes' | 'verify' | 'tests' | 'terminal' | 'data';
export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high';
export type ModalKind =
  | null
  | 'worktree'
  | 'session'
  | 'race'
  | 'subagent'
  | 'commit'
  | 'fork'
  | 'merge'
  | 'pr'
  | 'rename'
  | 'attach_repo'
  | 'context'
  | 'apply_patch';

export interface PendingLineComment {
  readonly workspaceId: number;
  readonly file: string;
  readonly line: number;
  readonly code: string;
}

export interface LoadedFileState {
  readonly workspaceId: number;
  readonly repoAlias: string;
  readonly path: string;
  readonly content: string;
  readonly language: string;
  readonly files: readonly string[];
  readonly rootMode: string;
}

export interface SearchHit {
  readonly workspaceId: number;
  readonly repositoryId?: number;
  readonly repoAlias: string;
  readonly attached?: boolean;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly preview: string;
}

export interface GithubPrUiState {
  readonly prNumber: number;
  readonly prUrl: string;
  readonly prState: string;
  readonly reviewDecision: string;
  readonly ciOverall: string;
  readonly ciPassed: number;
  readonly ciFailed: number;
  readonly ciPending: number;
  readonly ahead: number;
  readonly behind: number;
  readonly checks: readonly { readonly name: string; readonly state: string; readonly conclusion: string }[];
  readonly note: string;
}

export interface DeepSessionSearchHit {
  readonly available: boolean;
  readonly folder: string;
  readonly session_id: number;
  readonly parent_session_id: number;
  readonly title: string;
  readonly agent_role: string;
  readonly status: string;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly repos: string;
  readonly branch: string;
  readonly match_source: string;
  readonly snippet: string;
}

export interface AttachedWorkspaceItem {
  readonly folderName?: string;
  readonly path?: string;
  readonly workspaceId: number;
  readonly repositoryId: number;
  readonly alias: string;
  readonly shortLabel: string;
  readonly role: 'primary' | 'secondary';
  readonly addedBy: string;
  readonly name: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly status: string;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly diffSummary: string | null;
  readonly prUrl: string | null;
}

export interface MultiRepoFilePatch extends SlicedFilePatch {
  readonly workspaceId: number;
  readonly repoAlias: string;
  readonly shortRepo: string;
  readonly key: string;
}

/**
 * Stream state subset compatible with both Mistri 1.4.2 `page.useAgentStream`
 * and Mistri 1.4.3 multiplexed `page.useAgentStreams` per-session entries.
 */
export interface LiveStreamSnapshot {
  readonly status: string;
  readonly text: string;
  readonly reasoning?: string;
  readonly toolCalls: readonly unknown[];
}

export const SLASH_COMMANDS: readonly ComposerSlashCommand[] = [
  { name: 'plan', description: 'Toggle Plan mode (read-only spec & architecture)', insertText: '/plan ' },
  { name: 'sandbox', description: 'Sandbox-first mode (auto worktree edits, pause external)', insertText: '/sandbox ' },
  { name: 'full-access', description: 'Full Access mode (autonomous execution, no pauses)', insertText: '/full-access ' },
  { name: 'steer', description: 'Queue a mid-flight steering directive', insertText: '/steer ' },
  { name: 'fork', description: 'Fork this thread (clone history + optional sibling worktree)', insertText: '/fork' },
  { name: 'spawn', description: 'Spawn a sub-agent (researcher/reviewer/coder)', insertText: '/spawn ' },
  { name: 'review', description: 'Delegate diff audit to reviewer sub-agent', insertText: '/review ' },
  { name: 'add-repo', description: 'Attach another repository to this session', insertText: '/add-repo' },
  { name: 'pr', description: 'Open GitHub PR (or linked multi-repo PRs)', insertText: '/pr' },
  { name: 'rename', description: 'Rename the active session or sub-agent', insertText: '/rename ' },
  { name: 'commit', description: 'Commit active worktree changes', insertText: '/commit' },
  { name: 'merge', description: 'Merge active worktree branch into default branch', insertText: '/merge' },
  { name: 'context', description: 'Open Context Budget, Pinned Files & Compaction', insertText: '/context' },
  { name: 'skills', description: 'Inspect & toggle repo skills and MCP plugins', insertText: '/skills' },
  { name: 'capture', description: 'Capture Desktop (1280), Tablet (768), and Mobile (390) preview screenshots', insertText: '/capture' },
  { name: 'verify', description: 'Run repo-native SPEC.md verification (diff hygiene + tests + viewports)', insertText: '/verify' },
  { name: 'routines', description: 'Open Scheduled & Event-Driven Worktree Routines', insertText: '/routines' },
  { name: 'github', description: 'Open GitHub PR Cockpit (My PRs, Review Queue, Watched Repos & Notifications)', insertText: '/github' },
  { name: 'connectors', description: 'Open Jira, Confluence, Slack & Microsoft Teams Connectors Hub', insertText: '/connectors' },
  { name: 'cluster', description: 'Open Live Cluster Studio (Isometric Taksal Forge + Multi-Track Execution Stream)', insertText: '/cluster' },
  { name: 'doctor', description: 'Open Environment & Provider Doctor (API keys, bundled ACP harnesses & CLI login status)', insertText: '/doctor' },
  { name: 'rewind', description: 'Open Per-Turn Worktree Checkpoints & 1-Click Rewind', insertText: '/rewind' },
];

export const TERMINAL_PRESETS = ['git status --short', 'git log -n 5 --oneline', 'npm run check:design', 'npm test'] as const;

export type UiIconName =
  | 'chevron'
  | 'close'
  | 'plus'
  | 'pencil'
  | 'star'
  | 'star-filled'
  | 'eye'
  | 'eye-active'
  | 'archive'
  | 'restore'
  | 'refresh'
  | 'swap'
  | 'check'
  | 'circle'
  | 'arrow-left'
  | 'external'
  | 'copy'
  | 'bell'
  | 'alert'
  | 'more'
  | 'history'
  | 'checklist'
  | 'sun'
  | 'moon'
  | 'settings';

/**
 * Authored 1.5px-stroke SVG icon set in one consistent optical weight and grid
 * (replaces all Unicode glyph stand-ins across trees, toolbars, cards, and modals).
 */
export function UiIcon({
  name,
  size = 12,
  open,
}: {
  readonly name: UiIconName;
  readonly size?: number;
  readonly open?: boolean;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    style: { flexShrink: 0, display: 'block' },
  };

  switch (name) {
    case 'chevron':
      return (
        <svg {...common} className="tk-chevron" data-open={open ? 'true' : undefined}>
          <path d="M6 3.75L10.25 8 6 12.25" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...common}>
          <path d="M8 3.25v9.5M3.25 8h9.5" />
        </svg>
      );
    case 'pencil':
      return (
        <svg {...common}>
          <path d="M11.2 2.8a1.4 1.4 0 012 2L5.6 12.4l-2.85.85.85-2.85 7.6-7.6z" />
        </svg>
      );
    case 'star':
      return (
        <svg {...common}>
          <path d="M8 2.2l1.75 3.55 3.92.57-2.84 2.76.67 3.9L8 11.14 4.5 12.98l.67-3.9L2.33 6.32l3.92-.57L8 2.2z" />
        </svg>
      );
    case 'star-filled':
      return (
        <svg {...common} fill="currentColor">
          <path d="M8 2.2l1.75 3.55 3.92.57-2.84 2.76.67 3.9L8 11.14 4.5 12.98l.67-3.9L2.33 6.32l3.92-.57L8 2.2z" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...common}>
          <path d="M1.75 8s2.25-4 6.25-4 6.25 4 6.25 4-2.25 4-6.25 4-6.25-4-6.25-4z" />
          <circle cx="8" cy="8" r="1.75" />
        </svg>
      );
    case 'eye-active':
      return (
        <svg {...common}>
          <path d="M1.75 8s2.25-4 6.25-4 6.25 4 6.25 4-2.25 4-6.25 4-6.25-4-6.25-4z" />
          <circle cx="8" cy="8" r="2" fill="currentColor" />
        </svg>
      );
    case 'archive':
      return (
        <svg {...common}>
          <rect x="2.25" y="2.75" width="11.5" height="3" rx="0.8" />
          <path d="M3.25 5.75v6.5c0 .7.55 1.25 1.25 1.25h7c.7 0 1.25-.55 1.25-1.25v-6.5M6.5 8.75h3" />
        </svg>
      );
    case 'restore':
      return (
        <svg {...common}>
          <path d="M4.5 6.5H2.5v-2M2.7 6.3A5.5 5.5 0 1113.5 8a5.5 5.5 0 01-9.1 4.15" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M13.25 3.75v3h-3M2.75 12.25v-3h3" />
          <path d="M13 6.75A5.25 5.25 0 004.1 4.6M3 9.25a5.25 5.25 0 008.9 2.15" />
        </svg>
      );
    case 'swap':
      return (
        <svg {...common}>
          <path d="M3 5.5h10M10.5 3L13 5.5 10.5 8M13 10.5H3M5.5 8L3 10.5 5.5 13" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M3.25 8.5l3 3 6.5-7" />
        </svg>
      );
    case 'circle':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="4.75" />
        </svg>
      );
    case 'arrow-left':
      return (
        <svg {...common}>
          <path d="M12.5 8h-9M6.75 4.5L3.25 8l3.5 3.5" />
        </svg>
      );
    case 'external':
      return (
        <svg {...common}>
          <path d="M9.5 2.75h3.75V6.5M13.25 2.75L7.5 8.5M11.5 9.25v3c0 .6-.45 1-1 1h-6.75c-.55 0-1-.4-1-1V5.5c0-.55.45-1 1-1h3" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...common}>
          <rect x="5.5" y="5.5" width="7.75" height="7.75" rx="1.2" />
          <path d="M10.5 5.5V3.75c0-.6-.45-1-1-1H3.75c-.55 0-1 .4-1 1V9.5c0 .55.45 1 1 1H5.5" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          <path d="M4.25 6.75a3.75 3.75 0 017.5 0c0 3 1.25 4.25 1.5 4.5H2.75c.25-.25 1.5-1.5 1.5-4.5z" />
          <path d="M6.5 13a1.6 1.6 0 003 0" />
        </svg>
      );
    case 'alert':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" />
          <path d="M8 5.2v3.3M8 10.95h.01" />
        </svg>
      );
    case 'more':
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <circle cx="3.5" cy="8" r="1.25" />
          <circle cx="8" cy="8" r="1.25" />
          <circle cx="12.5" cy="8" r="1.25" />
        </svg>
      );
    case 'history':
      return (
        <svg {...common}>
          <path d="M2.75 4.5v2.75H5.5" />
          <path d="M3.1 7.25A5.25 5.25 0 118 13.25a5.2 5.2 0 01-4.1-2" />
          <path d="M8 5.25V8l2 1.25" />
        </svg>
      );
    case 'checklist':
      return (
        <svg {...common}>
          <rect x="2.25" y="2.75" width="4.5" height="4.5" rx="1" />
          <path d="M9 5h4.75M9 11h4.75" />
          <path d="M2.5 11.2l1.4 1.4 2.85-2.85" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="2.75" />
          <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.58 3.58l1.06 1.06M11.36 11.36l1.06 1.06M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path d="M13.25 9.8A5.5 5.5 0 016.2 2.75a5.5 5.5 0 107.05 7.05z" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <path d="M2.25 4.25h4.25M9.5 4.25h4.25M2.25 8h7.25M12.5 8h1.25M2.25 11.75h2.25M7.5 11.75h6.25" />
          <circle cx="8" cy="4.25" r="1.5" />
          <circle cx="11" cy="8" r="1.5" />
          <circle cx="6" cy="11.75" r="1.5" />
        </svg>
      );
  }
}

export function PaneIcon({ kind }: { readonly kind: 'sidebar' | 'tree' | 'diff' | 'chat' | 'drawer' | 'search' }) {
  if (kind === 'search') {
    return (
      <svg width="13.5" height="13.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" />
        <line x1="10.4" y1="10.4" x2="14" y2="14" />
      </svg>
    );
  }
  if (kind === 'tree') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.25 4.25c0-.8.65-1.5 1.5-1.5h2.7l1.3 1.5h4.5c.85 0 1.5.65 1.5 1.5v5.75c0 .85-.65 1.5-1.5 1.5H3.75c-.85 0-1.5-.65-1.5-1.5V4.25z" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.8" />
      {kind === 'sidebar' && <line x1="6" y1="2.25" x2="6" y2="13.75" />}
      {kind === 'diff' && (
        <>
          <line x1="8" y1="2.25" x2="8" y2="13.75" />
          <line x1="4.2" y1="6.2" x2="5.8" y2="6.2" />
          <line x1="10.2" y1="9.8" x2="11.8" y2="9.8" />
        </>
      )}
      {kind === 'chat' && (
        <>
          <line x1="10" y1="2.25" x2="10" y2="13.75" />
          <line x1="11.8" y1="6.5" x2="12.5" y2="6.5" />
          <line x1="11.8" y1="9.5" x2="12.5" y2="9.5" />
        </>
      )}
      {kind === 'drawer' && <line x1="1.75" y1="10" x2="14.25" y2="10" />}
    </svg>
  );
}

export function sessionMonogram(title: string): string {
  const words = title
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  return (words[0] ?? 'TK').slice(0, 2).toUpperCase();
}

export function statusDotColor(status: string): string {
  switch (status) {
    case 'running':
      return 'var(--status-info)';
    case 'awaiting_approval':
      return 'var(--status-warning)';
    case 'completed':
      return 'var(--status-good)';
    case 'failed':
      return 'var(--status-critical)';
    default:
      return 'var(--ink-muted)';
  }
}

export function ciToneColor(ciOverall: string): string {
  if (ciOverall === 'passing') return 'var(--status-good)';
  if (ciOverall === 'failing') return 'var(--status-critical)';
  if (ciOverall === 'pending') return 'var(--status-warning)';
  return 'var(--ink-muted)';
}

export function gitStatusTone(status: string): string {
  if (status === 'A') return 'var(--status-good)';
  if (status === 'D') return 'var(--status-critical)';
  return 'var(--status-info)';
}

export function estimateSessionCost(tokens: number | null | undefined, modelId: string | null | undefined): string {
  const t = Math.max(0, Number(tokens ?? 0));
  const m = (modelId ?? '').toLowerCase();
  const ratePerMillion = m.includes('opus')
    ? 25
    : m.includes('sonnet')
      ? 6
      : m.includes('gemini')
        ? 3.5
        : m.includes('gpt')
          ? 5
          : 4;
  const usd = (t / 1_000_000) * ratePerMillion;
  return usd < 0.01 && t > 0 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

// Token-only studio CSS following Emil Kowalski's emil-design-eng & Impeccable Operate-mode rules:
// - Custom strong easing curves (never generic built-in ease-in)
// - GPU-only compositor properties (transform + opacity, zero layout-animating resizers)
// - Tactile scale(0.97) press feedback + consistent :focus-visible ring
// - Touch-safe @media (hover: hover) and (pointer: fine) gating
// - Subtle second neutral chrome layer for architectural depth
// - @starting-style modal/toast/approval entrances + prefers-reduced-motion support
export { TAKSAL_CSS } from './workbenchCss.ts';

export const EMPTY_LIVE_STREAM_SNAPSHOT: LiveStreamSnapshot = {
  status: 'idle',
  text: '',
  reasoning: '',
  toolCalls: [],
};
