/**
 * Taksal two-phase transactional commands (Mistri 1.4.0, server-only).
 *
 * Every I/O-heavy command uses Mistri 1.4.0's two-phase `prepare()` -> `handle()`:
 * - `prepare()` runs OUTSIDE the database write transaction (ideal for Git worktrees,
 *   LLM turns, ACP v1 runtimes, and `resumeAgentTurn` without holding SQLite write locks)
 *   while publishing live SSE deltas through `createAgentStreamBridge`.
 * - `handle()` commits all resulting state (messages, approvals, checkpoints, plan steps,
 *   tool calls, terminal logs, workspace diffs, provider failover cooldowns) atomically.
 *
 * Every command is automatically exposed through Mistri's UI, HTTP API, and MCP server.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  bool,
  defineCommand,
  defineCommands,
  defineSource,
  field,
  int,
  list,
  number as num,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from './mistri-schema.d.ts';
import {
  cancelActiveTurn,
  closePooledAcpRuntime,
  deriveSmartSessionTitle,
  executeCodingTurn,
  executeStandaloneApprovedTool,
  isGenericSessionTitle,
  redactSecrets,
  resumeCodingTurn,
  type AgentRoleKind,
  type AgentTurnCheckpoint,
  type AttachedWorkspaceContext,
  type AvailableRepoSummary,
  type CapturedPlanStep,
  type CapturedTerminalLog,
  type CapturedToolCall,
  type PermissionMode,
  type PinnedContextEntry,
  type RuntimeKind,
  type ViewportCaptureResult,
} from './server/agent.ts';
import {
  captureWorktreeCheckpoint,
  clearInterruptedStepSnapshot,
  listWorktreeCheckpoints,
  loadInterruptedStepSnapshot,
  restoreWorktreeCheckpoint,
  saveInterruptedStepSnapshot,
} from './server/checkpoints.ts';
import { launchDesktopAppWindow } from './server/desktopApp.ts';
import {
  resolveWorktreeConflict,
  scanWorktreeConflicts,
  type ConflictResolutionStrategy,
} from './server/conflicts.ts';
import { runWorktreeDiagnostics } from './server/diagnostics.ts';
import { reviewWorktreeDiff } from './server/diffReview.ts';
import { launchCliSignInFlow, runEnvironmentDoctor, type CliSignInTarget } from './server/doctor.ts';
import { runSessionEvalSuite } from './server/evals.ts';
import { probeWorktreeMcpServers } from './server/mcpClient.ts';
import {
  addRepoMemoryEntry,
  discoverRepoPersonas,
  loadRepoMemory,
  removeRepoMemoryEntry,
  saveRepoPersona,
  type MemoryCategory,
} from './server/memory.ts';
import {
  computeWorkspaceAnalyticsFromRows,
  loadRoutingPolicy,
  resolveRoutedTierForTurn,
  saveRoutingPolicy,
  type RoutingPreset,
} from './server/analytics.ts';
import {
  buildSessionReplayHtml,
  buildSessionReplayMarkdown,
  type ReplayVerificationCheck,
} from './server/replayReport.ts';
import { compareAgainstViewportBaseline, decodeDataUrlPng } from './server/visualDiff.ts';
import {
  buildAutoPrProofBundle,
  buildFixAllThreadsPrompt,
  buildLinkedPrBody,
  buildPrDependencyGraph,
  cancelGithubWorkflowRun,
  checkoutPrRefIntoWorktree,
  discoverRepoWorkflowDispatches,
  dispatchGithubWorkflow,
  executeLocalCascadeRebase,
  extractLogFileLocations,
  planStackedPrCascadeRebase,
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
} from './server/github.ts';
import {
  resolveConnectorCredentialStatus,
  sendConnectorAlert,
  slugifyTicketBranch,
  syncExternalConnector,
  type ConnectorProvider,
} from './server/connectors.ts';
import { resolveProviderChain, type ProviderAccountRecord } from './server/providers.ts';
import { writeTaksalMcpJsonToRepo } from './server/selfMcp.ts';
import {
  composeProjectName,
  discoverLoopbackListeningPorts,
  discoverSessionDockerContainers,
  discoverWorkspaceServices,
  discoverWorktreeDbHooks,
  inspectLocalPreviewUrl,
  interactLocalPreviewUrl,
  reconcileManagedProcessRow,
  runWorktreeDbHookCommand,
  sampleLocalProcessTelemetry,
  startManagedService,
  stopManagedService,
  type SessionProcessStatus,
} from './server/processes.ts';
import {
  buildCompactionSummary,
  buildPromptInspectorBreakdown,
  discoverContextPacks,
  discoverRepoPlugins,
  discoverRepoSkills,
  estimateContextBudget,
  estimateTokens,
  hydrateContextPackItems,
  readLivePinnedContent,
  saveContextPack,
} from './server/skills.ts';
import {
  checkSessionBudget,
  deriveTurnTokenSplit,
  estimateSplitTokenCost,
  pruneStaleToolHistory,
  recordCommandTelemetry,
  selectAccountForRole,
} from './server/efficiency.ts';
import {
  executeRoutineRun,
  type RoutineKind,
  type RoutineTriggerKind,
} from './server/routines.ts';
import {
  captureViewportMatrix,
  parseSpecContract,
  runVerificationContract,
  type ViewportName,
} from './server/verify.ts';
import {
  cancelWorkspaceTerminalCommand,
  runCancellableTerminalCommand,
} from './server/terminalRunner.ts';
import {
  blameWorktreeFile,
  commitWorktree,
  defaultWorktreePath,
  indexWorktreeSymbols,
  inspectWorktreeCommitDiff,
  inspectWorktreeDiff,
  listWorktreeCommits,
  listWorktreeFiles,
  mergeWorktreeBranch,
  openWorktreeSandbox,
  provisionWorktree,
  removeWorktree,
  revertWorktreeFile as revertWorktreeFileOnDisk,
  runWorktreeCommitOp,
  runWorktreeGitOp,
  runWorktreeHunkOp,
  searchMultiWorktreeFiles,
  searchWorktreeFiles,
  type WorktreeCommitOpKind,
  type WorktreeHunkOpKind,
} from './server/worktree.ts';
import {
  discoverRepoWorkflowTemplates,
  executeTaskDag,
  saveRepoWorkflowTemplate,
  type TaskDagNodeInput,
} from './server/workflows.ts';
import { emitWorkflowEvent } from './server/workflowStream.ts';

const home = defineSource<Rows>('taksal');

function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'js';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.sh')) return 'bash';
  return 'text';
}

function slugifyBranch(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || 'feat/workspace'
  );
}

function isoNow(now: () => Date): string {
  return now().toISOString();
}

interface PendingToolWire {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly risk: 'low' | 'medium' | 'high';
  readonly preview: string;
}

function joinReasoning(items: readonly { readonly text: string }[] | undefined): string | null {
  return items?.map((r) => r.text).join('\n') || null;
}

function joinStepTools(items: readonly { readonly tool: string }[] | undefined): string | null {
  return items?.map((s) => s.tool).join(', ') || null;
}

function mapPendingToolCalls(
  items:
    | readonly {
        readonly id: string;
        readonly name: string;
        readonly summary: string;
        readonly risk?: 'low' | 'medium' | 'high';
        readonly input: Record<string, unknown>;
        readonly payload?: Record<string, unknown>;
      }[]
    | undefined,
): PendingToolWire[] {
  return (items ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    summary: p.summary,
    risk: p.risk ?? 'medium',
    preview: JSON.stringify(p.payload ?? { tool: p.name, input: p.input }),
  }));
}

function parseCheckpoint(raw: string | null | undefined): AgentTurnCheckpoint | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AgentTurnCheckpoint;
    if (parsed && parsed.version === 1 && typeof parsed.agentId === 'string') {
      return parsed;
    }
  } catch {
    // Ignore malformed checkpoint strings.
  }
  return null;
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
  output: shape({ message: text({ max: 240 }) }),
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

    await db.workspace.insert({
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
      message: `Provisioned isolated worktree "${prepared.branch}" (${prepared.mode}) at ${prepared.worktreePath}.`,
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

/** 3. Superset Race Mode: select the winning candidate workspace in a race group. */
export const pickRaceWinner = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['session'],
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record }) {
    if (record.status === 'archived') refuse('Archived workspace cannot be selected as race winner.');

    const mySessions = await db.session.where({ workspace_id: record.id });
    const raceGroup = mySessions.find((s: Rows['session']) => s.race_group)?.race_group;

    if (raceGroup) {
      const siblingSessions = await db.session.where({ race_group: raceGroup });
      const siblingWsIds = new Set(siblingSessions.map((s: Rows['session']) => s.workspace_id));
      for (const wsId of siblingWsIds) {
        if (wsId === record.id) continue;
        const siblingWs = await db.workspace.find({ id: wsId });
        if (siblingWs && siblingWs.is_race_winner) {
          await db.workspace.update(siblingWs, { is_race_winner: false });
        }
      }
    }

    await db.workspace.update(record, { is_race_winner: true });
    return {
      message: `Selected "${record.name}" (${record.branch}) as the winning race candidate.`,
    };
  },
});

/** 4. Superset: refresh live Git diff stats and unified diff for a workspace (`prepare` -> `handle`). */
export const refreshDiff = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }) {
    if (record.status === 'archived') refuse('Archived workspaces cannot refresh diffs.');
    const diff = await inspectWorktreeDiff(record.worktree_path);
    return {
      branch: diff.branch,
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
      message:
        prepared.filesChanged > 0
          ? `Diff refreshed: ${prepared.filesChanged} file(s), +${prepared.insertions}/-${prepared.deletions}.`
          : `Working tree clean on ${prepared.branch}.`,
    };
  },
});

/** 5. T3 Code / Superset: stage and commit worktree changes, moving workspace to needs_review. */
export const commitWorkspace = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived and files_changed > 0',
  input: {
    commit_message: field.text({
      min: 3,
      max: 160,
      placeholder: 'feat: implement agent changes',
    }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }, input) {
    if (record.status === 'archived') refuse('Workspace is archived.');
    const live = await inspectWorktreeDiff(record.worktree_path);
    const hasChanges = live.filesChanged > 0 || (record.files_changed ?? 0) > 0;
    if (!hasChanges) refuse('No changed files to commit.');

    let commitNote = input.commit_message.trim();
    if (live.filesChanged > 0) {
      const committed = await commitWorktree(record.worktree_path, commitNote);
      commitNote = `${committed.sha} — ${committed.summary}`;
    }
    return { commitNote, hadLiveChanges: live.filesChanged > 0 };
  },
  async handle({ db, record, prepared }) {
    await db.workspace.update(record, {
      status: 'needs_review',
      files_changed: prepared.hadLiveChanges ? 0 : record.files_changed,
      diff_summary: `Committed: ${prepared.commitNote}\n\n${record.diff_summary ?? ''}`.trim().slice(0, 24_000),
    });

    return { message: `Committed changes on ${record.branch}: ${prepared.commitNote}.` };
  },
});

/** 6. Superset: remove worktree and archive workspace (guards against active sessions). */
export const archiveWorkspace = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  sources: { taksal: ['repository', 'session'] } as const,
  read: ['repository', 'session'],
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }) {
    if (record.status === 'archived') refuse('Workspace is already archived.');

    const activeSessions = await sources.taksal.session.where({ workspace_id: record.id });
    const blocking = activeSessions.filter(
      (s: Rows['session']) => s.status === 'running' || s.status === 'awaiting_approval',
    );
    if (blocking.length > 0) {
      refuse(
        `Cannot archive workspace while ${blocking.length} session(s) are still running or awaiting approval.`,
      );
    }

    const repo = await sources.taksal.repository.get(record.repository_id);
    await removeWorktree(repo.local_path, record.worktree_path);
    return { removed: true };
  },
  async handle({ db, record }) {
    await db.workspace.update(record, { status: 'archived' });
    return { message: `Archived workspace "${record.name}" and cleaned up worktree.` };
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
    agent_role: field.choice(['lead', 'coder', 'researcher', 'reviewer', 'cli_worker'] as const, {
      optional: true,
    }),
    runtime_kind: field.choice(['native', 'acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom'] as const, {
      optional: true,
    }),
    permission_mode: field.choice(['plan', 'ask', 'auto'] as const, {
      optional: true,
    }),
    full_access: field.bool({ optional: true }),
    provider_account_id: field.choice({
      from: 'provider_account',
      labelColumn: 'name',
      label: 'Provider account',
      optional: true,
    }),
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
    const created = await db.session.insert({
      workspace_id: record.id,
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
    });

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

/** 8. Core coding-agent turn (`prepare` -> `handle`) with live SSE streaming, native `{ pause }` checkpoints, and dynamic multi-repo support. */
export const sendPrompt = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  sources: {
    taksal: ['workspace', 'repository', 'session_workspace', 'session_process', 'session_context_item', 'provider_account', 'message'],
  } as const,
  read: ['repository', 'session_process'],
  write: [
    'workspace',
    'session_workspace',
    'session_context_item',
    'message',
    'approval',
    'provider_account',
    'plan_step',
    'tool_call',
    'terminal_log',
    'visual_snapshot',
  ],
  input: {
    prompt: field.textarea({
      min: 2,
      max: 6000,
      placeholder: 'Inspect the worktree and create src/limiter.ts with unit tests...',
    }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }, input) {
    if (record.status === 'stopped') refuse('Session is stopped.');
    if (record.status === 'awaiting_approval') {
      refuse('Session is awaiting approval. Approve or deny pending requests first.');
    }
    const budgetCheck = checkSessionBudget({
      tokensUsed: record.tokens_used ?? 0,
      tokenBudget: record.token_budget,
    });
    if (budgetCheck.exceeded) {
      refuse(
        `Session token budget reached (${record.tokens_used ?? 0}/${record.token_budget ?? 250000} tok). Open Context & Skills to raise the budget or compact history.`,
      );
    }

    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (ws.status === 'archived') refuse('Cannot run prompts on an archived workspace.');

    const allRepos = await sources.taksal.repository.where({ active: true });
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const swRows = await sources.taksal.session_workspace.where({ session_id: record.id });
    const attachedWorkspaces: AttachedWorkspaceContext[] = [];
    const seenWsIds = new Set<number>();

    const primaryRepo = repoById.get(ws.repository_id);
    attachedWorkspaces.push({
      workspaceId: ws.id,
      repoSlug: primaryRepo?.slug ?? ws.name,
      alias: swRows.find((sw) => sw.workspace_id === ws.id)?.alias ?? primaryRepo?.slug ?? ws.name,
      branch: ws.branch,
      baseBranch: ws.base_branch,
      worktreePath: ws.worktree_path,
      role: 'primary',
    });
    seenWsIds.add(ws.id);

    for (const sw of swRows) {
      if (seenWsIds.has(sw.workspace_id)) continue;
      const extraWs = await sources.taksal.workspace.find({ id: sw.workspace_id });
      if (!extraWs || extraWs.status === 'archived') continue;
      const extraRepo = repoById.get(extraWs.repository_id);
      attachedWorkspaces.push({
        workspaceId: extraWs.id,
        repoSlug: extraRepo?.slug ?? sw.alias,
        alias: sw.alias,
        branch: extraWs.branch,
        baseBranch: extraWs.base_branch,
        worktreePath: extraWs.worktree_path,
        role: sw.role === 'primary' ? 'primary' : 'secondary',
      });
      seenWsIds.add(extraWs.id);
    }

    const availableRepos: AvailableRepoSummary[] = allRepos.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      defaultBranch: r.default_branch,
    }));

    const dynamicallyAttached: Array<{
      readonly repositoryId: number;
      readonly alias: string;
      readonly name: string;
      readonly branch: string;
      readonly baseBranch: string;
      readonly worktreePath: string;
      readonly diffSummary: string;
    }> = [];

    const accounts = await sources.taksal.provider_account.where().orderBy('priority', 'asc');
    const priorMessages = await sources.taksal.message
      .where({ session_id: record.id })
      .orderBy('created_at', 'asc')
      .limit(30);

    const sessionProcs = await sources.taksal.session_process.where({ session_id: record.id });
    const activeProc = sessionProcs.find(
      (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
    );
    const activePreviewUrl = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

    const contextRows = await sources.taksal.session_context_item.where({ session_id: record.id });
    const disabledSkills = contextRows
      .filter((c) => c.kind === 'skill' && !c.enabled)
      .map((c) => c.ref);
    const pinnedContext: PinnedContextEntry[] = contextRows
      .filter((c) => Boolean(c.enabled) && c.kind !== 'skill' && c.kind !== 'plugin')
      .map((c) => {
        // Re-read live disk content for pinned files/specs so agents never see stale snapshots.
        if (c.kind === 'file' || c.kind === 'spec') {
          const live = readLivePinnedContent(ws.worktree_path, c.ref, 6000);
          if (live) {
            return { kind: c.kind, ref: c.ref, title: c.title, content: live.content };
          }
        }
        return { kind: c.kind, ref: c.ref, title: c.title, content: c.content ?? '' };
      })
      .filter((c) => Boolean(c.content));

    const steeringNotes = priorMessages
      .filter((m: Rows['message']) => m.role === 'steer')
      .map((m: Rows['message']) => m.content);
    const hasCompaction = contextRows.some((c) => c.kind === 'compaction' && Boolean(c.enabled));

    // Real auto_compact_pct enforcement: compact older history automatically when utilization meets threshold.
    let autoCompacted: { readonly summary: string; readonly tokensEst: number; readonly tokensSaved: number } | null = null;
    const autoCompactPct = record.auto_compact_pct ?? 70;
    const preBudget = estimateContextBudget({
      messages: priorMessages,
      contextItems: contextRows,
      modelId: record.model_override,
    });
    if (!hasCompaction && priorMessages.length >= 6 && preBudget.utilizationPct >= autoCompactPct) {
      const comp = buildCompactionSummary(priorMessages);
      if (comp.compactedCount > 0) {
        autoCompacted = {
          summary: comp.summary,
          tokensEst: estimateTokens(comp.summary),
          tokensSaved: comp.tokensSaved,
        };
        pinnedContext.push({
          kind: 'compaction',
          ref: 'auto-compact',
          title: `Auto-Compacted Checkpoint (${comp.compactedCount} turns)`,
          content: comp.summary,
        });
      }
    }

    const historySource = hasCompaction || autoCompacted ? priorMessages.slice(-4) : priorMessages;
    const pruned = pruneStaleToolHistory(historySource, { keepRecent: 4 });
    const history = pruned.history;

    const failedModels: string[] = [];
    const stamp = isoNow(now);
    const routingRepoPath = primaryRepo?.local_path ?? ws.worktree_path;
    const routingPolicy = await loadRoutingPolicy(routingRepoPath).catch(() => null);
    const routed = routingPolicy
      ? resolveRoutedTierForTurn({
          policy: routingPolicy,
          role: record.agent_role,
          sessionTokensUsed: record.tokens_used ?? 0,
          sessionTokenBudget: record.token_budget ?? 250_000,
          dailySpendUsd: record.estimated_cost_usd ?? 0,
        })
      : null;

    const chain = resolveProviderChain({
      accounts: accounts as unknown as ProviderAccountRecord[],
      preferredAccountId: record.provider_account_id,
      preferredTier: routed?.tier ?? null,
      enforceTierStepDown: routed?.steppedDown ?? false,
      modelOverride: record.model_override,
      worktreePath: ws.worktree_path,
      nowIso: stamp,
      onFallback(event) {
        failedModels.push(event.from);
      },
    });

    const toolCalls: CapturedToolCall[] = [];
    const terminalLogs: CapturedTerminalLog[] = [];
    const planSteps: CapturedPlanStep[] = [];
    const visualSnapshots: ViewportCaptureResult[] = [];

    // Capture a lightweight, untracked-aware Git tree snapshot before every turn for 1-click /rewind.
    if (existsSync(ws.worktree_path)) {
      await captureWorktreeCheckpoint({
        worktreePath: ws.worktree_path,
        sessionId: record.id,
        turnNumber: (record.turns_count ?? 0) + 1,
        label: input.prompt.trim().slice(0, 96),
        kind: 'turn',
        createdAt: stamp,
      }).catch(() => null);
    }

    let stepCounter = 0;
    const budgetCeilingUsd = Math.max(0.5, Number(((record.token_budget ?? 250_000) / 100_000).toFixed(2)));
    const effectiveMaxCostUsd = routingPolicy
      ? Math.min(budgetCeilingUsd, Math.max(0.5, routingPolicy.dailyUsdCap))
      : budgetCeilingUsd;
    const turn = await executeCodingTurn({
      context: {
        sessionId: record.id,
        workspaceName: ws.name,
        branch: ws.branch,
        worktreePath: ws.worktree_path,
        agentRole: record.agent_role as AgentRoleKind,
        runtimeKind: (record.runtime_kind as RuntimeKind | undefined) ?? 'native',
        permissionMode: record.permission_mode as PermissionMode,
        fullAccess: Boolean(record.full_access),
        modelId: chain.modelId,
        maxCostUsd: effectiveMaxCostUsd,
        steeringNotes,
        previewUrl: activePreviewUrl,
        pinnedContext,
        disabledSkills,
        attachedWorkspaces,
        availableRepos,
        visualSnapshots,
        async onStepCheckpoint() {
          stepCounter += 1;
          if (!existsSync(ws.worktree_path)) return;
          await saveInterruptedStepSnapshot(ws.worktree_path, {
            sessionId: record.id,
            prompt: input.prompt.trim().slice(0, 600),
            stepNumber: stepCounter,
            toolCallsCount: toolCalls.length,
            lastTool: toolCalls[toolCalls.length - 1]?.toolName ?? null,
            reason: 'in_flight',
            savedAt: new Date().toISOString(),
          }).catch(() => false);
        },
        async onAttachRepository(repoSlug, requestedBranch) {
          const needle = repoSlug.trim().toLowerCase();
          const repo = allRepos.find(
            (r) =>
              r.slug.toLowerCase() === needle ||
              r.name.toLowerCase() === needle ||
              r.slug.toLowerCase().endsWith(`/${needle}`),
          );
          if (!repo) {
            throw new Error(`Repository "${repoSlug}" not found in registered Taksal repositories.`);
          }
          const already = attachedWorkspaces.find((w) => w.repoSlug.toLowerCase() === repo.slug.toLowerCase());
          if (already) return already;

          const candidateBranch = slugifyBranch(
            requestedBranch?.trim() || `${ws.branch}-${repo.slug.split('/').pop() ?? repo.id}`,
          );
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
          const pendingItem = {
            repositoryId: repo.id,
            alias: repo.slug,
            name: `${record.title.slice(0, 64)} (${repo.name})`,
            branch: candidateBranch,
            baseBranch,
            worktreePath: provisioned.worktreePath,
            diffSummary: `Attached mid-session by agent (${provisioned.mode}).`,
          };
          dynamicallyAttached.push(pendingItem);
          return {
            workspaceId: -(dynamicallyAttached.length),
            repoSlug: repo.slug,
            alias: repo.slug,
            branch: candidateBranch,
            baseBranch,
            worktreePath: provisioned.worktreePath,
            role: 'secondary',
          };
        },
        toolCalls,
        terminalLogs,
        planSteps,
      },
      prompt: input.prompt.trim(),
      model: chain.model,
      principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
      history,
    });

    if (existsSync(ws.worktree_path)) {
      const stopStr = String(turn.stopReason ?? '').toLowerCase();
      if (stopStr.includes('cancel') || stopStr.includes('abort') || stopStr.includes('budget')) {
        await saveInterruptedStepSnapshot(ws.worktree_path, {
          sessionId: record.id,
          prompt: input.prompt.trim().slice(0, 600),
          stepNumber: Math.max(stepCounter, turn.steps.length),
          toolCallsCount: toolCalls.length,
          lastTool: toolCalls[toolCalls.length - 1]?.toolName ?? null,
          reason: stopStr.includes('budget') ? 'budget_cap' : 'cancelled',
          savedAt: new Date().toISOString(),
        }).catch(() => false);
      } else {
        await clearInterruptedStepSnapshot(ws.worktree_path, record.id).catch(() => undefined);
      }
    }

    const diff = await inspectWorktreeDiff(ws.worktree_path);
    const extraDiffs: Array<{
      readonly workspaceId: number;
      readonly filesChanged: number;
      readonly insertions: number;
      readonly deletions: number;
      readonly diffSummary: string;
    }> = [];
    for (const attached of attachedWorkspaces) {
      if (attached.workspaceId <= 0 || attached.workspaceId === ws.id) continue;
      if (!existsSync(attached.worktreePath)) continue;
      const d = await inspectWorktreeDiff(attached.worktreePath);
      extraDiffs.push({
        workspaceId: attached.workspaceId,
        filesChanged: d.filesChanged,
        insertions: d.insertions,
        deletions: d.deletions,
        diffSummary: d.diffSummary,
      });
    }

    const pendingToolCalls = mapPendingToolCalls(turn.pendingToolCalls);
    const turnText =
      turn.text ||
      (pendingToolCalls.length > 0
        ? `Paused for operator approval ("Needs You"): ${pendingToolCalls.map((p) => p.summary).join('; ')}.`
        : 'Turn finished.');
    const prefixChars =
      3400 + pinnedContext.reduce((sum, c) => sum + c.content.length, 0);
    const split = deriveTurnTokenSplit({
      totalTokens: turn.totalTokens,
      promptChars: input.prompt.length + history.reduce((sum, h) => sum + h.content.length, 0),
      outputChars: turnText.length,
      prefixChars,
      turnIndex: record.turns_count ?? 0,
    });
    const turnCostUsd = estimateSplitTokenCost({
      inputTokens: split.inputTokens,
      cachedTokens: split.cachedTokens,
      outputTokens: split.outputTokens,
      modelId: chain.modelId,
    });

    return {
      userStamp: stamp,
      modelId: chain.modelId,
      accountId: chain.accountId,
      failedModels,
      turnText,
      reasoning: joinReasoning(turn.reasoning),
      toolSummary: joinStepTools(turn.steps),
      stepCount: turn.steps.length,
      totalTokens: turn.totalTokens,
      inputTokens: split.inputTokens,
      cachedTokens: split.cachedTokens,
      outputTokens: split.outputTokens,
      tokensSaved: pruned.tokensSaved + (autoCompacted?.tokensSaved ?? 0),
      autoCompacted,
      turnCostUsd,
      stopReason: turn.stopReason,
      pendingToolCalls,
      checkpointJson: turn.checkpoint ? JSON.stringify(turn.checkpoint) : null,
      diff: {
        filesChanged: diff.filesChanged,
        insertions: diff.insertions,
        deletions: diff.deletions,
        diffSummary: diff.diffSummary,
      },
      extraDiffs,
      dynamicallyAttached,
      toolCalls,
      terminalLogs,
      planSteps,
      visualSnapshots,
      activeProcessId: activeProc?.id ?? null,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const ws = await db.workspace.get(record.workspace_id);
    const replyStamp = isoNow(now);

    if (prepared.autoCompacted) {
      await db.session_context_item.insert({
        session_id: record.id,
        kind: 'compaction',
        ref: `auto-compact-${Date.now()}`,
        title: `Auto-Compacted Checkpoint (${record.auto_compact_pct ?? 70}% threshold)`,
        content: prepared.autoCompacted.summary,
        tokens_est: prepared.autoCompacted.tokensEst,
        pinned: true,
        enabled: true,
        created_at: replyStamp,
      });
    }

    for (const snap of prepared.visualSnapshots) {
      await db.visual_snapshot.insert({
        session_id: record.id,
        workspace_id: ws.id,
        process_id: prepared.activeProcessId,
        label: `Agent ${snap.viewport} (${snap.title})`.slice(0, 120),
        url: snap.url,
        viewport: snap.viewport,
        width: snap.width,
        height: snap.height,
        color_scheme: snap.colorScheme,
        http_status: snap.httpStatus,
        console_errors_count: snap.consoleErrors.length,
        failed_requests_count: snap.failedRequests.length,
        diagnostics_json: JSON.stringify({
          consoleErrors: snap.consoleErrors,
          failedRequests: snap.failedRequests,
          error: snap.error ?? null,
        }),
        image_data_url: snap.screenshotDataUrl,
        created_by: 'agent',
        created_at: replyStamp,
      });
    }

    for (const dyn of prepared.dynamicallyAttached) {
      const insertedWs = await db.workspace.insert({
        repository_id: dyn.repositoryId,
        name: dyn.name,
        branch: dyn.branch,
        base_branch: dyn.baseBranch,
        worktree_path: dyn.worktreePath,
        status: 'ready',
        files_changed: 0,
        insertions: 0,
        deletions: 0,
        diff_summary: dyn.diffSummary,
        pr_url: null,
        is_race_winner: false,
        created_at: replyStamp,
      });
      await db.session_workspace.insert({
        session_id: record.id,
        workspace_id: insertedWs.id,
        role: 'secondary',
        alias: dyn.alias,
        added_by: 'agent',
        created_at: replyStamp,
      });
    }

    for (const ed of prepared.extraDiffs) {
      const targetWs = await db.workspace.find({ id: ed.workspaceId });
      if (targetWs) {
        await db.workspace.update(targetWs, {
          files_changed: ed.filesChanged,
          insertions: ed.insertions,
          deletions: ed.deletions,
          diff_summary: ed.diffSummary,
        });
      }
    }

    await db.message.insert({
      session_id: record.id,
      role: 'user',
      content: input.prompt.trim(),
      reasoning: null,
      tool_name: null,
      model_used: prepared.modelId,
      tokens: 0,
      created_at: prepared.userStamp,
    });

    for (const req of prepared.pendingToolCalls) {
      await db.approval.insert({
        session_id: record.id,
        workspace_id: ws.id,
        call_id: req.id,
        tool_name: req.name,
        command_preview: req.preview,
        risk_level: req.risk,
        status: 'pending',
        decision_note: null,
        decided_by: null,
        created_at: replyStamp,
        decided_at: null,
      });
    }

    await db.message.insert({
      session_id: record.id,
      role: 'assistant',
      content: prepared.turnText,
      reasoning: prepared.reasoning,
      tool_name: prepared.toolSummary,
      model_used: prepared.modelId,
      tokens: prepared.totalTokens,
      created_at: replyStamp,
    });

    for (const tc of prepared.toolCalls) {
      await db.tool_call.insert({
        session_id: record.id,
        call_id: tc.callId,
        tool_name: tc.toolName,
        label: tc.label ?? null,
        status: tc.status,
        input_json: tc.inputJson ?? null,
        output_preview: tc.outputPreview ?? null,
        duration_ms: tc.durationMs,
        created_at: replyStamp,
      });
    }

    for (const log of prepared.terminalLogs) {
      await db.terminal_log.insert({
        workspace_id: ws.id,
        session_id: record.id,
        command: log.command,
        output: log.output,
        exit_code: log.exitCode,
        created_at: replyStamp,
      });
    }

    if (prepared.planSteps.length > 0) {
      for (const step of prepared.planSteps) {
        await db.plan_step.insert({
          session_id: record.id,
          position: step.position,
          title: step.title,
          status: step.status,
          detail: step.detail ?? null,
          updated_at: replyStamp,
        });
      }
    }

    await db.workspace.update(ws, {
      files_changed: prepared.diff.filesChanged,
      insertions: prepared.diff.insertions,
      deletions: prepared.diff.deletions,
      diff_summary: prepared.diff.diffSummary,
    });

    const nextStatus = prepared.pendingToolCalls.length > 0 ? 'awaiting_approval' : 'idle';
    const shouldAutoTitle = (record.turns_count ?? 0) === 0 && isGenericSessionTitle(record.title);
    await db.session.update(record, {
      ...(shouldAutoTitle ? { title: deriveSmartSessionTitle(input.prompt) } : {}),
      status: nextStatus,
      checkpoint_json: prepared.checkpointJson,
      turns_count: (record.turns_count ?? 0) + 1,
      tokens_used: (record.tokens_used ?? 0) + prepared.totalTokens,
      input_tokens: (record.input_tokens ?? 0) + prepared.inputTokens,
      cached_tokens: (record.cached_tokens ?? 0) + prepared.cachedTokens,
      output_tokens: (record.output_tokens ?? 0) + prepared.outputTokens,
      tokens_saved: (record.tokens_saved ?? 0) + prepared.tokensSaved,
      estimated_cost_usd: Math.round(((record.estimated_cost_usd ?? 0) + prepared.turnCostUsd) * 10_000) / 10_000,
      last_error: null,
      updated_at: replyStamp,
    });

    if (prepared.accountId != null) {
      const usedAccount = await db.provider_account.find({ id: prepared.accountId });
      if (usedAccount) {
        await db.provider_account.update(usedAccount, {
          requests_used: (usedAccount.requests_used ?? 0) + 1,
          tokens_used: (usedAccount.tokens_used ?? 0) + prepared.totalTokens,
        });
      }
    }

    // Automatically mark any failed primary model in the failover pool as rate_limited for 5m.
    if (prepared.failedModels.length > 0) {
      const coolUntil = new Date(now().getTime() + 5 * 60_000).toISOString();
      const allAccounts = await db.provider_account.where();
      for (const failedModel of prepared.failedModels) {
        const acct = allAccounts.find(
          (a: Rows['provider_account']) => a.model_id === failedModel && a.status === 'ready',
        );
        if (acct) {
          await db.provider_account.update(acct, {
            status: 'rate_limited',
            cooldown_until: coolUntil,
          });
        }
      }
    }

    return {
      message:
        prepared.pendingToolCalls.length > 0
          ? `Turn paused with checkpoint: ${prepared.pendingToolCalls.length} tool call(s) queued in Needs You (${prepared.modelId}).`
          : `Turn complete via ${prepared.modelId} (${prepared.stepCount} tool step(s), ${prepared.totalTokens} tokens).`,
    };
  },
});

/** 9. Herder / T3 Code: queue a mid-flight steering directive folded into the agent's next turn. */
export const steerSession = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  write: ['message'],
  input: {
    directive: field.textarea({
      label: 'Steering directive',
      min: 3,
      max: 2000,
      placeholder: 'Keep changes backwards-compatible and skip modifying public exports.',
    }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    if (record.status === 'stopped' || record.status === 'completed') {
      refuse('Cannot steer a completed or stopped session.');
    }

    const stamp = isoNow(now);
    await db.message.insert({
      session_id: record.id,
      role: 'steer',
      content: input.directive.trim(),
      reasoning: null,
      tool_name: 'steer',
      model_used: record.model_override,
      tokens: 0,
      created_at: stamp,
    });

    await db.session.update(record, { updated_at: stamp });
    return { message: `Queued steering directive for "${record.title}".` };
  },
});

/** 10. T3 Code: switch provider account, model override, runtime kind, or permission mode mid-thread. */
export const switchModel = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  read: ['provider_account'],
  write: ['message'],
  input: {
    provider_account_id: field.choice({
      from: 'provider_account',
      labelColumn: 'name',
      label: 'Provider account',
      optional: true,
    }),
    model_override: field.text({
      optional: true,
      max: 120,
      placeholder: 'claude-sonnet-4-6 / gpt-5 / gemini-2.5-pro',
    }),
    runtime_kind: field.choice(['native', 'acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom'] as const, {
      optional: true,
    }),
    permission_mode: field.choice(['plan', 'ask', 'auto'] as const, {
      optional: true,
    }),
    full_access: field.bool({
      optional: true,
    }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    if (record.status === 'stopped') refuse('Cannot switch model on a stopped session.');

    let nextAccountId = record.provider_account_id;
    let nextModelLabel = input.model_override?.trim() || record.model_override || 'default';
    let nextRuntime = (input.runtime_kind as RuntimeKind | undefined) ?? (record.runtime_kind as RuntimeKind);

    if (input.provider_account_id != null && String(input.provider_account_id).length > 0) {
      const account = await db.provider_account.get(Number(input.provider_account_id));
      if (account.status === 'disabled') {
        refuse('Selected provider account is disabled.', { field: 'provider_account_id' });
      }
      nextAccountId = account.id;
      if (!input.model_override?.trim()) nextModelLabel = account.model_id;
      if (!input.runtime_kind) {
        if (account.provider === 'acp_claude' || account.provider === 'cli_claude') nextRuntime = 'acp_claude';
        else if (account.provider === 'acp_codex' || account.provider === 'cli_codex') nextRuntime = 'acp_codex';
        else if (account.provider === 'acp_gemini') nextRuntime = 'acp_gemini';
        else nextRuntime = 'native';
      }
    }

    let nextMode = (input.permission_mode as PermissionMode | undefined) ?? (record.permission_mode as PermissionMode);
    let nextFullAccess = input.full_access !== undefined ? Boolean(input.full_access) : Boolean(record.full_access);
    if (nextMode === 'plan') {
      nextFullAccess = false;
    } else if (input.full_access === true && !input.permission_mode) {
      nextMode = 'auto';
    }
    const modeDisplay = nextMode === 'plan' ? 'Plan (read-only)' : nextFullAccess ? 'Full Access' : 'Sandbox';
    const stamp = isoNow(now);

    await db.session.update(record, {
      provider_account_id: nextAccountId,
      model_override: input.model_override?.trim() || (nextModelLabel !== 'default' ? nextModelLabel : record.model_override),
      runtime_kind: nextRuntime,
      permission_mode: nextMode,
      full_access: nextFullAccess,
      updated_at: stamp,
    });
    if (nextRuntime !== record.runtime_kind || nextAccountId !== record.provider_account_id) {
      void closePooledAcpRuntime(record.id);
    }

    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Switched thread → model: ${nextModelLabel}, runtime: ${nextRuntime}, permissions: ${modeDisplay}.`,
      reasoning: null,
      tool_name: 'switchModel',
      model_used: nextModelLabel,
      tokens: 0,
      created_at: stamp,
    });

    return { message: `Updated session: ${nextModelLabel} · ${modeDisplay}.` };
  },
});

/** 11. Herder: spawn a hierarchical child sub-agent session and execute its delegated brief (`prepare` -> `handle`). */
export const spawnSubagent = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  sources: { taksal: ['session', 'workspace', 'repository', 'session_workspace', 'provider_account'] } as const,
  read: ['workspace', 'session_workspace'],
  write: ['session_workspace', 'message', 'approval', 'provider_account', 'tool_call', 'terminal_log'],
  input: {
    title: field.text({ label: 'Sub-agent task', min: 2, max: 120, placeholder: 'Audit auth middleware diff' }),
    agent_role: field.choice(['researcher', 'reviewer', 'coder', 'cli_worker'] as const, {
      label: 'Sub-agent role',
    }),
    prompt: field.textarea({ label: 'Delegated prompt', min: 4, max: 4000 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }, input) {
    if (record.status === 'stopped') refuse('Cannot spawn sub-agent from a stopped session.');

    let depth = 0;
    let cursor: number | null = record.parent_session_id;
    while (cursor != null && depth < 4) {
      depth += 1;
      const parent = await sources.taksal.session.find({ id: cursor });
      cursor = parent?.parent_session_id ?? null;
    }
    if (depth >= 2) refuse('Maximum sub-agent delegation depth reached (3 levels).');

    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const allRepos = await sources.taksal.repository.where({ active: true });
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const parentSw = await sources.taksal.session_workspace.where({ session_id: record.id });
    const attachedWorkspaces: AttachedWorkspaceContext[] = [];
    const seen = new Set<number>();
    const primaryRepo = repoById.get(ws.repository_id);
    attachedWorkspaces.push({
      workspaceId: ws.id,
      repoSlug: primaryRepo?.slug ?? ws.name,
      alias: parentSw.find((sw) => sw.workspace_id === ws.id)?.alias ?? primaryRepo?.slug ?? ws.name,
      branch: ws.branch,
      baseBranch: ws.base_branch,
      worktreePath: ws.worktree_path,
      role: 'primary',
    });
    seen.add(ws.id);
    for (const sw of parentSw) {
      if (seen.has(sw.workspace_id)) continue;
      const extraWs = await sources.taksal.workspace.find({ id: sw.workspace_id });
      if (!extraWs || extraWs.status === 'archived') continue;
      const extraRepo = repoById.get(extraWs.repository_id);
      attachedWorkspaces.push({
        workspaceId: extraWs.id,
        repoSlug: extraRepo?.slug ?? sw.alias,
        alias: sw.alias,
        branch: extraWs.branch,
        baseBranch: extraWs.base_branch,
        worktreePath: extraWs.worktree_path,
        role: 'secondary',
      });
      seen.add(extraWs.id);
    }

    const accounts = await sources.taksal.provider_account.where().orderBy('priority', 'asc');
    const role = input.agent_role as AgentRoleKind;
    const tieredAccount = selectAccountForRole({
      accounts,
      role,
      preferredAccountId: record.provider_account_id,
    });
    const stamp = isoNow(now);
    const chain = resolveProviderChain({
      accounts: accounts as unknown as ProviderAccountRecord[],
      preferredAccountId: tieredAccount?.id ?? record.provider_account_id,
      modelOverride: tieredAccount?.model_id ?? record.model_override,
      worktreePath: ws.worktree_path,
      nowIso: stamp,
    });

    const childMode: PermissionMode =
      role === 'researcher' || role === 'reviewer' ? 'plan' : (record.permission_mode as PermissionMode);

    const toolCalls: CapturedToolCall[] = [];
    const terminalLogs: CapturedTerminalLog[] = [];
    const turn = await executeCodingTurn({
      context: {
        workspaceName: ws.name,
        branch: ws.branch,
        worktreePath: ws.worktree_path,
        agentRole: role,
        runtimeKind: 'native',
        permissionMode: childMode,
        modelId: chain.modelId,
        steeringNotes: [],
        attachedWorkspaces,
        toolCalls,
        terminalLogs,
      },
      prompt: input.prompt.trim(),
      model: chain.model,
      principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
    });

    return {
      stamp,
      role,
      childMode,
      accountId: chain.accountId,
      modelId: chain.modelId,
      turnText: turn.text || 'Sub-agent completed.',
      reasoning: joinReasoning(turn.reasoning),
      toolSummary: joinStepTools(turn.steps),
      totalTokens: turn.totalTokens,
      pendingToolCalls: mapPendingToolCalls(turn.pendingToolCalls),
      checkpointJson: turn.checkpoint ? JSON.stringify(turn.checkpoint) : null,
      attachedBindings: attachedWorkspaces.map((w) => ({
        workspaceId: w.workspaceId,
        role: w.role,
        alias: w.alias,
      })),
      toolCalls,
      terminalLogs,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const doneStamp = isoNow(now);
    const child = await db.session.insert({
      workspace_id: record.workspace_id,
      parent_session_id: record.id,
      title: input.title.trim(),
      agent_role: prepared.role,
      runtime_kind: 'native',
      permission_mode: prepared.childMode,
      provider_account_id: prepared.accountId,
      model_override: prepared.modelId,
      race_group: record.race_group,
      acp_session_id: null,
      checkpoint_json: prepared.checkpointJson,
      status: prepared.pendingToolCalls.length > 0 ? 'awaiting_approval' : 'completed',
      turns_count: 1,
      tokens_used: prepared.totalTokens,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: prepared.childMode === 'plan' ? false : Boolean(record.full_access),
      created_at: prepared.stamp,
      updated_at: doneStamp,
    });

    for (const binding of prepared.attachedBindings) {
      await db.session_workspace.insert({
        session_id: child.id,
        workspace_id: binding.workspaceId,
        role: binding.role,
        alias: binding.alias,
        added_by: 'auto',
        created_at: prepared.stamp,
      });
    }

    await db.message.insert({
      session_id: child.id,
      role: 'user',
      content: input.prompt.trim(),
      reasoning: null,
      tool_name: 'spawnSubagent',
      model_used: prepared.modelId,
      tokens: 0,
      created_at: prepared.stamp,
    });

    await db.message.insert({
      session_id: child.id,
      role: 'assistant',
      content: prepared.turnText,
      reasoning: prepared.reasoning,
      tool_name: prepared.toolSummary,
      model_used: prepared.modelId,
      tokens: prepared.totalTokens,
      created_at: doneStamp,
    });

    for (const req of prepared.pendingToolCalls) {
      await db.approval.insert({
        session_id: child.id,
        workspace_id: record.workspace_id,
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

    for (const tc of prepared.toolCalls) {
      await db.tool_call.insert({
        session_id: child.id,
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

    for (const log of prepared.terminalLogs) {
      await db.terminal_log.insert({
        workspace_id: record.workspace_id,
        session_id: child.id,
        command: log.command,
        output: log.output,
        exit_code: log.exitCode,
        created_at: doneStamp,
      });
    }

    await db.message.insert({
      session_id: record.id,
      role: 'tool',
      content: `[Sub-agent #${child.id} (${prepared.role}) — ${child.title}]\n${prepared.turnText.slice(0, 1200)}`,
      reasoning: null,
      tool_name: `subagent:${prepared.role}`,
      model_used: prepared.modelId,
      tokens: prepared.totalTokens,
      created_at: doneStamp,
    });

    return {
      message: `Spawned ${prepared.role} sub-agent #${child.id} "${child.title}" (${prepared.totalTokens} tokens).`,
    };
  },
});

/** 12. Herder: stop an active or waiting session. */
export const stopSession = defineCommand({
  source: home,
  target: 'session',
  when: 'status != stopped',
  sources: { taksal: ['session_process'] } as const,
  write: ['session', 'session_process'],
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }) {
    if (record.status === 'stopped' || record.status === 'completed') {
      refuse('Session is already stopped or completed.');
    }
    const procs = await sources.taksal.session_process.where({ session_id: record.id });
    const active = procs.filter((p) => p.status !== 'stopped');
    for (const p of active) {
      await stopManagedService({
        pid: p.pid,
        pgid: p.pgid,
        containerId: p.container_id,
        composeProject: p.compose_project,
        kind: p.kind,
      });
    }
    await cancelActiveTurn(record.id);
    await closePooledAcpRuntime(record.id);
    return { stoppedProcesses: active };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    await db.session.update(record, { status: 'stopped', checkpoint_json: null, updated_at: stamp });
    for (const proc of prepared.stoppedProcesses) {
      await db.session_process.update(proc, { status: 'stopped', stopped_at: stamp });
    }
    const suffix =
      prepared.stoppedProcesses.length > 0 ? ` and stopped ${prepared.stoppedProcesses.length} service(s)` : '';
    return { message: `Stopped session "${record.title}"${suffix}.` };
  },
});

/** 13. Herder "Needs You": approve a pending tool gate and resume the turn natively via `resumeAgentTurn` (`prepare` -> `handle`). */
export const approveRequest = defineCommand({
  source: home,
  target: 'approval',
  when: 'status = pending',
  sources: { taksal: ['session', 'workspace', 'provider_account', 'message'] } as const,
  write: ['session', 'workspace', 'message', 'approval', 'tool_call', 'terminal_log'],
  input: {
    decision_note: field.text({ label: 'Approval note', optional: true, max: 300, placeholder: 'Looks safe to run' }),
    always_allow: field.bool({ optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }) {
    if (record.status !== 'pending') refuse('Approval request is no longer pending.');

    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const sess = await sources.taksal.session.get(record.session_id);
    const checkpoint = parseCheckpoint(sess.checkpoint_json);
    const toolCalls: CapturedToolCall[] = [];
    const terminalLogs: CapturedTerminalLog[] = [];

    if (checkpoint && checkpoint.pendingToolCalls.length > 0) {
      const accounts = await sources.taksal.provider_account.where().orderBy('priority', 'asc');
      const priorMessages = await sources.taksal.message.where({ session_id: sess.id }).orderBy('created_at', 'asc').limit(20);
      const steeringNotes = priorMessages
        .filter((m: Rows['message']) => m.role === 'steer')
        .map((m: Rows['message']) => m.content);
      const chain = resolveProviderChain({
        accounts: accounts as unknown as ProviderAccountRecord[],
        preferredAccountId: sess.provider_account_id,
        modelOverride: sess.model_override,
        worktreePath: ws.worktree_path,
        nowIso: isoNow(now),
      });

      const targetCallId = record.call_id || checkpoint.pendingToolCalls[0]!.id;
      const decisions = Object.fromEntries(
        checkpoint.pendingToolCalls.map((pending: { id: string }) => [
          pending.id,
          pending.id === targetCallId || checkpoint.pendingToolCalls.length === 1
            ? { approved: true as const }
            : { approved: true as const },
        ]),
      );

      const resumed = await resumeCodingTurn({
        context: {
          sessionId: sess.id,
          workspaceName: ws.name,
          branch: ws.branch,
          worktreePath: ws.worktree_path,
          agentRole: sess.agent_role as AgentRoleKind,
          permissionMode: sess.permission_mode as PermissionMode,
          fullAccess: Boolean(sess.full_access),
          modelId: chain.modelId,
          steeringNotes,
          toolCalls,
          terminalLogs,
        },
        checkpoint,
        decisions,
        model: chain.model,
        principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
      });

      const diff = await inspectWorktreeDiff(ws.worktree_path);
      return {
        resumedFromCheckpoint: true,
        summary: resumed.text || `Resumed turn after approving ${record.tool_name}.`,
        reasoning: joinReasoning(resumed.reasoning),
        totalTokens: resumed.totalTokens,
        modelId: chain.modelId,
        nextCheckpointJson: resumed.checkpoint ? JSON.stringify(resumed.checkpoint) : null,
        nextPending: mapPendingToolCalls(resumed.pendingToolCalls),
        diff: {
          filesChanged: diff.filesChanged,
          insertions: diff.insertions,
          deletions: diff.deletions,
          diffSummary: diff.diffSummary,
        },
        toolCalls,
        terminalLogs,
      };
    }

    const standalone = await executeStandaloneApprovedTool(ws.worktree_path, record.command_preview);
    if (standalone.terminal) terminalLogs.push(standalone.terminal);
    const diff = await inspectWorktreeDiff(ws.worktree_path);

    return {
      resumedFromCheckpoint: false,
      summary: standalone.summary,
      reasoning: null,
      totalTokens: 0,
      modelId: sess.model_override,
      nextCheckpointJson: null,
      nextPending: [] as Array<{ id: string; name: string; risk: 'low' | 'medium' | 'high'; preview: string }>,
      diff: {
        filesChanged: diff.filesChanged,
        insertions: diff.insertions,
        deletions: diff.deletions,
        diffSummary: diff.diffSummary,
      },
      toolCalls,
      terminalLogs,
    };
  },
  async handle({ db, record, prepared, actor, now }, input) {
    if (record.status !== 'pending') refuse('Approval request is no longer pending.');

    const ws = await db.workspace.get(record.workspace_id);
    const sess = await db.session.get(record.session_id);
    const stamp = isoNow(now);

    await db.approval.update(record, {
      status: 'approved',
      decision_note: input.decision_note?.trim() || 'Approved by operator.',
      decided_by: actor.email ?? actor.id ?? 'owner@local',
      decided_at: stamp,
    });

    await db.message.insert({
      session_id: sess.id,
      role: prepared.resumedFromCheckpoint ? 'assistant' : 'tool',
      content: prepared.resumedFromCheckpoint
        ? prepared.summary
        : `[Approved ${record.tool_name}] ${prepared.summary}`,
      reasoning: prepared.reasoning,
      tool_name: record.tool_name,
      model_used: prepared.modelId,
      tokens: prepared.totalTokens,
      created_at: stamp,
    });

    for (const nextReq of prepared.nextPending) {
      await db.approval.insert({
        session_id: sess.id,
        workspace_id: ws.id,
        call_id: nextReq.id,
        tool_name: nextReq.name,
        command_preview: nextReq.preview,
        risk_level: nextReq.risk,
        status: 'pending',
        decision_note: null,
        decided_by: null,
        created_at: stamp,
        decided_at: null,
      });
    }

    for (const tc of prepared.toolCalls) {
      await db.tool_call.insert({
        session_id: sess.id,
        call_id: tc.callId,
        tool_name: tc.toolName,
        label: tc.label ?? null,
        status: tc.status,
        input_json: tc.inputJson ?? null,
        output_preview: tc.outputPreview ?? null,
        duration_ms: tc.durationMs,
        created_at: stamp,
      });
    }

    for (const log of prepared.terminalLogs) {
      await db.terminal_log.insert({
        workspace_id: ws.id,
        session_id: sess.id,
        command: log.command,
        output: log.output,
        exit_code: log.exitCode,
        created_at: stamp,
      });
    }

    await db.workspace.update(ws, {
      files_changed: prepared.diff.filesChanged,
      insertions: prepared.diff.insertions,
      deletions: prepared.diff.deletions,
      diff_summary: prepared.diff.diffSummary,
    });

    const remainingPending = await db.approval.where({ session_id: sess.id, status: 'pending' });
    await db.session.update(sess, {
      status: remainingPending.length > 0 ? 'awaiting_approval' : 'idle',
      ...(input.always_allow ? { permission_mode: 'auto' as const } : {}),
      checkpoint_json: prepared.nextCheckpointJson,
      tokens_used: (sess.tokens_used ?? 0) + prepared.totalTokens,
      updated_at: stamp,
    });

    if (input.always_allow) {
      await db.message.insert({
        session_id: sess.id,
        role: 'system',
        content: `Enabled Always Allow for "${record.tool_name}" → switched session to auto mode (destructive commands still gated).`,
        reasoning: null,
        tool_name: 'approveRequest',
        model_used: prepared.modelId,
        tokens: 0,
        created_at: stamp,
      });
    }

    return {
      message: input.always_allow
        ? `Approved "${record.tool_name}" and switched session to auto mode.`
        : prepared.resumedFromCheckpoint
          ? `Approved "${record.tool_name}" and resumed agent turn cleanly.`
          : `Approved "${record.tool_name}": ${prepared.summary.slice(0, 140)}`,
    };
  },
});

/** 14. Herder "Needs You": deny a pending tool gate and feed the denial back via `resumeAgentTurn`. */
export const denyRequest = defineCommand({
  source: home,
  target: 'approval',
  when: 'status = pending',
  sources: { taksal: ['session', 'workspace', 'provider_account'] } as const,
  write: ['session', 'message'],
  input: {
    decision_note: field.text({
      label: 'Reason for denial',
      min: 2,
      max: 300,
      placeholder: 'Avoid editing config files directly',
    }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }, input) {
    if (record.status !== 'pending') refuse('Approval request is no longer pending.');
    const sess = await sources.taksal.session.get(record.session_id);
    const checkpoint = parseCheckpoint(sess.checkpoint_json);
    if (!checkpoint || !checkpoint.pendingToolCalls.length) {
      return { resumedText: null, totalTokens: 0, modelId: sess.model_override };
    }

    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const accounts = await sources.taksal.provider_account.where().orderBy('priority', 'asc');
    const chain = resolveProviderChain({
      accounts: accounts as unknown as ProviderAccountRecord[],
      preferredAccountId: sess.provider_account_id,
      modelOverride: sess.model_override,
      worktreePath: ws.worktree_path,
      nowIso: isoNow(now),
    });

    const decisions = Object.fromEntries(
      checkpoint.pendingToolCalls.map((pending: { id: string }) => [
        pending.id,
        { approved: false as const, reason: input.decision_note.trim() },
      ]),
    );

    const resumed = await resumeCodingTurn({
      context: {
        sessionId: sess.id,
        workspaceName: ws.name,
        branch: ws.branch,
        worktreePath: ws.worktree_path,
        agentRole: sess.agent_role as AgentRoleKind,
        permissionMode: sess.permission_mode as PermissionMode,
        modelId: chain.modelId,
        steeringNotes: [],
      },
      checkpoint,
      decisions,
      model: chain.model,
      principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
    });

    return {
      resumedText: resumed.text || null,
      totalTokens: resumed.totalTokens,
      modelId: chain.modelId,
    };
  },
  async handle({ db, record, prepared, actor, now }, input) {
    if (record.status !== 'pending') refuse('Approval request is no longer pending.');

    const sess = await db.session.get(record.session_id);
    const stamp = isoNow(now);

    await db.approval.update(record, {
      status: 'denied',
      decision_note: input.decision_note.trim(),
      decided_by: actor.email ?? actor.id ?? 'owner@local',
      decided_at: stamp,
    });

    await db.message.insert({
      session_id: sess.id,
      role: 'steer',
      content: `Operator denied "${record.tool_name}": ${input.decision_note.trim()}`,
      reasoning: null,
      tool_name: record.tool_name,
      model_used: prepared.modelId,
      tokens: 0,
      created_at: stamp,
    });

    if (prepared.resumedText) {
      await db.message.insert({
        session_id: sess.id,
        role: 'assistant',
        content: prepared.resumedText,
        reasoning: null,
        tool_name: record.tool_name,
        model_used: prepared.modelId,
        tokens: prepared.totalTokens,
        created_at: stamp,
      });
    }

    const remainingPending = await db.approval.where({ session_id: sess.id, status: 'pending' });
    await db.session.update(sess, {
      status: remainingPending.length > 0 ? 'awaiting_approval' : 'idle',
      checkpoint_json: null,
      tokens_used: (sess.tokens_used ?? 0) + prepared.totalTokens,
      updated_at: stamp,
    });

    return { message: `Denied "${record.tool_name}" and resumed session "${sess.title}".` };
  },
});

/** 15. Superset: record an inline diff comment from `<DiffView onLineComment />` and dispatch it to the active session. */
export const addDiffComment = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  write: ['diff_comment', 'message', 'session'],
  input: {
    file_path: field.text({ min: 1, max: 260, placeholder: 'server/worktree.ts' }),
    line_number: field.number({ min: 1, integer: true }),
    body: field.textarea({ min: 2, max: 2000, placeholder: 'Guard against empty worktree paths here.' }),
    session_id: field.number({ optional: true, integer: true }),
    dispatch_immediately: field.bool({ optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    if (record.status === 'archived') refuse('Cannot comment on an archived workspace.');

    const stamp = isoNow(now);
    let targetSession =
      input.session_id != null ? await db.session.find({ id: Number(input.session_id) }) : undefined;
    if (!targetSession) {
      const wsSessions = await db.session.where({ workspace_id: record.id }).orderBy('updated_at', 'desc');
      targetSession = wsSessions.find((s: Rows['session']) => s.status !== 'stopped');
    }

    const dispatch = input.dispatch_immediately !== false && targetSession != null;
    await db.diff_comment.insert({
      workspace_id: record.id,
      session_id: targetSession?.id ?? null,
      file_path: input.file_path.trim(),
      line_number: Number(input.line_number),
      body: input.body.trim(),
      status: dispatch ? 'sent_to_agent' : 'open',
      created_at: stamp,
    });

    if (dispatch && targetSession) {
      await db.message.insert({
        session_id: targetSession.id,
        role: 'steer',
        content: `Diff review feedback on ${input.file_path.trim()}:${input.line_number} — ${input.body.trim()}`,
        reasoning: null,
        tool_name: 'diff_comment',
        model_used: targetSession.model_override,
        tokens: 0,
        created_at: stamp,
      });
      await db.session.update(targetSession, { updated_at: stamp });
    }

    return {
      message: dispatch && targetSession
        ? `Posted diff comment (${input.file_path.trim()}:${input.line_number}) and dispatched to "${targetSession.title}".`
        : `Saved diff comment on ${input.file_path.trim()}:${input.line_number}.`,
    };
  },
});

/** 16. Superset: send an existing open inline diff line comment directly to the workspace's active session. */
export const sendCommentToAgent = defineCommand({
  source: home,
  target: 'diff_comment',
  when: 'status = open',
  write: ['message', 'session'],
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }) {
    if (record.status === 'resolved') refuse('Comment is already resolved.');

    let targetSession =
      record.session_id != null ? await db.session.find({ id: record.session_id }) : undefined;

    if (!targetSession || targetSession.status === 'stopped') {
      const workspaceSessions = await db.session
        .where({ workspace_id: record.workspace_id })
        .orderBy('updated_at', 'desc');
      targetSession = workspaceSessions.find((s: Rows['session']) => s.status !== 'stopped');
    }

    if (!targetSession) {
      refuse('Workspace has no active session to receive this diff comment.');
    }

    const stamp = isoNow(now);
    await db.message.insert({
      session_id: targetSession.id,
      role: 'steer',
      content: `Diff review feedback on ${record.file_path}:${record.line_number} — ${record.body}`,
      reasoning: null,
      tool_name: 'diff_comment',
      model_used: targetSession.model_override,
      tokens: 0,
      created_at: stamp,
    });

    await db.diff_comment.update(record, {
      session_id: targetSession.id,
      status: 'sent_to_agent',
    });

    await db.session.update(targetSession, { updated_at: stamp });

    return {
      message: `Sent review comment (${record.file_path}:${record.line_number}) to "${targetSession.title}".`,
    };
  },
});

/** 17. Herder: clear provider rate-limit cooldown and restore account to failover pool. */
export const resetCooldown = defineCommand({
  source: home,
  target: 'provider_account',
  when: 'status = rate_limited',
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record }) {
    if (record.status === 'disabled') {
      refuse('Disabled accounts must be re-enabled before resetting cooldown.');
    }
    await db.provider_account.update(record, {
      status: 'ready',
      cooldown_until: null,
    });
    return { message: `Provider account "${record.name}" is ready in the failover pool.` };
  },
});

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

/** 24. T3 Code / Claude Code: fork a coding thread (cloning history + plan, optionally on a new sibling worktree). */
export const forkSession = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'provider_account', 'session_workspace'] } as const,
  read: ['repository', 'provider_account', 'session_workspace', 'message', 'plan_step'],
  write: ['workspace', 'session', 'session_workspace', 'message', 'plan_step'],
  input: {
    title: field.text({ optional: true, max: 140, placeholder: 'Fork title (optional)' }),
    create_worktree: field.bool({ optional: true }),
    branch_name: field.text({ optional: true, max: 120, placeholder: 'fork/alt-approach' }),
    provider_account_id: field.number({ optional: true, integer: true }),
    model_override: field.text({ optional: true, max: 120 }),
    runtime_kind: field.choice(['native', 'acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom'], { optional: true }),
    permission_mode: field.choice(['plan', 'ask', 'auto'], { optional: true }),
  },
  output: shape({
    session_id: int(),
    workspace_id: int(),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const sourceWs = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(sourceWs.repository_id);
    const sourceBindings = await sources.taksal.session_workspace.where({ session_id: record.id });

    let resolvedProviderId: number | null = record.provider_account_id ?? null;
    let resolvedModel: string | null = input.model_override?.trim() || record.model_override || null;
    if (input.provider_account_id != null) {
      const acct = await sources.taksal.provider_account.get(Number(input.provider_account_id));
      resolvedProviderId = acct.id;
      if (!input.model_override?.trim()) resolvedModel = acct.model_id;
    }

    let newWorktree: {
      name: string;
      branch: string;
      baseBranch: string;
      worktreePath: string;
      diffSummary: string;
    } | null = null;

    if (input.create_worktree) {
      const slugSuffix = `${Date.now().toString(36).slice(-4)}`;
      const branch =
        input.branch_name?.trim() ||
        `${sourceWs.branch.replace(/[^a-zA-Z0-9/_-]+/g, '-')}-fork-${slugSuffix}`.slice(0, 110);
      const wtName = input.title?.trim() || `${sourceWs.name} (fork)`;
      const wtPath = defaultWorktreePath(repo.slug, branch);
      const provisioned = await provisionWorktree({
        repoPath: repo.local_path,
        repoSlug: repo.slug,
        branch,
        baseBranch: sourceWs.branch || repo.default_branch,
        worktreePath: wtPath,
        setupScript: repo.setup_script,
      });
      newWorktree = {
        name: wtName,
        branch: provisioned.branch,
        baseBranch: provisioned.baseBranch,
        worktreePath: provisioned.worktreePath,
        diffSummary: `Forked worktree from ${sourceWs.branch} (${provisioned.mode}).`,
      };
    }

    return {
      sourceRepositoryId: sourceWs.repository_id,
      sourceRepoSlug: repo.slug,
      sourceWorkspaceId: sourceWs.id,
      sourceBranch: sourceWs.branch,
      secondaryBindings: sourceBindings
        .filter((b) => b.workspace_id !== sourceWs.id)
        .map((b) => ({ workspaceId: b.workspace_id, alias: b.alias })),
      resolvedProviderId,
      resolvedModel,
      runtimeKind: (input.runtime_kind ?? record.runtime_kind ?? 'native') as RuntimeKind,
      permissionMode: (input.permission_mode ?? record.permission_mode ?? 'ask') as PermissionMode,
      title: input.title?.trim() || `${record.title} (fork)`.slice(0, 140),
      newWorktree,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    let targetWorkspaceId = prepared.sourceWorkspaceId;

    if (prepared.newWorktree) {
      const insertedWs = await db.workspace.insert({
        repository_id: prepared.sourceRepositoryId,
        name: prepared.newWorktree.name,
        branch: prepared.newWorktree.branch,
        base_branch: prepared.newWorktree.baseBranch,
        worktree_path: prepared.newWorktree.worktreePath,
        status: 'ready',
        files_changed: 0,
        insertions: 0,
        deletions: 0,
        diff_summary: prepared.newWorktree.diffSummary,
        pr_url: null,
        is_race_winner: false,
        created_at: stamp,
      });
      targetWorkspaceId = insertedWs.id;
    }

    const forked = await db.session.insert({
      workspace_id: targetWorkspaceId,
      parent_session_id: record.id,
      provider_account_id: prepared.resolvedProviderId,
      title: prepared.title,
      agent_role: record.agent_role,
      runtime_kind: prepared.runtimeKind,
      permission_mode: prepared.permissionMode,
      model_override: prepared.resolvedModel,
      race_group: null,
      acp_session_id: null,
      checkpoint_json: null,
      status: 'idle',
      turns_count: 0,
      tokens_used: 0,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: prepared.permissionMode === 'plan' ? false : Boolean(record.full_access),
      created_at: stamp,
      updated_at: stamp,
    });

    await db.session_workspace.insert({
      session_id: forked.id,
      workspace_id: targetWorkspaceId,
      role: 'primary',
      alias: prepared.sourceRepoSlug,
      added_by: 'auto',
      created_at: stamp,
    });
    for (const sec of prepared.secondaryBindings) {
      await db.session_workspace.insert({
        session_id: forked.id,
        workspace_id: sec.workspaceId,
        role: 'secondary',
        alias: sec.alias,
        added_by: 'auto',
        created_at: stamp,
      });
    }

    const priorMessages = (await db.message.where({ session_id: record.id }))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .slice(-40);
    for (const msg of priorMessages) {
      await db.message.insert({
        session_id: forked.id,
        role: msg.role,
        content: msg.content,
        reasoning: msg.reasoning,
        tool_name: msg.tool_name,
        model_used: msg.model_used,
        tokens: msg.tokens,
        created_at: msg.created_at,
      });
    }

    const priorSteps = (await db.plan_step.where({ session_id: record.id }))
      .sort((a, b) => a.position - b.position)
      .slice(0, 30);
    for (const step of priorSteps) {
      await db.plan_step.insert({
        session_id: forked.id,
        position: step.position,
        title: step.title,
        status: step.status,
        detail: step.detail,
        updated_at: stamp,
      });
    }

    const worktreeNote = prepared.newWorktree
      ? ` on new worktree branch ${prepared.newWorktree.branch}`
      : ` on worktree ${prepared.sourceBranch}`;

    await db.message.insert({
      session_id: forked.id,
      role: 'system',
      content: `Forked from session #${record.id} (${record.title})${worktreeNote} · ${prepared.runtimeKind} · ${prepared.permissionMode} mode.`,
      reasoning: null,
      tool_name: 'fork_session',
      model_used: prepared.resolvedModel,
      tokens: 0,
      created_at: stamp,
    });

    return {
      session_id: forked.id,
      workspace_id: targetWorkspaceId,
      message: `Forked "${prepared.title}" (#${forked.id})${worktreeNote} with ${priorMessages.length} cloned message(s).`,
    };
  },
});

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

/** 28. Multi-Session & Subagent Management: rename any session or subagent (and optionally update its agent role). */
export const renameSession = defineCommand({
  source: home,
  target: 'session',
  write: ['message'],
  input: {
    title: field.text({ label: 'New title', min: 1, max: 140, placeholder: 'Auth token refresh (reviewer)' }),
    agent_role: field.choice(['lead', 'coder', 'researcher', 'reviewer', 'cli_worker'] as const, {
      optional: true,
    }),
  },
  output: shape({
    session_id: int(),
    title: text({ max: 140 }),
    agent_role: text({ max: 40 }),
    message: text({ max: 240 }),
  }),
  async handle({ db, record, now }, input) {
    const nextTitle = input.title.trim();
    if (!nextTitle) refuse('Session title cannot be empty.', { field: 'title' });
    const nextRole = (input.agent_role as AgentRoleKind | undefined) ?? (record.agent_role as AgentRoleKind);
    const stamp = isoNow(now);

    await db.session.update(record, {
      title: nextTitle,
      agent_role: nextRole,
      updated_at: stamp,
    });

    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Renamed ${record.parent_session_id ? 'sub-agent' : 'session'} from "${record.title}" to "${nextTitle}" (${nextRole}).`,
      reasoning: null,
      tool_name: 'rename_session',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });

    return {
      session_id: record.id,
      title: nextTitle,
      agent_role: nextRole,
      message: `Renamed #${record.id} to "${nextTitle}" (${nextRole}).`,
    };
  },
});

/** 29. Multi-Session Management: pin or unpin a session or subagent to the top of the sidebar. */
export const togglePinSession = defineCommand({
  source: home,
  target: 'session',
  input: {
    pinned: field.bool({ optional: true }),
  },
  output: shape({
    session_id: int(),
    pinned: bool(),
    message: text({ max: 200 }),
  }),
  async handle({ db, record, now }, input) {
    const nextPinned = input.pinned ?? !Boolean(record.pinned);
    await db.session.update(record, {
      pinned: nextPinned,
      updated_at: isoNow(now),
    });
    return {
      session_id: record.id,
      pinned: nextPinned,
      message: nextPinned ? `Pinned "${record.title}".` : `Unpinned "${record.title}".`,
    };
  },
});

/** 30. Multi-Session Management: archive or restore a session without deleting history. */
export const archiveSession = defineCommand({
  source: home,
  target: 'session',
  input: {
    archived: field.bool({ optional: true }),
  },
  output: shape({
    session_id: int(),
    archived: bool(),
    message: text({ max: 200 }),
  }),
  async handle({ db, record, now }, input) {
    const nextArchived = input.archived ?? !Boolean(record.archived);
    await db.session.update(record, {
      archived: nextArchived,
      updated_at: isoNow(now),
    });
    if (nextArchived) {
      void closePooledAcpRuntime(record.id);
    }
    return {
      session_id: record.id,
      archived: nextArchived,
      message: nextArchived ? `Archived "${record.title}".` : `Restored "${record.title}".`,
    };
  },
});

/** 31. Cross-Session Search: search across all sessions, subagents, repos, branches, and message transcripts. */
export const searchSessions = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'workspace', 'repository', 'session_workspace', 'message'] } as const,
  input: {
    query: field.text({ optional: true, max: 200, placeholder: 'Search sessions, subagents, repos, or messages…' }),
    status: field.choice(['all', 'running', 'awaiting_approval', 'idle', 'completed', 'failed', 'stopped'] as const, {
      optional: true,
    }),
    repository_id: field.number({ optional: true, integer: true }),
    include_archived: field.bool({ optional: true }),
  },
  output: shape({
    total: int(),
    hits: list(
      shape({
        session_id: int(),
        parent_session_id: int(),
        title: text({ max: 140 }),
        agent_role: text({ max: 40 }),
        status: text({ max: 40 }),
        pinned: bool(),
        archived: bool(),
        repos: text({ max: 240 }),
        branch: text({ max: 120 }),
        match_source: text({ max: 40 }),
        snippet: text({ max: 220 }),
      }),
      { max: 40 },
    ),
  }),
  async prepare({ sources }, input) {
    const needle = (input.query ?? '').trim().toLowerCase();
    const statusFilter = input.status && input.status !== 'all' ? input.status : null;
    const includeArchived = Boolean(input.include_archived);

    const allSessions = await sources.taksal.session.where().orderBy('updated_at', 'desc');
    const allWorkspaces = await sources.taksal.workspace.where();
    const allRepos = await sources.taksal.repository.where();
    const allBindings = await sources.taksal.session_workspace.where();
    const allMessages = needle ? await sources.taksal.message.where() : [];

    const wsById = new Map(allWorkspaces.map((w) => [w.id, w]));
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const bindingsBySession = new Map<number, Rows['session_workspace'][]>();
    for (const b of allBindings) {
      const arr = bindingsBySession.get(b.session_id) ?? [];
      arr.push(b);
      bindingsBySession.set(b.session_id, arr);
    }

    const msgMatchBySession = new Map<number, string>();
    if (needle) {
      for (const m of allMessages) {
        if (msgMatchBySession.has(m.session_id)) continue;
        if (m.content.toLowerCase().includes(needle)) {
          msgMatchBySession.set(m.session_id, m.content.replace(/\s+/g, ' ').trim().slice(0, 180));
        }
      }
    }

    const hits: Array<{
      session_id: number;
      parent_session_id: number;
      title: string;
      agent_role: string;
      status: string;
      pinned: boolean;
      archived: boolean;
      repos: string;
      branch: string;
      match_source: string;
      snippet: string;
    }> = [];

    for (const s of allSessions) {
      if (!includeArchived && s.archived) continue;
      if (statusFilter && s.status !== statusFilter) continue;

      const primaryWs = wsById.get(s.workspace_id);
      const swList = bindingsBySession.get(s.id) ?? [];
      const attachedRepoIds = new Set<number>();
      const repoLabels: string[] = [];

      if (primaryWs) {
        attachedRepoIds.add(primaryWs.repository_id);
        const primaryRepo = repoById.get(primaryWs.repository_id);
        if (primaryRepo) repoLabels.push(primaryRepo.slug);
      }
      for (const sw of swList) {
        const w = wsById.get(sw.workspace_id);
        if (w) attachedRepoIds.add(w.repository_id);
        if (!repoLabels.includes(sw.alias)) repoLabels.push(sw.alias);
      }

      if (input.repository_id != null && !attachedRepoIds.has(Number(input.repository_id))) {
        continue;
      }

      const reposText = repoLabels.join(', ').slice(0, 240);
      const branch = primaryWs?.branch ?? '';
      let matchSource = 'all';
      let snippet = `${s.agent_role} · ${branch || 'no branch'}`;

      if (needle) {
        if (s.title.toLowerCase().includes(needle) || s.agent_role.toLowerCase().includes(needle)) {
          matchSource = s.parent_session_id ? 'subagent' : 'title';
          snippet = s.title;
        } else if (reposText.toLowerCase().includes(needle) || branch.toLowerCase().includes(needle)) {
          matchSource = 'repo';
          snippet = `${reposText} (${branch})`;
        } else if (msgMatchBySession.has(s.id)) {
          matchSource = 'message';
          snippet = msgMatchBySession.get(s.id)!;
        } else {
          continue;
        }
      }

      hits.push({
        session_id: s.id,
        parent_session_id: s.parent_session_id ?? 0,
        title: s.title.slice(0, 140),
        agent_role: s.agent_role,
        status: s.status,
        pinned: Boolean(s.pinned),
        archived: Boolean(s.archived),
        repos: reposText,
        branch: branch.slice(0, 120),
        match_source: matchSource,
        snippet: snippet.slice(0, 220),
      });
    }

    hits.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    return {
      total: hits.length,
      hits: hits.slice(0, 40),
    };
  },
  async handle({ prepared }) {
    return prepared;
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

/** 36. Start a session-scoped background process, test app, or Docker container with deterministic port allocation. */
export const startSessionService = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace'],
  sources: { taksal: ['workspace', 'session_process', 'session_workspace'] } as const,
  write: ['session_process'],
  input: {
    workspace_id: field.int({ label: 'Workspace ID', optional: true }),
    name: field.text({ label: 'Service name', min: 1, max: 60, placeholder: 'web-preview' }),
    command: field.text({ min: 1, max: 500, placeholder: 'npm run dev' }),
    port: field.int({ label: 'Port (optional)', optional: true }),
    process_id: field.int({ label: 'Existing process ID to restart', optional: true }),
  },
  output: shape({
    process_id: int(),
    port: int(),
    preview_url: text({ max: 240 }),
    status: text({ max: 32 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const wsId = input.workspace_id ?? record.workspace_id;
    const ws = await sources.taksal.workspace.get(wsId);
    if (!ws) refuse(`Workspace #${wsId} not found.`);
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const slot = existing.length % 10;
    const prevRow = input.process_id ? existing.find((p) => p.id === input.process_id) : undefined;
    if (prevRow && prevRow.status !== 'stopped') {
      await stopManagedService({
        pid: prevRow.pid,
        pgid: prevRow.pgid,
        containerId: prevRow.container_id,
        composeProject: prevRow.compose_project,
        kind: prevRow.kind,
      });
    }
    const siblingBindings = await sources.taksal.session_workspace.where({ session_id: record.id });
    const aliasByWs = new Map(siblingBindings.map((b) => [b.workspace_id, b.alias]));
    const siblingServices = existing
      .filter((p) => p.id !== prevRow?.id && ['healthy', 'running', 'starting'].includes(p.status) && (p.port || p.preview_url))
      .map((p) => ({
        alias: aliasByWs.get(p.workspace_id) || p.name,
        name: p.name,
        port: p.port,
        previewUrl: p.preview_url,
      }));
    const snap = await startManagedService({
      sessionId: record.id,
      workspaceId: ws.id,
      cwd: ws.worktree_path,
      name: input.name.trim(),
      command: input.command.trim(),
      port: input.port ?? prevRow?.port ?? null,
      slot,
      siblingServices,
    });
    return { workspaceId: ws.id, prevRow: prevRow ?? null, snap };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const { snap } = prepared;
    let processId: number;
    if (prepared.prevRow) {
      await db.session_process.update(prepared.prevRow, {
        kind: snap.kind,
        name: input.name.trim(),
        command: input.command.trim(),
        pid: snap.pid,
        pgid: snap.pgid,
        container_id: snap.containerId,
        compose_project: snap.composeProject,
        port: snap.port,
        preview_url: snap.previewUrl,
        status: snap.status,
        log_tail: snap.logTail,
        started_at: stamp,
        stopped_at: null,
      });
      processId = prepared.prevRow.id;
    } else {
      const inserted = await db.session_process.insert({
        session_id: record.id,
        workspace_id: prepared.workspaceId,
        kind: snap.kind,
        name: input.name.trim(),
        command: input.command.trim(),
        pid: snap.pid,
        pgid: snap.pgid,
        container_id: snap.containerId,
        compose_project: snap.composeProject,
        port: snap.port,
        preview_url: snap.previewUrl,
        status: snap.status,
        log_tail: snap.logTail,
        started_at: stamp,
        stopped_at: null,
      });
      processId = Number(inserted.id);
    }
    return {
      process_id: processId,
      port: snap.port ?? 0,
      preview_url: snap.previewUrl ?? '',
      status: snap.status,
      message: `Started ${input.name.trim()} (${snap.status}${snap.port ? ` on :${snap.port}` : ''}).`,
    };
  },
});

/** 37. Cleanly stop a session process tree, Docker container, or Compose stack. */
export const stopSessionService = defineCommand({
  source: home,
  target: 'session_process',
  write: ['session_process'],
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }) {
    return stopManagedService({
      pid: record.pid,
      pgid: record.pgid,
      containerId: record.container_id,
      composeProject: record.compose_project,
      kind: record.kind,
    });
  },
  async handle({ db, record, prepared, now }) {
    await db.session_process.update(record, {
      status: 'stopped',
      stopped_at: isoNow(now),
    });
    return { message: `Stopped ${record.name} (${prepared.note}).` };
  },
});

/** 38. Reconcile live managed processes, port health, and session-labeled Docker containers. */
export const syncSessionServices = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace'],
  sources: { taksal: ['session_process'] } as const,
  write: ['session_process'],
  output: shape({
    updated_count: int(),
    discovered_containers: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const updates: Array<{ row: (typeof existing)[number]; status: SessionProcessStatus; port: number | null; logTail: string }> = [];
    for (const row of existing) {
      const next = await reconcileManagedProcessRow(row);
      if (next.status !== row.status || next.port !== row.port || next.logTail !== (row.log_tail ?? '')) {
        updates.push({ row, status: next.status, port: next.port, logTail: next.logTail });
      }
    }
    const project = composeProjectName(record.id, record.workspace_id);
    const containers = await discoverSessionDockerContainers(record.id, project);
    return { existing, updates, containers };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    for (const u of prepared.updates) {
      await db.session_process.update(u.row, {
        status: u.status,
        port: u.port,
        preview_url: u.port ? `http://127.0.0.1:${u.port}` : null,
        log_tail: u.logTail,
        stopped_at: u.status === 'stopped' ? stamp : null,
      });
    }
    let discovered = 0;
    const byContainerId = new Map(
      prepared.existing.filter((r) => Boolean(r.container_id)).map((r) => [r.container_id!, r]),
    );
    for (const c of prepared.containers) {
      const status =
        c.state === 'running'
          ? c.statusText.toLowerCase().includes('unhealthy')
            ? 'unhealthy'
            : 'healthy'
          : c.state === 'exited' || c.state === 'dead'
            ? 'stopped'
            : 'starting';
      const match = byContainerId.get(c.containerId);
      if (match) {
        await db.session_process.update(match, {
          status,
          port: c.port,
          preview_url: c.previewUrl,
          log_tail: c.logTail || match.log_tail,
        });
      } else {
        await db.session_process.insert({
          session_id: record.id,
          workspace_id: record.workspace_id,
          kind: 'docker',
          name: c.name,
          command: `docker (${c.image})`,
          pid: null,
          pgid: null,
          container_id: c.containerId,
          compose_project: c.composeProject,
          port: c.port,
          preview_url: c.previewUrl,
          status,
          log_tail: c.logTail || c.statusText,
          started_at: stamp,
          stopped_at: status === 'stopped' ? stamp : null,
        });
        discovered += 1;
      }
    }
    return {
      updated_count: prepared.updates.length,
      discovered_containers: discovered,
      message: `Synced ${prepared.existing.length} service(s) (${prepared.updates.length} updated, ${discovered} Docker container(s) discovered).`,
    };
  },
});

/** 39. Server-side loopback preview & headless Chromium console/network verification for Built-In Browser. */
export const inspectPreviewApp = defineCommand({
  source: home,
  target: 'session',
  input: {
    url: field.text({ label: 'Loopback URL', min: 1, max: 240 }),
    path: field.text({ optional: true, max: 200 }),
    capture_screenshot: field.bool({ optional: true }),
    viewport_width: field.int({ optional: true }),
  },
  output: shape({
    url: text({ max: 280 }),
    ok: bool(),
    status_code: int(),
    title: text({ max: 160 }),
    html: text({ max: 200_000 }),
    elapsed_ms: int(),
    console_errors: list(text({ max: 400 })),
    failed_requests: list(text({ max: 400 })),
    screenshot_data_url: text({ max: 2_000_000 }),
    error: text({ max: 500 }),
  }),
  async prepare(_ctx, input) {
    try {
      return await inspectLocalPreviewUrl({
        url: input.url,
        path: input.path,
        captureScreenshot: Boolean(input.capture_screenshot),
        viewportWidth: input.viewport_width,
      });
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
  },
  async handle({ prepared }) {
    return {
      url: prepared.url,
      ok: prepared.ok,
      status_code: prepared.statusCode,
      title: prepared.title,
      html: prepared.html,
      elapsed_ms: prepared.elapsedMs,
      console_errors: [...prepared.consoleErrors],
      failed_requests: [...prepared.failedRequests],
      screenshot_data_url: prepared.screenshotDataUrl ?? '',
      error: prepared.error ?? '',
    };
  },
});

/** 40. Capture a multi-viewport screenshot matrix (Desktop 1280 / Tablet 768 / Mobile 390) + runtime diagnostics. */
export const captureSessionViewports = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace', 'session_process'],
  sources: { taksal: ['session_process'] } as const,
  write: ['visual_snapshot'],
  input: {
    url: field.text({ label: 'Loopback URL', optional: true, max: 240 }),
    path: field.text({ optional: true, max: 200 }),
    label: field.text({ optional: true, max: 100 }),
    viewports: field.text({ optional: true, max: 60, placeholder: 'desktop,tablet,mobile' }),
    color_scheme: field.text({ optional: true, max: 16 }),
    process_id: field.int({ optional: true }),
  },
  output: shape({
    captured_count: int(),
    console_errors: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const procs = await sources.taksal.session_process.where({ session_id: record.id });
    const chosenProc =
      (input.process_id ? procs.find((p) => p.id === input.process_id) : undefined) ??
      procs.find((p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port)) ??
      procs.find((p) => Boolean(p.preview_url || p.port));

    const baseUrl =
      input.url?.trim() ||
      chosenProc?.preview_url ||
      (chosenProc?.port ? `http://127.0.0.1:${chosenProc.port}` : '');
    if (!baseUrl) {
      refuse('No session service URL available. Start a test app in Processes first.');
    }

    const rawVps = (input.viewports?.trim() || 'desktop,tablet,mobile')
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter((v): v is ViewportName => v === 'desktop' || v === 'tablet' || v === 'mobile');
    const scheme = input.color_scheme === 'light' ? 'light' : 'dark';

    const captures = await captureViewportMatrix({
      url: baseUrl,
      path: input.path?.trim() || '/',
      viewports: rawVps.length > 0 ? rawVps : ['desktop', 'tablet', 'mobile'],
      colorScheme: scheme,
    });
    return { captures, processId: chosenProc?.id ?? null };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    let totalErrs = 0;
    for (const c of prepared.captures) {
      totalErrs += c.consoleErrors.length + c.failedRequests.length;
      await db.visual_snapshot.insert({
        session_id: record.id,
        workspace_id: record.workspace_id,
        process_id: prepared.processId,
        label: (input.label?.trim() || `${c.viewport} · ${c.title}`).slice(0, 120),
        url: c.url,
        viewport: c.viewport,
        width: c.width,
        height: c.height,
        color_scheme: c.colorScheme,
        http_status: c.httpStatus,
        console_errors_count: c.consoleErrors.length,
        failed_requests_count: c.failedRequests.length,
        diagnostics_json: JSON.stringify({
          consoleErrors: c.consoleErrors,
          failedRequests: c.failedRequests,
          error: c.error ?? null,
        }),
        image_data_url: c.screenshotDataUrl,
        created_by: 'user',
        created_at: stamp,
      });
    }
    return {
      captured_count: prepared.captures.length,
      console_errors: totalErrs,
      message: `Captured ${prepared.captures.length} viewport(s) (${totalErrs} runtime error${totalErrs === 1 ? '' : 's'}).`,
    };
  },
});

/** 41. Run a repo-native SPEC.md verification contract (code diff hygiene + shell checks + multi-viewport visual proof). */
export const runSessionVerification = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace', 'session_process'],
  sources: { taksal: ['workspace', 'repository', 'session_process', 'plan_step'] } as const,
  write: ['verification_run', 'visual_snapshot', 'plan_step'],
  input: {
    spec_path: field.text({ optional: true, max: 200, placeholder: 'SPEC.md' }),
    seed_plan: field.bool({ optional: true }),
    color_scheme: field.text({ optional: true, max: 16 }),
  },
  output: shape({
    status: text({ max: 24 }),
    passed_checks: int(),
    total_checks: int(),
    console_errors: int(),
    viewports_captured: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const procs = await sources.taksal.session_process.where({ session_id: record.id });
    const activeProc = procs.find(
      (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
    );
    const previewUrl = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

    const specPath = input.spec_path?.trim() || 'SPEC.md';
    const report = await runVerificationContract({
      worktreePath: rootDir,
      specPath,
      previewUrl,
      colorScheme: input.color_scheme === 'light' ? 'light' : 'dark',
    });

    let checklistToSeed: string[] = [];
    if (input.seed_plan) {
      const fullSpec = join(rootDir, specPath);
      if (existsSync(fullSpec)) {
        const parsed = parseSpecContract(readFileSync(fullSpec, 'utf8').slice(0, 48_000), specPath);
        const existingSteps = await sources.taksal.plan_step.where({ session_id: record.id });
        const existingTitles = new Set(existingSteps.map((s) => s.title.toLowerCase()));
        checklistToSeed = parsed.checklist.filter((item) => !existingTitles.has(item.toLowerCase())).slice(0, 8);
      }
    }

    return { report, processId: activeProc?.id ?? null, checklistToSeed };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { report } = prepared;

    await db.verification_run.insert({
      session_id: record.id,
      workspace_id: record.workspace_id,
      spec_path: report.specPath,
      status: report.status,
      passed_checks: report.passedChecks,
      total_checks: report.totalChecks,
      console_errors: report.consoleErrors,
      viewports_captured: report.viewportsCaptured,
      duration_ms: report.durationMs,
      checks_json: JSON.stringify(report.checks),
      summary: report.summary,
      created_at: stamp,
    });

    for (const snap of report.snapshots) {
      await db.visual_snapshot.insert({
        session_id: record.id,
        workspace_id: record.workspace_id,
        process_id: prepared.processId,
        label: `Verify ${snap.viewport} (${report.specPath})`.slice(0, 120),
        url: snap.url,
        viewport: snap.viewport,
        width: snap.width,
        height: snap.height,
        color_scheme: snap.colorScheme,
        http_status: snap.httpStatus,
        console_errors_count: snap.consoleErrors.length,
        failed_requests_count: snap.failedRequests.length,
        diagnostics_json: JSON.stringify({
          consoleErrors: snap.consoleErrors,
          failedRequests: snap.failedRequests,
          error: snap.error ?? null,
        }),
        image_data_url: snap.screenshotDataUrl,
        created_by: 'verify',
        created_at: stamp,
      });
    }

    if (prepared.checklistToSeed.length > 0) {
      const currentSteps = await db.plan_step.where({ session_id: record.id });
      let pos = currentSteps.length + 1;
      for (const item of prepared.checklistToSeed) {
        await db.plan_step.insert({
          session_id: record.id,
          position: pos++,
          title: item.slice(0, 180),
          status: 'pending',
          detail: `Seeded from ${report.specPath}`,
          updated_at: stamp,
        });
      }
    }

    return {
      status: report.status,
      passed_checks: report.passedChecks,
      total_checks: report.totalChecks,
      console_errors: report.consoleErrors,
      viewports_captured: report.viewportsCaptured,
      message: report.summary.slice(0, 240),
    };
  },
});

/** 42. Discover repo-native skills (.taksal/.claude/.agents) and plugins (.mcp.json) for the active session. */
export const syncSessionSkills = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  output: shape({
    skills_json: text({ max: 60_000 }),
    plugins_json: text({ max: 20_000 }),
    packs_json: text({ max: 24_000 }),
    skill_count: int(),
    plugin_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const skills = discoverRepoSkills(rootDir).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      source: s.source,
      path: s.path,
      tokensEst: s.tokensEst,
    }));
    const plugins = discoverRepoPlugins(rootDir);
    const packs = discoverContextPacks(rootDir);
    return { skills, plugins, packs };
  },
  async handle({ prepared }) {
    return {
      skills_json: JSON.stringify(prepared.skills),
      plugins_json: JSON.stringify(prepared.plugins),
      packs_json: JSON.stringify(prepared.packs).slice(0, 24_000),
      skill_count: prepared.skills.length,
      plugin_count: prepared.plugins.length,
      message: `Discovered ${prepared.skills.length} skill(s), ${prepared.plugins.length} plugin(s), and ${prepared.packs.length} context pack(s).`,
    };
  },
});

/** 43. Pin, toggle, or unpin a file, spec, skill, plugin, or note in the session's active context window. */
export const upsertSessionContext = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  write: ['session_context_item'],
  input: {
    kind: field.text({ min: 1, max: 24 }),
    ref: field.text({ min: 1, max: 240 }),
    title: field.text({ min: 1, max: 140 }),
    content: field.textarea({ optional: true, max: 24_000 }),
    enabled: field.bool({ optional: true }),
    remove: field.bool({ optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    const allowed = new Set(['file', 'spec', 'skill', 'plugin', 'note', 'compaction']);
    const kind = allowed.has(input.kind) ? (input.kind as 'file' | 'spec' | 'skill' | 'plugin' | 'note' | 'compaction') : 'note';
    const ref = input.ref.trim();
    const existing = (await sources.taksal.session_context_item.where({ session_id: record.id })).find(
      (item) => item.kind === kind && item.ref === ref,
    );

    let resolvedContent: string = input.content?.trim() ?? String(existing?.content ?? '');
    if (!input.remove && !resolvedContent && (kind === 'file' || kind === 'spec')) {
      const ws = await sources.taksal.workspace.get(record.workspace_id);
      const repo = await sources.taksal.repository.get(ws.repository_id);
      const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
      if (existsSync(rootDir)) {
        try {
          const sandbox = openWorktreeSandbox(rootDir);
          resolvedContent = redactSecrets(await sandbox.readFile(ref)).slice(0, 16_000);
        } catch {
          resolvedContent = `// Referenced ${ref}`;
        }
      }
    }

    return {
      kind,
      ref,
      existing: existing ?? null,
      content: resolvedContent,
      tokensEst: kind === 'skill' || kind === 'plugin' ? 68 : estimateTokens(resolvedContent || input.title),
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const nextEnabled = input.remove ? false : input.enabled !== false;

    if (prepared.existing) {
      await db.session_context_item.update(prepared.existing, {
        title: input.title.trim(),
        content: prepared.content || prepared.existing.content,
        tokens_est: prepared.tokensEst,
        pinned: !input.remove,
        enabled: nextEnabled,
      });
      return {
        message: input.remove
          ? `Unpinned "${input.title.trim()}" from session context.`
          : `${nextEnabled ? 'Enabled' : 'Disabled'} ${prepared.kind} "${input.title.trim()}" in session context.`,
      };
    }

    await db.session_context_item.insert({
      session_id: record.id,
      kind: prepared.kind,
      ref: prepared.ref,
      title: input.title.trim(),
      content: prepared.content || null,
      tokens_est: prepared.tokensEst,
      pinned: true,
      enabled: nextEnabled,
      created_at: stamp,
    });
    return {
      message: `Pinned ${prepared.kind} "${input.title.trim()}" (~${prepared.tokensEst} tok) to session context.`,
    };
  },
});

/** 44. Compact older session turns into a dense summary checkpoint to reclaim context window budget. */
export const compactSessionContext = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['message', 'session_context_item'] } as const,
  write: ['session_context_item', 'message'],
  output: shape({
    compacted_turns: int(),
    tokens_saved: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const messages = await sources.taksal.message.where({ session_id: record.id }).orderBy('created_at', 'asc');
    const result = buildCompactionSummary(messages);
    const existing = (await sources.taksal.session_context_item.where({ session_id: record.id })).find(
      (c) => c.kind === 'compaction' && c.ref === 'history-compaction',
    );
    return { result, existing: existing ?? null };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { result, existing } = prepared;
    if (result.compactedCount === 0) {
      return {
        compacted_turns: 0,
        tokens_saved: 0,
        message: result.summary,
      };
    }

    const tokEst = estimateTokens(result.summary);
    if (existing) {
      await db.session_context_item.update(existing, {
        title: `Compacted ${result.compactedCount} earlier turns`,
        content: result.summary,
        tokens_est: tokEst,
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
    } else {
      await db.session_context_item.insert({
        session_id: record.id,
        kind: 'compaction',
        ref: 'history-compaction',
        title: `Compacted ${result.compactedCount} earlier turns`,
        content: result.summary,
        tokens_est: tokEst,
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
    }

    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Context compacted: summarized ${result.compactedCount} older turn(s), keeping latest ${result.keptCount} verbatim (~${result.tokensSaved} tokens reclaimed).`,
      reasoning: null,
      tool_name: 'compact_context',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });

    return {
      compacted_turns: result.compactedCount,
      tokens_saved: result.tokensSaved,
      message: `Compacted ${result.compactedCount} turns (~${result.tokensSaved} tokens saved).`,
    };
  },
});

/** 45. Update per-session token budget cap and auto-compaction threshold. */
export const updateSessionBudget = defineCommand({
  source: home,
  target: 'session',
  write: ['session'],
  input: {
    token_budget: field.int({ min: 10_000, max: 5_000_000 }),
    auto_compact_pct: field.int({ label: 'Auto-compact threshold %', min: 30, max: 95 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    await db.session.update(record, {
      token_budget: Number(input.token_budget),
      auto_compact_pct: Number(input.auto_compact_pct),
      updated_at: isoNow(now),
    });
    return {
      message: `Updated budget cap to ${Number(input.token_budget).toLocaleString()} tok (auto-compact at ${Number(input.auto_compact_pct)}%).`,
    };
  },
});

/** 46. Create a scheduled or event-driven worktree routine on a repository. */
export const createRoutine = defineCommand({
  source: home,
  target: 'repository',
  write: ['routine'],
  input: {
    name: field.text({ min: 2, max: 100, placeholder: 'Nightly Visual QA & SPEC Sweep' }),
    kind: field.choice(['visual_qa', 'ci_triage', 'security_audit', 'cleanup', 'custom'] as const),
    trigger_kind: field.choice(['schedule', 'on_ci_fail', 'on_pr_comment', 'manual'] as const, { label: 'Trigger' }),
    cron_expr: field.text({ label: 'Schedule / event', optional: true, max: 60, placeholder: '0 2 * * *' }),
    prompt: field.textarea({ label: 'Instructions', min: 4, max: 1000 }),
    permission_mode: field.choice(['plan', 'ask'] as const),
    token_budget: field.int({ optional: true, min: 5_000, max: 1_000_000 }),
    description: field.text({ optional: true, max: 240 }),
  },
  output: shape({ routine_id: int(), message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    const inserted = await db.routine.insert({
      repository_id: record.id,
      name: input.name.trim(),
      description: input.description?.trim() || `${input.kind} routine on ${record.name}`,
      kind: input.kind as RoutineKind,
      trigger_kind: input.trigger_kind as RoutineTriggerKind,
      cron_expr: input.cron_expr?.trim() || (input.trigger_kind === 'schedule' ? '0 2 * * *' : `on:${input.trigger_kind}`),
      prompt: input.prompt.trim(),
      permission_mode: input.permission_mode,
      token_budget: input.token_budget ? Number(input.token_budget) : 100_000,
      enabled: true,
      last_status: 'idle',
      last_run_at: null,
      created_at: isoNow(now),
    });
    return {
      routine_id: Number(inserted.id),
      message: `Created routine "${input.name.trim()}" (${input.trigger_kind}).`,
    };
  },
});

/** 47. Enable or pause a scheduled/event routine. */
export const toggleRoutine = defineCommand({
  source: home,
  target: 'routine',
  write: ['routine'],
  output: shape({ enabled: bool(), message: text({ max: 240 }) }),
  async handle({ db, record }) {
    const nextEnabled = !record.enabled;
    await db.routine.update(record, { enabled: nextEnabled });
    return {
      enabled: nextEnabled,
      message: `${nextEnabled ? 'Enabled' : 'Paused'} routine "${record.name}".`,
    };
  },
});

/** 48. Execute a worktree routine immediately with hard token budget and full run telemetry. */
export const runRoutineNow = defineCommand({
  source: home,
  target: 'routine',
  read: ['repository', 'workspace', 'session'],
  sources: { taksal: ['repository', 'workspace', 'session', 'session_process', 'connector'] } as const,
  write: ['routine', 'routine_run'],
  input: {
    trigger_source: field.text({ optional: true, max: 24 }),
  },
  output: shape({
    status: text({ max: 24 }),
    findings_count: int(),
    tokens_used: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const repoWorkspaces = await sources.taksal.workspace
      .where({ repository_id: repo.id })
      .orderBy('created_at', 'desc');
    const activeWs = repoWorkspaces.find((w) => w.status !== 'archived') ?? repoWorkspaces[0];
    const wsSessions = activeWs
      ? await sources.taksal.session.where({ workspace_id: activeWs.id }).orderBy('updated_at', 'desc')
      : [];
    const targetSession = wsSessions[0] ?? null;
    const procs = targetSession
      ? await sources.taksal.session_process.where({ session_id: targetSession.id })
      : [];
    const activeProc = procs.find(
      (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
    );
    const previewUrl = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

    const exec = await executeRoutineRun({
      kind: record.kind as RoutineKind,
      name: record.name,
      repoPath: repo.local_path,
      worktreePath: activeWs?.worktree_path ?? repo.local_path,
      branch: activeWs?.branch ?? repo.default_branch,
      previewUrl,
      tokenBudget: record.token_budget ?? 100_000,
      activeProcesses: procs,
    });

    if (exec.status === 'failed' || exec.status === 'warning') {
      const connectors = await sources.taksal.connector.where({ enabled: true });
      for (const conn of connectors) {
        if ((conn.provider === 'slack' || conn.provider === 'teams') && Boolean(conn.notify_routines)) {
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
              eventKind: 'routine',
              title: `Routine ${exec.status.toUpperCase()}: ${record.name}`,
              body: `${exec.summary} (${exec.findingsCount} finding(s), ${exec.tokensUsed} tok)`,
            },
          ).catch(() => undefined);
        }
      }
    }

    return {
      exec,
      sessionId: targetSession?.id ?? null,
      workspaceId: activeWs?.id ?? null,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const triggerSource =
      input.trigger_source === 'schedule' || input.trigger_source === 'event' ? input.trigger_source : 'manual';
    const { exec } = prepared;

    await db.routine_run.insert({
      routine_id: record.id,
      session_id: prepared.sessionId,
      workspace_id: prepared.workspaceId,
      status: exec.status,
      trigger_source: triggerSource,
      tokens_used: exec.tokensUsed,
      estimated_cost_usd: exec.estimatedCostUsd,
      duration_ms: exec.durationMs,
      findings_count: exec.findingsCount,
      summary: exec.summary.slice(0, 600),
      created_at: stamp,
    });

    await db.routine.update(record, {
      last_status: exec.status,
      last_run_at: stamp,
    });

    return {
      status: exec.status,
      findings_count: exec.findingsCount,
      tokens_used: exec.tokensUsed,
      message: `${record.name}: ${exec.status} (${exec.findingsCount} finding(s), ${exec.tokensUsed} tok, $${exec.estimatedCostUsd.toFixed(4)}).`,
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
          ...(checksJson ? { checks_json: checksJson } : {}),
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
        last_sync_at: stamp,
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
  output: shape({
    session_id: int(),
    workspace_id: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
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

    return {
      repo,
      existingWs: existingWs ?? null,
      existingSession: existingSessions[0] ?? null,
      defaultAccount: accounts[0] ?? null,
      uniqueBranch,
      provisionedPath,
    };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const isInbound = record.direction === 'inbound';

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
        status: isInbound ? 'needs_review' : 'ready',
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
      return {
        session_id: prepared.existingSession.id,
        workspace_id: wsId,
        message: `Opened existing session for PR #${record.pr_number}.`,
      };
    }

    const sess = await db.session.insert({
      workspace_id: wsId,
      parent_session_id: null,
      title: `${isInbound ? 'Review' : 'PR'} #${record.pr_number}: ${record.title}`.slice(0, 110),
      agent_role: isInbound ? 'reviewer' : 'lead',
      runtime_kind: 'native',
      permission_mode: isInbound ? 'plan' : 'ask',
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

    await db.message.insert({
      session_id: sessId,
      role: 'system',
      content: isInbound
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
      message: `Opened PR #${record.pr_number} in Taksal (${isInbound ? 'Review mode' : 'Fix worktree'}).`,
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
    method: field.choice(['squash', 'merge', 'rebase'] as const, { optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    const res = await mergeGithubPr({
      repoSlug: record.repo_slug,
      prNumber: record.pr_number,
      method: input.method ?? 'squash',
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

/** 57. Configure or update an external connector (Jira, Confluence, Slack, Teams, GitHub) using env-var secret references only. */
export const upsertConnector = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['connector'] } as const,
  write: ['connector'],
  input: {
    provider: field.choice(['github', 'jira', 'confluence', 'slack', 'teams'] as const),
    name: field.text({ min: 2, max: 100, placeholder: 'Engineering Jira' }),
    base_url: field.text({ optional: true, max: 240, placeholder: 'https://acme.atlassian.net' }),
    credential_env: field.text({ min: 2, max: 80, placeholder: 'JIRA_API_TOKEN' }),
    channel_or_project: field.text({ optional: true, max: 100, placeholder: 'PROJ or #eng-alerts' }),
    notify_approvals: field.bool({ optional: true }),
    notify_routines: field.bool({ optional: true }),
    notify_prs: field.bool({ optional: true }),
    enabled: field.bool({ optional: true }),
  },
  output: shape({ connector_id: int(), message: text({ max: 240 }) }),
  async prepare({ sources }, input) {
    const all = await sources.taksal.connector.where({ provider: input.provider });
    const match = all.find((c) => c.name.toLowerCase() === input.name.trim().toLowerCase()) ?? all[0] ?? null;
    const status = resolveConnectorCredentialStatus(input.credential_env);
    return { existing: match, status };
  },
  async handle({ db, prepared, now }, input) {
    const stamp = isoNow(now);
    if (prepared.existing) {
      await db.connector.update(prepared.existing, {
        name: input.name.trim(),
        base_url: input.base_url?.trim() || prepared.existing.base_url,
        credential_env: input.credential_env.trim(),
        channel_or_project: input.channel_or_project?.trim() || prepared.existing.channel_or_project,
        status: prepared.status,
        notify_approvals: input.notify_approvals ?? Boolean(prepared.existing.notify_approvals),
        notify_routines: input.notify_routines ?? Boolean(prepared.existing.notify_routines),
        notify_prs: input.notify_prs ?? Boolean(prepared.existing.notify_prs),
        enabled: input.enabled ?? true,
      });
      return {
        connector_id: prepared.existing.id,
        message: `Updated ${input.provider} connector "${input.name.trim()}" (${prepared.status}).`,
      };
    }
    const inserted = await db.connector.insert({
      provider: input.provider as ConnectorProvider,
      name: input.name.trim(),
      base_url: input.base_url?.trim() || null,
      credential_env: input.credential_env.trim(),
      channel_or_project: input.channel_or_project?.trim() || null,
      status: prepared.status,
      notify_approvals: input.notify_approvals ?? true,
      notify_routines: input.notify_routines ?? true,
      notify_prs: input.notify_prs ?? true,
      enabled: input.enabled ?? true,
      last_sync_at: null,
      created_at: stamp,
    });
    return {
      connector_id: Number(inserted.id),
      message: `Added ${input.provider} connector "${input.name.trim()}" (reads ${input.credential_env.trim()}).`,
    };
  },
});

/** 58. Sync tickets, RFC docs, or incident threads from a configured Jira, Confluence, Slack, or Teams connector. */
export const syncConnector = defineCommand({
  source: home,
  target: 'connector',
  read: ['session'],
  sources: { taksal: ['external_item'] } as const,
  write: ['connector', 'external_item'],
  output: shape({ synced_count: int(), message: text({ max: 240 }) }),
  async prepare({ record, sources }) {
    const synced = await syncExternalConnector({
      id: record.id,
      provider: record.provider as ConnectorProvider,
      name: record.name,
      base_url: record.base_url,
      credential_env: record.credential_env,
      channel_or_project: record.channel_or_project,
      enabled: record.enabled,
    });
    const existing = await sources.taksal.external_item.where({ provider: record.provider });
    return { synced, existing };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const byKey = new Map(prepared.existing.map((i) => [i.external_key, i]));
    for (const item of prepared.synced.items) {
      const match = byKey.get(item.externalKey);
      if (match) {
        await db.external_item.update(match, {
          title: item.title,
          subtitle: item.subtitle,
          url: item.url,
          priority: item.priority,
          body_markdown: item.bodyMarkdown,
          updated_at: stamp,
        });
      } else {
        await db.external_item.insert({
          connector_id: record.id,
          provider: item.provider,
          kind: item.kind,
          external_key: item.externalKey,
          title: item.title,
          subtitle: item.subtitle,
          url: item.url,
          status: item.status,
          priority: item.priority,
          body_markdown: item.bodyMarkdown,
          repo_slug: item.repoSlug,
          session_id: null,
          updated_at: stamp,
        });
      }
    }
    await db.connector.update(record, {
      status: prepared.synced.status,
      last_sync_at: stamp,
    });
    return {
      synced_count: prepared.synced.items.length,
      message: prepared.synced.summary.slice(0, 240),
    };
  },
});

/** 59. Send an alert to a Slack or Microsoft Teams connector webhook (or verify dry-run payload). */
export const sendConnectorTestAlert = defineCommand({
  source: home,
  target: 'connector',
  input: {
    event_kind: field.choice(['approval', 'routine', 'pr', 'test'] as const, { optional: true }),
    title: field.text({ optional: true, max: 140 }),
    body: field.text({ optional: true, max: 500 }),
  },
  output: shape({ delivered: bool(), message: text({ max: 240 }) }),
  async prepare({ record }, input) {
    return sendConnectorAlert(
      {
        id: record.id,
        provider: record.provider as ConnectorProvider,
        name: record.name,
        base_url: record.base_url,
        credential_env: record.credential_env,
        channel_or_project: record.channel_or_project,
        enabled: record.enabled,
      },
      {
        eventKind: input.event_kind ?? 'test',
        title: input.title?.trim() || 'Taksal Workbench Connected',
        body:
          input.body?.trim() ||
          `Notifications active for Needs You approvals, Routine findings, and GitHub PR events (${record.channel_or_project || record.name}).`,
      },
    );
  },
  async handle({ prepared }) {
    return {
      delivered: prepared.delivered,
      message: prepared.summary.slice(0, 240),
    };
  },
});

/** 60. Start a new isolated worktree coding session directly from a Jira ticket, Slack/Teams thread, or GitHub notification. */
export const startSessionFromExternalItem = defineCommand({
  source: home,
  target: 'external_item',
  read: ['repository', 'provider_account'],
  sources: { taksal: ['repository', 'provider_account'] } as const,
  write: ['workspace', 'session', 'session_workspace', 'session_context_item', 'plan_step', 'message', 'external_item'],
  input: {
    repository_id: field.int({ optional: true }),
  },
  output: shape({
    session_id: int(),
    workspace_id: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const repos = await sources.taksal.repository.where({ active: true });
    const repo =
      (input.repository_id != null ? repos.find((r) => r.id === input.repository_id) : undefined) ??
      (record.repo_slug ? repos.find((r) => r.slug.toLowerCase() === record.repo_slug!.toLowerCase()) : undefined) ??
      (record.repo_slug
        ? repos.find((r) => parseGithubSlug(r.remote_url)?.toLowerCase() === record.repo_slug!.toLowerCase())
        : undefined) ??
      repos[0];
    if (!repo) refuse('No active repository registered in Taksal.');
    const accounts = await sources.taksal.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc');
    const branch = `${slugifyTicketBranch(record.external_key, record.title)}-${Date.now().toString(36).slice(-4)}`;
    let worktreePath = defaultWorktreePath(repo.slug, branch);
    try {
      const wt = await provisionWorktree({
        repoPath: repo.local_path,
        repoSlug: repo.slug,
        branch,
        baseBranch: repo.default_branch,
        worktreePath,
      });
      worktreePath = wt.worktreePath;
    } catch {
      // Keep deterministic path if repo is not cloned locally yet.
    }
    return { repo, defaultAccount: accounts[0] ?? null, branch, worktreePath };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const ws = await db.workspace.insert({
      repository_id: prepared.repo.id,
      name: `${record.external_key}: ${record.title}`.slice(0, 80),
      branch: prepared.branch,
      base_branch: prepared.repo.default_branch,
      worktree_path: prepared.worktreePath,
      status: 'ready',
      files_changed: 0,
      insertions: 0,
      deletions: 0,
      diff_summary: `Provisioned from ${record.provider.toUpperCase()} ${record.external_key}`,
      pr_url: null,
      is_race_winner: false,
      created_at: stamp,
    });
    const wsId = Number(ws.id);

    const sess = await db.session.insert({
      workspace_id: wsId,
      parent_session_id: null,
      title: `${record.external_key}: ${record.title}`.slice(0, 110),
      agent_role: 'lead',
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
      token_budget: 250_000,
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

    const content = record.body_markdown || `# ${record.external_key}: ${record.title}\n\n${record.subtitle || ''}`;
    await db.session_context_item.insert({
      session_id: sessId,
      kind: 'spec',
      ref: `${record.provider}:${record.external_key}`,
      title: `${record.external_key} (${record.provider})`,
      content,
      tokens_est: estimateTokens(content),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });

    const parsed = parseSpecContract(content, record.external_key);
    const steps =
      parsed.checklist.length > 0
        ? parsed.checklist.slice(0, 5)
        : [
            `Inspect code relevant to ${record.external_key} (${record.title})`,
            'Implement minimal fix in isolated worktree with tests',
            'Run SPEC verification and open linked GitHub PR',
          ];
    let pos = 1;
    for (const title of steps) {
      await db.plan_step.insert({
        session_id: sessId,
        position: pos++,
        title: title.slice(0, 180),
        status: 'pending',
        detail: `Seeded from ${record.provider}:${record.external_key}`,
        updated_at: stamp,
      });
    }

    await db.message.insert({
      session_id: sessId,
      role: 'system',
      content: `Started worktree session from ${record.provider.toUpperCase()} ${record.external_key} ("${record.title}"). Pinned source context and seeded ${steps.length} plan step(s).`,
      reasoning: null,
      tool_name: `connector:${record.provider}`,
      model_used: null,
      tokens: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: stamp,
    });

    await db.external_item.update(record, {
      status: 'in_progress',
      session_id: sessId,
      updated_at: stamp,
    });

    return {
      session_id: sessId,
      workspace_id: wsId,
      message: `Started session from ${record.external_key} on branch ${prepared.branch}.`,
    };
  },
});

/** 61. Pin a Confluence RFC, Jira ticket, or Slack/Teams thread directly into an active Taksal session's context window. */
export const pinExternalItemToSession = defineCommand({
  source: home,
  target: 'external_item',
  read: ['session'],
  write: ['session_context_item', 'external_item'],
  input: {
    session_id: field.int({ label: 'Target session' }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    const stamp = isoNow(now);
    const sess = await db.session.get(Number(input.session_id));
    if (!sess) refuse(`Session #${input.session_id} not found.`);
    const content = record.body_markdown || `# ${record.external_key}: ${record.title}\n\n${record.subtitle || ''}`;
    await db.session_context_item.insert({
      session_id: sess.id,
      kind: record.kind === 'doc' ? 'spec' : 'note',
      ref: `${record.provider}:${record.external_key}`,
      title: `${record.external_key} · ${record.title}`.slice(0, 120),
      content,
      tokens_est: estimateTokens(content),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });
    await db.external_item.update(record, {
      status: 'pinned',
      session_id: sess.id,
      updated_at: stamp,
    });
    return {
      message: `Pinned ${record.provider.toUpperCase()} "${record.external_key}" into "${sess.title}".`,
    };
  },
});

/** 61. Write or merge Taksal's loopback MCP config into the workspace/repository `.mcp.json`. */
export const writeMcpConfigToRepo = defineCommand({
  source: home,
  target: 'workspace',
  read: ['repository'],
  sources: { taksal: ['repository'] } as const,
  write: [],
  input: {
    base_url: field.text({ optional: true, max: 240 }),
  },
  output: shape({
    path: text({ max: 400 }),
    created: bool(),
    server_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const targetDir = existsSync(record.worktree_path) ? record.worktree_path : repo.local_path;
    if (!existsSync(targetDir)) {
      throw new Error(`Worktree directory does not exist: ${targetDir}`);
    }
    const res = await writeTaksalMcpJsonToRepo({
      repoPath: targetDir,
      ...(input.base_url ? { baseUrl: input.base_url } : {}),
    });
    return {
      path: res.path,
      created: res.created,
      serverCount: res.serverCount,
      httpUrl: res.httpUrl,
    };
  },
  async handle({ prepared }) {
    return {
      path: prepared.path,
      created: prepared.created,
      server_count: prepared.serverCount,
      message: `${prepared.created ? 'Created' : 'Updated'} .mcp.json (${prepared.serverCount} server(s)) — Claude Code & Cursor can now auto-discover Taksal MCP.`,
    };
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
      ...(detail.checks.length > 0 ? { checks_json: JSON.stringify(detail.checks) } : {}),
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

/** 69. Auto-discover runnable local app presets, DB seed/reset hooks, live process telemetry, and adoptable listening ports. */
export const discoverSessionServices = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository', 'session_process'] } as const,
  output: shape({
    presets_json: text({ max: 24000 }),
    db_hooks_json: text({ max: 12000 }),
    discovered_ports_json: text({ max: 12000 }),
    telemetry_json: text({ max: 12000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const [bindings, allRepos, allProcs] = await Promise.all([
      sources.taksal.session_workspace.where({ session_id: record.id }),
      sources.taksal.repository.where(),
      sources.taksal.session_process.where(),
    ]);
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const wsIds = Array.from(new Set<number>([record.workspace_id, ...bindings.map((b) => b.workspace_id)]));

    const allPresets: Array<{
      workspaceId: number;
      repoAlias: string;
      name: string;
      command: string;
      kind: string;
      source: string;
    }> = [];
    const allDbHooks: Array<{
      workspaceId: number;
      repoAlias: string;
      name: string;
      kind: string;
      command: string;
      source: string;
    }> = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.find({ id: wsId });
      if (!ws || ws.status === 'archived') continue;
      const repo = repoById.get(ws.repository_id);
      const rootPath = existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? '');
      if (!rootPath || !existsSync(rootPath)) continue;
      const alias = bindings.find((b) => b.workspace_id === wsId)?.alias ?? repo?.slug ?? ws.name;
      for (const p of discoverWorkspaceServices(rootPath)) {
        allPresets.push({ workspaceId: wsId, repoAlias: alias, ...p });
      }
      for (const h of discoverWorktreeDbHooks(rootPath)) {
        allDbHooks.push({ workspaceId: wsId, repoAlias: alias, ...h });
      }
    }

    const trackedPorts = allProcs.map((p) => p.port).filter((p): p is number => typeof p === 'number');
    const activePids = allProcs
      .filter((p) => p.session_id === record.id && p.pid && ['running', 'healthy', 'starting'].includes(p.status))
      .map((p) => p.pid as number);

    const [discoveredPorts, telemetry] = await Promise.all([
      discoverLoopbackListeningPorts(trackedPorts),
      sampleLocalProcessTelemetry(activePids),
    ]);

    return { allPresets, allDbHooks, discoveredPorts, telemetry };
  },
  async handle({ prepared }) {
    return {
      presets_json: JSON.stringify(prepared.allPresets).slice(0, 24_000),
      db_hooks_json: JSON.stringify(prepared.allDbHooks).slice(0, 12_000),
      discovered_ports_json: JSON.stringify(prepared.discoveredPorts).slice(0, 12_000),
      telemetry_json: JSON.stringify(prepared.telemetry).slice(0, 12_000),
      message: `Discovered ${prepared.allPresets.length} service preset(s), ${prepared.allDbHooks.length} DB hook(s), and ${prepared.discoveredPorts.length} adoptable port(s).`,
    };
  },
});

/** 70. Interactive headless Playwright browser action (`navigate`, `click`, `fill`, `scroll`, `reload`) with live Console & Network inspector. */
export const interactPreviewApp = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_process'] } as const,
  input: {
    url: field.text({ optional: true, max: 300 }),
    path: field.text({ optional: true, max: 200 }),
    action: field.text({ max: 24 }),
    x: field.number({ optional: true }),
    y: field.number({ optional: true }),
    selector: field.text({ optional: true, max: 200 }),
    value: field.text({ optional: true, max: 400 }),
    viewport_width: field.number({ optional: true, integer: true }),
    viewport_height: field.number({ optional: true, integer: true }),
  },
  output: shape({
    ok: bool(),
    url: text({ max: 300 }),
    title: text({ max: 140 }),
    status_code: int(),
    elapsed_ms: int(),
    screenshot_data_url: text({ max: 2000000 }),
    console_json: text({ max: 24000 }),
    network_json: text({ max: 24000 }),
    console_errors: list(text({ max: 400 }), { max: 20 }),
    failed_requests: list(text({ max: 400 }), { max: 20 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    let baseUrl = input.url?.trim() ?? '';
    if (!baseUrl) {
      const procs = await sources.taksal.session_process.where({ session_id: record.id });
      const running = procs.find(
        (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
      );
      baseUrl = running?.preview_url || (running?.port ? `http://127.0.0.1:${running.port}` : '');
    }
    if (!baseUrl) refuse('No active loopback preview URL found for this session.');

    const actionRaw = input.action.trim().toLowerCase();
    const action =
      actionRaw === 'click' || actionRaw === 'fill' || actionRaw === 'scroll' || actionRaw === 'reload'
        ? actionRaw
        : 'navigate';

    const res = await interactLocalPreviewUrl({
      url: baseUrl,
      ...(input.path ? { path: input.path } : {}),
      action,
      ...(typeof input.x === 'number' ? { x: input.x } : {}),
      ...(typeof input.y === 'number' ? { y: input.y } : {}),
      ...(input.selector ? { selector: input.selector } : {}),
      ...(input.value !== undefined ? { value: input.value } : {}),
      ...(input.viewport_width ? { viewportWidth: input.viewport_width } : {}),
      ...(input.viewport_height ? { viewportHeight: input.viewport_height } : {}),
    });
    return { res };
  },
  async handle({ prepared }) {
    const { res } = prepared;
    return {
      ok: res.ok,
      url: res.url.slice(0, 300),
      title: res.title.slice(0, 140),
      status_code: res.statusCode,
      elapsed_ms: res.elapsedMs,
      screenshot_data_url: res.screenshotDataUrl ?? '',
      console_json: JSON.stringify(res.consoleEntries).slice(0, 24_000),
      network_json: JSON.stringify(res.networkEntries).slice(0, 24_000),
      console_errors: [...res.consoleErrors],
      failed_requests: [...res.failedRequests],
      message: res.note.slice(0, 240),
    };
  },
});

/** 71. Launch Taksal in a standalone frameless Chrome/Brave/Edge `--app=` desktop window (loopback-only). */
export const openDesktopAppWindow = defineCommand({
  source: home,
  target: 'repository',
  input: {
    url: field.text({ optional: true, max: 240 }),
  },
  output: shape({
    ok: bool(),
    mode: text({ max: 32 }),
    browser: text({ max: 64 }),
    message: text({ max: 320 }),
  }),
  async prepare(_ctx, input) {
    const rawUrl = input.url?.trim() || 'http://localhost:4111/';
    try {
      return launchDesktopAppWindow(rawUrl, { fallbackToTab: false });
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
  },
  async handle({ prepared }) {
    return {
      ok: prepared.ok,
      mode: prepared.mode,
      browser: prepared.browser,
      message: prepared.message.slice(0, 320),
    };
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

/** 76. Live Prompt & Cache Inspector: assemble exact system, Compact Repo Map, rules, skills, pinned context, and history token breakdown. */
export const inspectSessionPrompt = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item', 'message'] } as const,
  output: shape({
    report_json: text({ max: 32000 }),
    total_tokens: int(),
    cacheable_pct: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.find({ id: record.workspace_id });
    const repo = ws ? await sources.taksal.repository.find({ id: ws.repository_id }) : null;
    const rootPath = ws && existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? process.cwd());
    const [contextItems, messages] = await Promise.all([
      sources.taksal.session_context_item.where({ session_id: record.id }),
      sources.taksal.message.where({ session_id: record.id }),
    ]);
    const discoveredSkills = discoverRepoSkills(rootPath);
    const modifiedFiles = ws?.diff_summary
      ? Array.from(ws.diff_summary.matchAll(/^diff --git a\/(.+?) b\//gm), (m) => m[1]!).slice(0, 24)
      : [];
    const report = buildPromptInspectorBreakdown({
      worktreePath: rootPath,
      modelId: record.model_override,
      modifiedFiles,
      contextItems,
      discoveredSkills,
      messages,
    });
    return { report };
  },
  async handle({ prepared }) {
    return {
      report_json: JSON.stringify(prepared.report).slice(0, 32_000),
      total_tokens: prepared.report.totalTokens,
      cacheable_pct: prepared.report.cacheablePct,
      message: `Assembled prompt breakdown: ${prepared.report.totalTokens.toLocaleString()} tok (${prepared.report.cacheablePct}% cacheable prefix, ${prepared.report.repoMapFiles} repo-map files).`,
    };
  },
});

/** 77. Unified ranked history search across sessions, messages, diff comments, terminal logs, and external items. */
export const searchUnifiedHistory = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'message', 'diff_comment', 'terminal_log', 'external_item'] } as const,
  input: {
    query: field.text({ min: 1, max: 160 }),
    limit: field.number({ optional: true, integer: true }),
  },
  output: shape({
    hits_json: text({ max: 32000 }),
    total: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ sources }, input) {
    const q = input.query.trim().toLowerCase();
    const limit = Math.min(60, Math.max(5, input.limit ?? 30));
    const [sessions, messages, comments, terminals, externalItems] = await Promise.all([
      sources.taksal.session.where(),
      sources.taksal.message.where(),
      sources.taksal.diff_comment.where(),
      sources.taksal.terminal_log.where(),
      sources.taksal.external_item.where(),
    ]);
    const titleBySession = new Map(sessions.map((s) => [s.id, s.title]));
    const hits: Array<{
      kind: 'session' | 'message' | 'comment' | 'terminal' | 'external';
      id: number;
      sessionId: number | null;
      title: string;
      snippet: string;
      createdAt: string;
      score: number;
    }> = [];

    const makeSnippet = (raw: string): string => {
      const clean = raw.replace(/\s+/g, ' ').trim();
      const idx = clean.toLowerCase().indexOf(q);
      if (idx < 0) return clean.slice(0, 160);
      const start = Math.max(0, idx - 48);
      return `${start > 0 ? '…' : ''}${clean.slice(start, idx + q.length + 96)}${idx + q.length + 96 < clean.length ? '…' : ''}`;
    };

    for (const s of sessions) {
      if (s.title.toLowerCase().includes(q) || (s.model_override ?? '').toLowerCase().includes(q)) {
        hits.push({
          kind: 'session',
          id: s.id,
          sessionId: s.id,
          title: s.title,
          snippet: `${s.agent_role} · ${s.status}${s.model_override ? ` · ${s.model_override}` : ''}`,
          createdAt: String(s.updated_at),
          score: 100,
        });
      }
    }
    for (const m of messages) {
      if (m.content.toLowerCase().includes(q) || (m.tool_name ?? '').toLowerCase().includes(q)) {
        hits.push({
          kind: 'message',
          id: m.id,
          sessionId: m.session_id,
          title: `${titleBySession.get(m.session_id) ?? `Session #${m.session_id}`} (${m.role})`,
          snippet: makeSnippet(m.content),
          createdAt: String(m.created_at),
          score: 80,
        });
      }
    }
    for (const c of comments) {
      if (c.body.toLowerCase().includes(q) || c.file_path.toLowerCase().includes(q)) {
        hits.push({
          kind: 'comment',
          id: c.id,
          sessionId: c.session_id,
          title: `${c.file_path}:${c.line_number} (${c.status})`,
          snippet: makeSnippet(c.body),
          createdAt: String(c.created_at),
          score: 75,
        });
      }
    }
    for (const t of terminals) {
      if (t.command.toLowerCase().includes(q) || t.output.toLowerCase().includes(q)) {
        hits.push({
          kind: 'terminal',
          id: t.id,
          sessionId: t.session_id,
          title: `$ ${t.command.slice(0, 72)}`,
          snippet: makeSnippet(t.output || t.command),
          createdAt: String(t.created_at),
          score: 65,
        });
      }
    }
    for (const e of externalItems) {
      const hay = `${e.external_key} ${e.title} ${e.subtitle ?? ''} ${e.body_markdown ?? ''}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          kind: 'external',
          id: e.id,
          sessionId: e.session_id,
          title: `[${e.provider}] ${e.external_key}: ${e.title}`,
          snippet: makeSnippet(e.body_markdown || e.subtitle || e.title),
          createdAt: String(e.updated_at),
          score: 70,
        });
      }
    }

    hits.sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    return { hits: hits.slice(0, limit), total: hits.length };
  },
  async handle({ prepared }) {
    return {
      hits_json: JSON.stringify(prepared.hits).slice(0, 32_000),
      total: prepared.total,
      message: `Found ${prepared.total} unified history match(es) across sessions, transcripts, comments, terminals, and connectors.`,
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
    const dag = buildPrDependencyGraph(candidates);

    const mergedIds: number[] = [];
    const results: Array<{ key: string; wave: number; status: 'merged' | 'blocked' | 'failed'; detail: string }> = [];
    const mergedKeys = new Set<string>();

    for (const node of dag.mergeOrder) {
      const blockedByDep = node.dependsOn.filter((dep) => !mergedKeys.has(dep));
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
      const res = await mergeGithubPr({
        repoSlug: node.repoSlug,
        prNumber: node.prNumber,
        method: strategy,
      });
      if (res.ok) {
        mergedIds.push(node.id);
        mergedKeys.add(node.key);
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

/** 80. Save current session's pinned files, notes, and skills as a reusable `.taksal/packs/<slug>.json` Context Pack. */
export const saveSessionContextPack = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  input: {
    name: field.text({ min: 2, max: 80 }),
    description: field.text({ optional: true, max: 200 }),
  },
  output: shape({
    pack_json: text({ max: 12000 }),
    file_path: text({ max: 160 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const items = await sources.taksal.session_context_item.where({ session_id: record.id });
    const enabled = items.filter((i) => Boolean(i.enabled));

    const files = enabled
      .filter((i) => i.kind === 'file' || i.kind === 'spec')
      .map((i) => i.ref);
    const notes = enabled
      .filter((i) => i.kind === 'note' && Boolean(i.content))
      .map((i) => ({ title: i.title, content: i.content ?? '' }));
    const skills = enabled
      .filter((i) => i.kind === 'skill')
      .map((i) => i.ref);

    const pack = saveContextPack(rootDir, {
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      files,
      notes,
      skills,
    });
    return { pack };
  },
  async handle({ prepared }) {
    return {
      pack_json: JSON.stringify(prepared.pack).slice(0, 12_000),
      file_path: prepared.pack.filePath,
      message: `Saved Context Pack "${prepared.pack.name}" to ${prepared.pack.filePath} (${prepared.pack.files.length} file(s), ${prepared.pack.notes.length} note(s)).`,
    };
  },
});

/** 81. Apply a `.taksal/packs/<slug>.json` Context Pack into the current session as live-synced pinned context items. */
export const applySessionContextPack = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  write: ['session_context_item'],
  input: {
    slug: field.text({ min: 1, max: 80 }),
  },
  output: shape({
    applied_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const packs = discoverContextPacks(rootDir);
    const pack = packs.find((p) => p.slug === input.slug.trim());
    if (!pack) refuse(`Context pack "${input.slug}" was not found in .taksal/packs/.`);
    const hydrated = hydrateContextPackItems(rootDir, pack);
    return { pack, hydrated };
  },
  async handle({ db, record, prepared, now }) {
    const existing = await db.session_context_item.where({ session_id: record.id });
    const byKey = new Map(existing.map((e) => [`${e.kind}::${e.ref}`, e]));
    let applied = 0;
    for (const item of prepared.hydrated) {
      const match = byKey.get(`${item.kind}::${item.ref}`);
      if (match) {
        await db.session_context_item.update(match, {
          title: item.title,
          content: item.content,
          tokens_est: item.tokensEst,
          pinned: true,
          enabled: true,
        });
      } else {
        await db.session_context_item.insert({
          session_id: record.id,
          kind: item.kind,
          ref: item.ref,
          title: item.title,
          content: item.content,
          tokens_est: item.tokensEst,
          pinned: true,
          enabled: true,
          created_at: isoNow(now),
        });
      }
      applied++;
    }
    return {
      applied_count: applied,
      message: `Applied Context Pack "${prepared.pack.name}" (${applied} live-synced item(s) pinned).`,
    };
  },
});

/** 82. Run an ephemeral worktree DB seed/reset/migrate hook with cross-repo sibling service env vars injected. */
export const runWorktreeDbHook = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository', 'session_process'] } as const,
  read: ['workspace'],
  write: ['terminal_log'],
  input: {
    command: field.text({ min: 2, max: 300 }),
    name: field.text({ optional: true, max: 80 }),
  },
  output: shape({
    ok: bool(),
    exit_code: int(),
    elapsed_ms: int(),
    output: text({ max: 3000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const [ws, bindings, procs] = await Promise.all([
      sources.taksal.workspace.get(record.workspace_id),
      sources.taksal.session_workspace.where({ session_id: record.id }),
      sources.taksal.session_process.where({ session_id: record.id }),
    ]);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const aliasByWs = new Map(bindings.map((b) => [b.workspace_id, b.alias]));
    const siblingServices = procs
      .filter((p) => p.port && ['running', 'healthy', 'starting'].includes(p.status))
      .map((p) => ({
        name: p.name,
        alias: aliasByWs.get(p.workspace_id) ?? repo.slug,
        port: p.port as number,
        previewUrl: p.preview_url || `http://127.0.0.1:${p.port}`,
      }));
    const res = await runWorktreeDbHookCommand({
      worktreePath: rootDir,
      command: input.command.trim(),
      siblingServices,
    });
    return { res, label: input.name?.trim() || 'DB Hook', command: input.command.trim() };
  },
  async handle({ db, record, prepared, now }) {
    await db.terminal_log.insert({
      workspace_id: record.workspace_id,
      session_id: record.id,
      command: `[${prepared.label}] ${prepared.command}`,
      output: prepared.res.output.slice(0, 2400),
      exit_code: prepared.res.exitCode,
      created_at: isoNow(now),
    });
    return {
      ok: prepared.res.ok,
      exit_code: prepared.res.exitCode,
      elapsed_ms: prepared.res.elapsedMs,
      output: prepared.res.output.slice(0, 3000),
      message: prepared.res.ok
        ? `${prepared.label} completed in ${prepared.res.elapsedMs}ms.`
        : `${prepared.label} failed (exit ${prepared.res.exitCode}).`,
    };
  },
});

/** 83. Adopt an untracked loopback listening port (e.g., started by an agent shell command) into Taksal's process tracker. */
export const adoptDiscoveredPort = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_process'] } as const,
  read: ['workspace'],
  write: ['session_process'],
  input: {
    port: field.number({ integer: true, min: 1024, max: 65535 }),
    name: field.text({ optional: true, max: 80 }),
    pid: field.number({ optional: true, integer: true }),
  },
  output: shape({
    process_id: int(),
    preview_url: text({ max: 200 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const dup = existing.find((p) => p.port === input.port && p.status !== 'stopped');
    return { existingId: dup?.id ?? null };
  },
  async handle({ db, record, prepared, now }, input) {
    const previewUrl = `http://127.0.0.1:${input.port}`;
    const label = (input.name?.trim() || `port-${input.port}`).slice(0, 64);
    if (prepared.existingId) {
      return {
        process_id: prepared.existingId,
        preview_url: previewUrl,
        message: `Port :${input.port} is already tracked in this session.`,
      };
    }
    const created = await db.session_process.insert({
      session_id: record.id,
      workspace_id: record.workspace_id,
      name: label,
      kind: 'discovered',
      command: `adopted loopback listener :${input.port}`,
      pid: input.pid ?? null,
      pgid: null,
      container_id: null,
      compose_project: composeProjectName(record.id, record.workspace_id),
      port: input.port,
      preview_url: previewUrl,
      status: 'healthy',
      log_tail: `Adopted active local listener on ${previewUrl}`,
      started_at: isoNow(now),
      stopped_at: null,
    });
    return {
      process_id: created.id,
      preview_url: previewUrl,
      message: `Adopted ${label} (${previewUrl}) into session processes.`,
    };
  },
});

/** 84. Environment & Provider Doctor: zero-secret readiness check of LLM keys, ACP CLIs, and local toolchain. */
export const inspectEnvironmentDoctor = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['provider_account'] } as const,
  output: shape({
    report_json: text({ max: 24000 }),
    ready_count: int(),
    total_count: int(),
    can_run_live_ai: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ sources }) {
    const accounts = await sources.taksal.provider_account.where();
    const extraEnvVars = accounts
      .map((a) => a.api_key_env)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    const report = await runEnvironmentDoctor({ extraEnvVars });
    return { report };
  },
  async handle({ prepared }) {
    return {
      report_json: JSON.stringify(prepared.report).slice(0, 24_000),
      ready_count: prepared.report.readyCount,
      total_count: prepared.report.totalCount,
      can_run_live_ai: prepared.report.canRunLiveAi,
      message: prepared.report.summary.slice(0, 240),
    };
  },
});

/** 85. Cancel an in-flight coding turn immediately via AbortController + ACP runtime.cancel() without permanently stopping the session. */
export const cancelActiveSessionTurn = defineCommand({
  source: home,
  target: 'session',
  write: ['session'],
  output: shape({
    cancelled: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record }) {
    const res = await cancelActiveTurn(record.id);
    return { res };
  },
  async handle({ db, record, prepared, now }) {
    if (record.status === 'running') {
      await db.session.update(record, { status: 'idle', updated_at: isoNow(now) });
    }
    return {
      cancelled: prepared.res.cancelled,
      message: prepared.res.message.slice(0, 240),
    };
  },
});

/** 86. Launch an allowlisted interactive CLI sign-in flow (`claude login`, `codex login`, `npx gemini`, `gh auth login --web`). */
export const launchCliSignIn = defineCommand({
  source: home,
  target: 'repository',
  input: {
    target: field.choice(['acp_claude', 'acp_codex', 'acp_gemini', 'tool_gh'] as const),
  },
  output: shape({
    launched: bool(),
    command: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    const res = await launchCliSignInFlow(input.target as CliSignInTarget, { cwd: record.local_path });
    return { res };
  },
  async handle({ prepared }) {
    return {
      launched: prepared.res.launched,
      command: prepared.res.command.slice(0, 120),
      message: prepared.res.message.slice(0, 280),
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
    staged_json: text({ max: 8000 }),
    stash_count: int(),
    head_sha: text({ max: 32 }),
    last_commit: text({ max: 200 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const res = await runWorktreeGitOp(record.worktree_path, {
      op: input.op,
      filePath: input.file_path?.trim() || undefined,
      message: input.message?.trim() || undefined,
      baseBranch: input.base_branch?.trim() || record.base_branch || 'main',
    });
    const diff = input.op === 'inspect' ? null : await inspectWorktreeDiff(record.worktree_path);
    return { res, diff };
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
      staged_json: JSON.stringify(prepared.res.state.stagedFiles).slice(0, 8000),
      stash_count: prepared.res.state.stashCount,
      head_sha: prepared.res.state.headShortSha.slice(0, 32),
      last_commit: prepared.res.state.lastCommitSubject.slice(0, 200),
      message: prepared.res.message.slice(0, 320),
    };
  },
});

/** 88. Probe live external `.mcp.json` / `.taksal/mcp.json` servers in the session worktree and return tool catalogs. */
export const probeExternalMcpServers = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  output: shape({
    probes_json: text({ max: 24000 }),
    connected_count: int(),
    total_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const probes = await probeWorktreeMcpServers(ws.worktree_path, 4500);
    return { probes, wsName: ws.name };
  },
  async handle({ prepared }) {
    const connectedCount = prepared.probes.filter((p) => p.status === 'connected').length;
    const totalCount = prepared.probes.length;
    const totalTools = prepared.probes.reduce((sum, p) => sum + p.tools.length, 0);
    const msg =
      totalCount === 0
        ? `No external MCP servers configured in .mcp.json for ${prepared.wsName}.`
        : `Probed ${totalCount} external MCP server(s): ${connectedCount} connected (${totalTools} tool(s) discovered).`;
    return {
      probes_json: JSON.stringify(prepared.probes).slice(0, 24_000),
      connected_count: connectedCount,
      total_count: totalCount,
      message: msg.slice(0, 240),
    };
  },
});

/** 89. Run Mistri 1.6.0 sandboxed multi-trial pass@k & USD spend-cap evaluation benchmark for Taksal's coding harness. */
export const runSessionEvalBenchmark = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  input: {
    trials: field.number({ optional: true, integer: true, min: 1, max: 3 }),
    max_cost_usd: field.number({ optional: true, min: 0.05, max: 25 }),
    save_baseline: field.bool({ optional: true }),
  },
  output: shape({
    report_json: text({ max: 24000 }),
    passed: int(),
    total: int(),
    pass_at_k: num(),
    mean_cost_usd: num(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    let repoPath: string | undefined;
    if (record.workspace_id) {
      const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
      if (ws?.repository_id) {
        const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
        if (repo?.local_path && existsSync(repo.local_path)) {
          repoPath = repo.local_path;
        }
      }
    }
    const summary = await runSessionEvalSuite({
      trials: input.trials ?? 1,
      maxCostUsd: input.max_cost_usd ?? 1.0,
      repoPath,
      saveBaseline: Boolean(input.save_baseline),
    });
    return { summary };
  },
  async handle({ prepared }) {
    const s = prepared.summary;
    const cmpTag = s.baselineComparison
      ? ` · baseline ${s.baselineComparison.ok ? 'OK' : `REGRESSED (${s.baselineComparison.regressedCases.length})`}`
      : s.baselineSaved
        ? ' · baseline saved'
        : '';
    const msg = `Eval benchmark: ${s.passed}/${s.total} passed · pass@${s.trials}=${Math.round(s.passAtK * 100)}% · mean $${s.meanCostUsd.toFixed(4)} (${s.meanTokens} tok, pause/resume ${s.pausedAndResumed ? 'OK' : 'FAIL'}${cmpTag}).`;
    return {
      report_json: JSON.stringify(s).slice(0, 24_000),
      passed: s.passed,
      total: s.total,
      pass_at_k: s.passAtK,
      mean_cost_usd: s.meanCostUsd,
      message: msg.slice(0, 240),
    };
  },
});

/** 90. List per-turn Git tree checkpoints captured for this session's worktree (newest first). */
export const listSessionCheckpoints = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  output: shape({
    checkpoints_json: text({ max: 24000 }),
    interrupted_step_json: text({ max: 4000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const checkpoints = existsSync(ws.worktree_path)
      ? await listWorktreeCheckpoints(ws.worktree_path, record.id)
      : [];
    const interruptedStep = existsSync(ws.worktree_path)
      ? await loadInterruptedStepSnapshot(ws.worktree_path, record.id)
      : null;
    return { checkpoints, interruptedStep, wsName: ws.name };
  },
  async handle({ prepared }) {
    const count = prepared.checkpoints.length;
    return {
      checkpoints_json: JSON.stringify(prepared.checkpoints).slice(0, 24_000),
      interrupted_step_json: prepared.interruptedStep
        ? JSON.stringify(prepared.interruptedStep).slice(0, 4000)
        : '',
      count,
      message:
        count === 0
          ? `No turn checkpoints captured yet for ${prepared.wsName}.`
          : `Loaded ${count} worktree checkpoint(s) for ${prepared.wsName}.`,
    };
  },
});

/** 91. Rewind the session's worktree back to a per-turn Git tree checkpoint (automatically saving a pre-rewind safety backup). */
export const rewindWorktreeCheckpoint = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  read: ['workspace'],
  write: ['workspace', 'message'],
  input: {
    checkpoint_id: field.text({ min: 3, max: 120 }),
  },
  output: shape({
    ok: bool(),
    restored_files: int(),
    removed_files: int(),
    safety_checkpoint_id: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (!existsSync(ws.worktree_path)) {
      refuse('Worktree directory does not exist on disk.');
    }
    const res = await restoreWorktreeCheckpoint({
      worktreePath: ws.worktree_path,
      sessionId: record.id,
      checkpointId: input.checkpoint_id.trim(),
    });
    if (!res.ok) {
      refuse(res.message);
    }
    const diff = await inspectWorktreeDiff(ws.worktree_path);
    return { res, diff };
  },
  async handle({ db, record, prepared, now }) {
    const ws = await db.workspace.get(record.workspace_id);
    await db.workspace.update(ws, {
      files_changed: prepared.diff.filesChanged,
      insertions: prepared.diff.insertions,
      deletions: prepared.diff.deletions,
      diff_summary: prepared.diff.diffSummary.slice(0, 24_000),
    });
    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `${prepared.res.message}${prepared.res.safetyCheckpointId ? ` Safety backup: ${prepared.res.safetyCheckpointId}.` : ''}`,
      reasoning: null,
      tool_name: 'rewind_checkpoint',
      model_used: null,
      tokens: 0,
      created_at: isoNow(now),
    });
    return {
      ok: prepared.res.ok,
      restored_files: prepared.res.restoredFiles,
      removed_files: prepared.res.removedFiles,
      safety_checkpoint_id: (prepared.res.safetyCheckpointId ?? '').slice(0, 120),
      message: prepared.res.message.slice(0, 280),
    };
  },
});

/** 92. Run AI pre-PR diff review over the worktree patch and pin structured findings as open Pierre gutter diff_comments. */
export const runAiDiffReview = defineCommand({
  source: home,
  target: 'workspace',
  sources: { taksal: ['diff_comment', 'provider_account'] } as const,
  read: ['workspace', 'session'],
  write: ['diff_comment'],
  input: {
    session_id: field.number({ optional: true, integer: true }),
    pin_comments: field.bool({ optional: true }),
    mode: field.choice(['fast', 'deep'] as const, { optional: true }),
  },
  output: shape({
    report_json: text({ max: 24000 }),
    findings_count: int(),
    inserted_count: int(),
    high_count: int(),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const mode = input.mode === 'deep' ? 'deep' : 'fast';
    let liveModel: ReturnType<typeof resolveProviderChain>['model'] | undefined;
    let liveModelId: string | undefined;
    if (mode === 'deep') {
      const accounts = (await sources.taksal.provider_account.where()) as unknown as ProviderAccountRecord[];
      const chain = resolveProviderChain({ accounts });
      if (!chain.isOfflineFallback) {
        liveModel = chain.model;
        liveModelId = chain.modelId;
      }
    }
    const report = await reviewWorktreeDiff(record.worktree_path, record.diff_summary, {
      mode,
      liveModel,
      liveModelId,
    });
    const existing = await sources.taksal.diff_comment.where({ workspace_id: record.id });
    const openKeys = existing
      .filter((c) => c.status !== 'resolved')
      .map((c) => `${c.file_path}:${c.line_number}:${c.body.slice(0, 48)}`);
    return { report, openKeys };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const shouldPin = input.pin_comments !== false;
    const openKeySet = new Set(prepared.openKeys);
    let insertedCount = 0;

    if (shouldPin && prepared.report.findings.length > 0) {
      for (const f of prepared.report.findings.slice(0, 10)) {
        const body = `[Pre-PR Review · ${f.severity.toUpperCase()} · ${f.category}] ${f.title}: ${f.detail} Suggested fix: ${f.suggestedFix}`;
        const key = `${f.file}:${f.line}:${body.slice(0, 48)}`;
        if (openKeySet.has(key)) continue;
        await db.diff_comment.insert({
          workspace_id: record.id,
          session_id: input.session_id != null ? Number(input.session_id) : null,
          file_path: f.file,
          line_number: f.line,
          body: body.slice(0, 600),
          status: 'open',
          created_at: stamp,
        });
        insertedCount += 1;
      }
    }

    return {
      report_json: JSON.stringify(prepared.report).slice(0, 24_000),
      findings_count: prepared.report.findings.length,
      inserted_count: insertedCount,
      high_count: prepared.report.highCount,
      message: prepared.report.summary.slice(0, 280),
    };
  },
});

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
    return {
      cancelled: res.cancelled,
      message: res.cancelled
        ? `Stopped "${(res.command ?? 'command').slice(0, 80)}" after ${(res.elapsedMs / 1000).toFixed(1)}s.`
        : 'No active terminal command is currently running in this worktree.',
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

export const listWorkflowTemplates = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {},
  output: shape({
    templates_json: text({ max: 24_000 }),
    count: int(),
  }),
  async prepare({ record }) {
    const templates = await discoverRepoWorkflowTemplates(record.local_path);
    return { templates };
  },
  async handle({ prepared }) {
    return {
      templates_json: JSON.stringify(prepared.templates).slice(0, 24_000),
      count: prepared.templates.length,
    };
  },
});

export const runWorkflowDag = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  read: ['session'],
  write: ['message', 'session'],
  input: {
    template_slug: field.text({ min: 1, max: 120, optional: true }),
    nodes_json: field.text({ max: 16_000, optional: true }),
    goal: field.text({ max: 400, optional: true }),
  },
  output: shape({
    ok: bool(),
    summary: text({ max: 320 }),
    waves_count: int(),
    outcomes_json: text({ max: 24_000 }),
  }),
  async prepare({ record, sources }, input) {
    let repoPath: string | null = null;
    if (record.workspace_id) {
      const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
      if (ws?.repository_id) {
        const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
        repoPath = repo?.local_path ?? null;
      }
    }

    let nodes: readonly TaskDagNodeInput[] = [];
    let label = input.template_slug?.trim() || 'custom-dag';
    if (input.nodes_json?.trim()) {
      try {
        const parsed = JSON.parse(input.nodes_json) as TaskDagNodeInput[];
        if (Array.isArray(parsed)) nodes = parsed;
      } catch {
        refuse('Invalid nodes_json payload for workflow DAG.');
      }
    } else {
      const templates = await discoverRepoWorkflowTemplates(repoPath);
      const chosen = templates.find((t) => t.slug === label) ?? templates[0];
      if (!chosen) refuse('No workflow templates available.');
      nodes = chosen.nodes;
      label = chosen.name;
    }

    const result = await executeTaskDag({
      nodes,
      onEvent(ev) {
        emitWorkflowEvent(record.id, {
          ...ev,
          sessionId: record.id,
          label,
          ts: Date.now(),
        });
      },
      async runTask(node, upstream) {
        const upstreamKeys = Object.keys(upstream);
        const contextNote = upstreamKeys.length > 0 ? ` (handoff from ${upstreamKeys.join(', ')})` : '';
        return {
          ok: true,
          summary: `[${node.role}] ${node.title}${contextNote}: ready (${input.goal?.trim() || node.prompt.slice(0, 90)})`,
          tokensUsed: Math.max(120, Math.round(node.prompt.length * 1.5)),
        };
      },
    });
    return { label, result };
  },
  async handle({ db, record, prepared }) {
    const now = new Date().toISOString();
    const lines = [
      `### Workflow DAG · ${prepared.label}`,
      prepared.result.summary,
      '',
      ...prepared.result.outcomes.map(
        (o) => `- **Wave ${o.waveIndex + 1} · \`${o.role}\`** — ${o.title}: \`${o.status}\` — ${o.summary}`,
      ),
    ];
    await db.message.insert({
      session_id: record.id,
      role: 'assistant',
      content: lines.join('\n').slice(0, 12_000),
      created_at: now,
    });
    await db.session.update(record, {
      turns_count: (record.turns_count ?? 0) + 1,
      updated_at: now,
    });
    return {
      ok: prepared.result.ok,
      summary: prepared.result.summary.slice(0, 320),
      waves_count: prepared.result.plan.waves.length,
      outcomes_json: JSON.stringify(prepared.result.outcomes).slice(0, 24_000),
    };
  },
});

/** Wave 27: Repo-native persistent project memory (`.taksal/memory.json` + `.taksal/memory.md`). */
export const manageRepoMemory = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.text({ min: 1, max: 16 }), // list | add | remove
    category: field.text({ max: 24, optional: true }),
    title: field.text({ max: 140, optional: true }),
    content: field.text({ max: 1400, optional: true }),
    tags: field.text({ max: 240, optional: true }),
    entry_id: field.text({ max: 48, optional: true }),
  },
  output: shape({
    entries_json: text({ max: 40_000 }),
    count: int(),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const action = (input.action || 'list').trim().toLowerCase();
    if (action === 'add') {
      const title = input.title?.trim() ?? '';
      const content = input.content?.trim() ?? '';
      if (!title || !content) refuse('Memory entry requires both title and content.');
      const tags = (input.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = addRepoMemoryEntry(repoPath, {
        category: (input.category?.trim().toLowerCase() as MemoryCategory | undefined) || 'architecture',
        title,
        content,
        tags,
        source: 'workbench',
      });
      return { entries: res.entries, message: `Saved project memory "${res.entry.title}" (.taksal/memory.md synced).` };
    }
    if (action === 'remove') {
      const entryId = input.entry_id?.trim() ?? '';
      if (!entryId) refuse('entry_id is required to remove a memory entry.');
      const res = removeRepoMemoryEntry(repoPath, entryId);
      return {
        entries: res.entries,
        message: res.removed ? `Removed memory entry ${entryId}.` : `Memory entry ${entryId} not found.`,
      };
    }
    const entries = loadRepoMemory(repoPath);
    return { entries, message: `Loaded ${entries.length} repo memory entries.` };
  },
  async handle({ prepared }) {
    return {
      entries_json: JSON.stringify(prepared.entries).slice(0, 39_500),
      count: prepared.entries.length,
      message: prepared.message.slice(0, 290),
    };
  },
});

/** Wave 27: Built-in + repo-native custom agent personas (`.taksal/personas/*.json`). */
export const manageRepoPersonas = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.text({ min: 1, max: 16 }), // list | save
    slug: field.text({ max: 60, optional: true }),
    name: field.text({ max: 90, optional: true }),
    role: field.text({ max: 24, optional: true }),
    summary: field.text({ max: 240, optional: true }),
    instructions: field.text({ max: 2200, optional: true }),
    recommended_tier: field.text({ max: 24, optional: true }),
  },
  output: shape({
    personas_json: text({ max: 40_000 }),
    count: int(),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const action = (input.action || 'list').trim().toLowerCase();
    if (action === 'save') {
      const name = input.name?.trim() ?? '';
      const instructions = input.instructions?.trim() ?? '';
      if (!name || !instructions) refuse('Persona requires both name and instructions.');
      const roleRaw = input.role?.trim().toLowerCase();
      const role =
        roleRaw === 'lead' || roleRaw === 'researcher' || roleRaw === 'coder' || roleRaw === 'reviewer'
          ? roleRaw
          : 'coder';
      const tierRaw = input.recommended_tier?.trim().toLowerCase();
      const recommendedTier =
        tierRaw === 'flagship' || tierRaw === 'balanced' || tierRaw === 'fast' ? tierRaw : 'balanced';
      const saved = saveRepoPersona(repoPath, {
        slug: input.slug?.trim() || undefined,
        name,
        role,
        summary: input.summary?.trim() || undefined,
        instructions,
        recommendedTier,
      });
      const personas = discoverRepoPersonas(repoPath);
      return { personas, message: `Saved persona "${saved.name}" to ${saved.filePath}.` };
    }
    const personas = discoverRepoPersonas(repoPath);
    return { personas, message: `Loaded ${personas.length} agent personas.` };
  },
  async handle({ prepared }) {
    return {
      personas_json: JSON.stringify(prepared.personas).slice(0, 39_500),
      count: prepared.personas.length,
      message: prepared.message.slice(0, 290),
    };
  },
});

/** Wave 28: Scan a worktree for Git merge conflict markers. */
export const inspectWorktreeConflicts = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: [],
  input: {},
  output: shape({
    conflicts_json: text({ max: 40_000 }),
    file_count: int(),
    hunk_count: int(),
  }),
  async prepare({ record }) {
    const conflicts = await scanWorktreeConflicts(record.worktree_path);
    const hunkCount = conflicts.reduce((sum, f) => sum + f.blocks.length, 0);
    return { conflicts, hunkCount };
  },
  async handle({ prepared }) {
    return {
      conflicts_json: JSON.stringify(prepared.conflicts).slice(0, 39_500),
      file_count: prepared.conflicts.length,
      hunk_count: prepared.hunkCount,
    };
  },
});

/** Wave 28: Resolve a single Git conflict hunk (ours/theirs/both/custom) and stage when clean. */
export const resolveWorktreeConflictCmd = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: ['workspace'],
  input: {
    file_path: field.text({ min: 1, max: 260 }),
    block_index: field.number({ integer: true, min: 0, max: 200 }),
    strategy: field.text({ min: 1, max: 16 }), // ours | theirs | both | custom
    custom_text: field.text({ max: 16_000, optional: true }),
  },
  output: shape({
    ok: bool(),
    staged: bool(),
    remaining_count: int(),
    conflicts_json: text({ max: 40_000 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const stratRaw = (input.strategy || 'ours').trim().toLowerCase();
    const strategy: ConflictResolutionStrategy =
      stratRaw === 'theirs' || stratRaw === 'both' || stratRaw === 'custom' ? stratRaw : 'ours';
    const outcome = await resolveWorktreeConflict({
      worktreePath: record.worktree_path,
      filePath: input.file_path,
      blockIndex: Number(input.block_index ?? 0),
      strategy,
      customText: input.custom_text,
      stageWhenClean: true,
    });
    const conflicts = await scanWorktreeConflicts(record.worktree_path);
    return { outcome, conflicts };
  },
  async handle({ prepared }) {
    return {
      ok: prepared.outcome.ok,
      staged: prepared.outcome.staged,
      remaining_count: prepared.outcome.remainingCount,
      conflicts_json: JSON.stringify(prepared.conflicts).slice(0, 39_500),
      message: prepared.outcome.message.slice(0, 310),
    };
  },
});

/** Wave 29: Save a custom multi-agent DAG workflow template to `.taksal/workflows/<slug>.json`. */
export const saveWorkflowTemplateCmd = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    name: field.text({ min: 1, max: 120 }),
    description: field.text({ max: 320, optional: true }),
    nodes_json: field.text({ min: 2, max: 24_000 }),
  },
  output: shape({
    templates_json: text({ max: 32_000 }),
    file_path: text({ max: 180 }),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    let nodes: TaskDagNodeInput[] = [];
    try {
      const parsed = JSON.parse(input.nodes_json) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) refuse('Workflow template requires at least 1 task node.');
      nodes = parsed as TaskDagNodeInput[];
    } catch (err) {
      refuse(`Invalid workflow nodes_json: ${err instanceof Error ? err.message : String(err)}`);
    }
    const slug = input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'custom-workflow';
    const saved = await saveRepoWorkflowTemplate(record.local_path, {
      slug,
      name: input.name.trim(),
      description: input.description?.trim() || `Custom ${nodes.length}-step multi-agent DAG.`,
      nodes,
    });
    const templates = await discoverRepoWorkflowTemplates(record.local_path);
    return { saved, templates, workflowName: input.name.trim() };
  },
  async handle({ prepared }) {
    return {
      templates_json: JSON.stringify(prepared.templates).slice(0, 31_500),
      file_path: prepared.saved.filePath ?? `.taksal/workflows/${prepared.saved.slug}.json`,
      message: `Saved workflow "${prepared.workflowName}" to ${prepared.saved.filePath}.`,
    };
  },
});

export const compareVisualBaselineCmd = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'visual_snapshot'] } as const,
  read: ['session'],
  write: [],
  input: {
    viewport: field.text({ max: 48, optional: true }),
    update_baseline: field.bool({ optional: true }),
    max_diff_pct: field.number({ min: 0, max: 100, optional: true }),
  },
  output: shape({
    ok: bool(),
    matched: bool(),
    baseline_saved: bool(),
    diff_pct: num(),
    changed_pixels: int(),
    total_pixels: int(),
    baseline_path: text({ max: 200 }),
    summary: text({ max: 320 }),
    baseline_data_url: text({ max: 450_000 }),
    current_data_url: text({ max: 450_000 }),
    diff_overlay_data_url: text({ max: 450_000 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
    if (!ws) refuse('Session workspace not found.');
    const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
    if (!repo) refuse('Workspace repository not found.');
    const allShots = await sources.taksal.visual_snapshot.where({ session_id: record.id });
    const sorted = [...allShots].sort((a, b) => b.id - a.id);
    const wantedVp = input.viewport?.trim().toLowerCase() || null;
    const shot = (wantedVp ? sorted.find((s) => s.viewport === wantedVp) : sorted[0]) ?? sorted[0];
    if (!shot?.image_data_url) {
      refuse('No visual PNG snapshot captured yet. Click "Capture 3 Viewports" first.');
    }
    const pngBuf = decodeDataUrlPng(shot.image_data_url);
    if (!pngBuf) {
      refuse('Latest snapshot is not a PNG data URL suitable for pixel-diff.');
    }
    const res = await compareAgainstViewportBaseline(repo.local_path, wantedVp ?? shot.viewport, pngBuf, {
      updateBaseline: Boolean(input.update_baseline),
      ...(typeof input.max_diff_pct === 'number' ? { maxDiffPct: input.max_diff_pct } : {}),
    });
    return { res };
  },
  async handle({ prepared }) {
    const r = prepared.res;
    const capUrl = (u?: string) => (u && u.length <= 445_000 ? u : '');
    return {
      ok: r.matched,
      matched: r.matched,
      baseline_saved: r.baselineSaved,
      diff_pct: r.diffPct,
      changed_pixels: r.changedPixels,
      total_pixels: r.totalPixels,
      baseline_path: r.baselinePath,
      summary: r.summary.slice(0, 315),
      baseline_data_url: capUrl(r.baselineDataUrl),
      current_data_url: capUrl(r.currentDataUrl),
      diff_overlay_data_url: capUrl(r.diffOverlayDataUrl),
    };
  },
});

export const exportSessionReplayCmd = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'message', 'plan_step', 'verification_run', 'visual_snapshot'] } as const,
  read: ['session'],
  write: [],
  input: {
    format: field.text({ max: 16, optional: true }),
  },
  output: shape({
    filename: text({ max: 120 }),
    mime_type: text({ max: 64 }),
    content: text({ max: 600_000 }),
    summary: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
    const repo = ws ? await sources.taksal.repository.get(ws.repository_id).catch(() => null) : null;
    const [messages, planSteps, verRuns, shots] = await Promise.all([
      sources.taksal.message.where({ session_id: record.id }),
      sources.taksal.plan_step.where({ session_id: record.id }),
      sources.taksal.verification_run.where({ session_id: record.id }),
      sources.taksal.visual_snapshot.where({ session_id: record.id }),
    ]);

    const replayInput = {
      sessionId: record.id,
      title: record.title,
      status: record.status,
      agentRole: record.agent_role,
      runtimeKind: record.runtime_kind,
      repoName: repo?.name ?? 'repository',
      branch: ws?.branch ?? 'main',
      baseBranch: ws?.base_branch ?? 'main',
      prUrl: ws?.pr_url ?? null,
      filesChanged: ws?.files_changed ?? 0,
      insertions: ws?.insertions ?? 0,
      deletions: ws?.deletions ?? 0,
      turnsCount: record.turns_count ?? 0,
      tokensUsed: record.tokens_used ?? 0,
      cachedTokens: record.cached_tokens ?? 0,
      estimatedCostUsd: record.estimated_cost_usd ?? 0,
      createdAt: String(record.created_at ?? ''),
      updatedAt: String(record.updated_at ?? ''),
      messages: [...messages]
        .sort((a, b) => a.id - b.id)
        .slice(-120)
        .map((m) => ({
          role: m.role,
          content: m.content,
          modelUsed: m.model_used,
          tokens: m.tokens,
          createdAt: String(m.created_at ?? ''),
        })),
      planSteps: [...planSteps]
        .sort((a, b) => a.position - b.position)
        .map((p) => ({
          position: p.position,
          title: p.title,
          status: p.status,
          detail: p.detail,
        })),
      verificationRuns: [...verRuns]
        .sort((a, b) => b.id - a.id)
        .slice(0, 3)
        .map((v) => {
          let checks: ReplayVerificationCheck[] = [];
          try {
            const parsed = JSON.parse(v.checks_json || '[]') as unknown;
            if (Array.isArray(parsed)) checks = parsed as ReplayVerificationCheck[];
          } catch {
            checks = [];
          }
          return {
            specPath: v.spec_path,
            status: v.status,
            passedChecks: v.passed_checks ?? 0,
            totalChecks: v.total_checks ?? 0,
            consoleErrors: v.console_errors ?? 0,
            summary: v.summary ?? '',
            checks,
            createdAt: String(v.created_at ?? ''),
          };
        }),
      snapshots: [...shots]
        .sort((a, b) => b.id - a.id)
        .slice(0, 3)
        .map((s) => ({
          label: s.label,
          viewport: s.viewport,
          width: s.width,
          height: s.height,
          url: s.url,
          imageDataUrl: s.image_data_url,
        })),
    };

    const fmt = input.format?.trim().toLowerCase() === 'md' ? 'md' : 'html';
    const content =
      fmt === 'md' ? buildSessionReplayMarkdown(replayInput) : buildSessionReplayHtml(replayInput);
    return {
      filename: `taksal-replay-${record.id}.${fmt}`,
      mime_type: fmt === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8',
      content: content.slice(0, 595_000),
      summary: `Exported ${fmt.toUpperCase()} replay report for session #${record.id} (${replayInput.messages.length} messages).`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const inspectWorkspaceAnalytics = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['session', 'message', 'provider_account', 'routine_run', 'tool_call', 'approval'] } as const,
  read: ['repository'],
  write: [],
  input: {
    days: field.number({ min: 1, max: 90, integer: true, optional: true }),
  },
  output: shape({
    report_json: text({ max: 64_000 }),
    policy_json: text({ max: 4_000 }),
    summary: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const days = input.days ?? 7;
    const [sessions, messages, providers, routineRuns, toolCalls, pendingApprovals, policy] = await Promise.all([
      sources.taksal.session.where(),
      sources.taksal.message.where(),
      sources.taksal.provider_account.where(),
      sources.taksal.routine_run.where(),
      sources.taksal.tool_call.where(),
      sources.taksal.approval.where({ status: 'pending' }),
      loadRoutingPolicy(record.local_path),
    ]);

    const report = computeWorkspaceAnalyticsFromRows({
      days,
      sessions: sessions.map((s) => ({
        status: s.status,
        archived: s.archived,
        turns_count: s.turns_count,
        tokens_used: s.tokens_used,
        input_tokens: s.input_tokens,
        cached_tokens: s.cached_tokens,
        output_tokens: s.output_tokens,
        tokens_saved: s.tokens_saved,
        estimated_cost_usd: s.estimated_cost_usd,
        updated_at: String(s.updated_at ?? ''),
        created_at: String(s.created_at ?? ''),
      })),
      messages: messages.slice(-2000).map((m) => ({
        model_used: m.model_used,
        tokens: m.tokens,
        input_tokens: m.input_tokens,
        cached_tokens: m.cached_tokens,
        output_tokens: m.output_tokens,
        created_at: String(m.created_at ?? ''),
      })),
      providers: providers.map((p) => ({
        name: p.name,
        provider: p.provider,
        model_id: p.model_id,
        tier: p.tier,
        status: p.status,
        requests_used: p.requests_used,
        tokens_used: p.tokens_used,
      })),
      routineRunsCount: routineRuns.length,
      toolCallsCount: toolCalls.length,
      pendingApprovalsCount: pendingApprovals.length,
    });

    return {
      report_json: JSON.stringify(report).slice(0, 63_500),
      policy_json: JSON.stringify(policy).slice(0, 3_900),
      summary: `${report.totals.sessions} sessions · ${report.totals.tokensUsed.toLocaleString()} tok · $${report.totals.estimatedUsd.toFixed(4)} (${report.totals.cacheHitPct}% cache hit)`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const updateRoutingPolicyCmd = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    preset: field.text({ max: 24, optional: true }),
    daily_usd_cap: field.number({ min: 0.5, max: 10_000, optional: true }),
    budget_step_down_pct: field.number({ min: 20, max: 100, integer: true, optional: true }),
  },
  output: shape({
    policy_json: text({ max: 4_000 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    const presetRaw = input.preset?.trim().toLowerCase();
    const preset: RoutingPreset | undefined =
      presetRaw === 'max_quality' || presetRaw === 'low_cost' || presetRaw === 'balanced'
        ? presetRaw
        : undefined;
    const saved = await saveRoutingPolicy(record.local_path, {
      ...(preset ? { preset } : {}),
      ...(typeof input.daily_usd_cap === 'number' ? { dailyUsdCap: input.daily_usd_cap } : {}),
      ...(typeof input.budget_step_down_pct === 'number' ? { budgetStepDownPct: input.budget_step_down_pct } : {}),
    });
    return {
      policy_json: JSON.stringify(saved.policy).slice(0, 3_900),
      message: `Saved Smart Routing policy (${saved.policy.preset}, $${saved.policy.dailyUsdCap}/day cap) to ${saved.filePath}.`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const inspectWorktreeDiagnosticsCmd = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: [],
  input: {
    command: field.text({ max: 240, optional: true }),
  },
  output: shape({
    ok: bool(),
    command: text({ max: 240 }),
    exit_code: int(),
    duration_ms: int(),
    error_count: int(),
    warning_count: int(),
    items_json: text({ max: 32_000 }),
    summary: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const report = await runWorktreeDiagnostics(record.worktree_path, input.command);
    return { report };
  },
  async handle({ prepared }) {
    const r = prepared.report;
    return {
      ok: r.ok,
      command: r.command.slice(0, 235),
      exit_code: r.exitCode,
      duration_ms: r.durationMs,
      error_count: r.errorCount,
      warning_count: r.warningCount,
      items_json: JSON.stringify(r.items).slice(0, 31_500),
      summary: r.summary.slice(0, 295),
    };
  },
});

export default defineCommands({
  createWorkspace,
  launchRace,
  pickRaceWinner,
  refreshDiff,
  commitWorkspace,
  archiveWorkspace,
  startSession,
  sendPrompt,
  steerSession,
  switchModel,
  spawnSubagent,
  stopSession,
  approveRequest,
  denyRequest,
  addDiffComment,
  sendCommentToAgent,
  resetCooldown,
  readWorktreeFile,
  saveWorktreeFile,
  runTerminalCommand,
  searchWorktree,
  revertWorktreeFile,
  mergeWorkspace,
  forkSession,
  createPullRequest,
  syncGithubPr,
  fetchFailedCi,
  renameSession,
  togglePinSession,
  archiveSession,
  searchSessions,
  attachWorkspaceToSession,
  detachWorkspaceFromSession,
  searchSessionWorkspaces,
  createMultiRepoPRs,
  startSessionService,
  stopSessionService,
  syncSessionServices,
  inspectPreviewApp,
  captureSessionViewports,
  runSessionVerification,
  syncSessionSkills,
  upsertSessionContext,
  compactSessionContext,
  updateSessionBudget,
  createRoutine,
  toggleRoutine,
  runRoutineNow,
  discoverGithubRepos,
  toggleWatchRepository,
  registerGithubRepo,
  syncGithubCockpit,
  openPrInWorkbench,
  submitPrReview,
  mergeGithubPullRequest,
  rerunGithubChecks,
  upsertConnector,
  syncConnector,
  sendConnectorTestAlert,
  startSessionFromExternalItem,
  pinExternalItemToSession,
  writeMcpConfigToRepo,
  inspectGithubPr,
  listGithubActionsRuns,
  inspectGithubActionJob,
  cancelGithubActionRun,
  togglePrDraft,
  replyGithubPr,
  searchSymbolsAndFiles,
  discoverSessionServices,
  interactPreviewApp,
  openDesktopAppWindow,
  submitBatchedPrReview,
  resolveGithubThread,
  updatePrBranchFromBase,
  fixAllPrThreads,
  inspectSessionPrompt,
  searchUnifiedHistory,
  dispatchGithubWorkflowCmd,
  mergePrTrain,
  saveSessionContextPack,
  applySessionContextPack,
  runWorktreeDbHook,
  adoptDiscoveredPort,
  inspectEnvironmentDoctor,
  cancelActiveSessionTurn,
  launchCliSignIn,
  runGitWorktreeOp,
  probeExternalMcpServers,
  runSessionEvalBenchmark,
  listSessionCheckpoints,
  rewindWorktreeCheckpoint,
  runAiDiffReview,
  runGitHunkOp,
  cancelTerminalCommand,
  inspectCommitHistory,
  inspectCommitDiff,
  runCommitOp,
  blameWorkspaceFile,
  cascadeRebasePrStack,
  draftPrProofBody,
  listWorkflowTemplates,
  runWorkflowDag,
  manageRepoMemory,
  manageRepoPersonas,
  inspectWorktreeConflicts,
  resolveWorktreeConflictCmd,
  saveWorkflowTemplateCmd,
  compareVisualBaselineCmd,
  exportSessionReplayCmd,
  inspectWorkspaceAnalytics,
  updateRoutingPolicyCmd,
  inspectWorktreeDiagnosticsCmd,
}, {
  wrap: {
    async aroundHandle(_ctx, _input, next, info) {
      const started = Date.now();
      const out = await next();
      recordCommandTelemetry({ commandId: info.id, durationMs: Date.now() - started });
      return out;
    },
    onRefuse(_err, _ctx, _input, info) {
      recordCommandTelemetry({ commandId: info.id, durationMs: 0, refused: true });
    },
  },
});
