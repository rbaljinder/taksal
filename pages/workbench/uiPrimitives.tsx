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
export type BottomTab = 'approvals' | 'processes' | 'verify' | 'terminal';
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
export const TAKSAL_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    width: 100% !important;
    height: 100% !important;
  }
  .tk-shell {
    --tk-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --tk-ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
    --tk-chrome-bg: color-mix(in srgb, var(--raised) 52%, var(--surface));
    --tk-canvas-bg: color-mix(in srgb, var(--raised) 28%, var(--surface));
    box-sizing: border-box;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    font-optical-sizing: auto;
    font-kerning: normal;
    font-feature-settings: "cv02", "cv03", "cv04", "cv11";
  }
  .tk-shell[data-theme="dark"] {
    --bg: #08090d;
    --ground: #08090d;
    --surface: #0e0f14;
    --raised: #14151b;
    --line: #22232c;
    --line-strong: #2f303b;
    --ink: #f5f5f6;
    --ink-muted: #8b8f9a;
    --accent: #4c82f7;
    --tk-chrome-bg: #101116;
    --tk-canvas-bg: #0a0b0f;
    --tk-sidebar-bg: #0c0d12;
    --tk-diff-bar-bg: #13151c;
    --tk-chip-bg: #181a22;
    --tk-composer-bg: #121319;
    --tk-hunk-accept-bg: #2ea043;
    --tk-hunk-accept-ink: #ffffff;
    --tk-approve-bg: #2563eb;
    --tk-approve-ink: #ffffff;
    --tk-send-bg: #3b82f6;
  }
  .tk-shell[data-theme="dark"][data-tk-accent="emerald"] { --accent: #3fb950; }
  .tk-shell[data-theme="dark"][data-tk-accent="amber"] { --accent: #e3a008; }
  .tk-shell[data-theme="dark"][data-tk-accent="rose"] { --accent: #f43f5e; }
  .tk-shell[data-theme="dark"][data-tk-accent="graphite"] { --accent: #94a3b8; }
  .tk-shell[data-theme="light"] {
    --bg: #f4f2ed;
    --ground: #f4f2ed;
    --surface: #fffffd;
    --raised: #f4f1ed;
    --line: #e9e5df;
    --line-strong: #d8d3cb;
    --ink: #171715;
    --ink-muted: #5c5b55;
    --accent: #2a5896;
    --status-good: #3f8f5f;
    --status-warning: #8f643a;
    --status-critical: #b9382c;
    --status-info: #2a5896;
    --tk-chrome-bg: #faf8f5;
    --tk-canvas-bg: #f4f2ed;
    --tk-sidebar-bg: #fcfaf8;
    --tk-diff-bar-bg: #f8f5f2;
    --tk-chip-bg: #f1eee9;
    --tk-composer-bg: #f4f1ed;
    --tk-hunk-accept-bg: #3f8f5f;
    --tk-hunk-accept-ink: #ffffff;
    --tk-approve-bg: #1d4272;
    --tk-approve-ink: #ffffff;
    --tk-send-bg: #2a5896;
  }
  .tk-shell[data-theme="light"][data-tk-accent="emerald"] { --accent: #2d7a4d; }
  .tk-shell[data-theme="light"][data-tk-accent="amber"] { --accent: #8f643a; }
  .tk-shell[data-theme="light"][data-tk-accent="rose"] { --accent: #b8324a; }
  .tk-shell[data-theme="light"][data-tk-accent="graphite"] { --accent: #334155; }
  .tk-shell *, .tk-shell *::before, .tk-shell *::after {
    box-sizing: border-box;
  }
  .tk-shell select,
  .tk-shell button[aria-haspopup="listbox"] {
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tk-shell button[aria-haspopup="listbox"] > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .tk-modal-card select,
  .tk-modal-card button[aria-haspopup="listbox"] {
    min-height: 30px;
    font-size: 12px;
  }
  .tk-modal-card [data-slot="field-box"] {
    min-height: 30px !important;
    border-radius: 6px !important;
  }
  .tk-modal-card [data-slot="field-head"] {
    font-size: 11px !important;
    font-weight: 500 !important;
  }
  .tk-toolbar-select [data-slot="field"],
  .tk-sidebar-search [data-slot="field"],
  .tk-compact-field [data-slot="field"] {
    gap: 0 !important;
    margin: 0 !important;
  }
  .tk-toolbar-select [data-slot="field-head"],
  .tk-toolbar-select [data-slot="field-reserve"],
  .tk-sidebar-search [data-slot="field-head"],
  .tk-sidebar-search [data-slot="field-reserve"],
  .tk-compact-field [data-slot="field-head"],
  .tk-compact-field [data-slot="field-reserve"] {
    display: none !important;
  }
  .tk-toolbar-select [data-slot="field-box"],
  .tk-toolbar-select button[aria-haspopup="listbox"],
  .tk-toolbar-select select {
    height: 26px !important;
    min-height: 26px !important;
    padding: 0 8px !important;
    font-size: 11.5px !important;
    font-weight: 500 !important;
    border-radius: 6px !important;
  }
  .tk-sidebar-search [data-slot="field-box"],
  .tk-compact-field [data-slot="field-box"] {
    height: 26px !important;
    min-height: 26px !important;
    border-radius: 6px !important;
    border-color: color-mix(in srgb, var(--line) 85%, transparent) !important;
    background: color-mix(in srgb, var(--surface) 75%, transparent) !important;
  }
  .tk-sidebar-search [data-slot="input"],
  .tk-sidebar-search input,
  .tk-compact-field [data-slot="input"],
  .tk-compact-field input {
    height: 24px !important;
    min-height: 24px !important;
    padding: 0 8px !important;
    font-size: 11.5px !important;
    line-height: 1 !important;
    background: transparent !important;
  }
  .tk-shell [data-slot="field-reserve"]:empty {
    display: none !important;
    min-height: 0 !important;
  }
  .tk-kpi-card {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    padding: 9px 12px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .tk-kpi-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .tk-kpi-value {
    font-size: 16px;
    font-weight: 600;
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    line-height: 1.25;
  }
  .tk-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--line) 95%, transparent);
    background: var(--raised);
    color: var(--ink);
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1;
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .tk-num {
    font-variant-numeric: tabular-nums;
  }
  .tk-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 6px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
    background: var(--raised);
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 500;
    line-height: 1.45;
    white-space: nowrap;
  }
  .tk-chrome-rail {
    background: var(--tk-chrome-bg);
  }
  .tk-canvas {
    background: var(--tk-canvas-bg);
  }
  .tk-chevron {
    transition: transform 150ms var(--tk-ease-out);
  }
  .tk-chevron[data-open="true"] {
    transform: rotate(90deg);
  }
  .tk-ghost {
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 6px;
    height: 26px;
    padding: 0 8px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-ghost[data-active="true"] {
    background: var(--raised);
    color: var(--ink);
    font-weight: 600;
  }
  .tk-ghost:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-ghost:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-ghost-sm {
    height: 24px;
    padding: 0 6px;
    font-size: 11px;
    border-radius: 5px;
    gap: 4px;
  }
  .tk-ghost-xs {
    height: 22px;
    padding: 0 5px;
    font-size: 10.5px;
    border-radius: 5px;
    gap: 3px;
  }
  .tk-btn-secondary {
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-btn-secondary:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-btn-secondary:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-seg-track {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 2px;
    gap: 1px;
    background: var(--raised);
    border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
    border-radius: 7px;
  }
  .tk-seg {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 5px;
    height: 20px;
    padding: 0 7px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-seg[data-active="true"] {
    background: var(--surface);
    color: var(--ink);
    font-weight: 600;
    box-shadow: 0 1px 2px color-mix(in srgb, #000 10%, transparent), inset 0 0 0 1px color-mix(in srgb, var(--line) 90%, transparent);
  }
  .tk-seg:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-sep {
    width: 1px;
    height: 13px;
    background: color-mix(in srgb, var(--line) 80%, transparent);
    flex-shrink: 0;
    margin: 0 3px;
  }
  .tk-primary-cta {
    background: var(--accent);
    color: #ffffff;
    border: 1px solid color-mix(in srgb, var(--accent) 85%, #fff);
    border-radius: 6px;
    height: 26px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 16%, transparent);
    transition: filter 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-primary-cta:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-primary-cta:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-subtle-accent-btn {
    background: color-mix(in srgb, var(--accent) 12%, var(--raised));
    color: var(--ink);
    border: 1px solid color-mix(in srgb, var(--accent) 34%, var(--line));
    border-radius: 6px;
    height: 26px;
    padding: 0 10px;
    font-size: 11.5px;
    font-weight: 550;
    letter-spacing: -0.008em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out);
  }
  .tk-subtle-accent-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 20%, var(--raised));
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
  }
  .tk-subtle-accent-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-underline-tabs {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .tk-underline-tab {
    position: relative;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: -0.01em;
    padding: 10px 0 9px;
    cursor: pointer;
    white-space: nowrap;
    transition: color 130ms var(--tk-ease-out);
  }
  .tk-underline-tab:hover {
    color: var(--ink);
  }
  .tk-underline-tab[data-active="true"] {
    color: var(--ink);
    font-weight: 600;
  }
  .tk-underline-tab[data-active="true"]::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2px;
    background: var(--ink);
    border-radius: 2px 2px 0 0;
  }
  .tk-session-row {
    border-radius: 7px;
    transition: background 140ms var(--tk-ease-out);
  }
  .tk-session-row[data-selected="true"] {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .tk-row-actions {
    opacity: 0;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-session-row:focus-within .tk-row-actions {
    opacity: 1;
  }
  .tk-file-row {
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-file-row[data-active="true"] {
    background: var(--surface);
    border-color: var(--line);
  }
  .tk-file-row:active {
    transform: scale(0.985);
  }
  .tk-file-stats {
    opacity: 0.72;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-file-row[data-active="true"] .tk-file-stats {
    opacity: 1;
  }
  .tk-tree-group-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 5px 6px;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: var(--radius);
    transition: color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  .tk-tree-branch {
    margin-left: 12px;
    padding-left: 2px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .tk-tree-caret {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    width: 16px;
    height: 16px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    border-radius: var(--radius);
    transition: color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  .tk-composer-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .tk-composer-meta select,
  .tk-composer-meta button {
    font-size: 11px;
  }
  .tk-resizer-v {
    width: 5px;
    flex-shrink: 0;
    cursor: col-resize;
    position: relative;
    background: transparent;
    user-select: none;
    touch-action: none;
  }
  .tk-resizer-v::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 2px;
    width: 1px;
    background: var(--line);
    transform: scaleX(1);
    transform-origin: center;
    transition: background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-resizer-v[data-dragging="true"]::after {
    background: var(--accent);
    transform: scaleX(2);
  }
  .tk-resizer-h {
    height: 5px;
    flex-shrink: 0;
    cursor: row-resize;
    position: relative;
    background: transparent;
    user-select: none;
    touch-action: none;
  }
  .tk-resizer-h::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 2px;
    height: 1px;
    background: var(--line);
    transform: scaleY(1);
    transform-origin: center;
    transition: background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-resizer-h[data-dragging="true"]::after {
    background: var(--accent);
    transform: scaleY(2);
  }
  .tk-pane-btn {
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 6px;
    height: 26px;
    padding: 0 7px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-pane-btn[data-active="true"] {
    background: var(--surface);
    color: var(--ink);
    border-color: var(--line);
  }
  .tk-pane-btn:active {
    transform: scale(0.97);
  }
  .tk-rail-btn {
    width: 32px;
    height: 32px;
    border-radius: var(--radius);
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 600;
    font-family: var(--mono);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    position: relative;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-rail-btn[data-selected="true"] {
    background: var(--surface);
    color: var(--ink);
    border-color: var(--accent);
  }
  .tk-rail-btn:active {
    transform: scale(0.95);
  }
  .tk-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius);
    flex-shrink: 0;
  }
  .tk-toast {
    opacity: 1;
    transform: translateY(0);
    transition: opacity 180ms var(--tk-ease-out), transform 180ms var(--tk-ease-out);
  }
  .tk-approval-banner {
    opacity: 1;
    transform: translateY(0);
    transition: opacity 180ms var(--tk-ease-out), transform 180ms var(--tk-ease-out);
  }
  .tk-modal-backdrop {
    opacity: 1;
    transition: opacity 180ms var(--tk-ease-out);
  }
  .tk-modal-card {
    opacity: 1;
    transform: scale(1) translateY(0);
    transition: opacity 200ms var(--tk-ease-out), transform 200ms var(--tk-ease-out);
  }
  @starting-style {
    .tk-toast {
      opacity: 0;
      transform: translateY(-6px);
    }
    .tk-approval-banner {
      opacity: 0;
      transform: translateY(4px);
    }
    .tk-modal-backdrop {
      opacity: 0;
    }
    .tk-modal-card {
      opacity: 0;
      transform: scale(0.96) translateY(6px);
    }
  }
  .tk-shell button:focus-visible,
  .tk-shell a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  @media (hover: hover) and (pointer: fine) {
    .tk-ghost:hover:not(:disabled) {
      background: var(--raised);
      color: var(--ink);
    }
    .tk-btn-secondary:hover:not(:disabled) {
      background: var(--raised);
    }
    .tk-seg:hover:not([data-active="true"]) {
      color: var(--ink);
    }
    .tk-primary-cta:hover:not(:disabled) {
      filter: brightness(1.08);
    }
    .tk-session-row:hover {
      background: color-mix(in srgb, var(--surface) 75%, transparent);
    }
    .tk-session-row:hover .tk-row-actions {
      opacity: 1;
    }
    .tk-file-row:hover {
      background: color-mix(in srgb, var(--surface) 75%, transparent);
    }
    .tk-file-row:hover .tk-file-stats {
      opacity: 1;
    }
    .tk-tree-group-btn:hover {
      color: var(--ink);
      background: color-mix(in srgb, var(--surface) 55%, transparent);
    }
    .tk-tree-caret:hover {
      color: var(--ink);
      background: var(--raised);
    }
    .tk-resizer-v:hover::after {
      background: var(--accent);
      transform: scaleX(2);
    }
    .tk-resizer-h:hover::after {
      background: var(--accent);
      transform: scaleY(2);
    }
    .tk-pane-btn:hover {
      background: var(--surface);
      color: var(--ink);
    }
    .tk-rail-btn:hover {
      background: var(--surface);
      color: var(--ink);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-chevron,
    .tk-ghost,
    .tk-btn-secondary,
    .tk-seg,
    .tk-primary-cta,
    .tk-file-row,
    .tk-pane-btn,
    .tk-rail-btn,
    .tk-toast,
    .tk-approval-banner,
    .tk-modal-card {
      transition: opacity 140ms ease, background 140ms ease, color 140ms ease;
    }
    .tk-ghost:active:not(:disabled),
    .tk-btn-secondary:active:not(:disabled),
    .tk-seg:active:not(:disabled),
    .tk-primary-cta:active:not(:disabled),
    .tk-file-row:active,
    .tk-pane-btn:active,
    .tk-rail-btn:active {
      transform: none;
    }
  }
  .tk-thread-scroll {
    flex: 1 1 0%;
    min-height: 0;
    padding: 14px 18px 12px;
  }
  /* Editorial, high-signal thread hierarchy (zero redundant chrome, quiet inline reasoning, clean prose) */
  .tk-thread-scroll .kit-agent-msg {
    border: none;
    background: transparent;
    padding: 8px 2px 14px;
    border-radius: 0;
    box-shadow: none;
    gap: 6px;
    border-bottom: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
  }
  .tk-thread-scroll .kit-agent-msg:last-child {
    border-bottom: none;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="user"] {
    background: color-mix(in srgb, var(--accent) 6%, var(--raised));
    border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line));
    border-radius: 10px;
    padding: 9px 13px;
    margin: 2px 0 4px;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="user"] .kit-agent-msg-head {
    display: none;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] {
    background: color-mix(in srgb, var(--accent) 5%, var(--raised));
    border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line));
    border-radius: 10px;
    padding: 8px 13px;
    margin: 2px 0 4px;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] .kit-agent-msg-head {
    margin-bottom: 0;
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--accent);
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] .kit-agent-msg-role {
    color: var(--accent);
    font-weight: 600;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="system"] {
    background: color-mix(in srgb, var(--raised) 50%, transparent);
    border: 1px dashed color-mix(in srgb, var(--line) 80%, transparent);
    border-radius: 7px;
    padding: 5px 10px;
    font-size: 11px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg-head {
    margin-bottom: 1px;
    font-size: 11px;
    gap: 6px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg[data-role="assistant"] .kit-agent-msg-role {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-muted);
    letter-spacing: 0.01em;
  }
  .tk-thread-scroll .kit-agent-msg-head span:not(:first-child) {
    font-size: 10.5px;
    font-family: var(--mono);
    background: transparent !important;
    border: none !important;
    padding: 0 !important;
    color: var(--ink-muted);
    opacity: 0.72;
  }
  /* Whisper-quiet collapsed reasoning disclosure (zero border box until expanded) */
  .tk-thread-scroll .kit-agent-reasoning {
    border: none !important;
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0 !important;
    font-size: 11px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary {
    list-style: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 500;
    color: var(--ink-muted);
    opacity: 0.72;
    transition: opacity 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary::-webkit-details-marker {
    display: none;
  }
  .tk-thread-scroll .kit-agent-reasoning > summary::before {
    content: '▸';
    font-size: 10px;
    line-height: 1;
    transition: transform 140ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-reasoning[open] > summary::before {
    transform: rotate(90deg);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary:hover {
    opacity: 1;
    color: var(--ink);
  }
  .tk-thread-scroll .kit-agent-reasoning[open] {
    border-left: 2px solid var(--line) !important;
    padding: 2px 0 2px 10px !important;
    margin: 2px 0 4px !important;
  }
  .tk-thread-scroll .kit-agent-reasoning-body {
    margin: 5px 0 0;
    font-size: 11px;
    line-height: 1.5;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg-body {
    line-height: 1.6;
    font-size: 13px;
    letter-spacing: -0.006em;
    gap: 7px;
  }
  .tk-thread-scroll .kit-agent-msg-body strong {
    font-weight: 600;
    color: var(--ink);
  }
  .tk-thread-scroll .kit-agent-msg-list {
    gap: 4px;
    padding-inline-start: 1.15rem;
  }
  .tk-thread-scroll .kit-agent-msg-body code:not(pre code) {
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--raised) 82%, transparent);
    border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
  }
  .tk-thread-scroll .kit-agent-msg-body code[data-file-ref="true"] {
    cursor: pointer;
    color: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 28%, var(--line));
    transition: background 120ms var(--tk-ease-out), border-color 120ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-msg-body code[data-file-ref="true"]:hover {
    background: color-mix(in srgb, var(--accent) 12%, var(--raised));
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .tk-thread-scroll .kit-agent-tools,
  .tk-thread-scroll .kit-agent-msg-tools {
    gap: 5px;
    margin-top: 4px;
  }
  .tk-thread-scroll .kit-agent-tool {
    padding: 2px 7px !important;
    font-size: 11px !important;
    border-radius: 6px !important;
    background: transparent !important;
    border-color: color-mix(in srgb, var(--line) 70%, transparent) !important;
  }
  .tk-thread-scroll .kit-agent-tool-chip,
  .tk-thread-scroll [data-slot="tool-call"] {
    font-size: 11px !important;
    padding: 2px 7px !important;
    border-radius: 6px !important;
    border-color: color-mix(in srgb, var(--line) 75%, transparent) !important;
  }
  [data-theme="light"] .tk-thread-scroll .kit-agent-msg[data-role="user"],
  [data-theme="light"] .tk-thread-scroll .kit-agent-msg[data-role="steer"] {
    background: color-mix(in srgb, var(--accent) 7%, var(--surface));
    border-color: color-mix(in srgb, var(--accent) 22%, var(--line));
  }
  [data-theme="light"] .tk-thread-scroll .kit-agent-tool-chip,
  [data-theme="light"] .tk-thread-scroll [data-slot="tool-call"] {
    background: color-mix(in srgb, var(--raised) 85%, var(--surface)) !important;
    border-color: color-mix(in srgb, var(--line) 95%, transparent) !important;
  }
  [data-theme="light"] .tk-needs-help-pill {
    background: color-mix(in srgb, var(--status-warning) 16%, var(--surface));
    border-color: color-mix(in srgb, var(--status-warning) 55%, var(--line));
  }
  /* Unified single-card Composer Dock */
  .tk-composer-shell {
    padding: 7px 14px 11px;
    background: var(--surface);
    flex-shrink: 0;
    position: relative;
  }
  .tk-composer-card {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: 0 2px 10px color-mix(in srgb, var(--ink) 5%, transparent);
    padding: 6px 10px 7px;
    transition: border-color 150ms var(--tk-ease-out), box-shadow 150ms var(--tk-ease-out);
  }
  .tk-composer-card:focus-within {
    border-color: color-mix(in srgb, var(--accent) 65%, var(--line));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .tk-composer-card .kit-agent-composer {
    border: none !important;
    background: transparent !important;
    padding: 0 !important;
    box-shadow: none !important;
    gap: 5px !important;
  }
  .tk-composer-card .kit-agent-composer textarea {
    border: none !important;
    background: transparent !important;
    box-shadow: none !important;
    padding: 3px 2px !important;
    min-height: 40px !important;
    max-height: 140px !important;
    font-size: 13px !important;
    line-height: 1.48 !important;
    letter-spacing: -0.005em !important;
    resize: none !important;
  }
  .tk-composer-card .kit-agent-composer textarea:focus {
    outline: none !important;
    box-shadow: none !important;
  }
  .tk-composer-card .kit-agent-composer-foot {
    padding-top: 6px;
    border-top: 1px solid color-mix(in srgb, var(--line) 50%, transparent);
    gap: 6px;
  }
  .tk-composer-card .kit-agent-composer-slots {
    flex: 1;
    min-width: 0;
    gap: 4px;
  }
  .tk-composer-card .kit-agent-composer-slots button[aria-haspopup="listbox"],
  .tk-composer-card .kit-agent-composer-slots select {
    min-height: 24px !important;
    height: 24px !important;
    padding: 0 7px !important;
    font-size: 11px !important;
    font-weight: 500 !important;
    border-radius: 5px !important;
    border-color: transparent !important;
    background: var(--raised) !important;
  }
  .tk-composer-card .kit-agent-composer-foot > button[type="submit"],
  .tk-composer-card [data-slot="button"] {
    min-height: 26px !important;
    height: 26px !important;
    padding: 0 10px !important;
    font-size: 11.5px !important;
    border-radius: 6px !important;
  }
  .tk-welcome-chip {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    border-radius: 9px;
    padding: 9px 12px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: border-color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-welcome-chip:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
    background: var(--raised);
  }
  .tk-welcome-chip:active {
    transform: scale(0.985);
  }
  .tk-nav-tab {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.006em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out);
  }
  .tk-nav-tab:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--raised) 75%, transparent);
  }
  .tk-nav-tab[data-active="true"] {
    color: var(--ink);
    background: var(--surface);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 7%, transparent), inset 0 0 0 1px var(--line);
  }
  .tk-modal-backdrop {
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
  .tk-modal-card {
    border-radius: 12px !important;
    box-shadow: 0 22px 54px color-mix(in srgb, #000 30%, transparent), 0 0 0 1px color-mix(in srgb, var(--line) 85%, transparent);
  }
  .tk-popover-wrap {
    position: relative;
    display: inline-flex;
  }
  .tk-popover-menu {
    position: absolute;
    top: calc(100% + 5px);
    right: 0;
    min-width: 186px;
    padding: 5px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface);
    box-shadow: 0 12px 32px color-mix(in srgb, #000 22%, transparent);
    z-index: 65;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tk-popover-item {
    width: 100%;
    border: none;
    background: transparent;
    color: var(--ink);
    border-radius: 6px;
    padding: 6px 9px;
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    white-space: nowrap;
    transition: background 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-popover-item:hover:not(:disabled) {
    background: var(--raised);
  }
  .tk-popover-item:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-popover-sep {
    height: 1px;
    background: var(--line);
    margin: 3px 4px;
  }
  .tk-toast-float {
    position: fixed;
    top: 50px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 68;
    max-width: min(440px, 86vw);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 99px;
    border: 1px solid var(--line-strong);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink);
    box-shadow: 0 8px 24px color-mix(in srgb, #000 18%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }
  @starting-style {
    .tk-toast-float {
      opacity: 0;
      transform: translate(-50%, -6px);
    }
  }
  [data-theme="light"] .tk-toast-float {
    background: color-mix(in srgb, #ffffff 94%, var(--raised)) !important;
    box-shadow: 0 8px 24px rgba(15, 17, 23, 0.08), 0 1px 2px rgba(15, 17, 23, 0.04);
  }
  .tk-composer-card {
    container-type: inline-size;
  }
  @container (max-width: 430px) {
    .tk-composer-think-prefix {
      display: none;
    }
    .tk-composer-ctx-btn {
      display: none !important;
    }
  }
  .tk-terminal-wrap input[type="search"],
  .tk-terminal-wrap input[type="text"],
  .tk-terminal-wrap [data-slot="input"] {
    height: 24px !important;
    min-height: 24px !important;
    font-size: 11.5px !important;
    padding: 0 8px !important;
    border-radius: 6px !important;
    border: 1px solid var(--line) !important;
    background: var(--surface) !important;
    box-shadow: none !important;
    outline: none !important;
  }
  .tk-terminal-wrap input:focus {
    border-color: var(--accent) !important;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent) !important;
  }
  [data-theme="light"] .tk-composer-card {
    background: var(--tk-composer-bg);
    border-color: var(--line-strong);
    box-shadow: 0 1px 3px rgba(23, 23, 21, 0.04);
  }
  [data-theme="light"] .tk-composer-card:focus-within {
    background: var(--surface);
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line-strong));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 10%, transparent);
  }
  [data-theme="light"] .tk-modal-card {
    box-shadow: 0 20px 50px rgba(23, 23, 21, 0.14), 0 0 0 1px var(--line);
  }
  [data-theme="light"] .tk-jump-latest {
    box-shadow: 0 6px 18px rgba(23, 23, 21, 0.1);
  }
  [data-theme="light"] .tk-chat-user-bubble {
    background: #efede8;
    border-color: var(--line);
  }
  [data-theme="light"] .tk-chat-steer .tk-chat-user-bubble {
    background: var(--raised);
    border-color: var(--line);
  }
  [data-theme="light"] .tk-chat-body .tk-md {
    color: color-mix(in srgb, var(--ink) 88%, var(--ink-muted));
  }
  [data-theme="light"] .tk-chat-body .tk-md code {
    background: var(--tk-chip-bg);
    border-color: var(--line);
  }
  [data-theme="light"] .tk-file-ref-btn {
    background: var(--tk-chip-bg);
    border-color: var(--line);
    color: var(--ink);
  }
  [data-theme="light"] .tk-file-ref-btn:hover {
    background: #e9e5df;
    border-color: var(--line-strong);
    color: var(--ink);
  }
  [data-theme="light"] .tk-chat-approval-bar {
    border-color: var(--line-strong);
    background: var(--tk-chrome-bg);
  }
  [data-theme="light"] .tk-needs-help-pill {
    background: #f8f1e9;
    border-color: color-mix(in srgb, #8f643a 32%, var(--line));
    color: #8f643a;
  }
  .tk-diff-card {
    container-type: inline-size;
    border-radius: 9px !important;
    box-shadow: 0 1px 3px color-mix(in srgb, var(--ink) 4%, transparent);
    transition: border-color 140ms var(--tk-ease-out);
  }
  .tk-diff-card-actions {
    opacity: 0.72;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-diff-card:hover .tk-diff-card-actions,
  .tk-diff-card:focus-within .tk-diff-card-actions {
    opacity: 1;
  }
  @container (max-width: 440px) {
    .tk-diff-card .tk-diff-secondary-action {
      display: none !important;
    }
    .tk-diff-card:hover .tk-diff-secondary-action {
      display: inline-flex !important;
    }
  }
  .tk-shell ::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .tk-shell ::-webkit-scrollbar-track {
    background: transparent;
  }
  .tk-shell ::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--ink-muted) 26%, transparent);
    border-radius: 99px;
  }
  .tk-shell ::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--ink-muted) 45%, transparent);
  }
  .tk-shell [data-slot='button']:is([data-pending], [data-busy]) {
    color: transparent !important;
  }
  @keyframes tk-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.92); }
    50% { opacity: 1; transform: scale(1.08); }
  }
  .tk-thinking-dot {
    width: 7px;
    height: 7px;
    border-radius: 99px;
    background: var(--accent);
    animation: tk-pulse 1.3s ease-in-out infinite;
    flex-shrink: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-thinking-dot {
      animation: none;
    }
  }
  .tk-md {
    max-width: 820px;
    margin: 0 auto;
    color: var(--ink);
    font-size: 13.75px;
    line-height: 1.62;
    letter-spacing: -0.011em;
    word-wrap: break-word;
  }
  .tk-md strong {
    font-weight: 600;
    color: var(--ink);
  }
  .tk-md > *:first-child {
    margin-top: 0;
  }
  .tk-md h1,
  .tk-md h2,
  .tk-md h3,
  .tk-md h4,
  .tk-md h5,
  .tk-md h6 {
    color: var(--ink);
    font-weight: 620;
    line-height: 1.28;
    letter-spacing: -0.022em;
    margin: 1.35em 0 0.5em;
  }
  .tk-md h1 {
    font-size: 20px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  .tk-md h2 {
    font-size: 16.5px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line);
  }
  .tk-md h3 { font-size: 14.5px; }
  .tk-md h4 { font-size: 13.5px; }
  .tk-md p { margin: 0 0 0.85em; }
  .tk-md ul,
  .tk-md ol {
    margin: 0 0 0.9em;
    padding-left: 22px;
  }
  .tk-md li { margin: 0.25em 0; }
  .tk-md li.tk-md-task {
    list-style: none;
    margin-left: -18px;
    display: flex;
    align-items: baseline;
    gap: 7px;
  }
  .tk-md a {
    color: var(--accent);
    text-decoration: none;
  }
  .tk-md a:hover {
    text-decoration: underline;
  }
  .tk-md code {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: -0.01em;
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--raised);
    border: 1px solid var(--line);
  }
  .tk-md blockquote {
    margin: 0 0 1em;
    padding: 2px 12px;
    border-left: 2px solid color-mix(in srgb, var(--ink-muted) 35%, var(--line));
    color: var(--ink-muted);
    background: transparent;
  }
  .tk-md blockquote > p:last-child {
    margin-bottom: 0;
  }
  .tk-md hr {
    border: none;
    border-top: 1px solid var(--line);
    margin: 1.4em 0;
  }
  .tk-md table {
    width: 100%;
    border-collapse: collapse;
    margin: 0 0 1em;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }
  .tk-md th,
  .tk-md td {
    padding: 7px 10px;
    border: 1px solid var(--line);
    text-align: left;
    vertical-align: top;
  }
  .tk-md th {
    background: var(--raised);
    font-weight: 600;
    color: var(--ink);
  }
  .tk-md img {
    max-width: 100%;
    border-radius: var(--radius);
    border: 1px solid var(--line);
  }
  .tk-needs-help-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1.5px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 40%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 12%, var(--surface));
    color: var(--status-warning);
    font-size: 10px;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
  }
  .tk-needs-help-pill[data-tone="critical"] {
    border-color: color-mix(in srgb, var(--status-critical) 40%, var(--line));
    background: color-mix(in srgb, var(--status-critical) 12%, var(--surface));
    color: var(--status-critical);
  }
  .tk-inbox-popover {
    transform-origin: top right;
    box-shadow: 0 12px 32px color-mix(in srgb, var(--ink) 16%, transparent);
    transition: opacity 150ms var(--tk-ease-out), transform 170ms var(--tk-ease-out);
  }
  @starting-style {
    .tk-inbox-popover {
      opacity: 0;
      transform: translateY(-4px) scale(0.97);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-inbox-popover {
      transition: opacity 120ms ease;
    }
  }
  /* Unified ApprovalQueue surface & accent primary CTA (replaces stark unstyled white button in dark mode) */
  .aui-approval-queue {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .aui-approval-queue .aui-approval-queue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .aui-approval-queue .kit-agent-approval {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--raised);
    padding: 10px 12px;
    box-shadow: none;
  }
  .aui-approval-queue .kit-agent-approval-actions {
    gap: 6px;
  }
  .aui-approval-queue .kit-agent-approval-actions button:first-child {
    background: var(--accent) !important;
    color: var(--surface) !important;
    border-color: var(--accent) !important;
    font-weight: 600;
  }
  .aui-approval-queue .kit-agent-approval-actions button:first-child:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .tk-repo-seg {
    max-width: 112px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tk-section-kicker {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.055em;
  }
  /* Custom accent palette overrides (first-class Settings modal) */
  [data-tk-accent="emerald"] { --accent: #3fb950; }
  [data-theme="light"][data-tk-accent="emerald"] { --accent: #1a7f37; }
  [data-tk-accent="amber"] { --accent: #e3a008; }
  [data-theme="light"][data-tk-accent="amber"] { --accent: #b45309; }
  [data-tk-accent="rose"] { --accent: #f43f5e; }
  [data-theme="light"][data-tk-accent="rose"] { --accent: #be123c; }
  [data-tk-accent="graphite"] { --accent: #94a3b8; }
  [data-theme="light"][data-tk-accent="graphite"] { --accent: #334155; }

  /* Settings modal clean horizontal rows */
  .tk-settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }
  .tk-settings-label {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink);
  }
  .tk-settings-hint {
    font-size: 11px;
    color: var(--ink-muted);
    margin-top: 1px;
  }

  /* Editorial Streaming Chat Thread (zero nested boxes for reasoning/tools) */
  .tk-chat-list {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px 20px 18px;
    overflow-y: auto;
    flex: 1 1 0%;
    min-height: 0;
  }
  .tk-chat-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .tk-chat-user {
    align-items: flex-end;
  }
  .tk-chat-user-bubble {
    max-width: 90%;
    padding: 9px 13px;
    border-radius: 11px;
    background: color-mix(in srgb, var(--accent) 9%, var(--raised));
    border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line));
    color: var(--ink);
    font-size: 13.5px;
    line-height: 1.56;
    letter-spacing: -0.011em;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-chat-steer {
    align-items: stretch;
  }
  .tk-chat-steer .tk-chat-user-bubble {
    max-width: 100%;
    border-radius: 10px;
    background: var(--raised);
    border: 1px solid var(--line);
    padding: 10px 14px;
    color: var(--ink);
  }
  .tk-chat-steer-kicker {
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-muted);
    margin-bottom: 3px;
  }
  .tk-chat-assistant {
    padding: 2px 0;
    border: none;
    background: transparent;
  }
  .tk-chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 20px;
  }
  .tk-chat-head-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .tk-chat-speaker {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--ink);
  }
  .tk-chat-model {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink-muted);
    opacity: 0.85;
  }
  .tk-chat-time {
    font-size: 10.5px;
    color: var(--ink-muted);
    opacity: 0.65;
  }
  .tk-chat-head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .tk-chat-copy-btn {
    opacity: 0;
    transition: opacity 120ms var(--tk-ease-out);
  }
  .tk-chat-assistant:hover .tk-chat-copy-btn,
  .tk-chat-assistant:focus-within .tk-chat-copy-btn {
    opacity: 1;
  }
  .tk-chat-user-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: 0;
    transition: opacity 120ms var(--tk-ease-out);
    min-height: 20px;
  }
  .tk-chat-user:hover .tk-chat-user-actions,
  .tk-chat-user:focus-within .tk-chat-user-actions,
  .tk-chat-steer:hover .tk-chat-user-actions,
  .tk-chat-steer:focus-within .tk-chat-user-actions {
    opacity: 1;
  }
  .tk-hunk-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    padding: 4px 7px;
    border-radius: 6px;
    border: 1px solid transparent;
    transition: border-color 110ms var(--tk-ease-out), background 110ms var(--tk-ease-out);
  }
  .tk-hunk-row[data-active="true"] {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  }
  .tk-review-progress {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--raised);
    font-size: 11px;
    color: var(--ink-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .tk-review-progress-track {
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    overflow: hidden;
    flex-shrink: 0;
  }
  .tk-review-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--status-good);
    transition: width 160ms var(--tk-ease-out);
  }
  .tk-overlap-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 10%, var(--surface));
    color: var(--status-warning);
    font-size: 10.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .tk-overlap-pill:hover {
    background: color-mix(in srgb, var(--status-warning) 18%, var(--surface));
  }
  @keyframes tkTouchPulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.85); }
  }
  .tk-touch-pulse {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--status-good);
    display: inline-block;
    animation: tkTouchPulse 1.5s ease-in-out infinite;
    flex-shrink: 0;
  }
  /* Whisper-quiet single-line reasoning + tool activity trace (ZERO card boxes!) */
  .tk-turn-trace {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 1px 0 2px;
  }
  .tk-turn-trace-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    padding: 2px 0;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 11.5px;
    font-weight: 450;
    font-family: var(--sans);
    cursor: pointer;
    opacity: 0.85;
    transition: opacity 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-turn-trace-toggle:hover {
    opacity: 1;
    color: var(--ink);
  }
  .tk-trace-chevron {
    font-size: 10px;
    width: 10px;
    text-align: center;
    line-height: 1;
  }
  .tk-turn-trace-body {
    border-left: 1.5px solid color-mix(in srgb, var(--line) 85%, transparent);
    padding: 2px 0 3px 11px;
    margin-left: 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tk-trace-reasoning {
    font-size: 11.75px;
    line-height: 1.55;
    color: var(--ink-muted);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-trace-tools {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tk-trace-tool-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .tk-trace-tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    border: none;
    background: transparent;
    padding: 1px 0;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink-muted);
    text-align: left;
  }
  .tk-trace-tool-btn:hover {
    color: var(--ink);
  }
  .tk-trace-tool-glyph {
    font-size: 10px;
    width: 10px;
    text-align: center;
    color: var(--status-good);
  }
  .tk-trace-tool-glyph[data-status="running"] {
    color: var(--accent);
  }
  .tk-trace-tool-glyph[data-status="failed"],
  .tk-trace-tool-glyph[data-status="denied"] {
    color: var(--status-critical);
  }
  .tk-trace-tool-hint {
    font-family: var(--sans);
    font-size: 10px;
    opacity: 0.6;
  }
  .tk-trace-tool-out {
    margin: 2px 0 4px 16px;
    padding: 6px 9px;
    border-radius: 6px;
    background: var(--raised);
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 1.45;
    color: var(--ink-muted);
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-chat-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .tk-chat-body .tk-md {
    max-width: none;
    margin: 0;
    color: color-mix(in srgb, var(--ink) 80%, var(--ink-muted));
    font-size: 13.75px;
    line-height: 1.62;
    letter-spacing: -0.011em;
  }
  .tk-chat-body .tk-md strong,
  .tk-chat-body .tk-md h1,
  .tk-chat-body .tk-md h2,
  .tk-chat-body .tk-md h3,
  .tk-chat-body .tk-md h4 {
    color: var(--ink);
  }
  .tk-chat-body .tk-md p {
    margin: 0 0 8px;
  }
  .tk-chat-body .tk-md p:last-child {
    margin-bottom: 0;
  }
  .tk-chat-body .tk-md ul,
  .tk-chat-body .tk-md ol {
    margin: 4px 0 8px;
    padding-left: 20px;
  }
  .tk-chat-body .tk-md li {
    margin: 3px 0;
  }
  .tk-chat-body .tk-md code {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: -0.01em;
    padding: 1px 5px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--raised) 88%, var(--line));
    border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  }
  .tk-file-ref-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--mono);
    font-size: 11.75px;
    font-weight: 500;
    letter-spacing: -0.01em;
    padding: 0px 6px;
    border-radius: 5px;
    border: 1px solid var(--line);
    background: var(--tk-chip-bg);
    color: var(--ink);
    cursor: pointer;
    vertical-align: baseline;
    transition: background 120ms var(--tk-ease-out), border-color 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-file-ref-btn:hover {
    background: color-mix(in srgb, var(--accent) 12%, var(--tk-chip-bg));
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line-strong));
    color: var(--accent);
  }
  .tk-file-ref-arrow {
    font-size: 10px;
    opacity: 0.55;
    transition: opacity 120ms var(--tk-ease-out), transform 120ms var(--tk-ease-out);
  }
  .tk-file-ref-btn:hover .tk-file-ref-arrow {
    opacity: 1;
    transform: translateX(1px);
  }
  .tk-hunk-accept-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 21px;
    padding: 0 9px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--tk-hunk-accept-bg) 85%, transparent);
    background: var(--tk-hunk-accept-bg);
    color: var(--tk-hunk-accept-ink);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: filter 120ms var(--tk-ease-out), transform 100ms var(--tk-ease-out);
  }
  .tk-hunk-accept-btn:hover:not(:disabled) {
    filter: brightness(1.07);
  }
  .tk-hunk-accept-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .tk-gh-gate {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 11px;
    padding: 7px 11px;
    border-radius: var(--radius);
    border: 1px solid color-mix(in srgb, var(--status-warning) 30%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 8%, var(--surface));
  }
  .tk-gh-gate[data-ready="true"] {
    border-color: color-mix(in srgb, var(--status-good) 32%, var(--line));
    background: color-mix(in srgb, var(--status-good) 8%, var(--surface));
  }
  [data-theme="light"] .tk-gh-gate {
    background: #fef9ee;
    border-color: #eedcb8;
  }
  [data-theme="light"] .tk-gh-gate[data-ready="true"] {
    background: #f0fdf4;
    border-color: #c6ebd3;
  }
  .tk-gh-review-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 11px;
    border-radius: 6px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 120ms var(--tk-ease-out), background 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-gh-review-btn:hover:not(:disabled) {
    border-color: var(--ink);
    background: var(--raised);
  }
  .tk-gh-review-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .tk-gh-train-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 9%, var(--surface));
    color: var(--status-warning);
  }
  .tk-gh-train-pill[data-ready="true"] {
    border-color: color-mix(in srgb, var(--status-good) 36%, var(--line));
    background: color-mix(in srgb, var(--status-good) 9%, var(--surface));
    color: var(--status-good);
  }
  [data-theme="light"] .tk-gh-train-pill {
    background: #fef9ee;
    border-color: #ecd9b2;
    color: #92400e;
  }
  [data-theme="light"] .tk-gh-train-pill[data-ready="true"] {
    background: #f0fdf4;
    border-color: #bbf7d0;
    color: #166534;
  }
  .tk-conn-card {
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 12px 13px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-height: 162px;
  }
  .tk-conn-footer {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: auto;
    padding-top: 9px;
    border-top: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  }
  .tk-conn-source-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    font-weight: 700;
    font-family: var(--mono);
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid var(--line);
    background: var(--tk-chip-bg);
    color: var(--ink);
  }
  .tk-conn-source-pill[data-provider="jira"] {
    color: #1d4ed8;
    background: color-mix(in srgb, #2563eb 10%, var(--surface));
    border-color: color-mix(in srgb, #2563eb 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="confluence"] {
    color: #0f766e;
    background: color-mix(in srgb, #0d9488 10%, var(--surface));
    border-color: color-mix(in srgb, #0d9488 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="slack"] {
    color: #7e22ce;
    background: color-mix(in srgb, #9333ea 10%, var(--surface));
    border-color: color-mix(in srgb, #9333ea 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="teams"] {
    color: #4338ca;
    background: color-mix(in srgb, #4f46e5 10%, var(--surface));
    border-color: color-mix(in srgb, #4f46e5 26%, var(--line));
  }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="jira"] { color: #60a5fa; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="confluence"] { color: #2dd4bf; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="slack"] { color: #c084fc; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="teams"] { color: #818cf8; }
  .tk-chat-code-slot {
    min-width: 0;
  }
  .tk-stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    border-radius: 2px;
    background: var(--accent);
    animation: tk-pulse 0.9s ease-in-out infinite;
    vertical-align: middle;
  }
  .tk-chat-approvals {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;
  }
  .tk-chat-approval-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 11px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 40%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 7%, var(--surface));
    font-size: 12px;
  }
  .tk-chat-approval-info {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .tk-jump-latest {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    padding: 4px 12px;
    border-radius: 99px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
  }
`;

export const EMPTY_LIVE_STREAM_SNAPSHOT: LiveStreamSnapshot = {
  status: 'idle',
  text: '',
  reasoning: '',
  toolCalls: [],
};
