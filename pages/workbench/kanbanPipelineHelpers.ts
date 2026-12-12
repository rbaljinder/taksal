/**
 * Pure Helpers for Wave 73 — Full-Canvas Kanban & GitHub Issue / Connector → Agent Pipeline.
 *
 * - Converts synced GitHub Issues and Connector items (Jira / Linear / Slack / Confluence) into
 *   ready-to-queue Kanban task drafts with deterministic branch slugs.
 * - Enriches Kanban task cards with live worktree diff stats (+N/-M), active session status,
 *   and GitHub PR / CI check status.
 */
import type { WorklistTaskUiItem } from './WorklistModal.tsx';

export interface ExternalIssueLike {
  readonly id: number;
  readonly provider: string;
  readonly external_key?: string | null;
  readonly title: string;
  readonly summary?: string | null;
  readonly url?: string | null;
}

export interface GithubPrLike {
  readonly pr_number?: number | null;
  readonly branch?: string | null;
  readonly head_branch?: string | null;
  readonly pr_url?: string | null;
  readonly checks_status?: string | null;
  readonly additions?: number | null;
  readonly deletions?: number | null;
  readonly state?: string | null;
}

export interface LiveWorkspaceLike {
  readonly id: number;
  readonly branch?: string | null;
  readonly pr_url?: string | null;
  readonly files_changed?: number | null;
  readonly additions?: number | null;
  readonly deletions?: number | null;
}

export interface LiveSessionLike {
  readonly id: number;
  readonly title: string;
  readonly status: string;
  readonly branch?: string | null;
}

export interface KanbanImportCandidate {
  readonly id: string;
  readonly source: 'github_issue' | 'connector';
  readonly provider: string;
  readonly key: string;
  readonly title: string;
  readonly summary: string;
  readonly url?: string;
  readonly suggestedBranch: string;
  readonly prompt: string;
  readonly alreadyQueued: boolean;
}

export interface KanbanTaskLiveTelemetry {
  readonly additions?: number;
  readonly deletions?: number;
  readonly filesChanged?: number;
  readonly checksStatus?: 'passed' | 'failing' | 'pending' | 'unknown';
  readonly prUrl?: string;
  readonly prNumber?: number;
  readonly liveSessionStatus?: string;
  readonly liveSessionTitle?: string;
}

export function slugifyBranchFragment(raw: string, maxLen = 34): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'task').slice(0, maxLen).replace(/-+$/g, '');
}

export function buildKanbanImportCandidates(
  externalItems: readonly ExternalIssueLike[],
  existingTasks: readonly WorklistTaskUiItem[],
  limit = 12,
): readonly KanbanImportCandidate[] {
  const existingTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
  const existingBranches = new Set(
    existingTasks.map((t) => (t.branch ?? '').trim().toLowerCase()).filter(Boolean),
  );

  return externalItems.slice(0, limit).map((item) => {
    const provider = (item.provider || 'connector').toLowerCase();
    const isGithub = provider === 'github';
    const key = (item.external_key || `${provider.toUpperCase()}-${item.id}`).trim();
    const title = item.title.trim() || key;
    const summary = (item.summary || '').trim();
    const prefix = isGithub ? 'fix' : 'feat';
    const suggestedBranch = `${prefix}/${slugifyBranchFragment(`${key}-${title}`)}`;
    const alreadyQueued =
      existingTitles.has(title.toLowerCase()) ||
      existingTitles.has(`[${key}] ${title}`.toLowerCase()) ||
      existingBranches.has(suggestedBranch.toLowerCase());
    const urlLine = item.url ? `\nReference: ${item.url}` : '';
    const summaryLine = summary ? `\nContext: ${summary.slice(0, 320)}` : '';
    const prompt = `Resolve ${key}: ${title}.${summaryLine}${urlLine}\nImplement the fix cleanly, add or update targeted tests, and verify all checks pass.`;

    return {
      id: `${provider}-${item.id}`,
      source: isGithub ? 'github_issue' : 'connector',
      provider,
      key,
      title,
      summary,
      url: item.url || undefined,
      suggestedBranch,
      prompt,
      alreadyQueued,
    };
  });
}

function normalizeChecksStatus(raw?: string | null): 'passed' | 'failing' | 'pending' | 'unknown' | undefined {
  if (!raw) return undefined;
  const s = raw.toLowerCase();
  if (s.includes('pass') || s.includes('success') || s === 'green') return 'passed';
  if (s.includes('fail') || s.includes('error') || s === 'red') return 'failing';
  if (s.includes('pend') || s.includes('run') || s.includes('queue')) return 'pending';
  return 'unknown';
}

export function computeKanbanTelemetryMap(
  tasks: readonly WorklistTaskUiItem[],
  opts: {
    readonly workspaces: readonly LiveWorkspaceLike[];
    readonly sessions: readonly LiveSessionLike[];
    readonly prs: readonly GithubPrLike[];
  },
): Record<string, KanbanTaskLiveTelemetry> {
  const out: Record<string, KanbanTaskLiveTelemetry> = {};
  for (const task of tasks) {
    const branchKey = (task.branch ?? '').trim().toLowerCase();
    const pr = opts.prs.find((p) => {
      const pb = (p.head_branch || p.branch || '').trim().toLowerCase();
      if (branchKey && pb && pb === branchKey) return true;
      if (task.prUrl && p.pr_url && p.pr_url === task.prUrl) return true;
      return false;
    });
    const ws = opts.workspaces.find((w) => {
      const wb = (w.branch ?? '').trim().toLowerCase();
      if (branchKey && wb && wb === branchKey) return true;
      if (task.prUrl && w.pr_url && w.pr_url === task.prUrl) return true;
      return false;
    });
    const sess = opts.sessions.find((s) => {
      const sb = (s.branch ?? '').trim().toLowerCase();
      if (branchKey && sb && sb === branchKey) return true;
      return s.title.toLowerCase().includes(task.title.toLowerCase().slice(0, 24));
    });

    const additions = ws?.additions ?? pr?.additions ?? undefined;
    const deletions = ws?.deletions ?? pr?.deletions ?? undefined;
    const filesChanged = ws?.files_changed ?? undefined;
    const checksStatus = normalizeChecksStatus(pr?.checks_status);
    const prUrl = task.prUrl || pr?.pr_url || ws?.pr_url || undefined;
    const prNumber = pr?.pr_number ?? undefined;

    if (
      additions !== undefined ||
      deletions !== undefined ||
      filesChanged !== undefined ||
      checksStatus !== undefined ||
      prUrl !== undefined ||
      sess !== undefined
    ) {
      out[task.id] = {
        additions,
        deletions,
        filesChanged,
        checksStatus,
        prUrl,
        prNumber,
        liveSessionStatus: sess?.status,
        liveSessionTitle: sess?.title,
      };
    }
  }
  return out;
}
