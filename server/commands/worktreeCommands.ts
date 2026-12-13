/**
 * Modular Worktree Files, Terminal, Search, Merge & Multi-Repo Commands (`server/commands/worktreeCommands.ts`).
 * Extracted in Wave 47.2 from `commands.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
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
import { redactSecrets } from '../agent.ts';
import { extractLogFileLocations } from '../github.ts';
import { runCancellableTerminalCommand } from '../terminalRunner.ts';
import {
  commitWorktree,
  defaultWorktreePath,
  indexWorktreeSymbols,
  inspectCheckout,
  inspectWorktreeDiff,
  listWorktreeFiles,
  mergeWorktreeBranch,
  openWorktreeSandbox,
  provisionWorktree,
  revertWorktreeFile as revertWorktreeFileOnDisk,
  runWorktreeGitOp,
  searchMultiWorktreeFiles,
  searchWorktreeFiles,
} from '../worktree.ts';
import { detectLanguage, home, isoNow, slugifyBranch } from './shared.ts';

/** 18. T3 Code / Cursor: read real worktree files + file tree via `@mistriwork/acp` root-contained sandbox. */
export const readWorktreeFile = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  input: {
    file_path: field.text({ optional: true, max: 300, placeholder: 'server/worktree.ts' }),
  },
  output: shape({
    path: text({ max: 300 }),
    content: text({ max: 65536 }),
    language: text({ max: 40 }),
    files: list(text({ max: 300 }), { max: 200 }),
    root_mode: text({ max: 40 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Archived workspace files cannot be inspected.');

    const repo = await sources.taksal.repository.get(record.repository_id);
    const hasWorktree = existsSync(record.worktree_path);
    const rootDir = hasWorktree ? record.worktree_path : repo.local_path;
    const rootMode = hasWorktree ? 'worktree' : 'repository';

    if (!existsSync(rootDir)) {
      return {
        path: input.file_path?.trim() || 'README.md',
        content: '// Workspace directory is not yet materialized on disk. Click "+ Worktree" to provision one.',
        language: 'text',
        files: [] as string[],
        root_mode: 'unmaterialized',
      };
    }

    const files = await listWorktreeFiles(rootDir, 150);
    const requested = input.file_path?.trim();
    const chosen = requested || files.find((f) => f.endsWith('.ts') || f.endsWith('.tsx')) || files[0] || 'README.md';
    const sandbox = openWorktreeSandbox(rootDir);

    let content = '';
    try {
      const raw = await sandbox.readFile(chosen);
      content = redactSecrets(raw).slice(0, 65_000);
    } catch (err) {
      content = `// Unable to read "${chosen}": ${err instanceof Error ? err.message : String(err)}`;
    }

    return {
      path: chosen,
      content,
      language: detectLanguage(chosen),
      files,
      root_mode: rootMode,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** 19. T3 Code / Cursor: save a direct edit from `<CodeSurface editable />` into the isolated worktree and refresh diff. */
export const saveWorktreeFile = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  input: {
    file_path: field.text({ min: 1, max: 300, placeholder: 'src/index.ts' }),
    content: field.textarea({ max: 65536 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }, input) {
    if (record.status === 'archived') refuse('Cannot edit files in an archived workspace.');
    if (!existsSync(record.worktree_path)) {
      refuse('This demo workspace is not materialized as an isolated worktree yet. Provision one with "+ Worktree" to edit files safely.');
    }

    const sandbox = openWorktreeSandbox(record.worktree_path);
    const targetPath = input.file_path.trim();
    await sandbox.writeFile(targetPath, input.content);
    const diff = await inspectWorktreeDiff(record.worktree_path);
    return {
      targetPath,
      bytes: input.content.length,
      filesChanged: diff.filesChanged,
      insertions: diff.insertions,
      deletions: diff.deletions,
      diffSummary: diff.diffSummary,
    };
  },
  async handle({ db, record, prepared }) {
    await db.workspace.update(record, {
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
      diff_summary: prepared.diffSummary,
    });
    return {
      message: `Saved ${prepared.targetPath} (${prepared.bytes} bytes) — diff updated (+${prepared.insertions}/-${prepared.deletions}).`,
    };
  },
});

/** 20. Superset / T3 Code: run a live shell command inside the worktree with persistent cwd and stack-trace location extraction. */
export const runTerminalCommand = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  read: ['session'],
  write: ['terminal_log'],
  input: {
    command: field.text({ min: 1, max: 500, placeholder: 'git status --short' }),
    session_id: field.number({ optional: true, integer: true }),
    cwd_rel: field.text({ optional: true, max: 240 }),
  },
  output: shape({
    message: text({ max: 240 }),
    exit_code: int(),
    cwd_rel: text({ max: 240 }),
    locations_json: text({ max: 4000 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Cannot run commands in an archived workspace.');

    const cmd = input.command.trim();
    if (/\b(rm\s+-rf\s+\/|mkfs\b|sudo\b|shutdown\b|reboot\b)/i.test(cmd)) {
      refuse('Destructive host command blocked by worktree terminal policy.', { field: 'command' });
    }

    const repo = await sources.taksal.repository.get(record.repository_id);
    const hasWorktree = existsSync(record.worktree_path);
    const rootDir = resolve(hasWorktree ? record.worktree_path : repo.local_path);
    if (!existsSync(rootDir)) {
      refuse('Workspace path is not materialized on disk yet.');
    }

    const cleanRelInput = (input.cwd_rel ?? '').trim().replace(/^\/+/, '');
    let activeDir = rootDir;
    if (cleanRelInput) {
      if (cleanRelInput.includes('..') || cleanRelInput.includes('\0')) {
        refuse('Working directory escapes worktree root.', { field: 'cwd_rel' });
      }
      const candidate = resolve(rootDir, cleanRelInput);
      if ((candidate === rootDir || candidate.startsWith(`${rootDir}/`)) && existsSync(candidate)) {
        activeDir = candidate;
      }
    }

    // Support standalone `cd <path>` to update persistent worktree cwd safely inside rootDir.
    const cdMatch = /^cd(?:\s+(.*))?$/i.exec(cmd);
    if (cdMatch && !/[;&|]/.test(cmd)) {
      const rawTarget = (cdMatch[1] ?? '').trim().replace(/^['"]|['"]$/g, '');
      const nextDir = !rawTarget || rawTarget === '~' || rawTarget === '/' ? rootDir : resolve(activeDir, rawTarget);
      if (nextDir !== rootDir && !nextDir.startsWith(`${rootDir}/`)) {
        refuse('Cannot cd outside the isolated worktree root.', { field: 'command' });
      }
      if (!existsSync(nextDir)) {
        return {
          command: cmd,
          output: `cd: no such directory: ${rawTarget}`,
          exitCode: 1,
          cwdRel: relative(rootDir, activeDir).replace(/\\/g, '/'),
          locations: [] as ReturnType<typeof extractLogFileLocations>,
          diff: null,
        };
      }
      const nextRel = relative(rootDir, nextDir).replace(/\\/g, '/');
      return {
        command: cmd,
        output: `Working directory → /${nextRel}`,
        exitCode: 0,
        cwdRel: nextRel,
        locations: [] as ReturnType<typeof extractLogFileLocations>,
        diff: null,
      };
    }

    const activeRel = relative(rootDir, activeDir).replace(/\\/g, '/');
    const res = await runCancellableTerminalCommand({
      workspaceId: record.id,
      cwd: activeDir,
      command: cmd,
      timeoutMs: 60_000,
    });
    const rawOut = [res.stdout, res.stderr].filter(Boolean).join('\n').trim() || '(no output)';
    const output = redactSecrets(rawOut).slice(0, 8000);
    const locations = extractLogFileLocations(output).slice(0, 12);
    const diff = hasWorktree ? await inspectWorktreeDiff(record.worktree_path) : null;

    return {
      command: activeRel ? `[/${activeRel}] ${cmd}` : cmd,
      output,
      exitCode: res.exitCode,
      cwdRel: activeRel,
      locations,
      diff: diff
        ? {
            filesChanged: diff.filesChanged,
            insertions: diff.insertions,
            deletions: diff.deletions,
            diffSummary: diff.diffSummary,
          }
        : null,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    await db.terminal_log.insert({
      workspace_id: record.id,
      session_id: input.session_id != null ? Number(input.session_id) : null,
      command: prepared.command,
      output: prepared.output,
      exit_code: prepared.exitCode,
      created_at: isoNow(now),
    });

    if (prepared.diff) {
      await db.workspace.update(record, {
        files_changed: prepared.diff.filesChanged,
        insertions: prepared.diff.insertions,
        deletions: prepared.diff.deletions,
        diff_summary: prepared.diff.diffSummary,
      });
    }

    return {
      message: `Ran "${prepared.command.slice(0, 64)}" (exit ${prepared.exitCode}).`,
      exit_code: prepared.exitCode,
      cwd_rel: prepared.cwdRel.slice(0, 240),
      locations_json: JSON.stringify(prepared.locations).slice(0, 4000),
    };
  },
});

/** 21. Cursor / T3 Code: sandboxed case-insensitive search across all files in the active worktree. */
export const searchWorktree = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository'] } as const,
  input: {
    query: field.text({ min: 1, max: 200, placeholder: 'createWorktreeSandbox' }),
    max_hits: field.number({ optional: true, integer: true }),
  },
  output: shape({
    query: text({ max: 200 }),
    root_mode: text({ max: 40 }),
    total_matches: int(),
    truncated: bool(),
    hits: list(
      shape({
        path: text({ max: 300 }),
        line: int(),
        column: int(),
        preview: text({ max: 220 }),
      }),
      { max: 100 },
    ),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Cannot search inside an archived workspace.');
    const query = input.query.trim();
    if (!query) refuse('Enter a non-empty search query.', { field: 'query' });

    const repo = await sources.taksal.repository.get(record.repository_id);
    const hasWorktree = existsSync(record.worktree_path);
    const rootDir = hasWorktree ? record.worktree_path : repo.local_path;
    const rootMode = hasWorktree ? 'worktree' : 'repository';

    if (!existsSync(rootDir)) {
      return {
        query,
        root_mode: 'unmaterialized',
        total_matches: 0,
        truncated: false,
        hits: [] as { path: string; line: number; column: number; preview: string }[],
      };
    }

    const limit = Math.max(1, Math.min(100, input.max_hits ?? 50));
    const report = await searchWorktreeFiles(rootDir, query, limit);
    return {
      query: report.query,
      root_mode: rootMode,
      total_matches: report.totalMatches,
      truncated: report.truncated,
      hits: report.hits.map((h) => ({
        path: h.path,
        line: h.line,
        column: h.column,
        preview: redactSecrets(h.preview).slice(0, 200),
      })),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** 22. Superset / Cursor: safely discard changes on one worktree file (or all uncommitted changes). */
export const revertWorktreeFile = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['session'],
  write: ['terminal_log'],
  input: {
    file_path: field.text({ optional: true, max: 300, placeholder: 'src/index.ts (blank or * reverts all)' }),
  },
  output: shape({
    message: text({ max: 280 }),
    files_changed: int(),
    insertions: int(),
    deletions: int(),
  }),
  async prepare({ record }, input) {
    if (record.status === 'archived') refuse('Cannot revert files in an archived workspace.');
    if (!existsSync(record.worktree_path)) {
      refuse('This workspace is not materialized on disk yet. Provision a worktree first.');
    }

    try {
      const res = await revertWorktreeFileOnDisk(record.worktree_path, input.file_path);
      return {
        revertedTarget: res.revertedTarget,
        filesChanged: res.diff.filesChanged,
        insertions: res.diff.insertions,
        deletions: res.diff.deletions,
        diffSummary: res.diff.diffSummary,
      };
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
  },
  async handle({ db, record, prepared, now }) {
    await db.workspace.update(record, {
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
      diff_summary: prepared.diffSummary,
    });
    await db.terminal_log.insert({
      workspace_id: record.id,
      session_id: null,
      command: `git revert-file ${prepared.revertedTarget}`,
      output: `Reverted ${prepared.revertedTarget}. Remaining changes: ${prepared.filesChanged} file(s) (+${prepared.insertions}/-${prepared.deletions}).`,
      exit_code: 0,
      created_at: isoNow(now),
    });
    return {
      message: `Reverted ${prepared.revertedTarget} (${prepared.filesChanged} file(s) still modified).`,
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
    };
  },
});

/** 23. Superset: merge a completed/winning worktree branch back into the repository's default branch. */
export const mergeWorkspace = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status = ready or status = running or status = needs_review',
  sources: { taksal: ['repository'] } as const,
  read: ['session'],
  write: ['message', 'terminal_log'],
  input: {
    target_branch: field.text({ optional: true, max: 120, placeholder: 'main' }),
    commit_message: field.text({ optional: true, max: 240, placeholder: 'Optional auto-commit message before merge' }),
  },
  output: shape({
    message: text({ max: 300 }),
    sha: text({ max: 40 }),
    target_branch: text({ max: 120 }),
  }),
  async prepare({ record, sources }, input) {
    if (!['ready', 'running', 'needs_review'].includes(record.status)) {
      refuse(`Workspace is in "${record.status}" status and cannot be merged.`);
    }

    const repo = await sources.taksal.repository.get(record.repository_id);
    if (!existsSync(repo.local_path)) {
      refuse(`Repository path "${repo.local_path}" is not materialized on disk.`);
    }

    let autoCommittedSha: string | null = null;
    if (existsSync(record.worktree_path)) {
      const preDiff = await inspectWorktreeDiff(record.worktree_path);
      if (preDiff.filesChanged > 0) {
        try {
          const committed = await commitWorktree(
            record.worktree_path,
            input.commit_message?.trim() || `Merge ${record.branch} (${record.name})`,
          );
          autoCommittedSha = committed.sha;
        } catch (err) {
          refuse(err instanceof Error ? err.message : String(err));
        }
      }
    }

    const targetBranch = input.target_branch?.trim() || record.base_branch || repo.default_branch;
    let mergeResult;
    try {
      mergeResult = await mergeWorktreeBranch(repo.local_path, record.branch, targetBranch);
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }

    if (!mergeResult.ok) {
      const conflictNote = mergeResult.conflicts.length
        ? ` Conflicting files: ${mergeResult.conflicts.join(', ')}.`
        : '';
      refuse(`Merge conflict merging ${record.branch} into ${mergeResult.targetBranch} — aborted cleanly.${conflictNote}`);
    }

    return {
      sha: mergeResult.sha,
      targetBranch: mergeResult.targetBranch,
      summary: mergeResult.summary,
      autoCommittedSha,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const diffSummary = [
      `Merged branch ${record.branch} into ${prepared.targetBranch} at commit ${prepared.sha}.`,
      ...(prepared.autoCommittedSha ? [`Auto-committed worktree changes at ${prepared.autoCommittedSha}.`] : []),
      prepared.summary,
    ].join('\n');

    await db.workspace.update(record, {
      status: 'merged',
      files_changed: 0,
      insertions: 0,
      deletions: 0,
      diff_summary: diffSummary,
    });

    await db.terminal_log.insert({
      workspace_id: record.id,
      session_id: null,
      command: `git merge --no-edit ${record.branch} -> ${prepared.targetBranch}`,
      output: diffSummary.slice(0, 4000),
      exit_code: 0,
      created_at: stamp,
    });

    const leadSessions = await db.session.where({ workspace_id: record.id });
    leadSessions.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    if (leadSessions[0]) {
      await db.message.insert({
        session_id: leadSessions[0].id,
        role: 'system',
        content: `Merged branch ${record.branch} into ${prepared.targetBranch} (${prepared.sha}).`,
        reasoning: null,
        tool_name: 'git_merge',
        model_used: null,
        tokens: 0,
        created_at: stamp,
      });
    }

    return {
      message: `Merged ${record.branch} into ${prepared.targetBranch} (${prepared.sha}).`,
      sha: prepared.sha,
      target_branch: prepared.targetBranch,
    };
  },
});

/** 32. First-Class Multi-Repo: attach an existing workspace or provision a new repo worktree onto a running session mid-flight. */
export const attachWorkspaceToSession = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  sources: { taksal: ['workspace', 'repository', 'session_workspace'] } as const,
  read: ['workspace', 'repository', 'session_workspace'],
  write: ['workspace', 'session_workspace', 'message'],
  input: {
    repository_id: field.number({ optional: true, integer: true }),
    workspace_id: field.number({ optional: true, integer: true }),
    branch: field.text({ optional: true, max: 100, placeholder: 'feat/shared-auth (optional)' }),
    alias: field.text({ optional: true, max: 80, placeholder: 'Optional short repo alias (e.g. api, web)' }),
    added_by: field.choice(['user', 'agent', 'auto'] as const, { optional: true }),
  },
  output: shape({
    workspace_id: int(),
    alias: text({ max: 80 }),
    branch: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'stopped') refuse('Cannot attach repositories to a stopped session.');

    const primaryWs = await sources.taksal.workspace.get(record.workspace_id);
    const existingBindings = await sources.taksal.session_workspace.where({ session_id: record.id });

    // Path A: attach an existing workspace directly.
    if (input.workspace_id != null && Number(input.workspace_id) > 0) {
      const targetWs = await sources.taksal.workspace.get(Number(input.workspace_id));
      if (targetWs.status === 'archived') refuse('Cannot attach an archived workspace.');
      if (targetWs.id === record.workspace_id || existingBindings.some((b) => b.workspace_id === targetWs.id)) {
        refuse(`Workspace "${targetWs.name}" is already attached to this session.`);
      }
      const repo = await sources.taksal.repository.get(targetWs.repository_id);
      return {
        mode: 'existing' as const,
        existingWorkspaceId: targetWs.id,
        repositoryId: repo.id,
        alias: (input.alias?.trim() || repo.slug).slice(0, 80),
        name: targetWs.name,
        branch: targetWs.branch,
        baseBranch: targetWs.base_branch,
        worktreePath: targetWs.worktree_path,
        diffSummary: targetWs.diff_summary ?? '',
        addedBy: (input.added_by ?? 'user') as 'user' | 'agent' | 'auto',
      };
    }

    // Path B: provision a coordinated worktree on the requested repository.
    if (input.repository_id == null || Number(input.repository_id) <= 0) {
      refuse('Provide either workspace_id or repository_id to attach.', { field: 'repository_id' });
    }
    const repo = await sources.taksal.repository.get(Number(input.repository_id));
    if (!repo.active) refuse(`Repository "${repo.name}" is inactive.`);

    const requestedBranch = input.branch?.trim();
    let branch = slugifyBranch(
      requestedBranch || `${primaryWs.branch}-${repo.slug.split('/').pop() ?? repo.id}`,
    );
    const collision = await sources.taksal.workspace.find({ branch });
    if (collision && collision.repository_id === repo.id && collision.status !== 'archived') {
      if (existingBindings.some((b) => b.workspace_id === collision.id)) {
        refuse(`Workspace "${collision.name}" (${branch}) is already attached to this session.`);
      }
      return {
        mode: 'existing' as const,
        existingWorkspaceId: collision.id,
        repositoryId: repo.id,
        alias: (input.alias?.trim() || repo.slug).slice(0, 80),
        name: collision.name,
        branch: collision.branch,
        baseBranch: collision.base_branch,
        worktreePath: collision.worktree_path,
        diffSummary: collision.diff_summary ?? '',
        addedBy: (input.added_by ?? 'user') as 'user' | 'agent' | 'auto',
      };
    }
    if (collision) {
      branch = slugifyBranch(`${branch}-${Date.now().toString(36).slice(-4)}`);
    }

    const baseBranch = repo.default_branch || 'main';
    const wtPath = defaultWorktreePath(repo.slug, branch);
    const provisioned = await provisionWorktree({
      repoPath: repo.local_path,
      repoSlug: repo.slug,
      branch,
      baseBranch,
      worktreePath: wtPath,
      setupScript: repo.setup_script,
    });

    return {
      mode: 'created' as const,
      existingWorkspaceId: 0,
      repositoryId: repo.id,
      alias: (input.alias?.trim() || repo.slug).slice(0, 80),
      name: `${record.title.slice(0, 64)} (${repo.name})`,
      branch,
      baseBranch,
      worktreePath: provisioned.worktreePath,
      diffSummary: `Attached to multi-repo session #${record.id} (${provisioned.mode}).`,
      addedBy: (input.added_by ?? 'user') as 'user' | 'agent' | 'auto',
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    let targetWsId = prepared.existingWorkspaceId;

    if (prepared.mode === 'created') {
      const inserted = await db.workspace.insert({
        repository_id: prepared.repositoryId,
        name: prepared.name,
        branch: prepared.branch,
        base_branch: prepared.baseBranch,
        worktree_path: prepared.worktreePath,
        status: 'ready',
        files_changed: 0,
        insertions: 0,
        deletions: 0,
        diff_summary: prepared.diffSummary,
        pr_url: null,
        is_race_winner: false,
        created_at: stamp,
      });
      targetWsId = inserted.id;
    }

    await db.session_workspace.insert({
      session_id: record.id,
      workspace_id: targetWsId,
      role: 'secondary',
      alias: prepared.alias,
      added_by: prepared.addedBy,
      created_at: stamp,
    });

    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Attached repository "${prepared.alias}" (branch ${prepared.branch}, workspace #${targetWsId}) to this session. Agent tools now accept \`repo: "${prepared.alias}"\`.`,
      reasoning: null,
      tool_name: 'attach_repository',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });

    await db.session.update(record, { updated_at: stamp });

    return {
      workspace_id: targetWsId,
      alias: prepared.alias,
      branch: prepared.branch,
      message: `Attached ${prepared.alias} [${prepared.branch}] to "${record.title}".`,
    };
  },
});

/** 33. First-Class Multi-Repo: detach a secondary repository workspace from a session. */
export const detachWorkspaceFromSession = defineCommand({
  source: home,
  target: 'session',
  read: ['session_workspace'],
  write: ['session_workspace', 'message'],
  input: {
    workspace_id: field.number({ integer: true }),
  },
  output: shape({
    message: text({ max: 240 }),
  }),
  async handle({ db, record, now }, input) {
    const wsId = Number(input.workspace_id);
    if (wsId === record.workspace_id) {
      refuse('Cannot detach the primary workspace of a session.');
    }
    const binding = await db.session_workspace.find({ session_id: record.id, workspace_id: wsId });
    if (!binding) {
      refuse(`Workspace #${wsId} is not attached to session #${record.id}.`);
    }
    await db.session_workspace.remove(binding);

    const stamp = isoNow(now);
    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Detached secondary repository "${binding.alias}" (workspace #${wsId}) from this session.`,
      reasoning: null,
      tool_name: 'detach_repository',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });
    await db.session.update(record, { updated_at: stamp });

    return { message: `Detached "${binding.alias}" from "${record.title}".` };
  },
});

/** 34. First-Class Multi-Repo: ripgrep-powered search across attached or all registered repos simultaneously. */
export const searchSessionWorkspaces = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository'] } as const,
  input: {
    query: field.text({ min: 1, max: 200, placeholder: 'Search across attached or all registered repos…' }),
    max_hits: field.number({ optional: true, integer: true }),
    regex: field.bool({ optional: true }),
    case_sensitive: field.bool({ optional: true }),
    glob: field.text({ optional: true, max: 120 }),
    scope: field.text({ optional: true, max: 24 }),
  },
  output: shape({
    query: text({ max: 200 }),
    engine: text({ max: 24 }),
    repos_searched: int(),
    total_matches: int(),
    truncated: bool(),
    hits: list(
      shape({
        workspace_id: int(),
        repository_id: int(),
        repo_alias: text({ max: 120 }),
        attached: bool(),
        path: text({ max: 300 }),
        line: int(),
        column: int(),
        preview: text({ max: 220 }),
      }),
      { max: 100 },
    ),
  }),
  async prepare({ record, sources }, input) {
    const query = input.query.trim();
    if (!query) refuse('Enter a non-empty search query.', { field: 'query' });

    const bindings = await sources.taksal.session_workspace.where({ session_id: record.id });
    const allRepos = await sources.taksal.repository.where();
    const repoById = new Map(allRepos.map((r) => [r.id, r]));

    const wsIds = new Set<number>([record.workspace_id, ...bindings.map((b) => b.workspace_id)]);
    const attachedRepoIds = new Set<number>();
    const targets: Array<{
      workspaceId: number;
      repositoryId: number;
      repoAlias: string;
      rootPath: string;
      attached: boolean;
    }> = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.find({ id: wsId });
      if (!ws || ws.status === 'archived') continue;
      const repo = repoById.get(ws.repository_id);
      const rootPath = existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? '');
      if (!rootPath || !existsSync(rootPath)) continue;
      const alias = bindings.find((b) => b.workspace_id === wsId)?.alias ?? repo?.slug ?? ws.name;
      attachedRepoIds.add(ws.repository_id);
      targets.push({
        workspaceId: wsId,
        repositoryId: ws.repository_id,
        repoAlias: alias,
        rootPath,
        attached: true,
      });
    }

    if (input.scope === 'all_registered') {
      for (const repo of allRepos) {
        if (!repo.active || attachedRepoIds.has(repo.id)) continue;
        if (!repo.local_path || !existsSync(repo.local_path)) continue;
        targets.push({
          workspaceId: 0,
          repositoryId: repo.id,
          repoAlias: repo.slug || repo.name,
          rootPath: repo.local_path,
          attached: false,
        });
      }
    }

    const limit = Math.max(1, Math.min(100, input.max_hits ?? 80));
    const report = await searchMultiWorktreeFiles(targets, query, {
      maxHits: limit,
      regex: Boolean(input.regex),
      caseSensitive: Boolean(input.case_sensitive),
      ...(input.glob ? { glob: input.glob } : {}),
    });
    return {
      query: report.query,
      engine: report.engine,
      repos_searched: targets.length,
      total_matches: report.totalMatches,
      truncated: report.truncated,
      hits: report.hits.map((h) => ({
        workspace_id: h.workspaceId,
        repository_id: h.repositoryId ?? 0,
        repo_alias: h.repoAlias.slice(0, 120),
        attached: h.attached ?? true,
        path: h.path.slice(0, 300),
        line: h.line,
        column: h.column,
        preview: redactSecrets(h.preview).slice(0, 200),
      })),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** 68. Fast `⌘P` Quick-Open across attached repositories: fuzzy files + exported code symbols. */
export const searchSymbolsAndFiles = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository'] } as const,
  input: {
    query: field.text({ optional: true, max: 160 }),
  },
  output: shape({
    files_json: text({ max: 40000 }),
    symbols_json: text({ max: 40000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const q = (input.query ?? '').trim().toLowerCase();
    const bindings = await sources.taksal.session_workspace.where({ session_id: record.id });
    const allRepos = await sources.taksal.repository.where();
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const wsIds = Array.from(new Set<number>([record.workspace_id, ...bindings.map((b) => b.workspace_id)]));

    const files: Array<{ workspaceId: number; repoAlias: string; path: string }> = [];
    const symbols: Array<{
      workspaceId: number;
      repoAlias: string;
      name: string;
      kind: string;
      path: string;
      line: number;
      signature: string;
    }> = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.find({ id: wsId });
      if (!ws || ws.status === 'archived') continue;
      const repo = repoById.get(ws.repository_id);
      const rootPath = existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? '');
      if (!rootPath || !existsSync(rootPath)) continue;
      const alias = bindings.find((b) => b.workspace_id === wsId)?.alias ?? repo?.slug ?? ws.name;

      const wsFiles = await listWorktreeFiles(rootPath, 300);
      for (const fp of wsFiles) {
        if (q && !fp.toLowerCase().includes(q) && !alias.toLowerCase().includes(q)) continue;
        files.push({ workspaceId: wsId, repoAlias: alias, path: fp });
        if (files.length >= 60) break;
      }

      const wsSyms = await indexWorktreeSymbols(rootPath, q, 45);
      for (const s of wsSyms) {
        symbols.push({ workspaceId: wsId, repoAlias: alias, ...s });
        if (symbols.length >= 60) break;
      }
    }

    return { files, symbols };
  },
  async handle({ prepared }) {
    return {
      files_json: JSON.stringify(prepared.files).slice(0, 40_000),
      symbols_json: JSON.stringify(prepared.symbols).slice(0, 40_000),
      message: `Indexed ${prepared.files.length} file(s) and ${prepared.symbols.length} symbol(s).`,
    };
  },
});

/** 87. Granular Git worktree operations: inspect, per-file stage/unstage, stash/pop, amend, and rebase onto base branch. */
export const runGitWorktreeOp = defineCommand({
  source: home,
  target: 'workspace',
  write: ['workspace'],
  input: {
    op: field.choice(['inspect', 'stage', 'unstage', 'stash', 'stash_pop', 'amend', 'rebase'] as const),
    file_path: field.text({ optional: true, max: 300 }),
    message: field.text({ optional: true, max: 200 }),
    base_branch: field.text({ optional: true, max: 120 }),
  },
  output: shape({
    ok: bool(),
    op: text({ max: 32 }),
    checkout_json: text({ max: 2048 }),
    staged_json: text({ max: 8000 }),
    stash_count: int(),
    head_sha: text({ max: 32 }),
    last_commit: text({ max: 200 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    if (input.op === 'inspect' && !existsSync(record.worktree_path)) refuse('Workspace unavailable on disk.');
    const res = await runWorktreeGitOp(record.worktree_path, {
      op: input.op,
      filePath: input.file_path?.trim() || undefined,
      message: input.message?.trim() || undefined,
      baseBranch: input.base_branch?.trim() || record.base_branch || 'main',
    });
    const diff = input.op === 'inspect' ? null : await inspectWorktreeDiff(record.worktree_path);
    const checkout = input.op === 'inspect' ? await inspectCheckout(record.worktree_path) : null;
    return { res, diff, checkout };
  },
  async handle({ db, record, prepared }) {
    if (prepared.diff) {
      await db.workspace.update(record, {
        files_changed: prepared.diff.filesChanged,
        insertions: prepared.diff.insertions,
        deletions: prepared.diff.deletions,
        diff_summary: prepared.diff.diffSummary.slice(0, 24_000),
      });
    }
    return {
      ok: prepared.res.ok,
      op: prepared.res.op,
      checkout_json: JSON.stringify(prepared.checkout),
      staged_json: JSON.stringify(prepared.res.state.stagedFiles).slice(0, 8000),
      stash_count: prepared.res.state.stashCount,
      head_sha: prepared.res.state.headShortSha.slice(0, 32),
      last_commit: prepared.res.state.lastCommitSubject.slice(0, 200),
      message: prepared.res.message.slice(0, 320),
    };
  },
});
