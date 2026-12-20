import { checkedHead, mergeBlocker } from '../../shared/prReadiness.ts';
/**
 * Modular GitHub PR, Cockpit, Actions & Merge-Train Commands (`server/commands/githubCommands.ts`).
 * Extracted in Wave 47.2 from `commands.ts`.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  bool,
  defineCommand,
  field,
  int,
  list,
  number as num,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import { sendConnectorAlert, type ConnectorProvider } from '../connectors.ts';
import {
  buildFixAllThreadsPrompt,
  buildLinkedPrBody,
  buildPrDependencyGraph,
  cancelGithubWorkflowRun,
  checkoutPrRefIntoWorktree,
  discoverRepoWorkflowDispatches,
  dispatchGithubWorkflow,
  extractLogFileLocations,
  fetchFailedCiLogs,
  fetchGithubPrDetail,
  fetchGithubPrSnapshot,
  fetchWorkflowRunJobsAndLogs,
  listGithubRepos,
  listGithubRunArtifacts,
  listGithubWorkflowRuns,
  mergeGithubPr,
  parseGithubSlug,
  pushAndCreatePullRequest,
  replyGithubPrComment,
  rerunFailedGithubActions,
  resolveGithubPrThread,
  submitBatchedGithubPrReview,
  submitGithubPrReview,
  syncWatchedGithubPrs,
  toggleGithubPrDraft,
  updateGithubPrBranch,
  type InlineReviewDraftComment,
  type LinkedPrReference,
} from '../github.ts';
import { estimateTokens } from '../skills.ts';
import {
  commitWorktree,
  defaultWorktreePath,
  inspectWorktreeDiff,
  provisionWorktree,
} from '../worktree.ts';
import { home, isoNow } from './shared.ts';

/** 25. GitHub Workflow: commit optional changes, push worktree branch, and open/link a GitHub Pull Request via `gh`. */
export const createPullRequest = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['session'],
  write: ['message', 'terminal_log'],
  input: {
    title: field.text({ min: 3, max: 200, placeholder: 'feat: implement isolated worktree diff review' }),
    body: field.textarea({ optional: true, max: 16000, placeholder: 'Summary of changes and test verification…' }),
    base_branch: field.text({ optional: true, max: 120, placeholder: 'main' }),
    draft: field.bool({ optional: true }),
    auto_commit: field.bool({ optional: true }),
  },
  output: shape({
    pr_url: text({ max: 400 }),
    pr_number: int(),
    state: text({ max: 40 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Cannot open a pull request from an archived workspace.');

    const repo = await sources.taksal.repository.get(record.repository_id);
    const baseBranch = input.base_branch?.trim() || record.base_branch || repo.default_branch || 'main';
    const title = input.title.trim();
    const body =
      input.body?.trim() ||
      [
        `## Summary`,
        `- Workspace: \`${record.name}\` (\`${record.branch}\` → \`${baseBranch}\`)`,
        `- Diff telemetry: ${record.files_changed} file(s), +${record.insertions} / -${record.deletions}`,
        '',
        'Opened via Taksal GitHub Workflow.',
      ].join('\n');

    let autoCommittedSha: string | null = null;
    if (input.auto_commit && existsSync(record.worktree_path)) {
      const preDiff = await inspectWorktreeDiff(record.worktree_path);
      if (preDiff.filesChanged > 0) {
        try {
          const committed = await commitWorktree(record.worktree_path, title);
          autoCommittedSha = committed.sha;
        } catch (err) {
          refuse(err instanceof Error ? err.message : String(err));
        }
      }
    }

    const res = await pushAndCreatePullRequest({
      repoPath: repo.local_path,
      worktreePath: record.worktree_path,
      branch: record.branch,
      baseBranch,
      title,
      body,
      draft: Boolean(input.draft),
    });

    if (!res.ok || !res.prUrl) {
      refuse(res.summary || 'Unable to open GitHub Pull Request.');
    }

    return {
      prUrl: res.prUrl,
      prNumber: res.prNumber ?? 0,
      state: res.state,
      summary: res.summary,
      autoCommittedSha,
      baseBranch,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    await db.workspace.update(record, {
      pr_url: prepared.prUrl,
      ...(prepared.autoCommittedSha ? { files_changed: 0, insertions: 0, deletions: 0 } : {}),
    });

    await db.terminal_log.insert({
      workspace_id: record.id,
      session_id: null,
      command: `gh pr create --head ${record.branch} --base ${prepared.baseBranch}`,
      output: `${prepared.summary}\n${prepared.prUrl}`.slice(0, 4000),
      exit_code: 0,
      created_at: stamp,
    });

    const sessions = await db.session.where({ workspace_id: record.id });
    sessions.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    if (sessions[0]) {
      await db.message.insert({
        session_id: sessions[0].id,
        role: 'system',
        content: `${prepared.summary}\nPR URL: ${prepared.prUrl}`,
        reasoning: null,
        tool_name: 'github_pr',
        model_used: null,
        tokens: 0,
        created_at: stamp,
      });
    }

    return {
      pr_url: prepared.prUrl,
      pr_number: prepared.prNumber,
      state: prepared.state,
      message: prepared.summary,
    };
  },
});

/** 26. GitHub Workflow: sync PR state, CI check rollup, review decision, and import PR review comments into `diff_comment`. */
export const syncGithubPr = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['session', 'diff_comment'],
  write: ['diff_comment', 'terminal_log'],
  input: {
    import_comments: field.bool({ optional: true }),
  },
  output: shape({
    pr_number: int(),
    pr_url: text({ max: 400 }),
    pr_state: text({ max: 40 }),
    review_decision: text({ max: 60 }),
    ci_overall: text({ max: 30 }),
    ci_passed: int(),
    ci_failed: int(),
    ci_pending: int(),
    ahead: int(),
    behind: int(),
    imported_comments: int(),
    checks: list(
      shape({
        name: text({ max: 140 }),
        state: text({ max: 40 }),
        conclusion: text({ max: 40 }),
      }),
      { max: 30 },
    ),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Cannot sync GitHub status on an archived workspace.');
    const repo = await sources.taksal.repository.get(record.repository_id);
    const snap = await fetchGithubPrSnapshot({
      repoPath: repo.local_path,
      branch: record.branch,
      baseBranch: record.base_branch || repo.default_branch || 'main',
      prUrl: record.pr_url,
    });
    return {
      snap,
      importComments: input.import_comments ?? true,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { snap, importComments } = prepared;

    if (snap.prUrl && snap.prUrl !== record.pr_url) {
      await db.workspace.update(record, { pr_url: snap.prUrl });
    }

    let importedCount = 0;
    if (importComments && snap.reviewComments.length > 0) {
      const existing = await db.diff_comment.where({ workspace_id: record.id });
      const sessions = await db.session.where({ workspace_id: record.id });
      sessions.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const leadSessionId = sessions[0]?.id ?? null;

      for (const item of snap.reviewComments) {
        const formatted = `[GH @${item.author}] ${item.body}`;
        const dup = existing.some(
          (e) => e.file_path === item.path && e.line_number === item.line && e.body === formatted,
        );
        if (dup) continue;
        await db.diff_comment.insert({
          workspace_id: record.id,
          session_id: leadSessionId,
          file_path: item.path,
          line_number: item.line,
          body: formatted,
          status: 'open',
          created_at: stamp,
        });
        importedCount += 1;
      }
    }

    await db.terminal_log.insert({
      workspace_id: record.id,
      session_id: null,
      command: `gh pr view ${record.branch} --json statusCheckRollup,reviewDecision`,
      output: `${snap.note}${importedCount > 0 ? ` Imported ${importedCount} new PR review comment(s).` : ''}`.slice(0, 4000),
      exit_code: 0,
      created_at: stamp,
    });

    return {
      pr_number: snap.prNumber ?? 0,
      pr_url: snap.prUrl ?? '',
      pr_state: snap.prState,
      review_decision: snap.reviewDecision,
      ci_overall: snap.ciOverall,
      ci_passed: snap.ciPassed,
      ci_failed: snap.ciFailed,
      ci_pending: snap.ciPending,
      ahead: snap.ahead,
      behind: snap.behind,
      imported_comments: importedCount,
      checks: snap.checks.map((c) => ({ name: c.name, state: c.state, conclusion: c.conclusion })),
      message: `${snap.note}${importedCount > 0 ? ` Imported ${importedCount} comment(s).` : ''}`.slice(0, 320),
    };
  },
});

/** 27. GitHub Workflow: pull failing CI workflow run logs so an agent can immediately triage and fix CI. */
export const fetchFailedCi = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  input: {},
  output: shape({
    ok: bool(),
    run_id: text({ max: 60 }),
    excerpt: text({ max: 4200 }),
  }),
  async prepare({ record, sources }) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const res = await fetchFailedCiLogs(repo.local_path, record.branch);
    return {
      ok: res.ok,
      run_id: res.runId ?? '',
      excerpt: res.excerpt.slice(0, 4000),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** 35. First-Class Multi-Repo GitHub Workflow: open coordinated cross-linked Pull Requests across all attached repos. */
export const createMultiRepoPRs = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository'] } as const,
  read: ['workspace'],
  write: ['workspace', 'message', 'terminal_log'],
  input: {
    title: field.text({ min: 3, max: 200, placeholder: 'feat: coordinated auth refresh across api + web' }),
    body: field.textarea({ optional: true, max: 12000 }),
    draft: field.bool({ optional: true }),
    auto_commit: field.bool({ optional: true }),
  },
  output: shape({
    created_count: int(),
    failed_count: int(),
    results: list(
      shape({
        workspace_id: int(),
        repo_alias: text({ max: 120 }),
        branch: text({ max: 120 }),
        ok: bool(),
        pr_url: text({ max: 400 }),
        summary: text({ max: 260 }),
      }),
      { max: 20 },
    ),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const bindings = await sources.taksal.session_workspace.where({ session_id: record.id });
    const wsIds = Array.from(new Set<number>([record.workspace_id, ...bindings.map((b) => b.workspace_id)]));
    const items: Array<{
      workspaceId: number;
      alias: string;
      repoPath: string;
      worktreePath: string;
      branch: string;
      baseBranch: string;
      existingPrUrl: string | null;
    }> = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.find({ id: wsId });
      if (!ws || ws.status === 'archived') continue;
      const repo = await sources.taksal.repository.get(ws.repository_id);
      const alias = bindings.find((b) => b.workspace_id === wsId)?.alias ?? repo.slug;
      items.push({
        workspaceId: ws.id,
        alias,
        repoPath: repo.local_path,
        worktreePath: ws.worktree_path,
        branch: ws.branch,
        baseBranch: ws.base_branch || repo.default_branch || 'main',
        existingPrUrl: ws.pr_url,
      });
    }

    if (items.length === 0) refuse('No active workspaces attached to this session.');

    const baseBody =
      input.body?.trim() ||
      `Coordinated multi-repo change from Taksal session "${record.title}" (#${record.id}).`;
    const title = input.title.trim();

    const siblingRefs: LinkedPrReference[] = items.map((it) => ({
      repoSlug: it.alias,
      branch: it.branch,
      prUrl: it.existingPrUrl,
    }));

    const results: Array<{
      workspace_id: number;
      repo_alias: string;
      branch: string;
      ok: boolean;
      pr_url: string;
      summary: string;
    }> = [];

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      if (input.auto_commit && existsSync(it.worktreePath)) {
        const preDiff = await inspectWorktreeDiff(it.worktreePath);
        if (preDiff.filesChanged > 0) {
          try {
            await commitWorktree(it.worktreePath, title);
          } catch {
            // proceed to push attempt
          }
        }
      }
      const linkedBody = buildLinkedPrBody(baseBody, it.alias, siblingRefs);
      const res = await pushAndCreatePullRequest({
        repoPath: it.repoPath,
        worktreePath: it.worktreePath,
        branch: it.branch,
        baseBranch: it.baseBranch,
        title,
        body: linkedBody,
        draft: Boolean(input.draft),
      });
      if (res.ok && res.prUrl) {
        siblingRefs[i] = {
          repoSlug: it.alias,
          branch: it.branch,
          prUrl: res.prUrl,
          prNumber: res.prNumber,
        };
      }
      results.push({
        workspace_id: it.workspaceId,
        repo_alias: it.alias.slice(0, 120),
        branch: it.branch.slice(0, 120),
        ok: res.ok,
        pr_url: (res.prUrl ?? '').slice(0, 400),
        summary: res.summary.slice(0, 260),
      });
    }

    return { results };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    let createdCount = 0;
    let failedCount = 0;

    for (const r of prepared.results) {
      if (r.ok && r.pr_url) {
        createdCount += 1;
        const ws = await db.workspace.find({ id: r.workspace_id });
        if (ws) await db.workspace.update(ws, { pr_url: r.pr_url });
      } else {
        failedCount += 1;
      }
      await db.terminal_log.insert({
        workspace_id: r.workspace_id,
        session_id: record.id,
        command: `gh pr create (${r.repo_alias} · ${r.branch})`,
        output: `${r.summary}${r.pr_url ? `\n${r.pr_url}` : ''}`.slice(0, 4000),
        exit_code: r.ok ? 0 : 1,
        created_at: stamp,
      });
    }

    const summaryLines = prepared.results.map(
      (r) => `- ${r.repo_alias} (${r.branch}): ${r.ok ? r.pr_url : r.summary}`,
    );
    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Multi-repo PR run complete (${createdCount} opened, ${failedCount} failed):\n${summaryLines.join('\n')}`,
      reasoning: null,
      tool_name: 'github_multi_pr',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });

    return {
      created_count: createdCount,
      failed_count: failedCount,
      results: prepared.results,
      message: `Opened ${createdCount} PR(s) across ${prepared.results.length} repo(s)${failedCount > 0 ? ` (${failedCount} failed)` : ''}.`,
    };
  },
});

/** 49. Browse GitHub repositories accessible to the signed-in `gh` account/orgs. */
export const discoverGithubRepos = defineCommand({
  source: home,
  target: 'repository',
  input: {
    owner: field.text({ optional: true, max: 80, placeholder: 'Optional org or username' }),
  },
  output: shape({
    repos_json: text({ max: 60_000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare(_ctx, input) {
    return listGithubRepos({ owner: input.owner, limit: 25 });
  },
  async handle({ prepared }) {
    return {
      repos_json: JSON.stringify(prepared.repos),
      count: prepared.repos.length,
      message: prepared.note.slice(0, 240),
    };
  },
});

/** 50. Toggle whether a registered repository is watched in the GitHub PR Cockpit. */
export const toggleWatchRepository = defineCommand({
  source: home,
  target: 'repository',
  write: ['repository'],
  output: shape({ watched: bool(), message: text({ max: 240 }) }),
  async handle({ db, record }) {
    const nextWatched = !record.watched;
    await db.repository.update(record, { watched: nextWatched });
    return {
      watched: nextWatched,
      message: `${nextWatched ? 'Watching' : 'Unwatched'} "${record.slug}" in GitHub Cockpit.`,
    };
  },
});

/** 51. Register (and optionally clone) a GitHub repository of interest into Taksal. */
export const registerGithubRepo = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['repository'] } as const,
  write: ['repository'],
  input: {
    slug: field.text({ min: 3, max: 120, placeholder: 'owner/repo' }),
    name: field.text({ optional: true, max: 100 }),
    default_branch: field.text({ optional: true, max: 60 }),
    remote_url: field.text({ optional: true, max: 240 }),
  },
  output: shape({ repository_id: int(), message: text({ max: 240 }) }),
  async prepare({ sources }, input) {
    const slug = input.slug.trim();
    const existing = (await sources.taksal.repository.where()).find(
      (r) => r.slug.toLowerCase() === slug.toLowerCase(),
    );
    return { slug, existing: existing ?? null };
  },
  async handle({ db, prepared }, input) {
    if (prepared.existing) {
      await db.repository.update(prepared.existing, { active: true, watched: true });
      return {
        repository_id: prepared.existing.id,
        message: `Enabled watching on "${prepared.existing.slug}".`,
      };
    }
    const shortName = input.name?.trim() || prepared.slug.split('/').pop() || prepared.slug;
    const localPath = join(process.cwd(), '.taksal', 'repos', prepared.slug.replace(/[^a-zA-Z0-9._-]+/g, '-'));
    const inserted = await db.repository.insert({
      name: shortName,
      slug: prepared.slug,
      local_path: localPath,
      default_branch: input.default_branch?.trim() || 'main',
      setup_script: null,
      remote_url: input.remote_url?.trim() || `https://github.com/${prepared.slug}.git`,
      active: true,
      watched: true,
    });
    return {
      repository_id: Number(inserted.id),
      message: `Added & watching GitHub repo "${prepared.slug}".`,
    };
  },
});

/** 52. Sync Outbound PRs ("My PRs"), Inbound PRs ("Review Queue"), CI status, and GitHub Notifications across watched repos. */
export const syncGithubCockpit = defineCommand({
  source: home,
  target: 'repository',
  read: ['connector', 'session'],
  sources: { taksal: ['repository', 'github_pr', 'connector', 'external_item'] } as const,
  write: ['github_pr', 'connector', 'external_item'],
  output: shape({
    pr_count: int(),
    notif_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ sources }) {
    const repos = await sources.taksal.repository.where({ watched: true });
    const slugs = Array.from(
      new Set(
        repos
          .map((r) => parseGithubSlug(r.remote_url) ?? (r.slug.includes('/') ? r.slug : null))
          .filter((s): s is string => Boolean(s)),
      ),
    );
    const synced = await syncWatchedGithubPrs({ repoSlugs: slugs });
    const existingPrs = await sources.taksal.github_pr.where();
    const connectors = await sources.taksal.connector.where({ provider: 'github' });
    const existingItems = await sources.taksal.external_item.where({ provider: 'github' });
    return {
      repos,
      synced,
      existingPrs,
      githubConnector: connectors[0] ?? null,
      existingItems,
    };
  },
  async handle({ db, prepared, now }) {
    const stamp = isoNow(now);
    const repoBySlug = new Map<string, (typeof prepared.repos)[number]>();
    for (const r of prepared.repos) {
      repoBySlug.set(r.slug.toLowerCase(), r);
      const ghSlug = parseGithubSlug(r.remote_url);
      if (ghSlug) repoBySlug.set(ghSlug.toLowerCase(), r);
    }
    const prByKey = new Map(prepared.existingPrs.map((p) => [`${p.repo_slug}#${p.pr_number}`, p]));

    for (const pr of prepared.synced.prs) {
      const repo = repoBySlug.get(pr.repoSlug.toLowerCase());
      const key = `${pr.repoSlug}#${pr.prNumber}`;
      const match = prByKey.get(key);
      const checksJson = pr.checks.length > 0 ? JSON.stringify(pr.checks) : null;
      if (match) {
        await db.github_pr.update(match, {
          title: pr.title,
          direction: pr.direction,
          state: pr.state,
          review_decision: pr.reviewDecision,
          ci_status: pr.ciStatus,
          head_sha: pr.headSha,
          checks_json: checksJson,
          head_branch: pr.headBranch,
          base_branch: pr.baseBranch,
          unresolved_comments: pr.unresolvedComments,
          additions: pr.additions,
          deletions: pr.deletions,
          changed_files: pr.changedFiles,
          updated_at: stamp,
        });
      } else {
        await db.github_pr.insert({
          repository_id: repo?.id ?? null,
          repo_slug: pr.repoSlug,
          pr_number: pr.prNumber,
          title: pr.title,
          author: pr.author,
          direction: pr.direction,
          head_branch: pr.headBranch,
          base_branch: pr.baseBranch,
          state: pr.state,
          review_decision: pr.reviewDecision,
          ci_status: pr.ciStatus,
          unresolved_comments: pr.unresolvedComments,
          additions: pr.additions,
          deletions: pr.deletions,
          changed_files: pr.changedFiles,
          pr_url: pr.prUrl,
          head_sha: pr.headSha,
          checks_json: checksJson,
          threads_json: null,
          updated_at: stamp,
        });
      }
    }

    let ghConnectorId = prepared.githubConnector?.id ?? null;
    if (prepared.githubConnector) {
      await db.connector.update(prepared.githubConnector, {
        status: prepared.synced.ok ? 'connected' : 'configured',
        ...(prepared.synced.ok ? { last_sync_at: stamp } : {}),
      });
    } else if (prepared.synced.notifications.length > 0) {
      const created = await db.connector.insert({
        provider: 'github',
        name: 'GitHub Notifications',
        base_url: 'https://github.com',
        credential_env: 'GITHUB_TOKEN',
        channel_or_project: 'watched-repos',
        status: 'connected',
        notify_approvals: false,
        notify_routines: false,
        notify_prs: true,
        enabled: true,
        last_sync_at: stamp,
        created_at: stamp,
      });
      ghConnectorId = Number(created.id);
    }

    if (ghConnectorId != null) {
      const itemByKey = new Map(prepared.existingItems.map((i) => [i.external_key, i]));
      for (const n of prepared.synced.notifications) {
        const match = itemByKey.get(n.key);
        if (match) {
          await db.external_item.update(match, {
            title: n.title,
            subtitle: n.subtitle,
            priority: n.priority,
            updated_at: stamp,
          });
        } else {
          await db.external_item.insert({
            connector_id: ghConnectorId,
            provider: 'github',
            kind: 'notification',
            external_key: n.key,
            title: n.title,
            subtitle: n.subtitle,
            url: n.url,
            status: 'unread',
            priority: n.priority,
            body_markdown: `# ${n.title}\n\nRepository: \`${n.repoSlug}\`\nReason: ${n.reason}\nURL: ${n.url}`,
            repo_slug: n.repoSlug,
            session_id: null,
            updated_at: stamp,
          });
        }
      }
    }

    return {
      pr_count: prepared.synced.prs.length,
      notif_count: prepared.synced.notifications.length,
      message: prepared.synced.note.slice(0, 240),
    };
  },
});

/** 53. Open an Outbound or Inbound GitHub PR inside a dedicated Taksal worktree session (with real PR ref checkout & review threads pinned). */
export const openPrInWorkbench = defineCommand({
  source: home,
  target: 'github_pr',
  read: ['repository', 'workspace', 'session', 'provider_account'],
  sources: { taksal: ['repository', 'workspace', 'session', 'provider_account'] } as const,
  write: ['workspace', 'session', 'session_workspace', 'session_context_item', 'message'],
  input: {
    intent: field.choice(['open', 'review', 'fix_ci'], { optional: true }),
  },
  output: shape({
    session_id: int(),
    workspace_id: int(),
    message: text({ max: 240 }),
    suggested_prompt: text({ max: 4000 }),
  }),
  async prepare({ record, sources }, input) {
    const intent = (input.intent ?? 'open') as 'open' | 'review' | 'fix_ci';
    const repos = await sources.taksal.repository.where();
    const repo =
      (record.repository_id != null ? repos.find((r) => r.id === record.repository_id) : undefined) ??
      repos.find((r) => r.slug.toLowerCase() === record.repo_slug.toLowerCase()) ??
      repos.find((r) => parseGithubSlug(r.remote_url)?.toLowerCase() === record.repo_slug.toLowerCase()) ??
      repos[0];
    if (!repo) refuse('No repository registered in Taksal.');

    const existingWorkspaces = await sources.taksal.workspace.where({ repository_id: repo.id });
    const existingWs = existingWorkspaces.find(
      (w) => w.branch === record.head_branch || w.branch === `${record.head_branch}-pr${record.pr_number}`,
    );
    const existingSessions = existingWs
      ? await sources.taksal.session.where({ workspace_id: existingWs.id }).orderBy('updated_at', 'desc')
      : [];
    const accounts = await sources.taksal.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc');

    const uniqueBranch = `${record.head_branch}-pr${record.pr_number}`;
    let provisionedPath = defaultWorktreePath(repo.slug, uniqueBranch);
    if (!existingWs) {
      try {
        const wt = await provisionWorktree({
          repoPath: repo.local_path,
          repoSlug: repo.slug,
          branch: uniqueBranch,
          baseBranch: record.base_branch,
          worktreePath: provisionedPath,
        });
        provisionedPath = wt.worktreePath;
        await checkoutPrRefIntoWorktree({
          worktreePath: provisionedPath,
          prNumber: record.pr_number,
          branch: uniqueBranch,
        }).catch(() => undefined);
      } catch {
        // Keep deterministic path if repo is not cloned locally yet.
      }
    }

    let failedCiExcerpt = '';
    if (intent === 'fix_ci') {
      try {
        const ci = await fetchFailedCiLogs(existingWs?.worktree_path || provisionedPath || repo.local_path, record.head_branch);
        if (ci.ok && ci.excerpt.trim()) {
          failedCiExcerpt = ci.excerpt.trim().slice(0, 2600);
        }
      } catch {
        // Best-effort CI log fetch; continue gracefully when offline or without gh auth.
      }
    }

    let suggestedPrompt = '';
    if (intent === 'review') {
      suggestedPrompt = [
        `Review GitHub PR #${record.pr_number} (${record.repo_slug}: ${record.head_branch} -> ${record.base_branch}): "${record.title}".`,
        `Inspect the worktree diff against ${record.base_branch}, verify edge cases, regressions, security/typing bugs, and missing tests.`,
        (record.unresolved_comments ?? 0) > 0
          ? `Also verify all ${record.unresolved_comments} unresolved review thread(s) and confirm whether each is addressed.`
          : null,
        record.ci_status && record.ci_status !== 'passing'
          ? `Current CI status is ${record.ci_status} — call out any root cause visible in the diff.`
          : null,
        `Respond with concise, actionable findings anchored to file:line references and a clear Approve / Request Changes recommendation.`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 3900);
    } else if (intent === 'fix_ci') {
      const parts = [
        `Fix failing CI checks on GitHub PR #${record.pr_number} (${record.repo_slug}: ${record.head_branch} -> ${record.base_branch}): "${record.title}".`,
        `1. Inspect the failing CI logs and reproduce the failure locally in this worktree.`,
        `2. Apply the minimal, clean fix without unrelated refactors.`,
        `3. Re-run the failing build/test check to confirm it passes and summarize the fix.`,
      ];
      if (failedCiExcerpt) {
        parts.push('', '### Failing CI Log Excerpt', '```', failedCiExcerpt, '```');
      }
      suggestedPrompt = parts.join('\n').slice(0, 3900);
    }

    return {
      intent,
      repo,
      existingWs: existingWs ?? null,
      existingSession: existingSessions[0] ?? null,
      defaultAccount: accounts[0] ?? null,
      uniqueBranch,
      provisionedPath,
      failedCiExcerpt,
      suggestedPrompt,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const isInbound = record.direction === 'inbound' || prepared.intent === 'review';

    let wsId: number;
    if (prepared.existingWs) {
      wsId = prepared.existingWs.id;
    } else {
      const ws = await db.workspace.insert({
        repository_id: prepared.repo.id,
        name: `PR #${record.pr_number}: ${record.title}`.slice(0, 80),
        branch: prepared.uniqueBranch,
        base_branch: record.base_branch,
        worktree_path: prepared.provisionedPath,
        status: 'ready',
        files_changed: record.changed_files ?? 0,
        insertions: record.additions ?? 0,
        deletions: record.deletions ?? 0,
        diff_summary: `PR #${record.pr_number} (${record.repo_slug}) · ${record.head_branch} -> ${record.base_branch}\n${record.pr_url}`,
        pr_url: record.pr_url,
        is_race_winner: false,
        created_at: stamp,
      });
      wsId = Number(ws.id);
    }

    if (prepared.existingSession) {
      if (prepared.intent === 'fix_ci' && prepared.failedCiExcerpt) {
        await db.session_context_item.insert({
          session_id: prepared.existingSession.id,
          kind: 'note',
          ref: `${record.repo_slug}#${record.pr_number}:ci`,
          title: `Failed CI Logs — PR #${record.pr_number}`,
          content: prepared.failedCiExcerpt,
          tokens_est: estimateTokens(prepared.failedCiExcerpt),
          pinned: true,
          enabled: true,
          created_at: stamp,
        });
      }
      return {
        session_id: prepared.existingSession.id,
        workspace_id: wsId,
        message:
          prepared.intent === 'review'
            ? `Opened PR #${record.pr_number} in Reviewer flow.`
            : prepared.intent === 'fix_ci'
              ? `Opened PR #${record.pr_number} with CI failure context ready.`
              : `Opened existing session for PR #${record.pr_number}.`,
        suggested_prompt: prepared.suggestedPrompt,
      };
    }

    const sess = await db.session.insert({
      workspace_id: wsId,
      parent_session_id: null,
      title: `${prepared.intent === 'fix_ci' ? 'Fix CI' : isInbound ? 'Review' : 'PR'} #${record.pr_number}: ${record.title}`.slice(0, 110),
      agent_role: prepared.intent === 'review' ? 'reviewer' : isInbound ? 'reviewer' : 'lead',
      runtime_kind: 'native',
      permission_mode: prepared.intent === 'review' ? 'plan' : prepared.intent === 'fix_ci' ? 'ask' : isInbound ? 'plan' : 'ask',
      provider_account_id: prepared.defaultAccount?.id ?? null,
      model_override: prepared.defaultAccount?.model_id ?? 'claude-sonnet-4-6',
      race_group: null,
      acp_session_id: null,
      checkpoint_json: null,
      status: 'idle',
      turns_count: 0,
      tokens_used: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      tokens_saved: 0,
      estimated_cost_usd: 0,
      token_budget: 200_000,
      auto_compact_pct: 70,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: false,
      created_at: stamp,
      updated_at: stamp,
    });
    const sessId = Number(sess.id);

    await db.session_workspace.insert({
      session_id: sessId,
      workspace_id: wsId,
      role: 'primary',
      alias: prepared.repo.slug.split('/').pop() || prepared.repo.slug,
      added_by: 'auto',
      created_at: stamp,
    });

    const prBrief = [
      `# GitHub PR #${record.pr_number}: ${record.title}`,
      `- Repository: \`${record.repo_slug}\` (\`${record.head_branch}\` -> \`${record.base_branch}\`)`,
      `- Author: @${record.author} · Direction: ${record.direction} · CI: ${record.ci_status} · Review: ${record.review_decision}`,
      `- Diff: +${record.additions ?? 0}/-${record.deletions ?? 0} across ${record.changed_files ?? 0} file(s)`,
      `- Unresolved threads: ${record.unresolved_comments ?? 0}`,
      `- URL: ${record.pr_url}`,
    ].join('\n');

    await db.session_context_item.insert({
      session_id: sessId,
      kind: 'spec',
      ref: `${record.repo_slug}#${record.pr_number}`,
      title: `PR #${record.pr_number} (${record.repo_slug})`,
      content: prBrief,
      tokens_est: estimateTokens(prBrief),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });

    if (prepared.intent === 'fix_ci' && prepared.failedCiExcerpt) {
      await db.session_context_item.insert({
        session_id: sessId,
        kind: 'note',
        ref: `${record.repo_slug}#${record.pr_number}:ci`,
        title: `Failed CI Logs — PR #${record.pr_number}`,
        content: prepared.failedCiExcerpt,
        tokens_est: estimateTokens(prepared.failedCiExcerpt),
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
    }

    await db.message.insert({
      session_id: sessId,
      role: 'system',
      content:
        prepared.intent === 'fix_ci'
          ? `Opened PR #${record.pr_number} in CI-Fix mode${prepared.failedCiExcerpt ? ' with failed workflow log tail attached' : ''}. Ready to diagnose and patch.`
          : isInbound
            ? `Opened Inbound Review Queue session for PR #${record.pr_number} by @${record.author}. Inspect the diff or run a reviewer audit, then submit Approve / Request Changes from GitHub Hub.`
            : `Opened Outbound PR #${record.pr_number} in worktree (${record.unresolved_comments ?? 0} unresolved comment(s), CI: ${record.ci_status}).`,
      reasoning: null,
      tool_name: 'github_pr',
      model_used: null,
      tokens: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: stamp,
    });

    return {
      session_id: sessId,
      workspace_id: wsId,
      message:
        prepared.intent === 'review'
          ? `Opened PR #${record.pr_number} for 1-click Agent Review.`
          : prepared.intent === 'fix_ci'
            ? `Opened PR #${record.pr_number} for 1-click CI Fix.`
            : `Opened PR #${record.pr_number} in Taksal (${isInbound ? 'Review mode' : 'Fix worktree'}).`,
      suggested_prompt: prepared.suggestedPrompt,
    };
  },
});

/** 54. Submit an APPROVE, REQUEST_CHANGES, or COMMENT review back to GitHub from Taksal. */
export const submitPrReview = defineCommand({
  source: home,
  target: 'github_pr',
  sources: { taksal: ['connector'] } as const,
  write: ['github_pr'],
  input: {
    event: field.choice(['APPROVE', 'REQUEST_CHANGES', 'COMMENT'] as const, { label: 'Decision' }),
    body: field.textarea({ label: 'Review comment', optional: true, max: 2000 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    const res = await submitGithubPrReview({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      event: input.event,
      body: input.body ?? '',
    });
    const connectors = await sources.taksal.connector.where({ enabled: true });
    for (const conn of connectors) {
      if ((conn.provider === 'slack' || conn.provider === 'teams') && Boolean(conn.notify_prs)) {
        await sendConnectorAlert(
          {
            id: conn.id,
            provider: conn.provider as ConnectorProvider,
            name: conn.name,
            base_url: conn.base_url,
            credential_env: conn.credential_env,
            channel_or_project: conn.channel_or_project,
            enabled: conn.enabled,
          },
          {
            eventKind: 'pr',
            title: `PR #${record.pr_number} ${input.event}: ${record.title}`,
            body: res.summary,
            url: record.pr_url,
          },
        ).catch(() => undefined);
      }
    }
    return res;
  },
  async handle({ db, record, prepared, now }, input) {
    const nextDecision =
      input.event === 'APPROVE'
        ? 'approved'
        : input.event === 'REQUEST_CHANGES'
          ? 'changes_requested'
          : 'commented';
    await db.github_pr.update(record, {
      review_decision: nextDecision,
      updated_at: isoNow(now),
    });
    return { message: prepared.summary.slice(0, 240) };
  },
});

/** 55. Merge an approved PR directly from Taksal via squash, merge, or rebase. */
export const mergeGithubPullRequest = defineCommand({
  source: home,
  target: 'github_pr',
  sources: { taksal: ['connector'] } as const,
  write: ['github_pr'],
  input: {
    expected_head: field.text({ max: 40 }),
    method: field.choice(['squash', 'merge', 'rebase'] as const, { optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    const blocker = mergeBlocker(record);
    if (blocker) refuse(blocker);
    if (checkedHead(record) !== input.expected_head) refuse('PR changed. Sync and review again.');
    const res = await mergeGithubPr({
      expectedHead: input.expected_head,
      baseBranch: record.base_branch,
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      method: input.method ?? 'squash',
    });
    if (!res.ok) refuse(res.summary);
    const connectors = await sources.taksal.connector.where({ enabled: true });
    for (const conn of connectors) {
      if ((conn.provider === 'slack' || conn.provider === 'teams') && Boolean(conn.notify_prs)) {
        await sendConnectorAlert(
          {
            id: conn.id,
            provider: conn.provider as ConnectorProvider,
            name: conn.name,
            base_url: conn.base_url,
            credential_env: conn.credential_env,
            channel_or_project: conn.channel_or_project,
            enabled: conn.enabled,
          },
          {
            eventKind: 'pr',
            title: `PR #${record.pr_number} merged (${input.method ?? 'squash'}): ${record.title}`,
            body: res.summary,
            url: record.pr_url,
          },
        ).catch(() => undefined);
      }
    }
    return res;
  },
  async handle({ db, record, prepared, now }) {
    await db.github_pr.update(record, {
      state: 'merged',
      updated_at: isoNow(now),
    });
    return { message: prepared.summary.slice(0, 240) };
  },
});

/** 56. Re-run failed GitHub Actions workflows on a PR branch. */
export const rerunGithubChecks = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }) {
    return rerunFailedGithubActions({
      repoSlug: record.repo_slug,
      branch: record.head_branch,
    });
  },
  async handle({ db, record, prepared, now }) {
    await db.github_pr.update(record, {
      ci_status: 'pending',
      updated_at: isoNow(now),
    });
    return { message: prepared.summary.slice(0, 240) };
  },
});

/** 62. Zero-worktree PR Detail Inspector (body, commits, unified diff, checks, and review threads). */
export const inspectGithubPr = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  output: shape({
    detail_json: text({ max: 120000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    let fallbackChecks: Array<{ name: string; state: string; conclusion: string }> = [];
    let fallbackThreads: Array<{ file: string; line: number; author: string; body: string }> = [];
    try {
      if (record.checks_json) {
        const raw = JSON.parse(record.checks_json) as Array<Record<string, unknown>>;
        fallbackChecks = raw.map((c) => ({
          name: String(c.name ?? 'check'),
          state: String(c.status ?? c.state ?? 'COMPLETED'),
          conclusion: String(c.conclusion ?? c.status ?? ''),
        }));
      }
    } catch {
      // ignore malformed checks_json
    }
    try {
      if (record.threads_json) {
        const raw = JSON.parse(record.threads_json) as Array<Record<string, unknown>>;
        fallbackThreads = raw.map((t) => ({
          file: String(t.file ?? t.path ?? 'diff'),
          line: Number(t.line ?? 1) || 1,
          author: String(t.author ?? 'reviewer'),
          body: String(t.body ?? ''),
        }));
      }
    } catch {
      // ignore malformed threads_json
    }

    const detail = await fetchGithubPrDetail({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      fallbackTitle: record.title,
      fallbackAuthor: record.author,
      headBranch: record.head_branch,
      baseBranch: record.base_branch,
      fallbackState: record.state,
      fallbackChecks,
      fallbackThreads,
    });
    return { detail };
  },
  async handle({ db, record, prepared, now }) {
    const { detail } = prepared;
    await db.github_pr.update(record, {
      // Only a full sync verifies approval and thread counts for a new head.
      ...(detail.source === 'live' ? {
        checks_json: JSON.stringify(detail.checks),
        ci_status: detail.ciStatus,
        ...(detail.headSha && detail.headSha === record.head_sha && detail.baseBranch === record.base_branch
          ? {} : { head_sha: null }),
      } : {}),
      ...(detail.threads.length > 0 ? { threads_json: JSON.stringify(detail.threads) } : {}),
      updated_at: isoNow(now),
    });
    return {
      detail_json: JSON.stringify(detail).slice(0, 120_000),
      message: detail.note.slice(0, 240),
    };
  },
});

/** 63. List recent GitHub Actions workflow runs for a repository / branch. */
export const listGithubActionsRuns = defineCommand({
  source: home,
  target: 'repository',
  input: {
    repo_slug: field.text({ optional: true, max: 160 }),
    branch: field.text({ optional: true, max: 160 }),
    limit: field.number({ optional: true, integer: true }),
  },
  output: shape({
    runs_json: text({ max: 60000 }),
    workflows_json: text({ max: 20000 }),
    source: text({ max: 24 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const slug =
      input.repo_slug?.trim() ||
      parseGithubSlug(record.remote_url) ||
      (record.slug.includes('/') ? record.slug : `rbaljinder/${record.slug}`);
    const res = await listGithubWorkflowRuns({
      repoSlug: slug,
      ...(input.branch ? { branch: input.branch } : {}),
      ...(input.limit ? { limit: input.limit } : {}),
    });
    const workflows = discoverRepoWorkflowDispatches(record.local_path);
    return { res, workflows };
  },
  async handle({ prepared }) {
    return {
      runs_json: JSON.stringify(prepared.res.runs).slice(0, 60_000),
      workflows_json: JSON.stringify(prepared.workflows).slice(0, 20_000),
      source: prepared.res.source,
      message: prepared.res.note.slice(0, 240),
    };
  },
});

/** 64. Inspect GitHub Actions run jobs, step tree, ANSI-cleaned logs, artifacts, and clickable `file:line` annotations. */
export const inspectGithubActionJob = defineCommand({
  source: home,
  target: 'repository',
  input: {
    repo_slug: field.text({ optional: true, max: 160 }),
    run_id: field.number({ integer: true }),
    job_id: field.number({ optional: true, integer: true }),
  },
  output: shape({
    detail_json: text({ max: 120000 }),
    artifacts_json: text({ max: 16000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const slug =
      input.repo_slug?.trim() ||
      parseGithubSlug(record.remote_url) ||
      (record.slug.includes('/') ? record.slug : `rbaljinder/${record.slug}`);
    const [detail, artRes] = await Promise.all([
      fetchWorkflowRunJobsAndLogs({
        repoSlug: slug,
        runId: input.run_id,
        ...(input.job_id ? { jobId: input.job_id } : {}),
      }),
      listGithubRunArtifacts({ repoSlug: slug, runId: input.run_id }),
    ]);
    return { detail, artifacts: artRes.artifacts };
  },
  async handle({ prepared }) {
    return {
      detail_json: JSON.stringify(prepared.detail).slice(0, 120_000),
      artifacts_json: JSON.stringify(prepared.artifacts).slice(0, 16_000),
      message: prepared.detail.note.slice(0, 240),
    };
  },
});

/** 65. Cancel an active GitHub Actions workflow run without leaving Taksal. */
export const cancelGithubActionRun = defineCommand({
  source: home,
  target: 'repository',
  input: {
    repo_slug: field.text({ optional: true, max: 160 }),
    run_id: field.number({ integer: true }),
  },
  output: shape({
    ok: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const slug =
      input.repo_slug?.trim() ||
      parseGithubSlug(record.remote_url) ||
      (record.slug.includes('/') ? record.slug : `rbaljinder/${record.slug}`);
    const res = await cancelGithubWorkflowRun({ repoSlug: slug, runId: input.run_id });
    return { res };
  },
  async handle({ prepared }) {
    return { ok: prepared.res.ok, message: prepared.res.summary.slice(0, 240) };
  },
});

/** 66. Toggle a GitHub PR between Draft and Ready for Review. */
export const togglePrDraft = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  output: shape({
    state: text({ max: 24 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    const toDraft = record.state !== 'draft';
    const res = await toggleGithubPrDraft({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      toDraft,
    });
    return { toDraft, res };
  },
  async handle({ db, record, prepared, now }) {
    const nextState = prepared.toDraft ? 'draft' : 'open';
    await db.github_pr.update(record, { state: nextState, updated_at: isoNow(now) });
    return { state: nextState, message: prepared.res.summary.slice(0, 240) };
  },
});

/** 67. Post a direct reply to a PR review thread without leaving Taksal. */
export const replyGithubPr = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  input: {
    body: field.textarea({ min: 1, max: 4000 }),
    file: field.text({ optional: true, max: 300 }),
    line: field.number({ optional: true, integer: true }),
  },
  output: shape({
    ok: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const res = await replyGithubPrComment({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      body: input.body,
      ...(input.file ? { file: input.file } : {}),
      ...(input.line ? { line: input.line } : {}),
    });
    return { res };
  },
  async handle({ db, record, prepared, now }, input) {
    let threads: Array<{ file: string; line: number; author: string; body: string }> = [];
    try {
      if (record.threads_json) {
        const raw = JSON.parse(record.threads_json) as Array<Record<string, unknown>>;
        threads = raw.map((t) => ({
          file: String(t.file ?? t.path ?? 'diff'),
          line: Number(t.line ?? 1) || 1,
          author: String(t.author ?? 'reviewer'),
          body: String(t.body ?? ''),
        }));
      }
    } catch {
      threads = [];
    }
    threads.push({
      file: input.file || 'PR conversation',
      line: input.line ?? 1,
      author: 'you',
      body: input.body.trim().slice(0, 800),
    });
    await db.github_pr.update(record, {
      threads_json: JSON.stringify(threads),
      updated_at: isoNow(now),
    });
    return { ok: prepared.res.ok, message: prepared.res.summary.slice(0, 240) };
  },
});

/** 72. Submit an atomic batched GitHub PR review with multiple drafted inline comments and optional suggestion blocks. */
export const submitBatchedPrReview = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  input: {
    event: field.text({ max: 24 }),
    body: field.text({ optional: true, max: 2000 }),
    comments_json: field.text({ max: 24000 }),
  },
  output: shape({
    ok: bool(),
    count: int(),
    message: text({ max: 260 }),
  }),
  async prepare({ record }, input) {
    const rawEvent = input.event.trim().toUpperCase();
    const event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT' =
      rawEvent === 'APPROVE' || rawEvent === 'REQUEST_CHANGES' ? rawEvent : 'COMMENT';
    let comments: InlineReviewDraftComment[] = [];
    try {
      const parsed = JSON.parse(input.comments_json) as unknown;
      if (Array.isArray(parsed)) {
        comments = parsed
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((c) => ({
            path: String(c.path ?? ''),
            line: Number(c.line ?? 1) || 1,
            body: String(c.body ?? ''),
            ...(c.suggestion ? { suggestion: String(c.suggestion) } : {}),
          }));
      }
    } catch {
      comments = [];
    }
    const res = await submitBatchedGithubPrReview({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      event,
      ...(input.body ? { body: input.body } : {}),
      comments,
    });
    return { event, res };
  },
  async handle({ db, record, prepared, now }) {
    const nextDecision =
      prepared.event === 'APPROVE'
        ? 'approved'
        : prepared.event === 'REQUEST_CHANGES'
          ? 'changes_requested'
          : record.review_decision;
    await db.github_pr.update(
      record,
      { review_decision: nextDecision, updated_at: isoNow(now) },
    );
    return {
      ok: prepared.res.ok,
      count: prepared.res.count,
      message: prepared.res.summary.slice(0, 260),
    };
  },
});

/** 73. Resolve or reopen a GitHub PR review thread via GraphQL and keep unresolved count synced. */
export const resolveGithubThread = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  input: {
    thread_id: field.text({ optional: true, max: 120 }),
    resolve: field.bool({ optional: true }),
  },
  output: shape({
    ok: bool(),
    unresolved_comments: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    const shouldResolve = input.resolve !== false;
    const res = await resolveGithubPrThread({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      ...(input.thread_id ? { threadId: input.thread_id } : {}),
      resolve: shouldResolve,
    });
    return { shouldResolve, res };
  },
  async handle({ db, record, prepared, now }) {
    const current = record.unresolved_comments ?? 0;
    const nextCount = prepared.shouldResolve ? Math.max(0, current - 1) : current + 1;
    await db.github_pr.update(
      record,
      { unresolved_comments: nextCount, updated_at: isoNow(now) },
    );
    return {
      ok: prepared.res.ok,
      unresolved_comments: nextCount,
      message: prepared.res.summary.slice(0, 240),
    };
  },
});

/** 74. Update a PR head branch from its base branch on GitHub. */
export const updatePrBranchFromBase = defineCommand({
  source: home,
  target: 'github_pr',
  write: ['github_pr'],
  output: shape({
    ok: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    const res = await updateGithubPrBranch({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
    });
    return { res };
  },
  async handle({ db, record, prepared, now }) {
    await db.github_pr.update(record, { updated_at: isoNow(now) });
    return { ok: prepared.res.ok, message: prepared.res.summary.slice(0, 240) };
  },
});

/** 75. Format all unresolved PR review threads into a ready-to-send agent prompt. */
export const fixAllPrThreads = defineCommand({
  source: home,
  target: 'github_pr',
  output: shape({
    prompt: text({ max: 8000 }),
    thread_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    let threads: Array<{ file: string; line: number; author: string; body: string }> = [];
    if (record.threads_json) {
      try {
        const raw = JSON.parse(record.threads_json) as unknown;
        if (Array.isArray(raw)) {
          threads = raw
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((t) => ({
              file: String(t.file ?? t.path ?? 'diff'),
              line: Number(t.line ?? 1) || 1,
              author: String(t.author ?? 'reviewer'),
              body: String(t.body ?? ''),
            }))
            .filter((t) => Boolean(t.body));
        }
      } catch {
        threads = [];
      }
    }
    const prompt = buildFixAllThreadsPrompt({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      title: record.title,
      headBranch: record.head_branch,
      threads,
    });
    return { prompt, threadCount: threads.length };
  },
  async handle({ prepared }) {
    return {
      prompt: prepared.prompt.slice(0, 8000),
      thread_count: prepared.threadCount,
      message: `Prepared fix prompt for ${prepared.threadCount} unresolved PR review thread(s).`,
    };
  },
});

/** 78. Trigger a GitHub Actions `workflow_dispatch` workflow directly from Taksal with typed inputs. */
export const dispatchGithubWorkflowCmd = defineCommand({
  source: home,
  target: 'repository',
  input: {
    repo_slug: field.text({ optional: true, max: 160 }),
    workflow_file: field.text({ min: 3, max: 120 }),
    ref: field.text({ optional: true, max: 120 }),
    inputs_json: field.text({ optional: true, max: 4000 }),
  },
  output: shape({
    ok: bool(),
    message: text({ max: 260 }),
  }),
  async prepare({ record }, input) {
    const slug =
      input.repo_slug?.trim() ||
      parseGithubSlug(record.remote_url) ||
      (record.slug.includes('/') ? record.slug : `rbaljinder/${record.slug}`);
    let parsedInputs: Record<string, string> = {};
    if (input.inputs_json?.trim()) {
      try {
        const raw = JSON.parse(input.inputs_json) as Record<string, unknown>;
        for (const [k, v] of Object.entries(raw)) {
          if (v !== null && v !== undefined) parsedInputs[k] = String(v);
        }
      } catch {
        parsedInputs = {};
      }
    }
    const res = await dispatchGithubWorkflow({
      repoSlug: slug,
      workflowFile: input.workflow_file,
      ...(input.ref ? { ref: input.ref } : {}),
      inputs: parsedInputs,
    });
    return { res };
  },
  async handle({ prepared }) {
    return { ok: prepared.res.ok, message: prepared.res.summary.slice(0, 260) };
  },
});

/** 79. Coordinated Merge Train: topologically merge ready stacked/multi-repo PRs wave by wave and update downstream branches. */
export const mergePrTrain = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['github_pr'] } as const,
  write: ['github_pr'],
  input: {
    strategy: field.text({ optional: true, max: 16 }),
    pr_ids_csv: field.text({ optional: true, max: 400 }),
    expected_heads: field.text({ max: 8000 }),
  },
  output: shape({
    merged_count: int(),
    skipped_count: int(),
    summary_json: text({ max: 16000 }),
    message: text({ max: 260 }),
  }),
  async prepare({ sources }, input) {
    const strategyRaw = (input.strategy ?? 'squash').trim().toLowerCase();
    const strategy: 'squash' | 'merge' | 'rebase' =
      strategyRaw === 'merge' || strategyRaw === 'rebase' ? strategyRaw : 'squash';
    const allPrs = await sources.taksal.github_pr.where();
    const allowedIds = input.pr_ids_csv?.trim()
      ? new Set(
          input.pr_ids_csv
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0),
        )
      : null;
    const candidates = allPrs.filter(
      (p) => p.state !== 'merged' && p.state !== 'closed' && (!allowedIds || allowedIds.has(p.id)),
    );
    let heads: unknown;
    try {
      heads = JSON.parse(input.expected_heads);
    } catch {
      refuse('Invalid train heads. Sync and review again.');
    }
    if (!heads || typeof heads !== 'object' || Array.isArray(heads)) refuse('Invalid train heads. Sync and review again.');
    if (!allowedIds || allowedIds.size !== candidates.length) refuse('Train changed. Sync and review again.');
    const expected = new Map<number, string>();
    for (const pr of candidates) {
      const head = checkedHead(pr);
      if (mergeBlocker(pr) || head !== (heads as Record<string, unknown>)[pr.id]) refuse(`PR #${pr.pr_number} changed or blocked. Sync and review again.`);
      expected.set(pr.id, head);
    }
    const dag = buildPrDependencyGraph(candidates);

    const mergedIds: number[] = [];
    const results: Array<{ key: string; wave: number; status: 'merged' | 'blocked' | 'failed'; detail: string }> = [];
    const mergedBases = new Map<string, string>();

    for (const node of dag.mergeOrder) {
      const blockedByDep = node.dependsOn.filter((dep) => !mergedBases.has(dep));
      if (blockedByDep.length > 0) {
        results.push({
          key: node.key,
          wave: node.wave,
          status: 'blocked',
          detail: `Waiting on ${blockedByDep.join(', ')}`,
        });
        continue;
      }
      if (!node.readyToMerge) {
        results.push({
          key: node.key,
          wave: node.wave,
          status: 'blocked',
          detail: node.blockers.join('; ') || 'Pre-Merge Gate not satisfied',
        });
        continue;
      }
      // GitHub may retarget a child when its parent's branch is deleted.
      // An explicit dependency or a similarly named branch in another repo cannot authorize a new base.
      const parent = dag.nodes.find(p => node.dependsOn.includes(p.key) &&
        p.repoSlug === node.repoSlug && p.headBranch === node.baseBranch);
      const res = await mergeGithubPr({
        expectedHead: expected.get(node.id)!,
        baseBranch: node.baseBranch,
        mergedParentBase: parent && mergedBases.get(parent.key),
        repoSlug: node.repoSlug,
        prNumber: node.prNumber,
        method: strategy,
      });
      if (res.ok) {
        mergedIds.push(node.id);
        mergedBases.set(node.key, res.mergedBase);
        results.push({ key: node.key, wave: node.wave, status: 'merged', detail: res.summary.slice(0, 120) });
      } else {
        results.push({ key: node.key, wave: node.wave, status: 'failed', detail: res.summary.slice(0, 120) });
      }
    }

    return { mergedIds, results, total: dag.mergeOrder.length };
  },
  async handle({ db, prepared, now }) {
    const mergedSet = new Set(prepared.mergedIds);
    const allPrs = await db.github_pr.where();
    for (const pr of allPrs) {
      if (mergedSet.has(pr.id)) {
        await db.github_pr.update(pr, { state: 'merged', updated_at: isoNow(now) });
      }
    }
    const skipped = prepared.total - prepared.mergedIds.length;
    return {
      merged_count: prepared.mergedIds.length,
      skipped_count: skipped,
      summary_json: JSON.stringify(prepared.results).slice(0, 16_000),
      message: `Merge train complete: ${prepared.mergedIds.length} PR(s) merged, ${skipped} blocked/skipped.`,
    };
  },
});

/** Wave 122.1: Check out a pasted GitHub PR (`refs/pull/<N>/head` + live PR review threads) or Issue URL into an isolated worktree session. */
export const checkoutGithubUrlWorktree = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository', 'provider_account'],
  sources: { taksal: ['provider_account'] } as const,
  write: ['workspace', 'session', 'session_workspace', 'diff_comment', 'message'],
  input: {
    kind: field.choice(['pull', 'issues'] as const),
    number: field.int({ min: 1, max: 9_999_999 }),
    repo_slug: field.text({ optional: true, max: 180 }),
    url: field.text({ optional: true, max: 500 }),
  },
  output: shape({
    workspace_id: int(),
    session_id: int(),
    branch: text({ max: 120 }),
    comments_imported: int(),
    fetched_ref: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const accounts = await sources.taksal.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc');
    const slug = input.repo_slug?.trim() || parseGithubSlug(record.remote_url) || record.slug;
    const suffix = Date.now().toString(36).slice(-4);
    const branch = `${input.kind === 'pull' ? 'pr' : 'issue'}-${input.number}-${suffix}`;
    let worktreePath = defaultWorktreePath(record.slug, branch);

    try {
      const wt = await provisionWorktree({
        repoPath: record.local_path,
        repoSlug: record.slug,
        branch,
        baseBranch: record.default_branch,
        worktreePath,
      });
      worktreePath = wt.worktreePath;
    } catch {
      // Keep deterministic worktree path if repository has no local git clone yet.
    }

    let fetchedRef = false;
    let fetchNote = '';
    let title =
      input.kind === 'pull'
        ? `PR #${input.number} (${slug})`
        : `Issue #${input.number} (${slug})`;
    let importedThreads: Array<{ file: string; line: number; author: string; body: string }> = [];
    let filesChanged = 0;
    let insertions = 0;
    let deletions = 0;
    let diffPatch: string | null = null;
    let diffSummary = `${input.kind === 'pull' ? 'PR' : 'Issue'} #${input.number} (${slug})${input.url ? `\n${input.url}` : ''}`;

    if (input.kind === 'pull') {
      const refRes = await checkoutPrRefIntoWorktree({
        worktreePath,
        prNumber: input.number,
        branch,
      }).catch(() => ({ ok: false, note: 'PR ref fetch skipped (offline)' }));
      fetchedRef = refRes.ok;
      fetchNote = refRes.note;

      try {
        const detail = await fetchGithubPrDetail({
          repoSlug: slug,
          prNumber: input.number,
          fallbackTitle: title,
          fallbackAuthor: 'reviewer',
          fallbackState: 'OPEN',
          headBranch: branch,
          baseBranch: record.default_branch,
        });
        if (detail.source === 'live') {
          if (detail.title) title = `PR #${input.number}: ${detail.title}`;
          importedThreads = detail.threads.slice(0, 15).map((t) => ({
            file: t.file,
            line: Math.max(1, Number(t.line) || 1),
            author: t.author || 'reviewer',
            body: t.body,
          }));
        }
      } catch {
        // Offline or unauthenticated `gh` — continue cleanly without review threads.
      }

      try {
        const diff = await inspectWorktreeDiff(worktreePath);
        filesChanged = diff.filesChanged;
        insertions = diff.insertions;
        deletions = diff.deletions;
        if (diff.unifiedDiff) {
          diffSummary = `${diffSummary}\n\n${diff.unifiedDiff}`.slice(0, 180_000);
        }
      } catch {
        // Ignore diff inspection error if worktree is not materialized.
      }
    }

    return {
      slug,
      branch,
      worktreePath,
      fetchedRef,
      fetchNote,
      title,
      importedThreads,
      filesChanged,
      insertions,
      deletions,
      diffSummary,
      defaultAccount: accounts[0] ?? null,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const prUrl =
      input.url?.trim() ||
      `https://github.com/${prepared.slug}/${input.kind === 'pull' ? 'pull' : 'issues'}/${input.number}`;

    const ws = await db.workspace.insert({
      repository_id: record.id,
      name: prepared.title.slice(0, 80),
      branch: prepared.branch,
      base_branch: record.default_branch,
      worktree_path: prepared.worktreePath,
      status: 'ready',
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
      diff_summary: prepared.diffSummary,
      pr_url: input.kind === 'pull' ? prUrl : null,
      is_race_winner: false,
      created_at: stamp,
    });
    const wsId = Number(ws.id);

    const sess = await db.session.insert({
      workspace_id: wsId,
      parent_session_id: null,
      title: `${input.kind === 'pull' ? 'Review' : 'Implement'} ${prepared.title}`.slice(0, 110),
      agent_role: input.kind === 'pull' ? 'reviewer' : 'coder',
      runtime_kind: 'native',
      permission_mode: 'ask',
      provider_account_id: prepared.defaultAccount?.id ?? null,
      model_override: prepared.defaultAccount?.model_id ?? 'claude-sonnet-4-6',
      race_group: null,
      acp_session_id: null,
      checkpoint_json: null,
      status: 'idle',
      turns_count: 0,
      tokens_used: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      tokens_saved: 0,
      estimated_cost_usd: 0,
      token_budget: 200_000,
      auto_compact_pct: 70,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: false,
      created_at: stamp,
      updated_at: stamp,
    });
    const sessId = Number(sess.id);

    await db.session_workspace.insert({
      session_id: sessId,
      workspace_id: wsId,
      role: 'primary',
      alias: record.slug.split('/').pop() || record.slug,
      added_by: 'auto',
      created_at: stamp,
    });

    let importedCount = 0;
    for (const thread of prepared.importedThreads) {
      await db.diff_comment.insert({
        workspace_id: wsId,
        session_id: sessId,
        file_path: thread.file,
        line_number: thread.line,
        body: `[GH @${thread.author}] ${thread.body}`.slice(0, 2000),
        status: 'open',
        created_at: stamp,
      });
      importedCount += 1;
    }

    const summaryLine =
      input.kind === 'pull'
        ? prepared.fetchedRef
          ? `Checked out refs/pull/${input.number}/head into ${prepared.branch}${importedCount > 0 ? ` · ${importedCount} review thread(s) imported` : ''}.`
          : `Created worktree ${prepared.branch} for PR #${input.number} (${prepared.fetchNote || 'local branch fallback'}).`
        : `Created isolated worktree ${prepared.branch} for Issue #${input.number}.`;

    await db.message.insert({
      session_id: sessId,
      role: 'system',
      content: `${summaryLine}\nURL: ${prUrl}`,
      reasoning: null,
      tool_name: 'github_pr',
      model_used: null,
      tokens: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: stamp,
    });

    return {
      workspace_id: wsId,
      session_id: sessId,
      branch: prepared.branch,
      comments_imported: importedCount,
      fetched_ref: prepared.fetchedRef,
      message: summaryLine.slice(0, 240),
    };
  },
});
