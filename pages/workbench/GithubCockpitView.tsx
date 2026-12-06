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
import { Select, TextArea, TextField } from '@mistriwork/mistri/page';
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

export interface GithubCockpitViewProps {
  readonly prs: readonly GithubPrRow[];
  readonly repositories: readonly GithubRepoRow[];
  readonly notifications: readonly GithubExternalNotifRow[];
  readonly discoveredRepos: readonly DiscoveredGithubRepoEntry[];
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
  readonly onOpenPrInWorkbench: (prId: number) => void;
  readonly onSubmitPrReview: (prId: number, event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT', body: string) => void;
  readonly onMergePr: (prId: number, method: 'squash' | 'merge' | 'rebase') => void;
  readonly onRerunChecks: (prId: number) => void;
  readonly onStartSessionFromNotif: (itemId: number, repositoryId: number) => void;
  readonly onPinNotifToSession: (itemId: number, sessionId: number) => void;
  readonly onJumpToSession: (sessionId: number) => void;
}

type GithubSubTab = 'outbound' | 'inbound' | 'repos' | 'notifications';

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
  activeSessionId,
  busy,
  syncing,
  onSyncCockpit,
  onToggleWatchRepo,
  onDiscoverRepos,
  onRegisterRepo,
  onOpenPrInWorkbench,
  onSubmitPrReview,
  onMergePr,
  onRerunChecks,
  onStartSessionFromNotif,
  onPinNotifToSession,
  onJumpToSession,
}: GithubCockpitViewProps) {
  const [subTab, setSubTab] = useState<GithubSubTab>('outbound');
  const [repoFilter, setRepoFilter] = useState<string>('all');
  const [reviewingPrId, setReviewingPrId] = useState<number | null>(null);
  const [threadsPrId, setThreadsPrId] = useState<number | null>(null);
  const [reviewEvent, setReviewEvent] = useState<'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT'>('APPROVE');
  const [reviewBody, setReviewBody] = useState('');
  const [mergeMethodByPr, setMergeMethodByPr] = useState<Record<number, 'squash' | 'merge' | 'rebase'>>({});

  // Repo discovery / manual add state
  const [discoverOwner, setDiscoverOwner] = useState('');
  const [manualSlug, setManualSlug] = useState('');
  const [manualBranch, setManualBranch] = useState('main');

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
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 14 }}>GitHub PR &amp; Review Cockpit</strong>
          <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--ink-muted)' }}>
            Watched repositories, outbound PRs, inbound review queue, inline reviews, CI re-runs &amp; merges without leaving Taksal
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 200 }}>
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
            className="tk-primary-cta"
            disabled={busy || syncing}
            onClick={onSyncCockpit}
          >
            <UiIcon name="refresh" size={12} />
            <span>{syncing ? 'Syncing…' : 'Sync GitHub'}</span>
          </button>
        </div>
      </div>

      {/* Compact Metrics Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {[
          { label: 'My Open PRs', value: String(outboundPrs.filter((p) => p.state === 'open').length), tone: 'var(--ink)' },
          {
            label: 'Review Queue (In)',
            value: String(inboundPrs.filter((p) => p.state === 'open').length),
            tone: inboundPrs.some((p) => p.state === 'open') ? 'var(--accent)' : 'var(--ink)',
          },
          {
            label: 'Needs Attention (CI / Threads)',
            value: String(failingCiCount),
            tone: failingCiCount > 0 ? 'var(--status-warning)' : 'var(--status-good)',
          },
          {
            label: 'Watched Repos / Inbox',
            value: `${watchedRepos.length} · ${unreadNotifs.length} alerts`,
            tone: 'var(--status-good)',
          },
        ].map((stat) => (
          <div
            key={stat.label}
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              padding: '9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{stat.label}</span>
            <strong className="tk-num" style={{ fontSize: 15, fontFamily: 'var(--mono)', color: stat.tone }}>
              {stat.value}
            </strong>
          </div>
        ))}
      </div>

      {/* Sub-tab Strip */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="tk-seg-track">
          {(
            [
              ['outbound', `My PRs (${outboundPrs.length})`],
              ['inbound', `Review Queue (${inboundPrs.length})`],
              ['repos', `Watched Repos (${watchedRepos.length}/${repositories.length})`],
              ['notifications', `Notifications (${notifications.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="tk-seg tk-num"
              data-active={subTab === id ? 'true' : undefined}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1 & 2: MY PRS (OUTBOUND) / REVIEW QUEUE (INBOUND) */}
      {(subTab === 'outbound' || subTab === 'inbound') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {activePrList.length === 0 ? (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                padding: '24px 18px',
                color: 'var(--ink-muted)',
                fontSize: 12.5,
              }}
            >
              No {subTab === 'inbound' ? 'inbound review requests' : 'outbound pull requests'} matched. Click <strong>Sync GitHub</strong> or enable watching on additional repositories.
            </div>
          ) : (
            activePrList.map((pr) => {
              const checks = parseChecks(pr.checks_json);
              const threads = parseThreads(pr.threads_json);
              const isReviewOpen = reviewingPrId === pr.id;
              const isThreadsOpen = threadsPrId === pr.id;
              const mergeMethod = mergeMethodByPr[pr.id] ?? 'squash';
              const isMerged = pr.state === 'merged';
              const unresolved = pr.unresolved_comments ?? threads.length;

              return (
                <div
                  key={pr.id}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--surface)',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0, flex: '1 1 360px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <span
                          className="tk-dot"
                          style={{ background: ciToneColor(pr.ci_status) }}
                          title={`CI: ${pr.ci_status}`}
                        />
                        <span style={{ fontSize: 11.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                          {pr.repo_slug}#{pr.pr_number}
                        </span>
                        <strong style={{ fontSize: 13 }}>{pr.title}</strong>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontFamily: 'var(--mono)',
                            padding: '1px 6px',
                            borderRadius: 4,
                            border: '1px solid var(--line)',
                            color: isMerged ? 'var(--accent)' : reviewTone(pr.review_decision),
                          }}
                        >
                          {isMerged ? 'Merged' : reviewLabel(pr.review_decision)}
                        </span>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontFamily: 'var(--mono)',
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: 'var(--raised)',
                            color: ciToneColor(pr.ci_status),
                          }}
                        >
                          CI: {pr.ci_status}
                        </span>
                      </div>

                      <div
                        className="tk-num"
                        style={{
                          marginTop: 5,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                          fontSize: 11.5,
                          color: 'var(--ink-muted)',
                          fontFamily: 'var(--mono)',
                        }}
                      >
                        <span>@{pr.author}</span>
                        <span>
                          {pr.head_branch} → {pr.base_branch}
                        </span>
                        <span>
                          <span style={{ color: 'var(--status-good)' }}>+{pr.additions ?? 0}</span>{' '}
                          <span style={{ color: 'var(--status-critical)' }}>-{pr.deletions ?? 0}</span> · {pr.changed_files ?? 0} files
                        </span>
                        {unresolved > 0 && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm tk-num"
                            style={{ padding: '1px 6px', color: 'var(--status-warning)', fontWeight: 600, fontSize: 11.5 }}
                            onClick={() => setThreadsPrId(isThreadsOpen ? null : pr.id)}
                            title={threads.length > 0 ? 'Click to expand inline PR review comments' : undefined}
                          >
                            {unresolved} unresolved comment{unresolved === 1 ? '' : 's'}
                            {threads.length > 0 ? (isThreadsOpen ? ' ▾' : ' ▸') : ''}
                          </button>
                        )}
                      </div>

                      {isThreadsOpen && threads.length > 0 && (
                        <div
                          style={{
                            marginTop: 8,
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

                      {checks.length > 0 && (
                        <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {checks.slice(0, 6).map((chk, i) => {
                            const upper = chk.conclusion.toUpperCase();
                            const fail = ['FAILURE', 'FAILED', 'FAILING', 'ERROR', 'TIMED_OUT', 'CANCELLED'].includes(upper);
                            const pass = ['SUCCESS', 'PASSED', 'PASSING', 'NEUTRAL', 'SKIPPED'].includes(upper);
                            return (
                              <span
                                key={`${pr.id}-chk-${i}`}
                                style={{
                                  fontSize: 10.5,
                                  fontFamily: 'var(--mono)',
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  border: '1px solid var(--line)',
                                  color: fail ? 'var(--status-critical)' : pass ? 'var(--status-good)' : 'var(--status-warning)',
                                }}
                              >
                                {fail ? '×' : pass ? '✓' : '•'} {chk.name}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Action Cluster */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="tk-primary-cta"
                        disabled={busy}
                        onClick={() => onOpenPrInWorkbench(pr.id)}
                        title="Check out PR worktree and open diff + chat session in Taksal"
                      >
                        {subTab === 'inbound' ? 'Review in Worktree' : 'Open in Worktree'}
                      </button>

                      {!isMerged && (
                        <>
                          <button
                            type="button"
                            className="tk-btn-secondary"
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
                            {isReviewOpen ? 'Close Review' : 'Submit Review'}
                          </button>

                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            disabled={busy}
                            onClick={() => onRerunChecks(pr.id)}
                            title="Re-run failed GitHub Actions workflows for this PR"
                          >
                            Re-run CI
                          </button>

                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            style={{ color: 'var(--status-good)' }}
                            disabled={busy}
                            onClick={() => onMergePr(pr.id, mergeMethod)}
                            title={`Merge PR #${pr.pr_number} via ${mergeMethod}`}
                          >
                            Merge ({mergeMethod})
                          </button>
                        </>
                      )}

                      {pr.pr_url && (
                        <a
                          href={pr.pr_url}
                          target="_blank"
                          rel="noreferrer"
                          className="tk-ghost tk-ghost-sm"
                          title="Open on GitHub"
                          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          <UiIcon name="external" size={11} />
                        </a>
                      )}
                    </div>
                  </div>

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

      {/* TAB 3: WATCHED REPOSITORIES PICKER */}
      {subTab === 'repos' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Registered Repositories List */}
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '9px 12px',
                borderBottom: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              Registered Repositories — choose which repos feed your PR Cockpit &amp; Inbox
            </div>
            {repositories.map((repo) => {
              const isWatched = Boolean(repo.watched);
              const repoPrCount = prs.filter((p) => p.repo_slug.toLowerCase() === repo.slug.toLowerCase()).length;
              return (
                <div
                  key={repo.id}
                  style={{
                    padding: '10px 12px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 12.5 }}>{repo.slug}</strong>
                      <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                        branch: {repo.default_branch}
                      </span>
                      <span className="tk-num" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {repoPrCount} tracked PR{repoPrCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    {repo.remote_url && (
                      <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', marginTop: 2 }}>
                        {repo.remote_url}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={isWatched ? 'tk-btn-secondary' : 'tk-ghost tk-ghost-sm'}
                    style={
                      isWatched
                        ? { color: 'var(--status-good)', borderColor: 'color-mix(in srgb, var(--status-good) 38%, transparent)' }
                        : undefined
                    }
                    disabled={busy}
                    onClick={() => onToggleWatchRepo(repo.id)}
                  >
                    <UiIcon name={isWatched ? 'eye-active' : 'eye'} size={12} />
                    <span>{isWatched ? 'Watching' : 'Watch Repo'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Add & Watch Repo + GitHub Discovery */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            <form
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualSlug.trim()) return;
                onRegisterRepo({
                  slug: manualSlug.trim(),
                  defaultBranch: manualBranch.trim() || 'main',
                });
                setManualSlug('');
              }}
            >
              <strong style={{ fontSize: 12.5 }}>Add &amp; Watch GitHub Repository</strong>
              <TextField
                label="Repository (owner/repo)"
                value={manualSlug}
                onValueChange={setManualSlug}
                placeholder="rbaljinder/taksal"
              />
              <TextField
                label="Default branch"
                value={manualBranch}
                onValueChange={setManualBranch}
                placeholder="main"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="tk-primary-cta" disabled={busy || !manualSlug.trim()}>
                  + Add &amp; Watch
                </button>
              </div>
            </form>

            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 12.5 }}>Discover Repositories via GitHub CLI (`gh`)</strong>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <TextField
                    label="Owner or org (optional)"
                    value={discoverOwner}
                    onValueChange={setDiscoverOwner}
                    placeholder="leave empty for your account"
                  />
                </div>
                <button
                  type="button"
                  className="tk-btn-secondary"
                  disabled={busy}
                  onClick={() => onDiscoverRepos(discoverOwner.trim() || undefined)}
                >
                  Browse GitHub Repos
                </button>
              </div>
              {discoveredRepos.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflow: 'auto', marginTop: 4 }}>
                  {discoveredRepos.map((dr) => (
                    <div
                      key={dr.slug}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--raised)',
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontFamily: 'var(--mono)' }}>{dr.slug}</div>
                        {dr.description && (
                          <div style={{ color: 'var(--ink-muted)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {dr.description}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy || dr.already_registered}
                        onClick={() =>
                          onRegisterRepo({
                            slug: dr.slug,
                            name: dr.name,
                            defaultBranch: dr.default_branch,
                            remoteUrl: dr.url,
                          })
                        }
                      >
                        {dr.already_registered ? 'Added' : 'Watch'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GITHUB NOTIFICATIONS & ACTIONS */}
      {subTab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {notifications.length === 0 ? (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--surface)',
                padding: '20px 16px',
                color: 'var(--ink-muted)',
                fontSize: 12.5,
              }}
            >
              Inbox zero for GitHub notifications. Click <strong>Sync GitHub</strong> to poll for new review requests, mentions, and CI activity.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  border: '1px solid var(--line)',
                  borderLeft: `3px solid ${n.priority === 'urgent' ? 'var(--status-critical)' : n.priority === 'high' ? 'var(--status-warning)' : 'var(--accent)'}`,
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', padding: '1px 6px', borderRadius: 4, background: 'var(--raised)', color: 'var(--accent)' }}>
                      {n.external_key}
                    </span>
                    <strong style={{ fontSize: 12.5 }}>{n.title}</strong>
                  </div>
                  {n.subtitle && (
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3 }}>{n.subtitle}</div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {n.session_id ? (
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      onClick={() => onJumpToSession(n.session_id!)}
                    >
                      Open Session
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="tk-primary-cta"
                      disabled={busy}
                      onClick={() => onStartSessionFromNotif(n.id, defaultRepoId)}
                    >
                      Start Worktree Session
                    </button>
                  )}
                  {activeSessionId && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() => onPinNotifToSession(n.id, activeSessionId)}
                    >
                      Pin to Context
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
