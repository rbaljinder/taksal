import { checkedHead, mergeBlocker } from '../../shared/prReadiness.ts';
/**
 * Taksal GitHub Cockpit ("Never leave Taksal for GitHub").
 *
 * Aggregates:
 * - Outbound PRs ("My PRs") and Inbound PRs ("Review Queue") across watched repositories
 * - CI status rollup, review decision, unresolved comments, and diff stats
 * - One-click `Open in Worktree`, inline `Submit Review` (Approve / Request Changes / Comment),
 *   `Re-run CI`, and `Merge` (Squash / Merge / Rebase)
 * - Watched Repository picker (`gh repo list` discovery + direct `owner/repo` registration)
 * - GitHub Notifications & Actions feed (linked to Taksal's Unified Notification Inbox)
 */
import { useMemo, useState } from 'react';
import { Select, TextArea } from '@mistriwork/mistri/page';
import { GithubActionsTab } from './github/GithubActionsTab.tsx';
import { GithubNotificationsTab } from './github/GithubNotificationsTab.tsx';
import { GithubPrInspectorDrawer } from './github/GithubPrInspectorDrawer.tsx';
import { GithubReposTab } from './github/GithubReposTab.tsx';
import {
  buildAutopilotHealingPrompt,
  buildClientStackedPrGraph,
  loadAutopilotPrMap,
  saveAutopilotPrMap,
} from './prAutopilotClient.ts';
import { ciToneColor, UiIcon } from './uiPrimitives.tsx';

export interface GithubPrRow {
  readonly id: number;
  readonly repository_id: number | null;
  readonly repo_slug: string;
  readonly pr_number: number;
  readonly title: string;
  readonly author: string;
  readonly direction: string;
  readonly head_branch: string;
  readonly base_branch: string;
  readonly state: string;
  readonly review_decision: string;
  readonly ci_status: string;
  readonly unresolved_comments: number | null;
  readonly additions: number | null;
  readonly deletions: number | null;
  readonly changed_files: number | null;
  readonly pr_url: string;
  readonly head_sha: string | null;
  readonly checks_json: string | null;
  readonly threads_json: string | null;
  readonly updated_at: string;
}

export interface GithubRepoRow {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly default_branch: string;
  readonly remote_url: string | null;
  readonly watched: boolean | number | null;
  readonly active: boolean | number | null;
}

export interface DiscoveredGithubRepoEntry {
  readonly slug: string;
  readonly name: string;
  readonly default_branch: string;
  readonly url: string;
  readonly is_private: boolean;
  readonly description: string;
  readonly already_registered: boolean;
}

export interface GithubExternalNotifRow {
  readonly id: number;
  readonly provider: string;
  readonly kind: string;
  readonly external_key: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly url: string | null;
  readonly status: string;
  readonly priority: string;
  readonly body_markdown: string | null;
  readonly repo_slug: string | null;
  readonly session_id: number | null;
  readonly updated_at: string;
}

export interface PrDetailViewData {
  readonly source: 'live' | 'fallback';
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly title: string;
  readonly body: string;
  readonly author: string;
  readonly state: string;
  readonly isDraft: boolean;
  readonly mergeable: string;
  readonly headBranch: string;
  readonly baseBranch: string;
  readonly commits: readonly {
    readonly sha: string;
    readonly message: string;
    readonly author: string;
    readonly committedAt: string;
  }[];
  readonly checks: readonly { readonly name: string; readonly state: string; readonly conclusion: string }[];
  readonly threads: readonly { readonly file: string; readonly line: number; readonly author: string; readonly body: string }[];
  readonly diffPatch: string;
  readonly note: string;
}

export interface WorkflowRunViewItem {
  readonly runId: number;
  readonly workflowName: string;
  readonly displayTitle: string;
  readonly headBranch: string;
  readonly event: string;
  readonly status: string;
  readonly conclusion: string;
  readonly createdAt: string;
  readonly url: string;
}

export interface ActionRunDetailViewData {
  readonly source: 'live' | 'fallback';
  readonly repoSlug: string;
  readonly runId: number;
  readonly workflowName: string;
  readonly headBranch: string;
  readonly status: string;
  readonly conclusion: string;
  readonly jobs: readonly {
    readonly jobId: number;
    readonly name: string;
    readonly status: string;
    readonly conclusion: string;
    readonly runnerName: string;
    readonly steps: readonly {
      readonly number: number;
      readonly name: string;
      readonly status: string;
      readonly conclusion: string;
    }[];
  }[];
  readonly selectedJobId: number | null;
  readonly logText: string;
  readonly annotations: readonly { readonly file: string; readonly line: number; readonly message: string }[];
  readonly note: string;
}

export interface GithubCockpitViewProps {
  readonly prs: readonly GithubPrRow[];
  readonly repositories: readonly GithubRepoRow[];
  readonly notifications: readonly GithubExternalNotifRow[];
  readonly discoveredRepos: readonly DiscoveredGithubRepoEntry[];
  readonly prDetailById?: Readonly<Record<number, PrDetailViewData>>;
  readonly actionsRuns?: readonly WorkflowRunViewItem[];
  readonly activeActionDetail?: ActionRunDetailViewData | null;
  readonly workflowDispatches?: readonly {
    readonly file: string;
    readonly name: string;
    readonly source: string;
    readonly inputs: readonly {
      readonly name: string;
      readonly description: string;
      readonly defaultValue: string;
      readonly type: string;
    }[];
  }[];
  readonly activeActionArtifacts?: readonly {
    readonly id: number;
    readonly name: string;
    readonly sizeBytes: number;
    readonly expired: boolean;
    readonly downloadUrl: string;
  }[];
  readonly activeSessionId: number | null;
  readonly busy: boolean;
  readonly syncing: boolean;
  readonly onSyncCockpit: () => void;
  readonly onToggleWatchRepo: (repoId: number) => void;
  readonly onDiscoverRepos: (owner?: string) => void;
  readonly onRegisterRepo: (input: {
    slug: string;
    name?: string;
    defaultBranch?: string;
    remoteUrl?: string;
  }) => void;
  readonly onOpenPrInWorkbench: (prId: number, intent?: 'open' | 'review' | 'fix_ci') => void;
  readonly onInspectPr?: (prId: number) => void;
  readonly onOpenDoctor?: () => void;
  readonly onSubmitPrReview: (prId: number, event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT', body: string) => void;
  readonly onMergePr: (prId: number, method: 'squash' | 'merge' | 'rebase', head: string) => void;
  readonly onRerunChecks: (prId: number) => void;
  readonly onTogglePrDraft?: (prId: number) => void;
  readonly onReplyPrThread?: (prId: number, body: string, file?: string, line?: number) => void;
  readonly onSubmitBatchedReview?: (
    prId: number,
    event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT',
    body: string,
    comments: readonly { path: string; line: number; body: string; suggestion?: string }[],
  ) => void;
  readonly onResolvePrThread?: (prId: number, resolve: boolean, threadId?: string) => void;
  readonly onUpdatePrBranch?: (prId: number) => void;
  readonly onFixAllPrThreads?: (prId: number) => void;
  readonly onPlanPrAutoFix?: (pr: GithubPrRow) => void;
  readonly latestVerifyStatus?: string | null;
  readonly onListActionsRuns?: (repoId: number, repoSlug?: string, branch?: string) => void;
  readonly onInspectActionJob?: (repoId: number, repoSlug: string, runId: number, jobId?: number) => void;
  readonly onCancelActionRun?: (repoId: number, repoSlug: string, runId: number) => void;
  readonly onDispatchWorkflow?: (
    repoId: number,
    repoSlug: string,
    workflowFile: string,
    ref: string,
    inputs: Record<string, string>,
  ) => void;
  readonly onMergePrTrain?: (repoId: number, prIds: readonly number[], heads: string) => void;
  readonly onCascadeRebasePrStack?: (repoId: number, prIds: readonly number[], dryRun: boolean) => void;
  readonly onSyncPrProof?: (prId: number) => void;
  readonly onSendCiLogToAgent?: (summary: string) => void;
  readonly onJumpToCodeFile?: (filePath: string, line?: number) => void;
  readonly onStartSessionFromNotif: (itemId: number, repositoryId: number) => void;
  readonly onPinNotifToSession: (itemId: number, sessionId: number) => void;
  readonly onJumpToSession: (sessionId: number) => void;
}

type GithubSubTab = 'outbound' | 'inbound' | 'actions' | 'repos' | 'notifications';

interface ParsedCheck {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string;
}

function parseChecks(raw: string | null): ParsedCheck[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((c) => ({
        name: String(c.name ?? 'check'),
        status: String(c.status ?? 'COMPLETED'),
        conclusion: String(c.conclusion ?? c.status ?? ''),
      }));
  } catch {
    return [];
  }
}

interface ParsedThread {
  readonly file: string;
  readonly line: number;
  readonly author: string;
  readonly body: string;
}

function parseThreads(raw: string | null): ParsedThread[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((t) => ({
        file: String(t.file ?? t.path ?? 'diff'),
        line: Number(t.line ?? 0) || 1,
        author: String(t.author ?? 'reviewer'),
        body: String(t.body ?? ''),
      }))
      .filter((t) => Boolean(t.body));
  } catch {
    return [];
  }
}

function reviewTone(decision: string): string {
  if (decision === 'approved') return 'var(--status-good)';
  if (decision === 'changes_requested') return 'var(--status-critical)';
  if (decision === 'commented') return 'var(--status-info)';
  return 'var(--status-warning)';
}

function reviewLabel(decision: string): string {
  if (decision === 'approved') return 'Approved';
  if (decision === 'changes_requested') return 'Changes requested';
  if (decision === 'commented') return 'Commented';
  return 'Review required';
}

export function GithubCockpitView({
  prs,
  repositories,
  notifications,
  discoveredRepos,
  prDetailById = {},
  actionsRuns = [],
  activeActionDetail = null,
  workflowDispatches = [],
  activeActionArtifacts = [],
  activeSessionId,
  busy,
  syncing,
  onSyncCockpit,
  onToggleWatchRepo,
  onDiscoverRepos,
  onRegisterRepo,
  onOpenPrInWorkbench,
  onInspectPr,
  onOpenDoctor,
  onSubmitPrReview,
  onMergePr,
  onRerunChecks,
  onTogglePrDraft,
  onReplyPrThread,
  onSubmitBatchedReview,
  onResolvePrThread,
  onUpdatePrBranch,
  onFixAllPrThreads,
  onPlanPrAutoFix,
  latestVerifyStatus = null,
  onListActionsRuns,
  onInspectActionJob,
  onCancelActionRun,
  onDispatchWorkflow,
  onMergePrTrain,
  onCascadeRebasePrStack,
  onSyncPrProof,
  onSendCiLogToAgent,
  onJumpToCodeFile,
  onStartSessionFromNotif,
  onPinNotifToSession,
  onJumpToSession,
}: GithubCockpitViewProps) {
  const [subTab, setSubTab] = useState<GithubSubTab>('outbound');
  const [repoFilter, setRepoFilter] = useState<string>('all');
  const [reviewingPrId, setReviewingPrId] = useState<number | null>(null);
  const [threadsPrId, setThreadsPrId] = useState<number | null>(null);
  const [inspectedPrId, setInspectedPrId] = useState<number | null>(null);
  const [actionsRepoSlug, setActionsRepoSlug] = useState<string>('');
  const [reviewEvent, setReviewEvent] = useState<'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT'>('APPROVE');
  const [reviewBody, setReviewBody] = useState('');
  const [mergeMethodByPr, setMergeMethodByPr] = useState<Record<number, 'squash' | 'merge' | 'rebase'>>({});

  // Wave 76: Per-PR Self-Healing Autopilot & Stacked PR Graph
  const [autopilotByPr, setAutopilotByPr] = useState<Record<string, boolean>>(() => loadAutopilotPrMap());
  const [showStackGraph, setShowStackGraph] = useState(false);

  const togglePrAutopilot = (repoSlug: string, prNumber: number) => {
    const key = `${repoSlug}#${prNumber}`;
    setAutopilotByPr((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveAutopilotPrMap(next);
      return next;
    });
  };

  const watchedRepos = useMemo(() => repositories.filter((r) => Boolean(r.watched)), [repositories]);
  const repoById = useMemo(() => new Map(repositories.map((r) => [String(r.id), r])), [repositories]);

  const filteredPrs = useMemo(() => {
    if (repoFilter === 'all') return prs;
    const selectedRepo = repoById.get(repoFilter);
    return prs.filter((p) => {
      if (selectedRepo && p.repository_id === selectedRepo.id) return true;
      if (selectedRepo && p.repo_slug.toLowerCase() === selectedRepo.slug.toLowerCase()) return true;
      if (selectedRepo?.remote_url && selectedRepo.remote_url.toLowerCase().includes(p.repo_slug.toLowerCase())) return true;
      return p.repo_slug === repoFilter;
    });
  }, [prs, repoFilter, repoById]);

  const outboundPrs = useMemo(() => filteredPrs.filter((p) => p.direction === 'outbound'), [filteredPrs]);
  const inboundPrs = useMemo(() => filteredPrs.filter((p) => p.direction === 'inbound'), [filteredPrs]);
  const failingCiCount = useMemo(
    () => prs.filter((p) => p.state === 'open' && (p.ci_status === 'failing' || (p.unresolved_comments ?? 0) > 0)).length,
    [prs],
  );
  const unreadNotifs = useMemo(
    () => notifications.filter((n) => n.status === 'unread' || n.status === 'open'),
    [notifications],
  );

  const activePrList = subTab === 'inbound' ? inboundPrs : outboundPrs;
  const defaultRepoId = watchedRepos[0]?.id ?? repositories[0]?.id ?? 1;

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px' }}>
      <div className="tk-page-frame">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <strong style={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.02em', color: 'var(--ink)' }}>GitHub Cockpit</strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            PRs, reviews, CI &amp; merges
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <div className="tk-toolbar-select" style={{ width: 184 }}>
            <Select
              label="Repository filter"
              labelHidden
              value={repoFilter}
              onValueChange={(v) => setRepoFilter(String(v))}
              options={[
                { value: 'all', label: `All watched repos (${watchedRepos.length})` },
                ...repositories.map((r) => ({ value: String(r.id), label: r.name })),
              ]}
            />
          </div>
          <button
            type="button"
            className="tk-btn-secondary"
            disabled={busy || syncing}
            onClick={onSyncCockpit}
          >
            <UiIcon name="refresh" size={11} />
            <span>{syncing ? 'Syncing…' : 'Sync GitHub'}</span>
          </button>
        </div>
      </div>

      {/* Compact Inline Metric-Filter Strip (Wave 106) */}
      <div className="tk-metric-strip" role="region" aria-label="GitHub Cockpit summary">
        <button
          type="button"
          className="tk-metric-pill"
          data-active={subTab === 'outbound' ? 'true' : undefined}
          onClick={() => setSubTab('outbound')}
        >
          <span>My Open PRs</span>
          <strong className="tk-num">{outboundPrs.filter((p) => p.state === 'open').length}</strong>
        </button>
        <button
          type="button"
          className="tk-metric-pill"
          data-active={subTab === 'inbound' ? 'true' : undefined}
          onClick={() => setSubTab('inbound')}
        >
          <span>Review Queue</span>
          <strong className="tk-num">{inboundPrs.filter((p) => p.state === 'open').length}</strong>
        </button>
        <div className="tk-metric-pill">
          <span
            className="tk-dot"
            style={{ background: failingCiCount > 0 ? 'var(--status-warning)' : 'var(--status-good)' }}
          />
          <span>Needs Attention</span>
          <strong className="tk-num" style={{ color: failingCiCount > 0 ? 'var(--status-warning)' : 'var(--ink)' }}>
            {failingCiCount}
          </strong>
        </div>
        <button
          type="button"
          className="tk-metric-pill"
          data-active={subTab === 'notifications' ? 'true' : undefined}
          onClick={() => setSubTab('notifications')}
        >
          <span>Watched Repos</span>
          <strong className="tk-num">{watchedRepos.length}</strong>
          {unreadNotifs.length > 0 && (
            <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--status-critical)' }}>
              · {unreadNotifs.length} alert{unreadNotifs.length === 1 ? '' : 's'}
            </span>
          )}
        </button>
      </div>

      {/* Crisp Underline Sub-Tab Strip */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', borderBottom: '1px solid var(--line)' }}>
        <div className="tk-underline-tabs">
          {(
            [
              ['outbound', `My PRs (${outboundPrs.length})`],
              ['inbound', `Review Queue (${inboundPrs.length})`],
              ['actions', `Actions & Logs${actionsRuns.length > 0 ? ` (${actionsRuns.length})` : ''}`],
              ['repos', `Watched Repos (${watchedRepos.length}/${repositories.length})`],
              ['notifications', `Notifications (${notifications.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="tk-underline-tab tk-num"
              data-active={subTab === id ? 'true' : undefined}
              onClick={() => {
                setSubTab(id);
                if (id === 'actions' && actionsRuns.length === 0 && onListActionsRuns) {
                  const targetRepo = watchedRepos[0] ?? repositories[0];
                  if (targetRepo) {
                    const slug = actionsRepoSlug || (targetRepo.slug.includes('/') ? targetRepo.slug : `rbaljinder/${targetRepo.slug}`);
                    setActionsRepoSlug(slug);
                    onListActionsRuns(targetRepo.id, slug);
                  }
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1 & 2: MY PRS (OUTBOUND) / REVIEW QUEUE (INBOUND) */}
      {(subTab === 'outbound' || subTab === 'inbound') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(() => {
            const openList = activePrList.filter((p) => p.state !== 'merged' && p.state !== 'closed');
            if (openList.length < 2) return null;
            const byHead = new Map(openList.map((p) => [`${p.repo_slug}::${p.head_branch}`, p]));
            const readyList = openList.filter(p => !mergeBlocker(p, latestVerifyStatus));
            return (
              <div
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, fontWeight: 600, color: 'var(--ink-muted)' }}>
                    PR DEPENDENCY TRAIN
                  </span>
                  {openList.map((p, idx) => {
                    const parent = byHead.get(`${p.repo_slug}::${p.base_branch}`);
                    const ready = readyList.some((r) => r.id === p.id);
                    return (
                      <span
                        key={p.id}
                        className="tk-gh-train-pill"
                        data-ready={ready ? 'true' : 'false'}
                        title={parent ? `Stacked on #${parent.pr_number} (${parent.head_branch})` : `${p.head_branch} -> ${p.base_branch}`}
                      >
                        {idx > 0 && parent ? `↳ ` : ''}#{p.pr_number} ({ready ? 'READY' : 'GATED'})
                      </span>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => setShowStackGraph((v) => !v)}
                    title="Inspect parent -> child stacked PR dependency graph"
                  >
                    {showStackGraph ? 'Hide Stack Graph' : 'Stack Graph'}
                  </button>
                  {onCascadeRebasePrStack && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy || openList.length === 0}
                      onClick={() => onCascadeRebasePrStack(defaultRepoId, openList.map((p) => p.id), true)}
                      title="Dry-run topological cascade rebase across open stacked PR branches"
                    >
                      Cascade Rebase
                    </button>
                  )}
                  {onMergePrTrain && (
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ fontSize: 11, padding: '3px 9px' }}
                      disabled={busy || readyList.length !== openList.length}
                      onClick={() => {
                        const names = readyList.map(p => `${p.repo_slug} #${p.pr_number} → ${p.base_branch}`).join('\n');
                        if (window.confirm(`Squash and merge this train after live GitHub checks?\n${names}`)) {
                          onMergePrTrain(defaultRepoId, readyList.map(p => p.id),
                            JSON.stringify(Object.fromEntries(readyList.map(p => [p.id, checkedHead(p)]))));
                        }
                      }}
                      title="Merge ready PRs in topological dependency order"
                    >
                      Merge Train ({readyList.length}/{openList.length} ready)
                    </button>
                  )}
                </div>
                {showStackGraph && (
                  <div
                    style={{
                      width: '100%',
                      borderTop: '1px solid var(--line)',
                      paddingTop: 8,
                      marginTop: 4,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    {buildClientStackedPrGraph(openList, latestVerifyStatus).map((node) => (
                      <div
                        key={node.pr.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '5px 8px',
                          paddingLeft: 8 + node.depth * 18,
                          borderRadius: 7,
                          border: '1px solid var(--line)',
                          background: 'var(--surface)',
                          fontSize: 11,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                          <span
                            className="tk-dot"
                            style={{ background: node.ready ? 'var(--status-good)' : 'var(--status-warning)' }}
                          />
                          <span style={{ fontFamily: 'var(--mono)', fontWeight: 600 }}>
                            {node.parentPrNumber ? `↳ #${node.pr.pr_number}` : `#${node.pr.pr_number}`}
                          </span>
                          <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                            {node.pr.base_branch} ← {node.pr.head_branch}
                          </span>
                        </div>
                        <span
                          style={{
                            fontFamily: 'var(--mono)',
                            fontSize: 10,
                            color: node.ready ? 'var(--status-good)' : 'var(--status-warning)',
                          }}
                        >
                          {node.ready ? 'READY' : `GATED · ${node.blockedReason ?? 'Pending'}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {activePrList.length === 0 ? (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                padding: '20px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <strong style={{ fontSize: 13 }}>
                  No {subTab === 'inbound' ? 'inbound review requests' : 'open pull requests'} synced yet
                </strong>
                <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
                  Click <strong>Sync GitHub</strong> to pull PRs &amp; CI checks from watched repos. If unauthenticated, run <code>gh auth login</code> or set <code>GITHUB_TOKEN</code>.
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {onOpenDoctor && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={onOpenDoctor}
                  >
                    Check gh in Doctor
                  </button>
                )}
                <button
                  type="button"
                  className="tk-primary-cta"
                  disabled={busy}
                  onClick={onSyncCockpit}
                >
                  Sync GitHub Now
                </button>
              </div>
            </div>
          ) : (
            activePrList.map((pr) => {
              const checks = parseChecks(pr.checks_json);
              const threads = parseThreads(pr.threads_json);
              const isReviewOpen = reviewingPrId === pr.id;
              const isThreadsOpen = threadsPrId === pr.id;
              const mergeMethod = mergeMethodByPr[pr.id] ?? 'squash';
              const isMerged = pr.state === 'merged';
              const blocker = mergeBlocker(pr, latestVerifyStatus);
              const unresolved = pr.unresolved_comments ?? threads.length;
              const isCiFailing = ['failing', 'failure', 'error', 'timed_out'].includes(
                String(pr.ci_status || '').toLowerCase(),
              );

              return (
                <div
                  key={pr.id}
                  className={inspectedPrId === pr.id ? 'tk-pr-inspecting' : undefined}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    background: 'var(--surface)',
                    boxShadow: 'var(--tk-shadow-sm)',
                    overflow: 'hidden',
                    padding: '13px 15px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  {/* Zone 1: Eyebrow metadata + Primary CTAs */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', minWidth: 0 }}>
                      <span
                        className="tk-dot"
                        style={{ background: ciToneColor(pr.ci_status) }}
                        title={`CI: ${pr.ci_status}`}
                      />
                      <span style={{ fontSize: 11.5, fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--ink-muted)' }}>
                        {pr.repo_slug}#{pr.pr_number}
                      </span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--mono)',
                          fontWeight: 500,
                          padding: '1px 6px',
                          borderRadius: 5,
                          background: isMerged
                            ? 'color-mix(in srgb, var(--accent) 10%, var(--surface))'
                            : `color-mix(in srgb, ${reviewTone(pr.review_decision)} 10%, var(--surface))`,
                          color: isMerged ? 'var(--accent)' : reviewTone(pr.review_decision),
                        }}
                      >
                        {isMerged ? 'Merged' : reviewLabel(pr.review_decision)}
                      </span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--mono)',
                          fontWeight: 500,
                          padding: '1px 6px',
                          borderRadius: 5,
                          background: `color-mix(in srgb, ${ciToneColor(pr.ci_status)} 10%, var(--surface))`,
                          color: ciToneColor(pr.ci_status),
                        }}
                      >
                        CI: {pr.ci_status}
                      </span>
                    </div>

                    {/* Primary Action Cluster */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flexShrink: 0 }}>
                      {!isMerged && isCiFailing && (
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          style={{
                            borderRadius: 6,
                            padding: '0 10px',
                            border: '1px solid color-mix(in srgb, var(--status-critical) 42%, var(--line))',
                            background: 'color-mix(in srgb, var(--status-critical) 10%, transparent)',
                            color: 'var(--status-critical)',
                            fontWeight: 600,
                          }}
                          disabled={busy}
                          onClick={() => onOpenPrInWorkbench(pr.id, 'fix_ci')}
                          title="Check out PR worktree, attach failing GitHub Actions logs, and launch CI-fix prompt"
                        >
                          Fix Failing CI
                        </button>
                      )}
                      {!isMerged && (
                        <button
                          type="button"
                          className="tk-gh-review-btn"
                          disabled={busy}
                          onClick={() => onOpenPrInWorkbench(pr.id, 'review')}
                          title="Check out PR worktree and start a grounded agent review against the PR diff & threads"
                        >
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="4.5" cy="3.5" r="1.75" />
                            <circle cx="4.5" cy="12.5" r="1.75" />
                            <circle cx="11.5" cy="5.5" r="1.75" />
                            <path d="M4.5 5.25v5.5M11.5 7.25v1.25a3 3 0 0 1-3 3H6.25" />
                          </svg>
                          <span>Review with Agent</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => onOpenPrInWorkbench(pr.id, 'open')}
                        title="Check out PR worktree and open diff + chat session in Taksal"
                      >
                        Worktree
                      </button>

                      {onInspectPr && (
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          disabled={busy}
                          onClick={() => {
                            if (inspectedPrId === pr.id) {
                              setInspectedPrId(null);
                            } else {
                              setInspectedPrId(pr.id);
                              onInspectPr(pr.id);
                            }
                          }}
                          title="Inspect PR description, commits, unified diff & review threads without creating a worktree"
                        >
                          {inspectedPrId === pr.id ? 'Hide PR' : 'Inspect'}
                        </button>
                      )}

                      {!isMerged && (
                        <>
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            disabled={busy}
                            onClick={() => {
                              if (isReviewOpen) {
                                setReviewingPrId(null);
                              } else {
                                setReviewingPrId(pr.id);
                                setReviewEvent(subTab === 'inbound' ? 'APPROVE' : 'COMMENT');
                                setReviewBody('');
                              }
                            }}
                          >
                            {isReviewOpen ? 'Close Review' : 'Review'}
                          </button>

                          {blocker ? (
                            <button type="button" className="tk-btn-secondary" disabled={busy}
                              onClick={() => {
                                if (unresolved && threads.length) setThreadsPrId(isThreadsOpen ? null : pr.id);
                                else if (isCiFailing && onInspectPr) {
                                  setInspectedPrId(pr.id);
                                  onInspectPr(pr.id);
                                } else onSyncCockpit();
                              }}>{blocker}{!unresolved && !isCiFailing ? ' · Sync' : ''}</button>
                          ) : (
                            <button type="button" className="tk-primary-cta" disabled={busy}
                              onClick={() => {
                                const head = checkedHead(pr);
                                if (window.confirm(`${mergeMethod} ${pr.repo_slug} #${pr.pr_number} from ${pr.head_branch} (${head.slice(0, 8)}) into ${pr.base_branch}? GitHub checks will run again before submission.`)) {
                                  onMergePr(pr.id, mergeMethod, head);
                                }
                              }}>Merge…</button>
                          )}
                        </>
                      )}

                      {pr.pr_url && (
                        <a
                          href={pr.pr_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tk-ghost tk-ghost-sm"
                          title="Open on GitHub"
                          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          <UiIcon name="external" size={11} />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Prominent Title & Branch/Diff Metadata */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <strong style={{ fontSize: 14.5, fontWeight: 620, letterSpacing: '-0.016em', lineHeight: 1.32, color: 'var(--ink)' }}>
                      {pr.title}
                    </strong>

                    <div
                      className="tk-num"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                        fontSize: 11.5,
                        color: 'var(--ink-muted)',
                        fontFamily: 'var(--mono)',
                      }}
                    >
                      <span>@{pr.author}</span>
                      <span>·</span>
                      <span>
                        {pr.head_branch} → {pr.base_branch}
                      </span>
                      <span>·</span>
                      <span>
                        <span style={{ color: 'var(--status-good)' }}>+{pr.additions ?? 0}</span>{' '}
                        <span style={{ color: 'var(--status-critical)' }}>-{pr.deletions ?? 0}</span> ({pr.changed_files ?? 0} files)
                      </span>
                      {unresolved > 0 && (
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-xs tk-num"
                          style={{ padding: '0 6px', color: 'var(--status-warning)', fontWeight: 600, fontSize: 11 }}
                          onClick={() => setThreadsPrId(isThreadsOpen ? null : pr.id)}
                          title={threads.length > 0 ? 'Click to expand inline PR review comments' : undefined}
                        >
                          {unresolved} unresolved comment{unresolved === 1 ? '' : 's'}
                          {threads.length > 0 ? (isThreadsOpen ? ' ▾' : ' ▸') : ''}
                        </button>
                      )}
                    </div>
                  </div>

                  {isThreadsOpen && threads.length > 0 && (
                    <div
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--raised)',
                        overflow: 'hidden',
                      }}
                    >
                      {threads.map((th, idx) => (
                        <div
                          key={`${pr.id}-th-${idx}`}
                          style={{
                            padding: '7px 10px',
                            borderBottom: idx < threads.length - 1 ? '1px solid var(--line)' : undefined,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                            fontSize: 11.5,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--mono)', fontSize: 11 }}>
                            <span style={{ color: 'var(--accent)' }}>
                              {th.file}:{th.line}
                            </span>
                            <span style={{ color: 'var(--ink-muted)' }}>@{th.author}</span>
                          </div>
                          <div style={{ color: 'var(--ink)' }}>{th.body}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Zone 2: Checks + Secondary Utility Controls */}
                  {(checks.length > 0 || !isMerged) && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        paddingTop: 7,
                        borderTop: '1px solid color-mix(in srgb, var(--line) 65%, transparent)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        {checks.slice(0, 6).map((chk, i) => {
                          const upper = chk.conclusion.toUpperCase();
                          const fail = ['FAILURE', 'FAILED', 'FAILING', 'ERROR', 'TIMED_OUT', 'CANCELLED'].includes(upper);
                          const pass = ['SUCCESS', 'PASSED', 'PASSING', 'NEUTRAL', 'SKIPPED'].includes(upper);
                          return (
                            <button
                              key={`${pr.id}-chk-${i}`}
                              type="button"
                              onClick={() => {
                                setSubTab('actions');
                                setActionsRepoSlug(pr.repo_slug);
                                onListActionsRuns?.(pr.repository_id ?? defaultRepoId, pr.repo_slug, pr.head_branch);
                              }}
                              title={`Inspect Actions logs for "${chk.name}" (${pr.head_branch})`}
                              style={{
                                fontSize: 10.5,
                                fontFamily: 'var(--mono)',
                                padding: '2px 6px',
                                borderRadius: 4,
                                border: '1px solid var(--line)',
                                background: 'var(--raised)',
                                cursor: 'pointer',
                                color: fail ? 'var(--status-critical)' : pass ? 'var(--status-good)' : 'var(--status-warning)',
                              }}
                            >
                              {fail ? '×' : pass ? '✓' : '•'} {chk.name}
                            </button>
                          );
                        })}
                      </div>

                      {!isMerged && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
                          {onFixAllPrThreads && (pr.unresolved_comments ?? 0) > 0 && (
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-sm"
                              style={{ color: 'var(--accent)', fontWeight: 600 }}
                              disabled={busy}
                              onClick={() => onFixAllPrThreads(pr.id)}
                              title="Send all unresolved review threads on this PR to the active agent"
                            >
                              Fix Threads ({pr.unresolved_comments})
                            </button>
                          )}
                          {onPlanPrAutoFix && (pr.unresolved_comments ?? 0) > 0 && (
                            <button
                              type="button"
                              className="tk-subtle-accent-btn"
                              style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
                              disabled={busy}
                              onClick={() => onPlanPrAutoFix(pr)}
                              title="Classify unresolved PR review threads (security/bugs vs questions) and build a test-gated Bugbot fix plan"
                            >
                              Bugbot Plan
                            </button>
                          )}
                          {(() => {
                            const apKey = `${pr.repo_slug}#${pr.pr_number}`;
                            const apOn = Boolean(autopilotByPr[apKey]);
                            const needsHeal = pr.ci_status === 'failing' || (pr.unresolved_comments ?? 0) > 0;
                            return (
                              <>
                                <button
                                  type="button"
                                  className="tk-ghost tk-ghost-sm"
                                  style={{
                                    height: 22,
                                    padding: '0 8px',
                                    fontSize: 10.5,
                                    color: apOn ? 'var(--status-good)' : 'var(--ink-muted)',
                                    borderColor: apOn ? 'color-mix(in srgb, var(--status-good) 45%, var(--line))' : undefined,
                                    fontWeight: apOn ? 600 : 500,
                                  }}
                                  onClick={() => togglePrAutopilot(pr.repo_slug, pr.pr_number)}
                                  title="Toggle Self-Healing PR Autopilot (watches CI failures & unresolved review comments)"
                                >
                                  {apOn ? '● Autopilot: On' : 'Autopilot'}
                                </button>
                                {apOn && needsHeal && onSendCiLogToAgent && (
                                  <button
                                    type="button"
                                    className="tk-subtle-accent-btn"
                                    style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
                                    disabled={busy}
                                    onClick={() => onSendCiLogToAgent(buildAutopilotHealingPrompt(pr))}
                                    title="Load self-healing CI + review fix prompt into active session composer"
                                  >
                                    Heal Now →
                                  </button>
                                )}
                              </>
                            );
                          })()}
                          <details className="tk-pr-more-menu">
                            <summary
                              className="tk-ghost tk-ghost-sm"
                              title="More PR actions (Update PR Body, Draft, Update Branch, Re-run CI)"
                              aria-label={`More actions for ${pr.repo_slug}#${pr.pr_number}`}
                            >
                              <UiIcon name="more" size={13} />
                            </summary>
                            <div className="tk-popover-menu" style={{ minWidth: 168 }}>
                              {onSyncPrProof && (
                                <button
                                  type="button"
                                  className="tk-popover-item"
                                  disabled={busy}
                                  onClick={(e) => {
                                    (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                                    onSyncPrProof(pr.id);
                                  }}
                                >
                                  <span>Update PR Body</span>
                                </button>
                              )}
                              {onTogglePrDraft && (
                                <button
                                  type="button"
                                  className="tk-popover-item"
                                  disabled={busy}
                                  onClick={(e) => {
                                    (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                                    onTogglePrDraft(pr.id);
                                  }}
                                >
                                  <span>{pr.state === 'draft' ? 'Mark Ready for Review' : 'Convert to Draft'}</span>
                                </button>
                              )}
                              {onUpdatePrBranch && (
                                <button
                                  type="button"
                                  className="tk-popover-item"
                                  disabled={busy}
                                  onClick={(e) => {
                                    (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                                    onUpdatePrBranch(pr.id);
                                  }}
                                >
                                  <span>Update Branch</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="tk-popover-item"
                                disabled={busy}
                                onClick={(e) => {
                                  (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                                  onRerunChecks(pr.id);
                                }}
                              >
                                <span>Re-run CI Checks</span>
                              </button>
                            </div>
                          </details>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Pre-Merge Gate Strip (GitHub CI + Review Decision + Unresolved Threads + Taksal SPEC Verify) */}
                  {!isMerged && (() => {
                    const ciOk = pr.ci_status === 'passing';
                    const revOk = pr.review_decision === 'approved';
                    const thOk = pr.unresolved_comments === 0;
                    const readyOk = pr.state === 'open';
                    const gateItems = [
                      { label: 'CI', ok: ciOk, detail: pr.ci_status || 'none' },
                      { label: 'Review', ok: revOk, detail: pr.review_decision.replace(/_/g, ' ') },
                      { label: 'Threads', ok: thOk, detail: thOk ? '0 open' : pr.unresolved_comments == null ? 'unknown' : `${pr.unresolved_comments} open` },
                      { label: 'Head', ok: readyOk && !!checkedHead(pr), detail: readyOk ? checkedHead(pr).slice(0, 8) || 'sync required' : pr.state },
                      ...(latestVerifyStatus
                        ? [{ label: 'Taksal Verify', ok: latestVerifyStatus === 'passed', detail: latestVerifyStatus }]
                        : []),
                    ];
                    const allGreen = !blocker;
                    return (
                      <div
                        className="tk-gh-gate"
                        data-ready={allGreen ? 'true' : 'false'}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            color: allGreen ? 'var(--status-good)' : 'var(--status-warning)',
                            fontSize: 10.5,
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                          }}
                        >
                          <span className="tk-dot" style={{ background: allGreen ? 'var(--status-good)' : 'var(--status-warning)' }} />
                          {allGreen ? 'Pre-Merge Gate · Ready' : 'Pre-Merge Gate'}
                        </span>
                        {gateItems.map((g) => (
                          <span
                            key={g.label}
                            style={{
                              fontFamily: 'var(--mono)',
                              fontSize: 10.5,
                              color: 'var(--ink-muted)',
                            }}
                          >
                            <span style={{ color: g.ok ? 'var(--status-good)' : 'var(--status-warning)', fontWeight: 600 }}>
                              {g.ok ? '✓' : '·'}
                            </span>{' '}
                            {g.label}: <span style={{ color: g.ok ? 'var(--ink)' : 'var(--status-warning)' }}>{g.detail}</span>
                          </span>
                        ))}
                      </div>
                    );
                  })()}

                  {/* Zero-Worktree PR Inspector Drawer (extracted Wave 90) */}
                  {inspectedPrId === pr.id && (
                    <GithubPrInspectorDrawer
                      key={pr.id}
                      pr={pr}
                      detail={prDetailById[pr.id]}
                      fallbackThreads={threads}
                      busy={busy}
                      reviewEvent={reviewEvent}
                      reviewBody={reviewBody}
                      onResolvePrThread={onResolvePrThread}
                      onJumpToCodeFile={onJumpToCodeFile}
                      onReplyPrThread={onReplyPrThread}
                      onSubmitBatchedReview={onSubmitBatchedReview}
                    />
                  )}

                  {/* Inline Review & Merge Strategy Drawer */}
                  {isReviewOpen && (
                    <form
                      style={{
                        borderTop: '1px solid var(--line)',
                        paddingTop: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        onSubmitPrReview(pr.id, reviewEvent, reviewBody.trim());
                        setReviewingPrId(null);
                        setReviewBody('');
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                        <div className="tk-seg-track">
                          {(
                            [
                              ['APPROVE', 'Approve'],
                              ['REQUEST_CHANGES', 'Request Changes'],
                              ['COMMENT', 'Comment'],
                            ] as const
                          ).map(([ev, label]) => (
                            <button
                              key={ev}
                              type="button"
                              className="tk-seg"
                              data-active={reviewEvent === ev ? 'true' : undefined}
                              onClick={() => setReviewEvent(ev)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div style={{ width: 170 }}>
                          <Select
                            label="Merge method"
                            value={mergeMethod}
                            onValueChange={(v) =>
                              setMergeMethodByPr((prev) => ({
                                ...prev,
                                [pr.id]: v as 'squash' | 'merge' | 'rebase',
                              }))
                            }
                            options={[
                              { value: 'squash', label: 'Squash & merge' },
                              { value: 'merge', label: 'Merge commit' },
                              { value: 'rebase', label: 'Rebase & merge' },
                            ]}
                          />
                        </div>
                      </div>
                      <TextArea
                        label="Review summary"
                        value={reviewBody}
                        onValueChange={setReviewBody}
                        rows={2}
                        placeholder="Looks solid — verified diff hygiene, viewport screenshots, and unit tests."
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          onClick={() => setReviewingPrId(null)}
                        >
                          Cancel
                        </button>
                        <button type="submit" className="tk-primary-cta" disabled={busy}>
                          Post {reviewEvent === 'APPROVE' ? 'Approval' : reviewEvent === 'REQUEST_CHANGES' ? 'Changes Requested' : 'Comment'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: WATCHED REPOSITORIES PICKER (extracted Wave 90) */}
      {subTab === 'repos' && (
        <GithubReposTab
          repositories={repositories}
          prs={prs}
          discoveredRepos={discoveredRepos}
          busy={busy}
          onToggleWatchRepo={onToggleWatchRepo}
          onDiscoverRepos={onDiscoverRepos}
          onRegisterRepo={onRegisterRepo}
        />
      )}

      {/* TAB 4: GITHUB NOTIFICATIONS & ACTIONS (extracted Wave 90) */}
      {subTab === 'notifications' && (
        <GithubNotificationsTab
          notifications={notifications}
          busy={busy}
          defaultRepoId={defaultRepoId}
          activeSessionId={activeSessionId}
          onJumpToSession={onJumpToSession}
          onStartSessionFromNotif={onStartSessionFromNotif}
          onPinNotifToSession={onPinNotifToSession}
        />
      )}

      {/* TAB 5: FIRST-CLASS GITHUB ACTIONS & STEP LOGS VIEWER (extracted Wave 90) */}
      {subTab === 'actions' && (
        <GithubActionsTab
          actionsRepoSlug={actionsRepoSlug}
          onChangeActionsRepoSlug={setActionsRepoSlug}
          watchedRepos={watchedRepos}
          repositories={repositories}
          defaultRepoId={defaultRepoId}
          busy={busy}
          actionsRuns={actionsRuns}
          activeActionDetail={activeActionDetail}
          workflowDispatches={workflowDispatches}
          activeActionArtifacts={activeActionArtifacts}
          onListActionsRuns={onListActionsRuns}
          onInspectActionJob={onInspectActionJob}
          onCancelActionRun={onCancelActionRun}
          onDispatchWorkflow={onDispatchWorkflow}
          onJumpToCodeFile={onJumpToCodeFile}
          onSendCiLogToAgent={onSendCiLogToAgent}
        />
      )}
      </div>
    </div>
  );
}
