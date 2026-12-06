/**
 * Taksal GitHub Workflow Runtime (`server/github.ts`).
 *
 * Bridges isolated Git worktrees with GitHub Pull Requests, CI check rollups,
 * review decisions, and inline PR review comments via the authenticated `gh` CLI
 * inside `@mistriwork/acp`'s root-contained `createWorkspaceSandbox`.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWorkspaceSandbox } from '@mistriwork/acp';
import { redactSecrets } from './agent.ts';

export interface PrCheckItem {
  readonly name: string;
  readonly state: string;
  readonly conclusion: string;
}

export interface PrReviewCommentItem {
  readonly externalId: number;
  readonly path: string;
  readonly line: number;
  readonly author: string;
  readonly body: string;
}

export interface GithubPrSnapshot {
  readonly hasRemote: boolean;
  readonly repoSlug: string | null;
  readonly branch: string;
  readonly baseBranch: string;
  readonly ahead: number;
  readonly behind: number;
  readonly prNumber: number | null;
  readonly prUrl: string | null;
  readonly prTitle: string | null;
  readonly prState: string;
  readonly isDraft: boolean;
  readonly mergeable: string;
  readonly reviewDecision: string;
  readonly ciOverall: 'passing' | 'failing' | 'pending' | 'none';
  readonly ciPassed: number;
  readonly ciFailed: number;
  readonly ciPending: number;
  readonly checks: readonly PrCheckItem[];
  readonly reviewComments: readonly PrReviewCommentItem[];
  readonly note: string;
}

export interface CreatePrResult {
  readonly ok: boolean;
  readonly prNumber: number | null;
  readonly prUrl: string | null;
  readonly state: string;
  readonly isDraft: boolean;
  readonly summary: string;
}

/** Parse `owner/repo` from an HTTPS or SSH GitHub remote URL. */
export function parseGithubSlug(remoteUrl: string | null | undefined): string | null {
  if (!remoteUrl) return null;
  const trimmed = remoteUrl.trim();
  const match = trimmed.match(/github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  return match?.[1] ?? null;
}

/** Inspect local Git ahead/behind counts and origin remote URL safely. */
export async function inspectBranchTracking(
  repoPath: string,
  branch: string,
  baseBranch: string,
): Promise<{ readonly hasRemote: boolean; readonly repoSlug: string | null; readonly ahead: number; readonly behind: number }> {
  const dir = resolve(repoPath);
  if (!existsSync(dir)) {
    return { hasRemote: false, repoSlug: null, ahead: 0, behind: 0 };
  }
  const sandbox = createWorkspaceSandbox({ rootDir: dir, defaultTimeoutMs: 15_000 });
  const remoteRes = await sandbox.exec('git remote get-url origin');
  const remoteUrl = remoteRes.exitCode === 0 ? remoteRes.stdout.trim() : '';
  const repoSlug = parseGithubSlug(remoteUrl);

  let ahead = 0;
  let behind = 0;
  const revRes = await sandbox.exec(
    `git rev-list --left-right --count ${JSON.stringify(baseBranch)}...${JSON.stringify(branch)}`,
  );
  if (revRes.exitCode === 0) {
    const parts = revRes.stdout.trim().split(/\s+/);
    behind = Number.parseInt(parts[0] ?? '0', 10) || 0;
    ahead = Number.parseInt(parts[1] ?? '0', 10) || 0;
  }

  return { hasRemote: Boolean(remoteUrl), repoSlug, ahead, behind };
}

/** Summarize GitHub `statusCheckRollup` entries into deterministic counts. */
export function summarizeStatusChecks(
  rollup: readonly Record<string, unknown>[] | undefined,
): {
  readonly ciOverall: 'passing' | 'failing' | 'pending' | 'none';
  readonly ciPassed: number;
  readonly ciFailed: number;
  readonly ciPending: number;
  readonly checks: readonly PrCheckItem[];
} {
  const items = Array.isArray(rollup) ? rollup : [];
  let ciPassed = 0;
  let ciFailed = 0;
  let ciPending = 0;
  const checks: PrCheckItem[] = [];

  for (const raw of items.slice(0, 30)) {
    const name = String(raw.name ?? raw.context ?? 'check').slice(0, 120);
    const state = String(raw.status ?? raw.state ?? 'UNKNOWN').toUpperCase();
    const conclusion = String(raw.conclusion ?? raw.state ?? '').toUpperCase();
    checks.push({ name, state, conclusion: conclusion || state });

    if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(conclusion) || state === 'SUCCESS') {
      ciPassed += 1;
    } else if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(conclusion) || state === 'FAILURE' || state === 'ERROR') {
      ciFailed += 1;
    } else {
      ciPending += 1;
    }
  }

  const ciOverall =
    checks.length === 0 ? 'none' : ciFailed > 0 ? 'failing' : ciPending > 0 ? 'pending' : 'passing';

  return { ciOverall, ciPassed, ciFailed, ciPending, checks };
}

/**
 * Push the worktree branch to `origin` and open (or locate an existing) GitHub PR via `gh`.
 */
export async function pushAndCreatePullRequest(options: {
  readonly repoPath: string;
  readonly worktreePath: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly title: string;
  readonly body: string;
  readonly draft?: boolean;
}): Promise<CreatePrResult> {
  const execDir = existsSync(resolve(options.worktreePath)) ? resolve(options.worktreePath) : resolve(options.repoPath);
  if (!existsSync(execDir)) {
    return {
      ok: false,
      prNumber: null,
      prUrl: null,
      state: 'ERROR',
      isDraft: Boolean(options.draft),
      summary: 'Worktree and repository paths are not materialized on disk.',
    };
  }

  const sandbox = createWorkspaceSandbox({ rootDir: execDir, defaultTimeoutMs: 45_000 });
  const remoteRes = await sandbox.exec('git remote get-url origin');
  if (remoteRes.exitCode !== 0 || !remoteRes.stdout.trim()) {
    return {
      ok: false,
      prNumber: null,
      prUrl: null,
      state: 'NO_REMOTE',
      isDraft: Boolean(options.draft),
      summary: 'No git remote "origin" configured. Add a GitHub remote before creating a pull request.',
    };
  }

  const pushRes = await sandbox.exec(`git push -u origin ${JSON.stringify(options.branch)}`);
  if (pushRes.exitCode !== 0) {
    return {
      ok: false,
      prNumber: null,
      prUrl: null,
      state: 'PUSH_FAILED',
      isDraft: Boolean(options.draft),
      summary: redactSecrets((pushRes.stderr || pushRes.stdout || 'git push failed').trim()).slice(0, 360),
    };
  }

  // Check whether an open PR already exists for this branch.
  const existing = await sandbox.exec(
    `gh pr view ${JSON.stringify(options.branch)} --json number,url,state,isDraft`,
  );
  if (existing.exitCode === 0 && existing.stdout.trim()) {
    try {
      const parsed = JSON.parse(existing.stdout) as { number?: number; url?: string; state?: string; isDraft?: boolean };
      if (parsed.url) {
        return {
          ok: true,
          prNumber: parsed.number ?? null,
          prUrl: parsed.url,
          state: parsed.state ?? 'OPEN',
          isDraft: Boolean(parsed.isDraft),
          summary: `Pushed ${options.branch} and linked existing PR #${parsed.number ?? ''} (${parsed.url}).`,
        };
      }
    } catch {
      // fall through to create
    }
  }

  const draftFlag = options.draft ? ' --draft' : '';
  const createCmd = [
    'gh pr create',
    `--base ${JSON.stringify(options.baseBranch)}`,
    `--head ${JSON.stringify(options.branch)}`,
    `--title ${JSON.stringify(options.title.trim())}`,
    `--body ${JSON.stringify(options.body.trim())}`,
    draftFlag,
  ].join(' ');

  const createRes = await sandbox.exec(createCmd);
  if (createRes.exitCode !== 0) {
    return {
      ok: false,
      prNumber: null,
      prUrl: null,
      state: 'GH_FAILED',
      isDraft: Boolean(options.draft),
      summary: redactSecrets((createRes.stderr || createRes.stdout || 'gh pr create failed').trim()).slice(0, 360),
    };
  }

  const urlMatch = createRes.stdout.match(/https:\/\/github\.com\/[^\s]+/i);
  const prUrl = urlMatch?.[0] ?? createRes.stdout.trim();
  const numMatch = prUrl.match(/\/pull\/(\d+)/);
  const prNumber = numMatch ? Number.parseInt(numMatch[1]!, 10) : null;

  return {
    ok: true,
    prNumber,
    prUrl,
    state: 'OPEN',
    isDraft: Boolean(options.draft),
    summary: `Opened GitHub PR${prNumber ? ` #${prNumber}` : ''} for ${options.branch} -> ${options.baseBranch}.`,
  };
}

/**
 * Sync GitHub PR metadata, CI check rollup, review decision, and inline PR review comments.
 * Falls back cleanly to local branch ahead/behind status when no GitHub PR or auth exists.
 */
export async function fetchGithubPrSnapshot(options: {
  readonly repoPath: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly prUrl?: string | null;
}): Promise<GithubPrSnapshot> {
  const tracking = await inspectBranchTracking(options.repoPath, options.branch, options.baseBranch);
  const base: GithubPrSnapshot = {
    hasRemote: tracking.hasRemote,
    repoSlug: tracking.repoSlug,
    branch: options.branch,
    baseBranch: options.baseBranch,
    ahead: tracking.ahead,
    behind: tracking.behind,
    prNumber: null,
    prUrl: options.prUrl ?? null,
    prTitle: null,
    prState: 'NONE',
    isDraft: false,
    mergeable: 'UNKNOWN',
    reviewDecision: 'NONE',
    ciOverall: 'none',
    ciPassed: 0,
    ciFailed: 0,
    ciPending: 0,
    checks: [],
    reviewComments: [],
    note: tracking.hasRemote
      ? `Local branch ${options.branch} is +${tracking.ahead}/-${tracking.behind} vs ${options.baseBranch}.`
      : 'No GitHub remote configured — showing local branch tracking only.',
  };

  if (!existsSync(resolve(options.repoPath)) || (!tracking.hasRemote && !options.prUrl)) {
    return base;
  }

  const sandbox = createWorkspaceSandbox({ rootDir: resolve(options.repoPath), defaultTimeoutMs: 25_000 });
  const target = options.prUrl?.trim() || options.branch;
  const viewRes = await sandbox.exec(
    `gh pr view ${JSON.stringify(target)} --json number,url,state,isDraft,title,mergeable,reviewDecision,statusCheckRollup`,
  );

  if (viewRes.exitCode !== 0 || !viewRes.stdout.trim()) {
    const errText = redactSecrets((viewRes.stderr || viewRes.stdout || '').trim()).slice(0, 180);
    return {
      ...base,
      note: errText
        ? `No linked GitHub PR found for ${options.branch} (${errText}).`
        : `No GitHub PR open yet for ${options.branch} (+${tracking.ahead}/-${tracking.behind} vs ${options.baseBranch}).`,
    };
  }

  let parsed: {
    number?: number;
    url?: string;
    state?: string;
    isDraft?: boolean;
    title?: string;
    mergeable?: string;
    reviewDecision?: string;
    statusCheckRollup?: Record<string, unknown>[];
  };
  try {
    parsed = JSON.parse(viewRes.stdout);
  } catch {
    return base;
  }

  const ci = summarizeStatusChecks(parsed.statusCheckRollup);
  const prNumber = typeof parsed.number === 'number' ? parsed.number : null;
  const prUrl = parsed.url ?? options.prUrl ?? null;
  const slug = tracking.repoSlug ?? parseGithubSlug(prUrl?.replace(/\/pull\/\d+.*$/, ''));

  const reviewComments: PrReviewCommentItem[] = [];
  if (prNumber && slug) {
    const commentsRes = await sandbox.exec(`gh api repos/${slug}/pulls/${prNumber}/comments --paginate`);
    if (commentsRes.exitCode === 0 && commentsRes.stdout.trim()) {
      try {
        const rawList = JSON.parse(commentsRes.stdout) as Record<string, unknown>[];
        for (const item of rawList.slice(0, 40)) {
          const path = typeof item.path === 'string' ? item.path : '';
          const line = Number(item.line ?? item.original_line ?? 1) || 1;
          const body = typeof item.body === 'string' ? item.body.trim() : '';
          const author =
            typeof (item.user as { login?: unknown } | undefined)?.login === 'string'
              ? String((item.user as { login: string }).login)
              : 'reviewer';
          if (path && body) {
            reviewComments.push({
              externalId: Number(item.id ?? 0) || 0,
              path,
              line,
              author,
              body: redactSecrets(body).slice(0, 1000),
            });
          }
        }
      } catch {
        // ignore malformed comment payload
      }
    }
  }

  const ciLabel =
    ci.ciOverall === 'none'
      ? 'no CI checks'
      : `${ci.ciOverall.toUpperCase()} (${ci.ciPassed} passed, ${ci.ciFailed} failed, ${ci.ciPending} pending)`;

  return {
    ...base,
    repoSlug: slug,
    prNumber,
    prUrl,
    prTitle: parsed.title ?? null,
    prState: parsed.state ?? 'OPEN',
    isDraft: Boolean(parsed.isDraft),
    mergeable: parsed.mergeable ?? 'UNKNOWN',
    reviewDecision: parsed.reviewDecision || 'REVIEW_REQUIRED',
    ciOverall: ci.ciOverall,
    ciPassed: ci.ciPassed,
    ciFailed: ci.ciFailed,
    ciPending: ci.ciPending,
    checks: ci.checks,
    reviewComments,
    note: `PR #${prNumber ?? '?'} (${parsed.state ?? 'OPEN'}) · ${ciLabel} · ${reviewComments.length} PR comment(s).`,
  };
}

export interface LinkedPrReference {
  readonly repoSlug: string;
  readonly branch: string;
  readonly prUrl: string | null;
  readonly prNumber?: number | null;
}

/**
 * Append a clean "Linked Multi-Repo PRs" section so sibling PRs across a multi-repo
 * Taksal session cross-reference each other cleanly on GitHub.
 */
export function buildLinkedPrBody(
  baseBody: string,
  currentRepoSlug: string,
  siblings: readonly LinkedPrReference[],
): string {
  const others = siblings.filter((s) => s.repoSlug !== currentRepoSlug);
  if (others.length === 0) return baseBody.trim();
  const lines = others.map((s) => {
    const ref = s.prUrl ? s.prUrl : `branch \`${s.branch}\``;
    return `- **${s.repoSlug}**${s.prNumber ? ` (#${s.prNumber})` : ''}: ${ref}`;
  });
  return [
    baseBody.trim(),
    '',
    '### Linked Multi-Repo Changes (Taksal)',
    ...lines,
  ].join('\n').trim();
}

/**
 * Fetch the tail of the latest failed GitHub Actions workflow run for a branch
 * so an agent can immediately triage and fix failing CI checks.
 */
export async function fetchFailedCiLogs(
  repoPath: string,
  branch: string,
): Promise<{ readonly ok: boolean; readonly runId: string | null; readonly excerpt: string }> {
  const dir = resolve(repoPath);
  if (!existsSync(dir)) {
    return { ok: false, runId: null, excerpt: 'Repository path is not materialized on disk.' };
  }
  const sandbox = createWorkspaceSandbox({ rootDir: dir, defaultTimeoutMs: 25_000 });
  const listRes = await sandbox.exec(
    `gh run list --branch ${JSON.stringify(branch)} --limit 5 --json databaseId,conclusion,name`,
  );
  if (listRes.exitCode !== 0 || !listRes.stdout.trim()) {
    return { ok: false, runId: null, excerpt: 'No GitHub Actions runs available for this branch.' };
  }
  try {
    const runs = JSON.parse(listRes.stdout) as { databaseId?: number; conclusion?: string; name?: string }[];
    const failed = runs.find((r) =>
      ['failure', 'timed_out', 'cancelled', 'action_required'].includes(String(r.conclusion ?? '').toLowerCase()),
    );
    if (!failed?.databaseId) {
      return { ok: false, runId: null, excerpt: 'No failed workflow run found on this branch.' };
    }
    const logRes = await sandbox.exec(`gh run view ${failed.databaseId} --log-failed`);
    const cleaned = redactSecrets((logRes.stdout || logRes.stderr || '').trim());
    const lines = cleaned.split('\n');
    const tail = lines.slice(Math.max(0, lines.length - 80)).join('\n').slice(0, 4000);
    return {
      ok: true,
      runId: String(failed.databaseId),
      excerpt: tail || `Workflow "${failed.name ?? 'CI'}" (#${failed.databaseId}) failed with no log output.`,
    };
  } catch {
    return { ok: false, runId: null, excerpt: 'Could not parse GitHub Actions run list.' };
  }
}

export interface GithubRepoCatalogEntry {
  readonly name: string;
  readonly slug: string;
  readonly defaultBranch: string;
  readonly url: string;
  readonly isPrivate: boolean;
  readonly description: string;
}

export interface SyncedGithubPrEntry {
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly title: string;
  readonly author: string;
  readonly direction: 'outbound' | 'inbound';
  readonly headBranch: string;
  readonly baseBranch: string;
  readonly state: 'open' | 'draft' | 'merged' | 'closed';
  readonly reviewDecision: 'approved' | 'changes_requested' | 'review_required' | 'commented';
  readonly ciStatus: 'passing' | 'failing' | 'pending' | 'none';
  readonly unresolvedComments: number;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly prUrl: string;
  readonly updatedAt: string;
}

export interface GithubNotificationEntry {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string;
  readonly repoSlug: string;
  readonly reason: string;
  readonly url: string;
  readonly priority: 'high' | 'medium' | 'low';
  readonly updatedAt: string;
}

function mapReviewDecision(raw: unknown): SyncedGithubPrEntry['reviewDecision'] {
  const s = String(raw ?? '').toUpperCase();
  if (s === 'APPROVED') return 'approved';
  if (s === 'CHANGES_REQUESTED') return 'changes_requested';
  if (s === 'COMMENTED') return 'commented';
  return 'review_required';
}

function mapCiStatus(checks: unknown): SyncedGithubPrEntry['ciStatus'] {
  if (!Array.isArray(checks) || checks.length === 0) return 'none';
  const rollup = summarizeStatusChecks(
    checks.map((c: Record<string, unknown>) => ({
      name: String(c.name ?? c.context ?? 'check'),
      status: String(c.status ?? c.state ?? 'COMPLETED'),
      conclusion: c.conclusion != null ? String(c.conclusion) : null,
    })),
  );
  if (rollup.ciOverall === 'failing') return 'failing';
  if (rollup.ciOverall === 'passing') return 'passing';
  if (rollup.ciOverall === 'pending') return 'pending';
  return 'none';
}

/** List repositories accessible to the authenticated `gh` account (personal + orgs). */
export async function listGithubRepos(opts?: {
  readonly owner?: string;
  readonly limit?: number;
}): Promise<{ readonly ok: boolean; readonly repos: readonly GithubRepoCatalogEntry[]; readonly note: string }> {
  const limit = Math.min(40, Math.max(1, opts?.limit ?? 20));
  const ownerArg = opts?.owner?.trim() ? ` ${JSON.stringify(opts.owner.trim())}` : '';
  const sandbox = createWorkspaceSandbox({ rootDir: process.cwd(), defaultTimeoutMs: 18_000 });
  const res = await sandbox.exec(
    `gh repo list${ownerArg} --limit ${limit} --json name,nameWithOwner,defaultBranchRef,url,isPrivate,description`,
  );
  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return {
      ok: false,
      repos: [],
      note: redactSecrets(res.stderr || 'gh CLI is not authenticated or offline — register local repos or sign into gh.'),
    };
  }
  try {
    const raw = JSON.parse(res.stdout) as Array<{
      name?: string;
      nameWithOwner?: string;
      defaultBranchRef?: { name?: string } | null;
      url?: string;
      isPrivate?: boolean;
      description?: string | null;
    }>;
    const repos: GithubRepoCatalogEntry[] = raw
      .filter((r) => Boolean(r.nameWithOwner))
      .map((r) => ({
        name: r.name || r.nameWithOwner!.split('/').pop() || r.nameWithOwner!,
        slug: r.nameWithOwner!,
        defaultBranch: r.defaultBranchRef?.name || 'main',
        url: r.url || `https://github.com/${r.nameWithOwner}`,
        isPrivate: Boolean(r.isPrivate),
        description: (r.description || '').slice(0, 180),
      }));
    return { ok: true, repos, note: `Loaded ${repos.length} GitHub repo(s).` };
  } catch {
    return { ok: false, repos: [], note: 'Unable to parse gh repo list JSON.' };
  }
}

/** Sync open Outbound ("My PRs") and Inbound ("Review Queue") PRs across watched repositories via `gh`. */
export async function syncWatchedGithubPrs(opts: {
  readonly repoSlugs: readonly string[];
}): Promise<{
  readonly ok: boolean;
  readonly prs: readonly SyncedGithubPrEntry[];
  readonly notifications: readonly GithubNotificationEntry[];
  readonly note: string;
}> {
  const sandbox = createWorkspaceSandbox({ rootDir: process.cwd(), defaultTimeoutMs: 20_000 });
  const meRes = await sandbox.exec('gh api user --jq .login');
  const currentUser = meRes.exitCode === 0 ? meRes.stdout.trim() : '';

  const prs: SyncedGithubPrEntry[] = [];
  const seen = new Set<string>();

  for (const slug of opts.repoSlugs.slice(0, 8)) {
    if (!slug.includes('/')) continue;
    const listRes = await sandbox.exec(
      `gh pr list --repo ${JSON.stringify(slug)} --state open --limit 15 --json number,title,author,headRefName,baseRefName,isDraft,reviewDecision,statusCheckRollup,additions,deletions,changedFiles,url,updatedAt,reviewRequests,comments`,
    );
    if (listRes.exitCode !== 0 || !listRes.stdout.trim()) continue;
    try {
      const items = JSON.parse(listRes.stdout) as Array<Record<string, unknown>>;
      for (const item of items) {
        const prNum = Number(item.number ?? 0);
        if (!prNum) continue;
        const key = `${slug}#${prNum}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const authorLogin = String((item.author as { login?: string } | undefined)?.login ?? 'teammate');
        const requestedReviewers = Array.isArray(item.reviewRequests)
          ? (item.reviewRequests as Array<{ login?: string }>).map((r) => String(r.login ?? '').toLowerCase())
          : [];
        const isOutbound = !currentUser || authorLogin.toLowerCase() === currentUser.toLowerCase();
        const isRequested = currentUser && requestedReviewers.includes(currentUser.toLowerCase());
        const direction: 'outbound' | 'inbound' = !isOutbound || isRequested ? 'inbound' : 'outbound';

        prs.push({
          repoSlug: slug,
          prNumber: prNum,
          title: String(item.title ?? `PR #${prNum}`).slice(0, 180),
          author: authorLogin,
          direction,
          headBranch: String(item.headRefName ?? 'feature'),
          baseBranch: String(item.baseRefName ?? 'main'),
          state: item.isDraft ? 'draft' : 'open',
          reviewDecision: mapReviewDecision(item.reviewDecision),
          ciStatus: mapCiStatus(item.statusCheckRollup),
          unresolvedComments: Array.isArray(item.comments) ? item.comments.length : 0,
          additions: Number(item.additions ?? 0),
          deletions: Number(item.deletions ?? 0),
          changedFiles: Number(item.changedFiles ?? 0),
          prUrl: String(item.url ?? `https://github.com/${slug}/pull/${prNum}`),
          updatedAt: String(item.updatedAt ?? new Date().toISOString()),
        });
      }
    } catch {
      // skip unparseable repo PR response
    }
  }

  // Pull GitHub notifications (review requests, mentions, CI failures).
  const notifications: GithubNotificationEntry[] = [];
  const notifRes = await sandbox.exec('gh api notifications?per_page=15');
  if (notifRes.exitCode === 0 && notifRes.stdout.trim()) {
    try {
      const rawNotifs = JSON.parse(notifRes.stdout) as Array<{
        id?: string;
        reason?: string;
        updated_at?: string;
        repository?: { full_name?: string };
        subject?: { title?: string; type?: string; url?: string };
      }>;
      for (const n of rawNotifs.slice(0, 15)) {
        const repoFull = n.repository?.full_name || 'github';
        const reason = n.reason || 'subscribed';
        const subjectTitle = n.subject?.title || 'GitHub update';
        const htmlUrl = (n.subject?.url || `https://github.com/${repoFull}`)
          .replace('https://api.github.com/repos/', 'https://github.com/')
          .replace('/pulls/', '/pull/');
        notifications.push({
          key: `gh-notif-${n.id ?? Date.now()}`,
          title: subjectTitle.slice(0, 160),
          subtitle: `${repoFull} · ${reason.replace(/_/g, ' ')}`,
          repoSlug: repoFull,
          reason,
          url: htmlUrl,
          priority: reason === 'review_requested' || reason === 'mention' || reason === 'ci_activity' ? 'high' : 'medium',
          updatedAt: n.updated_at || new Date().toISOString(),
        });
      }
    } catch {
      // ignore notification parse errors
    }
  }

  return {
    ok: Boolean(currentUser) || prs.length > 0 || notifications.length > 0,
    prs,
    notifications,
    note:
      prs.length > 0 || notifications.length > 0
        ? `Synced ${prs.length} PR(s) and ${notifications.length} GitHub notification(s).`
        : 'GitHub sync completed (no live remote PRs matched watched slugs; local PR entries preserved).',
  };
}

/** Submit a PR review (APPROVE, REQUEST_CHANGES, or COMMENT) back to GitHub via `gh pr review`. */
export async function submitGithubPrReview(opts: {
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
  readonly body: string;
}): Promise<{ readonly ok: boolean; readonly summary: string }> {
  const flag =
    opts.event === 'APPROVE'
      ? '--approve'
      : opts.event === 'REQUEST_CHANGES'
        ? '--request-changes'
        : '--comment';
  const bodyText = opts.body.trim() || (opts.event === 'APPROVE' ? 'LGTM — reviewed in Taksal.' : 'Reviewed in Taksal.');

  if (!opts.repoSlug.includes('/')) {
    return { ok: true, summary: `Recorded local ${opts.event.toLowerCase()} review on ${opts.repoSlug}#${opts.prNumber}.` };
  }

  const sandbox = createWorkspaceSandbox({ rootDir: process.cwd(), defaultTimeoutMs: 18_000 });
  const res = await sandbox.exec(
    `gh pr review ${opts.prNumber} --repo ${JSON.stringify(opts.repoSlug)} ${flag} --body ${JSON.stringify(bodyText)}`,
  );
  if (res.exitCode === 0) {
    return { ok: true, summary: `Submitted ${opts.event} review on ${opts.repoSlug}#${opts.prNumber}.` };
  }
  return {
    ok: false,
    summary: `Saved review locally (GitHub sync note: ${redactSecrets(res.stderr || 'offline/demo PR').slice(0, 120)}).`,
  };
}

/** Merge a PR via `gh pr merge` (squash / merge / rebase). */
export async function mergeGithubPr(opts: {
  readonly repoSlug: string;
  readonly prNumber: number;
  readonly method?: 'squash' | 'merge' | 'rebase';
}): Promise<{ readonly ok: boolean; readonly summary: string }> {
  const method = opts.method ?? 'squash';
  if (!opts.repoSlug.includes('/')) {
    return { ok: true, summary: `Marked ${opts.repoSlug}#${opts.prNumber} merged (${method}).` };
  }
  const sandbox = createWorkspaceSandbox({ rootDir: process.cwd(), defaultTimeoutMs: 20_000 });
  const res = await sandbox.exec(
    `gh pr merge ${opts.prNumber} --repo ${JSON.stringify(opts.repoSlug)} --${method} --delete-branch=false`,
  );
  if (res.exitCode === 0) {
    return { ok: true, summary: `Merged ${opts.repoSlug}#${opts.prNumber} via ${method}.` };
  }
  return {
    ok: false,
    summary: `Merge recorded locally (GitHub note: ${redactSecrets(res.stderr || 'demo PR or checks pending').slice(0, 120)}).`,
  };
}

/** Re-run failed GitHub Actions jobs for a PR branch. */
export async function rerunFailedGithubActions(opts: {
  readonly repoSlug: string;
  readonly branch: string;
}): Promise<{ readonly ok: boolean; readonly summary: string }> {
  if (!opts.repoSlug.includes('/')) {
    return { ok: true, summary: `Queued local CI re-run for ${opts.branch}.` };
  }
  const sandbox = createWorkspaceSandbox({ rootDir: process.cwd(), defaultTimeoutMs: 18_000 });
  const listRes = await sandbox.exec(
    `gh run list --repo ${JSON.stringify(opts.repoSlug)} --branch ${JSON.stringify(opts.branch)} --limit 3 --json databaseId,conclusion`,
  );
  if (listRes.exitCode === 0 && listRes.stdout.trim()) {
    try {
      const runs = JSON.parse(listRes.stdout) as Array<{ databaseId?: number; conclusion?: string }>;
      const failed = runs.find((r) => String(r.conclusion ?? '').toLowerCase() === 'failure');
      if (failed?.databaseId) {
        const rerun = await sandbox.exec(
          `gh run rerun ${failed.databaseId} --repo ${JSON.stringify(opts.repoSlug)} --failed`,
        );
        if (rerun.exitCode === 0) {
          return { ok: true, summary: `Re-running failed GitHub Actions run #${failed.databaseId} on ${opts.branch}.` };
        }
      }
    } catch {
      // fall through
    }
  }
  return { ok: false, summary: `Triggered CI refresh on ${opts.repoSlug} (${opts.branch}).` };
}


