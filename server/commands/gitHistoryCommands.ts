/**
 * Modular Git Hunk, Commit History, Blame & PR Stack Commands (`server/commands/gitHistoryCommands.ts`).
 *
 * Wave 36 architectural decomposition out of `commands.ts`:
 * - `runGitHunkOp`, `cancelTerminalCommand`, `inspectCommitHistory`, `inspectCommitDiff`,
 *   `runCommitOp`, `blameWorkspaceFile`, `cascadeRebasePrStack`, `draftPrProofBody`.
 */
import { existsSync } from 'node:fs';
import {
  bool,
  defineCommand,
  defineSource,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import { inspectWorktreeCheckpointDiff } from '../checkpoints.ts';
import { reviewWorktreeDiff } from '../diffReview.ts';
import { launchExternalEditor, type ExternalEditorTarget } from '../editorBridge.ts';
import {
  buildAutoPrProofBundle,
  executeLocalCascadeRebase,
  planStackedPrCascadeRebase,
  updatePullRequestBody,
} from '../github.ts';
import { writeSessionHandoffFile } from '../handoff.ts';
import { discoverPromptTemplates, saveWorkspacePromptTemplate } from '../promptTemplates.ts';
import { cancelWorkspaceTerminalCommand } from '../terminalRunner.ts';
import {
  blameWorktreeFile,
  commitWorktree,
  inspectWorktreeCommitDiff,
  inspectWorktreeDiff,
  listWorktreeCommits,
  runWorktreeBranchStashOp,
  runWorktreeCommitOp,
  runWorktreeHunkOp,
  type WorktreeBranchStashOpKind,
  type WorktreeCommitOpKind,
  type WorktreeHunkOpKind,
} from '../worktree.ts';
import { inspectWorktreeHygiene, sweepSafeWorktrees } from '../worktreeHygiene.ts';

const home = defineSource<Rows>('taksal');

export const runGitHunkOp = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: ['workspace'],
  input: {
    op: field.choice(['stage_hunk', 'unstage_hunk', 'revert_hunk', 'check_patch', 'apply_patch'] as const),
    patch_text: field.text({ min: 8, max: 65_536 }),
  },
  output: shape({
    ok: bool(),
    op: text({ max: 32 }),
    message: text({ max: 320 }),
    staged_files_json: text({ max: 12_000 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo.local_path;
    if (!existsSync(rootDir)) {
      refuse('Worktree path is not materialized on disk yet.');
    }
    const op = input.op as WorktreeHunkOpKind;
    const result = await runWorktreeHunkOp(rootDir, {
      op,
      patchText: input.patch_text,
    });
    const refreshedDiff =
      result.ok && (op === 'revert_hunk' || op === 'apply_patch') && existsSync(record.worktree_path)
        ? await inspectWorktreeDiff(record.worktree_path)
        : null;
    return {
      ok: result.ok,
      op: result.op,
      message: result.message,
      stagedFiles: [...result.state.stagedFiles],
      diff: refreshedDiff
        ? {
            filesChanged: refreshedDiff.filesChanged,
            insertions: refreshedDiff.insertions,
            deletions: refreshedDiff.deletions,
            diffSummary: refreshedDiff.diffSummary,
          }
        : null,
    };
  },
  async handle({ db, record, prepared }) {
    if (prepared.diff) {
      await db.workspace.update(record, {
        files_changed: prepared.diff.filesChanged,
        insertions: prepared.diff.insertions,
        deletions: prepared.diff.deletions,
        diff_summary: prepared.diff.diffSummary,
      });
    }
    return {
      ok: prepared.ok,
      op: prepared.op,
      message: prepared.message.slice(0, 320),
      staged_files_json: JSON.stringify(prepared.stagedFiles).slice(0, 12_000),
    };
  },
});

export const cancelTerminalCommand = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['workspace'],
  write: [],
  input: {},
  output: shape({
    cancelled: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    const res = cancelWorkspaceTerminalCommand(record.id);
    const { cancelWorktreeTestRun } = await import('../testRunner.ts');
    const testCancelled = cancelWorktreeTestRun(record.id);
    const anyCancelled = res.cancelled || testCancelled;
    return {
      cancelled: anyCancelled,
      message: res.cancelled
        ? `Stopped "${(res.command ?? 'command').slice(0, 80)}" after ${(res.elapsedMs / 1000).toFixed(1)}s.`
        : testCancelled
          ? 'Stopped active worktree test suite run.'
          : 'No active terminal or test command is currently running in this worktree.',
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const inspectCommitHistory = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: [],
  input: {
    limit: field.int({ min: 1, max: 50, optional: true }),
  },
  output: shape({
    commits_json: text({ max: 40_000 }),
    count: int(),
  }),
  async prepare({ sources, record }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      return { commits: [] };
    }
    const commits = await listWorktreeCommits(rootDir, input.limit ?? 20);
    return { commits };
  },
  async handle({ prepared }) {
    return {
      commits_json: JSON.stringify(prepared.commits).slice(0, 40_000),
      count: prepared.commits.length,
    };
  },
});

export const inspectCommitDiff = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: [],
  input: {
    sha: field.text({ min: 7, max: 40 }),
  },
  output: shape({
    ok: bool(),
    sha: text({ max: 48 }),
    subject: text({ max: 300 }),
    stat: text({ max: 4000 }),
    patch: text({ max: 120_000 }),
    error: text({ max: 300 }),
  }),
  async prepare({ sources, record }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      return { ok: false, sha: input.sha, subject: '', stat: '', patch: '', error: 'Worktree path is not materialized on disk.' };
    }
    return await inspectWorktreeCommitDiff(rootDir, input.sha);
  },
  async handle({ prepared }) {
    return {
      ok: prepared.ok,
      sha: prepared.sha.slice(0, 48),
      subject: prepared.subject.slice(0, 300),
      stat: prepared.stat.slice(0, 4000),
      patch: prepared.patch.slice(0, 120_000),
      error: (prepared.error ?? '').slice(0, 300),
    };
  },
});

export const runCommitOp = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: ['workspace'],
  input: {
    op: field.choice(['cherry_pick', 'squash_last'] as const),
    sha: field.text({ min: 7, max: 40, optional: true }),
    count: field.int({ min: 2, max: 20, optional: true }),
    message: field.text({ max: 240, optional: true }),
  },
  output: shape({
    ok: bool(),
    op: text({ max: 32 }),
    message: text({ max: 320 }),
    commits_json: text({ max: 40_000 }),
  }),
  async prepare({ sources, record }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      refuse('Worktree path is not materialized on disk yet.');
    }
    const res = await runWorktreeCommitOp({
      worktreePath: rootDir,
      op: input.op as WorktreeCommitOpKind,
      sha: input.sha,
      count: input.count,
      message: input.message,
    });
    const diff = res.ok && existsSync(record.worktree_path) ? await inspectWorktreeDiff(record.worktree_path) : null;
    return { res, diff };
  },
  async handle({ db, record, prepared }) {
    if (prepared.diff) {
      await db.workspace.update(record, {
        files_changed: prepared.diff.filesChanged,
        insertions: prepared.diff.insertions,
        deletions: prepared.diff.deletions,
        diff_summary: prepared.diff.diffSummary,
      });
    }
    return {
      ok: prepared.res.ok,
      op: prepared.res.op,
      message: prepared.res.message.slice(0, 320),
      commits_json: JSON.stringify(prepared.res.commits).slice(0, 40_000),
    };
  },
});

export const blameWorkspaceFile = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: [],
  input: {
    path: field.text({ min: 1, max: 500 }),
  },
  output: shape({
    ok: bool(),
    path: text({ max: 500 }),
    lines_json: text({ max: 90_000 }),
    error: text({ max: 300 }),
  }),
  async prepare({ sources, record }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      return { ok: false, path: input.path, lines: [], error: 'Worktree path is not materialized on disk.' };
    }
    return await blameWorktreeFile(rootDir, input.path);
  },
  async handle({ prepared }) {
    return {
      ok: prepared.ok,
      path: prepared.path.slice(0, 500),
      lines_json: JSON.stringify(prepared.lines).slice(0, 90_000),
      error: (prepared.error ?? '').slice(0, 300),
    };
  },
});

export const cascadeRebasePrStack = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['github_pr'] } as const,
  read: ['repository'],
  write: [],
  input: {
    pr_ids_json: field.text({ max: 4000, optional: true }),
    dry_run: field.bool({ optional: true }),
  },
  output: shape({
    ok: bool(),
    dry_run: bool(),
    summary: text({ max: 320 }),
    outcomes_json: text({ max: 16_000 }),
  }),
  async prepare({ record, sources }, input) {
    const allPrs = await sources.taksal.github_pr.where({ repository_id: record.id });
    let filterIds: Set<number> | null = null;
    if (input.pr_ids_json) {
      try {
        const parsed = JSON.parse(input.pr_ids_json) as unknown;
        if (Array.isArray(parsed)) {
          filterIds = new Set(parsed.map((x) => Number(x)).filter((n) => Number.isFinite(n)));
        }
      } catch {
        // ignore invalid json filter
      }
    }
    const candidates = allPrs.filter((p) => !filterIds || filterIds.has(p.id));
    const plan = planStackedPrCascadeRebase(candidates);
    if (plan.hasCycle) {
      return {
        ok: false,
        dryRun: input.dry_run !== false,
        summary: 'Cannot cascade rebase: PR dependency cycle detected.',
        outcomes: [],
      };
    }
    if (!existsSync(record.local_path)) {
      return {
        ok: false,
        dryRun: input.dry_run !== false,
        summary: 'Repository local path is not materialized on disk.',
        outcomes: [],
      };
    }
    return await executeLocalCascadeRebase({
      repoPath: record.local_path,
      steps: plan.steps,
      dryRun: input.dry_run !== false,
    });
  },
  async handle({ prepared }) {
    return {
      ok: prepared.ok,
      dry_run: prepared.dryRun,
      summary: prepared.summary.slice(0, 320),
      outcomes_json: JSON.stringify(prepared.outcomes).slice(0, 16_000),
    };
  },
});

export const draftPrProofBody = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository', 'verification_run'] } as const,
  read: ['workspace'],
  write: [],
  input: {
    ticket_refs_json: field.text({ max: 2000, optional: true }),
  },
  output: shape({
    markdown: text({ max: 24_000 }),
    summary: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    const commits = rootDir && existsSync(rootDir) ? await listWorktreeCommits(rootDir, 10) : [];
    const diffReview = rootDir && existsSync(rootDir)
      ? await reviewWorktreeDiff(rootDir, record.diff_summary, { mode: 'fast' })
      : null;
    const verRuns = await sources.taksal.verification_run.where({ workspace_id: record.id });
    const latestVer = [...verRuns].sort((a, b) => b.id - a.id)[0];
    let ticketRefs: string[] = [];
    if (input.ticket_refs_json) {
      try {
        const parsed = JSON.parse(input.ticket_refs_json) as unknown;
        if (Array.isArray(parsed)) ticketRefs = parsed.map(String).filter(Boolean).slice(0, 8);
      } catch {
        // ignore
      }
    }
    const markdown = buildAutoPrProofBundle({
      branch: record.branch,
      baseBranch: record.base_branch || 'main',
      commits,
      filesChanged: record.files_changed ?? 0,
      insertions: record.insertions ?? 0,
      deletions: record.deletions ?? 0,
      reviewVerdict: diffReview?.verdict,
      reviewSummary: diffReview?.summary,
      verificationStatus: latestVer?.status,
      verificationSummary: latestVer?.summary ?? undefined,
      ticketRefs,
    });
    return { markdown, commitCount: commits.length };
  },
  async handle({ prepared }) {
    return {
      markdown: prepared.markdown.slice(0, 24_000),
      summary: `Generated PR proof body (${prepared.commitCount} commit(s)).`,
    };
  },
});

export const openInExternalEditor = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace'],
  write: [],
  input: {
    editor: field.choice(['vscode', 'cursor', 'zed', 'terminal']),
    file_path: field.text({ max: 400, optional: true }),
    line: field.number({ integer: true, min: 1, max: 500_000, optional: true }),
    dry_run: field.bool({ optional: true }),
  },
  output: shape({
    ok: bool(),
    editor: text({ max: 32 }),
    command_preview: text({ max: 600 }),
    message: text({ max: 300 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      refuse('Workspace directory does not exist on disk yet.');
    }
    const res = launchExternalEditor({
      editor: input.editor as ExternalEditorTarget,
      worktreePath: rootDir,
      filePath: input.file_path?.trim() || undefined,
      line: input.line != null ? Number(input.line) : undefined,
      dryRun: Boolean(input.dry_run),
    });
    return { res };
  },
  async handle({ prepared }) {
    return {
      ok: prepared.res.ok,
      editor: prepared.res.editor,
      command_preview: prepared.res.commandPreview.slice(0, 600),
      message: prepared.res.message.slice(0, 300),
    };
  },
});

export const inspectAndSweepWorktrees = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['workspace', 'session'] } as const,
  read: ['repository', 'workspace', 'session'],
  write: ['workspace'],
  input: {
    sweep: field.bool({ optional: true }),
    workspace_ids_json: field.text({ max: 4000, optional: true }),
  },
  output: shape({
    report_json: text({ max: 24_000 }),
    reclaimable_count: int(),
    reclaimable_bytes: int(),
    removed_count: int(),
    reclaimed_bytes: int(),
    message: text({ max: 300 }),
  }),
  async prepare({ record, sources }, input) {
    const workspaces = await sources.taksal.workspace.where({ repository_id: record.id });
    const sessions = await sources.taksal.session.where();
    const sessionsByWs = new Map<number, typeof sessions>();
    for (const s of sessions) {
      const list = sessionsByWs.get(s.workspace_id) ?? [];
      list.push(s);
      sessionsByWs.set(s.workspace_id, list);
    }
    const hygieneInputs = workspaces.map((ws) => {
      const linked = sessionsByWs.get(ws.id) ?? [];
      const isActiveSession = linked.some((s) => !s.archived && (s.status === 'running' || s.status === 'awaiting_approval'));
      const hasPinnedSession = linked.some((s) => !s.archived && Boolean(s.pinned));
      return {
        workspaceId: ws.id,
        name: ws.name,
        branch: ws.branch,
        baseBranch: ws.base_branch || record.default_branch || 'main',
        worktreePath: ws.worktree_path,
        repoPath: record.local_path,
        status: ws.status,
        isActiveSession,
        hasPinnedSession,
      };
    });

    let selectedIds: number[] | undefined;
    if (input.workspace_ids_json) {
      try {
        const parsed = JSON.parse(input.workspace_ids_json) as unknown;
        if (Array.isArray(parsed)) {
          selectedIds = parsed.map(Number).filter((n) => Number.isFinite(n) && n > 0);
        }
      } catch {
        // ignore invalid filter JSON
      }
    }

    if (input.sweep) {
      const swept = await sweepSafeWorktrees(hygieneInputs, selectedIds);
      const afterReport = await inspectWorktreeHygiene(hygieneInputs);
      return {
        report: afterReport,
        removedIds: swept.removedWorkspaceIds,
        reclaimedBytes: swept.reclaimedBytes,
      };
    }

    const report = await inspectWorktreeHygiene(hygieneInputs);
    return {
      report,
      removedIds: [] as readonly number[],
      reclaimedBytes: 0,
    };
  },
  async handle({ db, prepared }) {
    for (const wsId of prepared.removedIds) {
      try {
        const ws = await db.workspace.get(wsId);
        await db.workspace.update(ws, { status: 'archived' });
      } catch {
        // workspace may already be archived
      }
    }
    const mb = (prepared.reclaimedBytes / (1024 * 1024)).toFixed(1);
    const reclaimMb = (prepared.report.reclaimableBytes / (1024 * 1024)).toFixed(1);
    return {
      report_json: JSON.stringify(prepared.report).slice(0, 24_000),
      reclaimable_count: prepared.report.reclaimableCount,
      reclaimable_bytes: Math.min(2_147_483_647, Math.round(prepared.report.reclaimableBytes)),
      removed_count: prepared.removedIds.length,
      reclaimed_bytes: Math.min(2_147_483_647, Math.round(prepared.reclaimedBytes)),
      message:
        prepared.removedIds.length > 0
          ? `Swept ${prepared.removedIds.length} clean/merged worktree(s), reclaiming ${mb} MB.`
          : prepared.report.reclaimableCount > 0
            ? `Found ${prepared.report.reclaimableCount} safe-to-sweep worktree(s) (${reclaimMb} MB reclaimable).`
            : `All ${prepared.report.totalWorktrees} worktree(s) are active or clean — nothing stale to sweep.`,
    };
  },
});

export const inspectCheckpointDiff = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  read: ['session', 'workspace'],
  write: [],
  input: {
    checkpoint_id: field.text({ min: 1, max: 160 }),
  },
  output: shape({
    ok: bool(),
    checkpoint_id: text({ max: 160 }),
    undo_checkpoint_id: text({ max: 160 }),
    label: text({ max: 200 }),
    files_json: text({ max: 8000 }),
    insertions: int(),
    deletions: int(),
    patch: text({ max: 26_000 }),
    summary: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (!ws || !existsSync(ws.worktree_path)) {
      refuse('Session worktree is not provisioned on disk.');
    }
    const diff = await inspectWorktreeCheckpointDiff({
      worktreePath: ws.worktree_path,
      sessionId: record.id,
      checkpointId: input.checkpoint_id.trim(),
    });
    return { diff };
  },
  async handle({ prepared }) {
    const d = prepared.diff;
    return {
      ok: d.ok,
      checkpoint_id: d.checkpointId.slice(0, 160),
      undo_checkpoint_id: d.undoCheckpointId.slice(0, 160),
      label: d.label.slice(0, 200),
      files_json: JSON.stringify(d.files).slice(0, 8000),
      insertions: d.insertions,
      deletions: d.deletions,
      patch: d.patch.slice(0, 26_000),
      summary: d.summary.slice(0, 320),
    };
  },
});

export const listPromptTemplates = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {},
  output: shape({
    templates_json: text({ max: 48_000 }),
    count: int(),
  }),
  async prepare({ record }) {
    const templates = discoverPromptTemplates(record.local_path);
    return { templates };
  },
  async handle({ prepared }) {
    return {
      templates_json: JSON.stringify(prepared.templates).slice(0, 48_000),
      count: prepared.templates.length,
    };
  },
});

export const savePromptTemplate = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    name: field.text({ min: 1, max: 64 }),
    description: field.text({ max: 140, optional: true }),
    body: field.text({ min: 1, max: 6000 }),
  },
  output: shape({
    ok: bool(),
    slug: text({ max: 64 }),
    file_path: text({ max: 200 }),
    templates_json: text({ max: 48_000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record }, input) {
    if (!record.local_path || !existsSync(record.local_path)) {
      refuse('Repository path does not exist on disk.');
    }
    const saved = saveWorkspacePromptTemplate({
      repoPath: record.local_path,
      name: input.name,
      description: input.description,
      body: input.body,
    });
    const templates = discoverPromptTemplates(record.local_path);
    return { saved, templates };
  },
  async handle({ prepared }) {
    return {
      ok: prepared.saved.ok,
      slug: prepared.saved.slug.slice(0, 64),
      file_path: prepared.saved.filePath.slice(0, 200),
      templates_json: JSON.stringify(prepared.templates).slice(0, 48_000),
      message: prepared.saved.message.slice(0, 240),
    };
  },
});

export const runWorktreeBranchStashCmd = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['workspace', 'repository'],
  write: ['workspace'],
  input: {
    op: field.choice([
      'list',
      'checkout',
      'create_branch',
      'stash_push',
      'stash_pop',
      'stash_drop',
      'stash_show',
      'rebase_base',
    ]),
    branch_name: field.text({ max: 140, optional: true }),
    stash_ref: field.text({ max: 40, optional: true }),
    message: field.text({ max: 160, optional: true }),
  },
  output: shape({
    ok: bool(),
    op: text({ max: 32 }),
    message: text({ max: 320 }),
    diff_preview: text({ max: 16_500 }),
    conflicts_json: text({ max: 4000 }),
    snapshot_json: text({ max: 32_000 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const rootDir = existsSync(record.worktree_path) ? record.worktree_path : repo?.local_path ?? '';
    if (!rootDir || !existsSync(rootDir)) {
      refuse('Worktree directory does not exist on disk yet.');
    }
    const baseBranch = record.base_branch || repo?.default_branch || 'main';
    const result = await runWorktreeBranchStashOp(rootDir, {
      op: input.op as WorktreeBranchStashOpKind,
      branchName: input.branch_name,
      baseBranch,
      stashRef: input.stash_ref,
      message: input.message,
    });
    return { result };
  },
  async handle({ db, record, prepared }) {
    const res = prepared.result;
    if (res.ok && (res.op === 'checkout' || res.op === 'create_branch') && res.snapshot.currentBranch) {
      await db.workspace.update(record, { branch: res.snapshot.currentBranch });
    }
    return {
      ok: res.ok,
      op: res.op,
      message: res.message.slice(0, 320),
      diff_preview: res.diffPreview.slice(0, 16_500),
      conflicts_json: JSON.stringify(res.conflicts).slice(0, 4000),
      snapshot_json: JSON.stringify(res.snapshot).slice(0, 32_000),
    };
  },
});

export const handoffSession = defineCommand({
  source: home,
  target: 'session',
  sources: {
    taksal: ['workspace', 'repository', 'message', 'verification_run', 'diff_comment', 'session_workspace'],
  } as const,
  read: [
    'session',
    'workspace',
    'repository',
    'provider_account',
    'message',
    'verification_run',
    'diff_comment',
    'session_workspace',
  ],
  write: ['session', 'message', 'session_workspace', 'session_context_item'],
  input: {
    title: field.text({ max: 140, optional: true }),
  },
  output: shape({
    new_session_id: int(),
    file_path: text({ max: 120 }),
    distilled_turns: int(),
    brief_markdown: text({ max: 12_000 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (!ws) refuse('Session workspace was not found.');
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const [msgs, vruns, comments, links] = await Promise.all([
      sources.taksal.message.where({ session_id: record.id }),
      sources.taksal.verification_run.where({ session_id: record.id }),
      sources.taksal.diff_comment.where({ workspace_id: ws.id }),
      sources.taksal.session_workspace.where({ session_id: record.id }),
    ]);

    const diffReport = existsSync(ws.worktree_path) ? await inspectWorktreeDiff(ws.worktree_path) : null;
    const latestVerify = [...vruns].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
    const openCommentsCount = comments.filter((c) => c.status === 'open').length;

    const handoff = writeSessionHandoffFile(ws.worktree_path, {
      sessionTitle: record.title,
      branch: ws.branch,
      baseBranch: ws.base_branch || repo?.default_branch || 'main',
      repoName: repo?.name ?? ws.name,
      messages: msgs.map((m) => ({ role: m.role, content: m.content, createdAt: m.created_at })),
      changedFiles: (diffReport?.files ?? []).map((f) => f.path),
      insertions: diffReport?.insertions ?? ws.insertions ?? 0,
      deletions: diffReport?.deletions ?? ws.deletions ?? 0,
      verifySummary: latestVerify ? `${latestVerify.status}: ${latestVerify.summary ?? ''}` : null,
      openCommentsCount,
    });

    const newTitle = (input.title?.trim() || `${record.title} (Handoff)`).slice(0, 120);
    return { ws, repo, links, handoff, newTitle };
  },
  async handle({ db, record, now, prepared }) {
    const isoNow = now().toISOString();
    const created = await db.session.insert({
      workspace_id: record.workspace_id,
      parent_session_id: record.id,
      title: prepared.newTitle,
      agent_role: record.agent_role,
      runtime_kind: record.runtime_kind,
      permission_mode: record.permission_mode,
      provider_account_id: record.provider_account_id,
      model_override: record.model_override,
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
      token_budget: record.token_budget,
      auto_compact_pct: record.auto_compact_pct,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: record.full_access,
      created_at: isoNow,
      updated_at: isoNow,
    });

    // Carry over attached multi-repo workspaces
    if (prepared.links.length > 0) {
      for (const link of prepared.links) {
        await db.session_workspace.insert({
          session_id: created.id,
          workspace_id: link.workspace_id,
          role: link.role,
          alias: link.alias,
          added_by: 'auto',
          created_at: isoNow,
        });
      }
    } else {
      await db.session_workspace.insert({
        session_id: created.id,
        workspace_id: record.workspace_id,
        role: 'primary',
        alias: prepared.repo?.slug ?? prepared.ws.name,
        added_by: 'auto',
        created_at: isoNow,
      });
    }

    // Seed handoff context item + opening summary message in the fresh session
    await db.session_context_item.insert({
      session_id: created.id,
      kind: 'compaction',
      ref: prepared.handoff.filePath,
      title: `Handoff from #${record.id} ${record.title}`.slice(0, 120),
      content: prepared.handoff.markdown.slice(0, 12_000),
      tokens_est: Math.max(100, Math.round(prepared.handoff.markdown.length / 4)),
      pinned: true,
      enabled: true,
      created_at: isoNow,
    });

    await db.message.insert({
      session_id: created.id,
      role: 'assistant',
      content: prepared.handoff.markdown.slice(0, 12_000),
      reasoning: null,
      tool_name: null,
      model_used: 'taksal-handoff',
      tokens: Math.max(80, Math.round(prepared.handoff.markdown.length / 4)),
      created_at: isoNow,
    });

    return {
      new_session_id: created.id,
      file_path: prepared.handoff.filePath,
      distilled_turns: prepared.handoff.distilledTurns,
      brief_markdown: prepared.handoff.markdown.slice(0, 12_000),
      message: `Handed off #${record.id} (${prepared.handoff.distilledTurns} turns) into clean session #${created.id}${prepared.handoff.writtenToDisk ? ' and wrote .taksal-handoff.md' : ''}.`,
    };
  },
});

export const syncPrProofBody = defineCommand({
  source: home,
  target: 'github_pr',
  sources: { taksal: ['repository', 'workspace', 'verification_run'] } as const,
  read: ['github_pr', 'repository', 'workspace', 'verification_run'],
  write: [],
  input: {
    custom_body: field.text({ max: 24_000, optional: true }),
  },
  output: shape({
    ok: bool(),
    source: text({ max: 24 }),
    markdown: text({ max: 24_000 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const repoId = record.repository_id;
    const repo = repoId != null ? await sources.taksal.repository.get(repoId) : null;
    const workspaces = repoId != null ? await sources.taksal.workspace.where({ repository_id: repoId }) : [];
    const matchingWs = workspaces.find((w) => w.branch === record.head_branch) ?? workspaces[0];
    const vruns = matchingWs
      ? await sources.taksal.verification_run.where({ workspace_id: matchingWs.id })
      : [];
    const latestVerify = [...vruns].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];

    let markdown = input.custom_body?.trim() || '';
    if (!markdown) {
      const worktreeRoot = matchingWs && existsSync(matchingWs.worktree_path) ? matchingWs.worktree_path : repo?.local_path ?? '';
      const commits = worktreeRoot && existsSync(worktreeRoot) ? await listWorktreeCommits(worktreeRoot, 8) : [];
      const diff = worktreeRoot && existsSync(worktreeRoot) ? await inspectWorktreeDiff(worktreeRoot) : null;
      markdown = buildAutoPrProofBundle({
        branch: record.head_branch,
        baseBranch: record.base_branch || 'main',
        commits: commits.map((c) => ({ shortSha: c.shortSha, subject: c.subject })),
        filesChanged: diff?.filesChanged ?? record.changed_files ?? 0,
        insertions: diff?.insertions ?? record.additions ?? 0,
        deletions: diff?.deletions ?? record.deletions ?? 0,
        verificationStatus: latestVerify?.status ?? undefined,
        verificationSummary: latestVerify?.summary ?? undefined,
      });
    }

    const res = await updatePullRequestBody({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      body: markdown,
    });
    return { res, markdown };
  },
  async handle({ prepared }) {
    return {
      ok: prepared.res.ok,
      source: prepared.res.source,
      markdown: prepared.markdown.slice(0, 24_000),
      message: prepared.res.summary.slice(0, 320),
    };
  },
});

export const runMultiRepoGitSync = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository'] } as const,
  read: ['session', 'session_workspace', 'workspace', 'repository'],
  write: ['workspace'],
  input: {
    op: field.choice(['commit_all', 'branch_all']),
    commit_message: field.text({ max: 200, optional: true }),
    branch_name: field.text({ max: 140, optional: true }),
  },
  output: shape({
    ok: bool(),
    succeeded_count: int(),
    total_count: int(),
    results_json: text({ max: 12_000 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const links = await sources.taksal.session_workspace.where({ session_id: record.id });
    const wsIds = [...new Set([record.workspace_id, ...links.map((l) => l.workspace_id)])];
    const results: {
      workspaceId: number;
      alias: string;
      ok: boolean;
      newBranch?: string;
      detail: string;
    }[] = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.get(wsId);
      if (!ws || !existsSync(ws.worktree_path)) continue;
      const repo = await sources.taksal.repository.get(ws.repository_id);
      const alias = repo?.name ?? ws.name;
      if (input.op === 'commit_all') {
        const msg = input.commit_message?.trim() || `chore: sync multi-repo changes (${ws.branch})`;
        try {
          const liveDiff = await inspectWorktreeDiff(ws.worktree_path);
          if (liveDiff.filesChanged === 0) {
            results.push({
              workspaceId: ws.id,
              alias,
              ok: true,
              detail: 'Clean working tree (nothing to commit)',
            });
          } else {
            const committed = await commitWorktree(ws.worktree_path, msg);
            results.push({
              workspaceId: ws.id,
              alias,
              ok: true,
              detail: committed.sha ? `Committed ${committed.sha.slice(0, 7)}` : 'Committed',
            });
          }
        } catch (err) {
          results.push({
            workspaceId: ws.id,
            alias,
            ok: false,
            detail: err instanceof Error ? err.message.slice(0, 180) : 'Commit failed',
          });
        }
      } else {
        const branchName = input.branch_name?.trim() || '';
        if (!branchName) refuse('Branch name is required for synchronized branch switch.');
        const res = await runWorktreeBranchStashOp(ws.worktree_path, {
          op: 'create_branch',
          branchName,
          baseBranch: ws.base_branch || repo?.default_branch || 'main',
        });
        // Fallback to checkout if branch already exists
        if (!res.ok && /already exists/i.test(res.message)) {
          const sw = await runWorktreeBranchStashOp(ws.worktree_path, {
            op: 'checkout',
            branchName,
            baseBranch: ws.base_branch || repo?.default_branch || 'main',
          });
          results.push({
            workspaceId: ws.id,
            alias,
            ok: sw.ok,
            newBranch: sw.ok ? sw.snapshot.currentBranch : undefined,
            detail: sw.message,
          });
        } else {
          results.push({
            workspaceId: ws.id,
            alias,
            ok: res.ok,
            newBranch: res.ok ? res.snapshot.currentBranch : undefined,
            detail: res.message,
          });
        }
      }
    }
    return { results };
  },
  async handle({ db, prepared }) {
    for (const r of prepared.results) {
      if (r.ok && r.newBranch) {
        try {
          const ws = await db.workspace.get(r.workspaceId);
          await db.workspace.update(ws, { branch: r.newBranch });
        } catch {
          // ignore
        }
      }
    }
    const succeeded = prepared.results.filter((r) => r.ok).length;
    const total = prepared.results.length;
    return {
      ok: succeeded === total && total > 0,
      succeeded_count: succeeded,
      total_count: total,
      results_json: JSON.stringify(prepared.results).slice(0, 12_000),
      message: `Multi-repo sync completed: ${succeeded}/${total} worktree(s) succeeded.`,
    };
  },
});




