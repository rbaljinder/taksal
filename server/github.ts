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

