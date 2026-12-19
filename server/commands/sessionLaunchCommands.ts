/**
 * Session & Workspace Launch Commands (`server/commands/sessionLaunchCommands.ts`).
 *
 * Wave 102: Extracted from `commands.ts` to keep the root command registry lean
 * while keeping `createWorkspace`, `launchRace`, `browseLocalFolders`,
 * `startFolderSession`, and `startSession` cleanly grouped and re-exported.
 */
import {
  bool,
  defineCommand,
  field,
  int,
  list,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import {
  executeCodingTurn,
  type AgentRoleKind,
  type CapturedTerminalLog,
  type CapturedToolCall,
  type PermissionMode,
  type RuntimeKind,
} from '../agent.ts';
import { inspectLocalFolder, listLocalFolders } from '../localFolders.ts';
import { resolveProviderChain, type ProviderAccountRecord } from '../providers.ts';
import { defaultWorktreePath, inspectWorktreeDiff, provisionWorktree } from '../worktree.ts';
import {
  home,
  isoNow,
  joinReasoning,
  joinStepTools,
  mapPendingToolCalls,
  slugifyBranch,
} from './shared.ts';

const sessionSettings = {
  agent_role: field.choice(['lead', 'coder', 'researcher', 'reviewer', 'cli_worker'] as const, {
    optional: true,
  }),
  runtime_kind: field.choice(['native', 'acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom'] as const, {
    optional: true,
  }),
  permission_mode: field.choice(['plan', 'ask', 'auto'] as const, {
    optional: true,
  }),
  provider_account_id: field.choice({
    from: 'provider_account',
    labelColumn: 'name',
    label: 'Provider account',
    optional: true,
  }),
};

function sessionValues(
  workspaceId: number,
  input: {
    title: string;
    agent_role?: string;
    runtime_kind?: string;
    permission_mode?: string;
    full_access?: boolean;
  },
  providerAccountId: number | null,
  stamp: string,
) {
  return {
    workspace_id: workspaceId,
    parent_session_id: null,
    title: input.title.trim(),
    agent_role: (input.agent_role as AgentRoleKind | undefined) ?? 'lead',
    runtime_kind: (input.runtime_kind as RuntimeKind | undefined) ?? 'native',
    permission_mode: (input.permission_mode as PermissionMode | undefined) ?? 'auto',
    provider_account_id: providerAccountId,
    model_override: null,
    race_group: null,
    acp_session_id: null,
    checkpoint_json: null,
    status: 'idle',
    turns_count: 0,
    tokens_used: 0,
    last_error: null,
    pinned: false,
    archived: false,
    full_access: Boolean(input.full_access && input.permission_mode !== 'plan'),
    created_at: stamp,
    updated_at: stamp,
  } as const;
}

/** 1. Superset: provision an isolated Git worktree via `@mistriwork/acp` (`prepare` -> `handle`). */
export const createWorkspace = defineCommand({
  source: home,
  target: 'repository',
  when: 'active = true',
  sources: { taksal: ['workspace'] } as const,
  write: ['workspace'],
  input: {
    name: field.text({ label: 'Workspace name', min: 2, max: 120, placeholder: 'Add rate limiter middleware' }),
    branch: field.text({ label: 'Git branch', min: 2, max: 80, placeholder: 'feat/rate-limiter' }),
    base_branch: field.text({ optional: true, max: 80, placeholder: 'main' }),
  },
  output: shape({ workspace_id: int(), message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    if (!record.active) refuse('Repository is inactive.');

    const branch = slugifyBranch(input.branch);
    const existing = await sources.taksal.workspace.find({ branch });
    if (existing) refuse(`Branch "${branch}" already exists in workspace "${existing.name}".`, { field: 'branch' });

    const baseBranch = input.base_branch?.trim() || record.default_branch || 'main';
    const worktreePath = defaultWorktreePath(record.slug, branch);
    const provisioned = await provisionWorktree({
      repoPath: record.local_path,
      repoSlug: record.slug,
      branch,
      baseBranch,
      worktreePath,
      setupScript: record.setup_script,
    });
    const diff = await inspectWorktreeDiff(provisioned.worktreePath);

    return {
      branch,
      baseBranch,
      worktreePath: provisioned.worktreePath,
      mode: provisioned.mode,
      setupOutput: provisioned.setupOutput ?? null,
      filesChanged: diff.filesChanged,
      insertions: diff.insertions,
      deletions: diff.deletions,
      diffSummary: diff.diffSummary,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    if (!record.active) refuse('Repository is inactive.');

    const created = await db.workspace.insert({
      repository_id: record.id,
      name: input.name.trim(),
      branch: prepared.branch,
      base_branch: prepared.baseBranch,
      worktree_path: prepared.worktreePath,
      status: 'ready',
      files_changed: prepared.filesChanged,
      insertions: prepared.insertions,
      deletions: prepared.deletions,
      diff_summary: prepared.setupOutput
        ? `${prepared.diffSummary}\n\nSetup output:\n${prepared.setupOutput.slice(0, 800)}`
        : prepared.diffSummary,
      pr_url: null,
      is_race_winner: false,
      created_at: isoNow(now),
    });

    return {
      workspace_id: created.id,
      message: `Provisioned workspace "${prepared.branch}" (${prepared.mode}) at ${prepared.worktreePath}.`,
    };
  },
});

/** 2. Superset Race Mode: run one prompt across two models in parallel isolated worktrees (`prepare` -> `handle`). */
export const launchRace = defineCommand({
  source: home,
  target: 'repository',
  when: 'active = true',
  sources: { taksal: ['provider_account'] } as const,
  write: ['workspace', 'session', 'session_workspace', 'message', 'approval', 'provider_account', 'tool_call', 'terminal_log'],
  input: {
    title: field.text({ label: 'Task title', min: 3, max: 100, placeholder: 'Refactor token verifier' }),
    prompt: field.textarea({ label: 'Shared coding prompt', min: 5, max: 4000 }),
    permission_mode: field.choice(['plan', 'ask', 'auto'] as const, { optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }, input) {
    if (!record.active) refuse('Repository is inactive.');

    const readyAccounts = await sources.taksal.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc');
    if (readyAccounts.length < 2) {
      refuse('Need at least two ready provider accounts to launch a parallel race.');
    }

    const racers = readyAccounts.slice(0, 2);
    const raceGroup = `race-${now().getTime().toString(36)}`;
    const mode: PermissionMode = (input.permission_mode as PermissionMode | undefined) ?? 'auto';
    const stamp = isoNow(now);

    const results = await Promise.all(
      racers.map(async (account: Rows['provider_account'], idx: number) => {
        const branch = slugifyBranch(`${raceGroup}/${idx + 1}-${account.provider}`);
        const provisioned = await provisionWorktree({
          repoPath: record.local_path,
          repoSlug: record.slug,
          branch,
          baseBranch: record.default_branch || 'main',
          setupScript: record.setup_script,
        });

        const failedModels: string[] = [];
        const chain = resolveProviderChain({
          accounts: readyAccounts as unknown as ProviderAccountRecord[],
          preferredAccountId: account.id,
          modelOverride: account.model_id,
          worktreePath: provisioned.worktreePath,
          nowIso: stamp,
          onFallback(event) {
            failedModels.push(event.from);
          },
        });

        const toolCalls: CapturedToolCall[] = [];
        const terminalLogs: CapturedTerminalLog[] = [];
        const turn = await executeCodingTurn({
          context: {
            workspaceName: `${input.title.trim()} [${account.name}]`,
            branch,
            worktreePath: provisioned.worktreePath,
            agentRole: 'lead',
            runtimeKind: 'native',
            permissionMode: mode,
            modelId: chain.modelId,
            steeringNotes: [],
            toolCalls,
            terminalLogs,
          },
          prompt: input.prompt.trim(),
          model: chain.model,
          principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
        });

        const diff = await inspectWorktreeDiff(provisioned.worktreePath);
        return {
          accountId: account.id,
          accountName: account.name,
          modelId: chain.modelId,
          branch,
          worktreePath: provisioned.worktreePath,
          turnText: turn.text || (turn.stopReason === 'awaiting_approval' ? 'Paused for operator approval.' : 'Race turn completed.'),
          reasoning: joinReasoning(turn.reasoning),
          toolSummary: joinStepTools(turn.steps),
          totalTokens: turn.totalTokens,
          stopReason: turn.stopReason,
          pendingToolCalls: mapPendingToolCalls(turn.pendingToolCalls),
          checkpointJson: turn.checkpoint ? JSON.stringify(turn.checkpoint) : null,
          filesChanged: diff.filesChanged,
          insertions: diff.insertions,
          deletions: diff.deletions,
          diffSummary: diff.diffSummary,
          toolCalls,
          terminalLogs,
          failedModels,
        };
      }),
    );

    return { raceGroup, mode, stamp, results };
  },
  async handle({ db, record, prepared, now }, input) {
    if (!record.active) refuse('Repository is inactive.');

    const doneStamp = isoNow(now);
    const summaries: string[] = [];

    for (const r of prepared.results) {
      const ws = await db.workspace.insert({
        repository_id: record.id,
        name: `${input.title.trim()} [${r.accountName}]`,
        branch: r.branch,
        base_branch: record.default_branch || 'main',
        worktree_path: r.worktreePath,
        status: r.filesChanged > 0 ? 'needs_review' : 'ready',
        files_changed: r.filesChanged,
        insertions: r.insertions,
        deletions: r.deletions,
        diff_summary: r.diffSummary,
        pr_url: null,
        is_race_winner: false,
        created_at: prepared.stamp,
      });

      const sess = await db.session.insert({
        workspace_id: ws.id,
        parent_session_id: null,
        title: `${input.title.trim()} — ${r.accountName}`,
        agent_role: 'lead',
        runtime_kind: 'native',
        permission_mode: prepared.mode,
        provider_account_id: r.accountId,
        model_override: r.modelId,
        race_group: prepared.raceGroup,
        acp_session_id: null,
        checkpoint_json: r.checkpointJson,
        status: r.pendingToolCalls.length > 0 ? 'awaiting_approval' : 'completed',
        turns_count: 1,
        tokens_used: r.totalTokens,
        last_error: null,
        pinned: false,
        archived: false,
        full_access: false,
        created_at: prepared.stamp,
        updated_at: doneStamp,
      });

      await db.session_workspace.insert({
        session_id: sess.id,
        workspace_id: ws.id,
        role: 'primary',
        alias: record.slug,
        added_by: 'auto',
        created_at: prepared.stamp,
      });

      await db.message.insert({
        session_id: sess.id,
        role: 'user',
        content: input.prompt.trim(),
        reasoning: null,
        tool_name: null,
        model_used: r.modelId,
        tokens: 0,
        created_at: prepared.stamp,
      });

      await db.message.insert({
        session_id: sess.id,
        role: 'assistant',
        content: r.turnText,
        reasoning: r.reasoning,
        tool_name: r.toolSummary,
        model_used: r.modelId,
        tokens: r.totalTokens,
        created_at: doneStamp,
      });

      for (const req of r.pendingToolCalls) {
        await db.approval.insert({
          session_id: sess.id,
          workspace_id: ws.id,
          call_id: req.id,
          tool_name: req.name,
          command_preview: req.preview,
          risk_level: req.risk,
          status: 'pending',
          decision_note: null,
          decided_by: null,
          created_at: doneStamp,
          decided_at: null,
        });
      }

      for (const tc of r.toolCalls) {
        await db.tool_call.insert({
          session_id: sess.id,
          call_id: tc.callId,
          tool_name: tc.toolName,
          label: tc.label ?? null,
          status: tc.status,
          input_json: tc.inputJson ?? null,
          output_preview: tc.outputPreview ?? null,
          duration_ms: tc.durationMs,
          created_at: doneStamp,
        });
      }

      for (const log of r.terminalLogs) {
        await db.terminal_log.insert({
          workspace_id: ws.id,
          session_id: sess.id,
          command: log.command,
          output: log.output,
          exit_code: log.exitCode,
          created_at: doneStamp,
        });
      }

      const acct = await db.provider_account.get(r.accountId);
      await db.provider_account.update(acct, {
        requests_used: (acct.requests_used ?? 0) + 1,
        tokens_used: (acct.tokens_used ?? 0) + r.totalTokens,
      });

      summaries.push(`${r.accountName} (${r.filesChanged} files)`);
    }

    return { message: `Launched race ${prepared.raceGroup}: ${summaries.join(' vs ')}.` };
  },
});

export const browseLocalFolders = defineCommand({
  source: home,
  target: 'repository',
  targets: 'none',
  input: { path: field.text({ max: 4096 }) },
  output: shape({
    path: text({ max: 4096 }),
    parent: text({ max: 4096 }),
    folders: list(text({ max: 255 }), { max: 200 }),
    truncated: bool(),
  }),
  async prepare(_, input) {
    return listLocalFolders(input.path);
  },
  async handle({ prepared }) {
    return prepared;
  },
});

// Register the folder and open the independent session in one transaction.
export const startFolderSession = defineCommand({
  source: home,
  target: 'repository',
  targets: 'none',
  read: ['provider_account', 'workspace'],
  write: ['repository', 'workspace', 'session', 'session_workspace'],
  input: {
    path: field.text({ max: 4096 }),
    title: field.text({ optional: true, max: 140 }),
    ...sessionSettings,
  },
  output: shape({ session_id: int() }),
  async prepare(_, input) {
    return inspectLocalFolder(input.path);
  },
  async handle({ db, prepared: folder, now }, input) {
    if (!input.provider_account_id) refuse('Choose an agent and model.');
    const account = await db.provider_account.get(Number(input.provider_account_id));
    if (account.status === 'disabled') refuse('Selected provider account is disabled.');
    const stamp = isoNow(now);
    let workspace = await db.workspace.where({ worktree_path: folder.path }).first();
    if (workspace?.status === 'archived') refuse('This workspace is archived.');
    let repo = workspace
      ? await db.repository.get(workspace.repository_id)
      : await db.repository.where({ local_path: folder.path }).first();
    if (repo && !repo.active) refuse('This project is inactive.');
    // Both slug and branch are globally unique in the current schema. Neither identifies a checkout.
    if (!repo) {
      let slug = folder.slug;
      for (let i = 2; await db.repository.where({ slug }).first(); i++) slug = `${folder.slug}-${i}`;
      repo = await db.repository.insert({
        name: folder.name,
        slug,
        local_path: folder.path,
        default_branch: folder.branch,
        setup_script: null,
        remote_url: null,
        active: true,
        watched: false,
      });
    }
    if (!workspace) {
      const base = folder.branch || 'local';
      let branch = base;
      for (let i = 2; await db.workspace.where({ branch }).first(); i++) branch = `${base}-${i}`;
      workspace = await db.workspace.insert({
        repository_id: repo.id,
        name: `${folder.name} (${folder.branch || 'Local folder'})`,
        branch,
        base_branch: folder.branch,
        worktree_path: folder.path,
        status: 'ready',
        files_changed: 0,
        insertions: 0,
        deletions: 0,
        diff_summary: null,
        pr_url: null,
        is_race_winner: false,
        created_at: stamp,
      });
    }
    const session = await db.session.insert(
      sessionValues(
        workspace.id,
        {
          ...input,
          permission_mode: input.permission_mode ?? 'ask',
          title: input.title?.trim() || `Work on ${folder.name}`.slice(0, 140),
        },
        account.id,
        stamp,
      ),
    );
    await db.session_workspace.insert({
      session_id: session.id,
      workspace_id: workspace.id,
      role: 'primary',
      alias: repo.slug,
      added_by: 'auto',
      created_at: stamp,
    });
    return { session_id: session.id };
  },
});

/** 7. T3 Code + Multi-Repo: start a new coding-agent session on a primary workspace (with optional extra repositories attached upfront). */
export const startSession = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository', 'workspace'] } as const,
  read: ['provider_account', 'repository'],
  write: ['session', 'session_workspace', 'workspace'],
  input: {
    title: field.text({ label: 'Session title', min: 2, max: 140, placeholder: 'Implement JWT refresh flow' }),
    ...sessionSettings,
    full_access: field.bool({ optional: true }),
    extra_repository_ids: field.text({
      optional: true,
      max: 200,
      placeholder: 'Optional comma-separated extra repository IDs for multi-repo launch',
    }),
  },
  output: shape({
    session_id: int(),
    attached_repos: int(),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    if (record.status === 'archived') refuse('Cannot start a session on an archived workspace.');
    const primaryRepo = await sources.taksal.repository.get(record.repository_id);

    const extraIds = (input.extra_repository_ids ?? '')
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0 && n !== primaryRepo.id);

    const extraProvisions: Array<{
      readonly existingWorkspaceId: number | null;
      readonly repositoryId: number;
      readonly alias: string;
      readonly name: string;
      readonly branch: string;
      readonly baseBranch: string;
      readonly worktreePath: string;
      readonly diffSummary: string;
    }> = [];

    const seenRepos = new Set<number>([primaryRepo.id]);
    for (const repoId of extraIds) {
      if (seenRepos.has(repoId)) continue;
      seenRepos.add(repoId);
      const repo = await sources.taksal.repository.find({ id: repoId });
      if (!repo || !repo.active) continue;

      const existingWs = await sources.taksal.workspace.find({ repository_id: repo.id, branch: record.branch });
      if (existingWs && existingWs.status !== 'archived') {
        extraProvisions.push({
          existingWorkspaceId: existingWs.id,
          repositoryId: repo.id,
          alias: repo.slug,
          name: existingWs.name,
          branch: existingWs.branch,
          baseBranch: existingWs.base_branch,
          worktreePath: existingWs.worktree_path,
          diffSummary: existingWs.diff_summary ?? '',
        });
        continue;
      }

      let candidateBranch = slugifyBranch(`${record.branch}-${repo.slug.split('/').pop() ?? repo.id}`);
      const branchCollision = await sources.taksal.workspace.find({ branch: candidateBranch });
      if (branchCollision) {
        candidateBranch = slugifyBranch(`${candidateBranch}-${Date.now().toString(36).slice(-4)}`);
      }
      const baseBranch = repo.default_branch || 'main';
      const wtPath = defaultWorktreePath(repo.slug, candidateBranch);
      const provisioned = await provisionWorktree({
        repoPath: repo.local_path,
        repoSlug: repo.slug,
        branch: candidateBranch,
        baseBranch,
        worktreePath: wtPath,
        setupScript: repo.setup_script,
      });
      extraProvisions.push({
        existingWorkspaceId: null,
        repositoryId: repo.id,
        alias: repo.slug,
        name: `${input.title.trim().slice(0, 64)} (${repo.name})`,
        branch: candidateBranch,
        baseBranch,
        worktreePath: provisioned.worktreePath,
        diffSummary: `Coordinated multi-repo worktree (${provisioned.mode}).`,
      });
    }

    return {
      primaryAlias: primaryRepo.slug,
      extraProvisions,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    if (record.status === 'archived') refuse('Cannot start a session on an archived workspace.');

    let providerAccountId: number | null = input.provider_account_id ? Number(input.provider_account_id) : null;
    if (providerAccountId != null) {
      const account = await db.provider_account.get(providerAccountId);
      if (account.status === 'disabled') {
        refuse('Selected provider account is disabled.', { field: 'provider_account_id' });
      }
    } else {
      const firstReady = await db.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc').first();
      providerAccountId = firstReady?.id ?? null;
    }

    const stamp = isoNow(now);
    const created = await db.session.insert(sessionValues(record.id, input, providerAccountId, stamp));

    await db.session_workspace.insert({
      session_id: created.id,
      workspace_id: record.id,
      role: 'primary',
      alias: prepared.primaryAlias,
      added_by: 'auto',
      created_at: stamp,
    });

    let attachedCount = 1;
    for (const extra of prepared.extraProvisions) {
      let targetWsId = extra.existingWorkspaceId;
      if (targetWsId == null) {
        const ws = await db.workspace.insert({
          repository_id: extra.repositoryId,
          name: extra.name,
          branch: extra.branch,
          base_branch: extra.baseBranch,
          worktree_path: extra.worktreePath,
          status: 'ready',
          files_changed: 0,
          insertions: 0,
          deletions: 0,
          diff_summary: extra.diffSummary,
          pr_url: null,
          is_race_winner: false,
          created_at: stamp,
        });
        targetWsId = ws.id;
      }
      await db.session_workspace.insert({
        session_id: created.id,
        workspace_id: targetWsId,
        role: 'secondary',
        alias: extra.alias,
        added_by: 'user',
        created_at: stamp,
      });
      attachedCount += 1;
    }

    if (record.status === 'provisioning') {
      await db.workspace.update(record, { status: 'ready' });
    }

    return {
      session_id: created.id,
      attached_repos: attachedCount,
      message:
        attachedCount > 1
          ? `Started multi-repo session #${created.id} "${created.title}" across ${attachedCount} repos (${created.runtime_kind} · ${created.permission_mode}).`
          : `Started session #${created.id} "${created.title}" (${created.runtime_kind} · ${created.permission_mode}).`,
    };
  },
});
