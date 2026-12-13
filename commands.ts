/**
 * Taksal two-phase transactional commands (Mistri 1.10.0, server-only).
 *
 * Core workspace, session, coding-turn, approval & comment commands live here;
 * domain command groups live under `server/commands/`:
 * - `githubCommands.ts` (PRs, Cockpit, Actions, Merge Train)
 * - `worktreeCommands.ts` (Files, Terminal, Ripgrep/Symbols, Merge, Multi-Repo)
 * - `opsAndConnectorCommands.ts` (Services, Preview, Verify, Context/Skills, Routines, Connectors, Doctor, Checkpoints, Evals)
 * - `gitHistoryCommands.ts` (Hunks, Commits, Blame, Stash/Branch, Prompt Templates, Handoff, Multi-Repo Sync)
 * - `intelligenceCommands.ts` (Workflow DAGs, Memory, Personas, Conflicts, Visual Baselines, Analytics, Diagnostics)
 */
import { inspectLocalFolder, listLocalFolders } from './server/localFolders.ts';
import { runtimeForProvider } from './shared/providerRuntime.ts';
import { existsSync, statSync } from 'node:fs';
import {
  bool,
  defineCommand,
  defineCommands,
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
  checkCodingTool,
  closePooledAcpRuntime,
  deriveSmartSessionTitle,
  AgentRuntimeUnavailable,
  executeCodingTurn,
  executeStandaloneApprovedTool,
  isGenericSessionTitle,
  resumeCodingTurn,
  type AgentRoleKind,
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
  loadRoutingPolicy,
  resolveRoutedTierForTurn,
} from './server/analytics.ts';
import {
  captureWorktreeCheckpoint,
  clearInterruptedStepSnapshot,
  loadInterruptedStepSnapshot,
  saveInterruptedStepSnapshot,
} from './server/checkpoints.ts';
import {
  checkSessionBudget,
  deriveTurnTokenSplit,
  estimateSplitTokenCost,
  pruneStaleToolHistory,
  recordCommandTelemetry,
  selectAccountForRole,
} from './server/efficiency.ts';
import { stopManagedService } from './server/processes.ts';
import { resolveProviderChain, type ProviderAccountRecord } from './server/providers.ts';
import {
  buildCompactionSummary,
  discoverRepoSkills,
  estimateContextBudget,
  estimateTokens,
  readLivePinnedContent,
} from './server/skills.ts';
import {
  commitWorktree,
  defaultWorktreePath,
  inspectWorktreeDiff,
  provisionWorktree,
  removeWorktree,
} from './server/worktree.ts';
import {
  home,
  isoNow,
  joinReasoning,
  joinStepTools,
  mapPendingToolCalls,
  parseCheckpoint,
  slugifyBranch,
} from './server/commands/shared.ts';
import {
  cancelGithubActionRun,
  createMultiRepoPRs,
  createPullRequest,
  discoverGithubRepos,
  dispatchGithubWorkflowCmd,
  fetchFailedCi,
  fixAllPrThreads,
  inspectGithubActionJob,
  inspectGithubPr,
  listGithubActionsRuns,
  mergeGithubPullRequest,
  mergePrTrain,
  openPrInWorkbench,
  registerGithubRepo,
  replyGithubPr,
  rerunGithubChecks,
  resolveGithubThread,
  submitBatchedPrReview,
  submitPrReview,
  syncGithubCockpit,
  syncGithubPr,
  togglePrDraft,
  toggleWatchRepository,
  updatePrBranchFromBase,
} from './server/commands/githubCommands.ts';
import {
  attachWorkspaceToSession,
  detachWorkspaceFromSession,
  mergeWorkspace,
  readWorktreeFile,
  revertWorktreeFile,
  runGitWorktreeOp,
  runTerminalCommand,
  saveWorktreeFile,
  searchSessionWorkspaces,
  searchSymbolsAndFiles,
  searchWorktree,
} from './server/commands/worktreeCommands.ts';
import {
  adoptDiscoveredPort,
  applySessionContextPack,
  captureSessionViewports,
  compactSessionContext,
  createRoutine,
  discoverSessionServices,
  inspectEnvironmentDoctor,
  inspectPreviewApp,
  inspectSessionPrompt,
  interactPreviewApp,
  launchCliSignIn,
  listSessionCheckpoints,
  openDesktopAppWindow,
  pinExternalItemToSession,
  probeExternalMcpServers,
  rewindWorktreeCheckpoint,
  runAiDiffReview,
  runRoutineNow,
  runSessionEvalBenchmark,
  runSessionVerification,
  runWorktreeDbHook,
  saveSessionContextPack,
  searchUnifiedHistory,
  sendConnectorTestAlert,
  startSessionFromExternalItem,
  startSessionService,
  stopSessionService,
  syncConnector,
  syncSessionServices,
  syncSessionSkills,
  toggleRoutine,
  updateSessionBudget,
  upsertConnector,
  upsertSessionContext,
  writeMcpConfigToRepo,
} from './server/commands/opsAndConnectorCommands.ts';
import {
  blameWorkspaceFile,
  cancelTerminalCommand,
  cascadeRebasePrStack,
  draftPrProofBody,
  handoffSession,
  inspectAndSweepWorktrees,
  inspectCheckpointDiff,
  inspectCommitDiff,
  inspectCommitHistory,
  listPromptTemplates,
  openInExternalEditor,
  runCommitOp,
  runGitHunkOp,
  runMultiRepoGitSync,
  runWorktreeBranchStashCmd,
  savePromptTemplate,
  syncPrProofBody,
} from './server/commands/gitHistoryCommands.ts';
import {
  compareVisualBaselineCmd,
  exportSessionReplayCmd,
  inspectWorkspaceAnalytics,
  inspectWorktreeConflicts,
  inspectWorktreeDiagnosticsCmd,
  listWorkflowTemplates,
  manageRepoMemory,
  manageRepoPersonas,
  resolveWorktreeConflictCmd,
  runWorkflowDag,
  saveWorkflowTemplateCmd,
  updateRoutingPolicyCmd,
} from './server/commands/intelligenceCommands.ts';
import {
  findSymbolReferencesCmd,
  generateEngineeringDigest,
  inspectScopedWorktreeDiff,
  manageKnowledgeBase,
  manageRepoPermissions,
  manageWorklistTasks,
  runWorktreeTestSuite,
} from './server/commands/wave48To50Commands.ts';
import {
  importExternalSetup,
  manageRepoHooks,
} from './server/commands/wave58To59Commands.ts';
import { manageAgentMesh } from './server/commands/wave61Commands.ts';
import { queryCodeIntelligence } from './server/commands/wave62Commands.ts';
import { manageLspIntelligence } from './server/commands/wave63Commands.ts';
import { manageAutoFixAndRunners } from './server/commands/wave64Commands.ts';
import { manageLivingSpecAndSteering } from './server/commands/wave65Commands.ts';

export {
  findSymbolReferencesCmd,
  generateEngineeringDigest,
  importExternalSetup,
  inspectScopedWorktreeDiff,
  manageAgentMesh,
  manageAutoFixAndRunners,
  manageKnowledgeBase,
  manageLivingSpecAndSteering,
  manageLspIntelligence,
  manageRepoHooks,
  manageRepoPermissions,
  manageWorklistTasks,
  queryCodeIntelligence,
  runWorktreeTestSuite,
  cancelGithubActionRun,
  createMultiRepoPRs,
  createPullRequest,
  discoverGithubRepos,
  dispatchGithubWorkflowCmd,
  fetchFailedCi,
  fixAllPrThreads,
  inspectGithubActionJob,
  inspectGithubPr,
  listGithubActionsRuns,
  mergeGithubPullRequest,
  mergePrTrain,
  openPrInWorkbench,
  registerGithubRepo,
  replyGithubPr,
  rerunGithubChecks,
  resolveGithubThread,
  submitBatchedPrReview,
  submitPrReview,
  syncGithubCockpit,
  syncGithubPr,
  togglePrDraft,
  toggleWatchRepository,
  updatePrBranchFromBase,
  attachWorkspaceToSession,
  detachWorkspaceFromSession,
  mergeWorkspace,
  readWorktreeFile,
  revertWorktreeFile,
  runGitWorktreeOp,
  runTerminalCommand,
  saveWorktreeFile,
  searchSessionWorkspaces,
  searchSymbolsAndFiles,
  searchWorktree,
  adoptDiscoveredPort,
  applySessionContextPack,
  captureSessionViewports,
  compactSessionContext,
  createRoutine,
  discoverSessionServices,
  inspectEnvironmentDoctor,
  inspectPreviewApp,
  inspectSessionPrompt,
  interactPreviewApp,
  launchCliSignIn,
  listSessionCheckpoints,
  openDesktopAppWindow,
  pinExternalItemToSession,
  probeExternalMcpServers,
  rewindWorktreeCheckpoint,
  runAiDiffReview,
  runRoutineNow,
  runSessionEvalBenchmark,
  runSessionVerification,
  runWorktreeDbHook,
  saveSessionContextPack,
  searchUnifiedHistory,
  sendConnectorTestAlert,
  startSessionFromExternalItem,
  startSessionService,
  stopSessionService,
  syncConnector,
  syncSessionServices,
  syncSessionSkills,
  toggleRoutine,
  updateSessionBudget,
  upsertConnector,
  upsertSessionContext,
  writeMcpConfigToRepo,
  blameWorkspaceFile,
  cancelTerminalCommand,
  cascadeRebasePrStack,
  compareVisualBaselineCmd,
  draftPrProofBody,
  exportSessionReplayCmd,
  handoffSession,
  inspectAndSweepWorktrees,
  inspectCheckpointDiff,
  inspectCommitDiff,
  inspectCommitHistory,
  inspectWorkspaceAnalytics,
  inspectWorktreeConflicts,
  inspectWorktreeDiagnosticsCmd,
  listPromptTemplates,
  listWorkflowTemplates,
  manageRepoMemory,
  manageRepoPersonas,
  openInExternalEditor,
  resolveWorktreeConflictCmd,
  runCommitOp,
  runGitHunkOp,
  runMultiRepoGitSync,
  runWorktreeBranchStashCmd,
  runWorkflowDag,
  savePromptTemplate,
  saveWorkflowTemplateCmd,
  syncPrProofBody,
  updateRoutingPolicyCmd,
};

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
    if (repo.local_path === record.worktree_path) refuse('Archive individual sessions to keep the original folder intact.');
    await removeWorktree(repo.local_path, record.worktree_path);
    return { removed: true };
  },
  async handle({ db, record }) {
    await db.workspace.update(record, { status: 'archived' });
    return { message: `Archived workspace "${record.name}" and cleaned up worktree.` };
  },
});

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

function sessionValues(workspaceId: number, input: {
  title: string;
  agent_role?: string;
  runtime_kind?: string;
  permission_mode?: string;
  full_access?: boolean;
}, providerAccountId: number | null, stamp: string) {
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

export const browseLocalFolders = defineCommand({
  source: home,
  target: 'repository',
  targets: 'none',
  input: { path: field.text({ max: 4096 }) },
  output: shape({
    path: text({ max: 4096 }), parent: text({ max: 4096 }),
    folders: list(text({ max: 255 }), { max: 200 }), truncated: bool(),
  }),
  async prepare(_, input) { return listLocalFolders(input.path); },
  async handle({ prepared }) { return prepared; },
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
  async prepare(_, input) { return inspectLocalFolder(input.path); },
  async handle({ db, prepared: folder, now }, input) {
    if (!input.provider_account_id) refuse('Choose an agent and model.');
    const account = await db.provider_account.get(Number(input.provider_account_id));
    if (account.status === 'disabled') refuse('Selected provider account is disabled.');
    const stamp = isoNow(now);
    let workspace = await db.workspace.where({ worktree_path: folder.path }).first();
    if (workspace?.status === 'archived') refuse('This workspace is archived.');
    let repo = workspace ? await db.repository.get(workspace.repository_id)
      : await db.repository.where({ local_path: folder.path }).first();
    if (repo && !repo.active) refuse('This project is inactive.');
    // Both slug and branch are globally unique in the current schema. Neither identifies a checkout.
    if (!repo) {
      let slug = folder.slug;
      for (let i = 2; await db.repository.where({ slug }).first(); i++) slug = `${folder.slug}-${i}`;
      repo = await db.repository.insert({
        name: folder.name, slug, local_path: folder.path, default_branch: folder.branch,
        setup_script: null, remote_url: null, active: true, watched: false,
      });
    }
    if (!workspace) {
      const base = folder.branch || 'local';
      let branch = base;
      for (let i = 2; await db.workspace.where({ branch }).first(); i++) branch = `${base}-${i}`;
      workspace = await db.workspace.insert({
        repository_id: repo.id, name: `${folder.name} (${folder.branch || 'Local folder'})`,
        branch, base_branch: folder.branch, worktree_path: folder.path, status: 'ready',
        files_changed: 0, insertions: 0, deletions: 0, diff_summary: null,
        pr_url: null, is_race_winner: false, created_at: stamp,
      });
    }
    const session = await db.session.insert(sessionValues(workspace.id, {
      ...input, permission_mode: input.permission_mode ?? 'ask',
      title: input.title?.trim() || `Work on ${folder.name}`.slice(0, 140),
    }, account.id, stamp));
    await db.session_workspace.insert({
      session_id: session.id, workspace_id: workspace.id, role: 'primary',
      alias: repo.slug, added_by: 'auto', created_at: stamp,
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
  output: shape({ message: text({ max: 240 }), awaiting_approval: bool(), cancelled: bool() }),
  async prepare({ record, sources, actor, now }, input) {
    if (record.status === 'stopped') refuse('Session is stopped.');
    if (record.archived) refuse('Restore the session before sending a message.');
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
    if (!folderAvailable(ws.worktree_path)) refuse('The task folder is unavailable. Check its location before retrying.');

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
    const priorMessages = [...await sources.taksal.message.where({ session_id: record.id })
      .orderBy('id', 'desc').limit(30)].reverse();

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
    }).catch(error => {
      if (error instanceof AgentRuntimeUnavailable) refuse(error.message);
      throw error;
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
        ? `Waiting for approval · ${pendingToolCalls.map((p) => p.summary).join(' · ')}`
        : 'Turn finished.');
    const prefixChars =
      3400 + pinnedContext.reduce((sum, c) => sum + c.content.length, 0);
    const liveUsage = turn.usage as
      | {
          readonly input?: number;
          readonly output?: number;
          readonly cacheRead?: number;
          readonly inputTokens?: number;
          readonly outputTokens?: number;
          readonly cachedInputTokens?: number;
        }
      | undefined;
    const liveInput = liveUsage?.inputTokens ?? liveUsage?.input ?? 0;
    const liveOutput = liveUsage?.outputTokens ?? liveUsage?.output ?? 0;
    const liveCached = liveUsage?.cachedInputTokens ?? liveUsage?.cacheRead ?? 0;
    const hasStructuredUsage = liveInput > 0 || liveOutput > 0 || liveCached > 0;
    const fallbackSplit = deriveTurnTokenSplit({
      totalTokens: turn.totalTokens,
      promptChars: input.prompt.length + history.reduce((sum, h) => sum + h.content.length, 0),
      outputChars: turnText.length,
      prefixChars,
      turnIndex: record.turns_count ?? 0,
    });
    const cancelled = /cancel|abort/i.test(String(turn.stopReason ?? ''));
    const split = hasStructuredUsage || cancelled
      ? {
          inputTokens: liveInput,
          cachedTokens: liveCached,
          outputTokens: liveOutput,
        }
      : fallbackSplit;
    const effectiveTotalTokens =
      turn.totalTokens > 0
        ? turn.totalTokens
        : split.inputTokens + split.cachedTokens + split.outputTokens;
    // The resolver keeps the requested model for routing. A native demo turn
    // must not be attributed or billed to that account. ACP runs independently.
    const cli = record.runtime_kind && record.runtime_kind !== 'native' ? record.runtime_kind : null;
    const cliAccount = cli && accounts.find(a => a.id === record.provider_account_id && runtimeForProvider(a.provider) === cli);
    const localDemo = !cli && chain.isOfflineFallback;
    const modelId = cli ? cliAccount?.model_id || cli : localDemo ? 'taksal-local' : chain.modelId;
    const turnCostUsd = localDemo ? 0 : estimateSplitTokenCost({
      inputTokens: split.inputTokens,
      cachedTokens: split.cachedTokens,
      outputTokens: split.outputTokens,
      modelId,
    });

    return {
      cancelled,
      userStamp: stamp,
      defaultTitle: primaryRepo ? `Work on ${primaryRepo.name}`.slice(0, 140) : null,
      modelId,
      accountId: cli ? cliAccount?.id ?? null : localDemo ? null : chain.accountId,
      failedModels,
      turnText,
      reasoning: joinReasoning(turn.reasoning),
      toolSummary: joinStepTools(turn.steps),
      stepCount: turn.steps.length,
      totalTokens: effectiveTotalTokens,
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
    const shouldAutoTitle = (record.turns_count ?? 0) === 0 &&
      (isGenericSessionTitle(record.title) || record.title === prepared.defaultTitle);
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
      awaiting_approval: nextStatus === 'awaiting_approval',
      cancelled: prepared.cancelled,
      message: prepared.cancelled ? 'Turn cancelled. Follow-ups paused.' :
        prepared.pendingToolCalls.length > 0
          ? 'Review the next action to continue.'
          : prepared.modelId === 'taksal-local'
            ? 'Local demo complete. No live provider was used.'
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
      if (!input.runtime_kind) nextRuntime = runtimeForProvider(account.provider);
    }

    let nextMode = (input.permission_mode as PermissionMode | undefined) ?? (record.permission_mode as PermissionMode);
    let nextFullAccess = input.full_access !== undefined ? Boolean(input.full_access) : Boolean(record.full_access);
    if (nextMode === 'plan') {
      nextFullAccess = false;
    } else if (input.full_access === true && !input.permission_mode) {
      nextMode = 'auto';
    }
    const modeDisplay = nextMode === 'plan' ? 'Plan (read-only)' : nextFullAccess ? 'Full Access' : nextMode === 'ask' ? 'Ask' : 'Auto';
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
  write: ['session', 'session_process', 'approval'],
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
    // The checkpoint is gone when a session stops. Its requests must never
    // fall back to the standalone executor or bring back a stopped session.
    for (const request of await db.approval.where({ session_id: record.id, status: 'pending' })) {
      await db.approval.update(request, {
        status: 'denied', decision_note: 'Session stopped before approval.', decided_at: stamp,
      });
    }
    await db.session.update(record, { status: 'stopped', checkpoint_json: null, updated_at: stamp });
    for (const proc of prepared.stoppedProcesses) {
      await db.session_process.update(proc, { status: 'stopped', stopped_at: stamp });
    }
    const suffix =
      prepared.stoppedProcesses.length > 0 ? ` and stopped ${prepared.stoppedProcesses.length} service(s)` : '';
    return { message: `Stopped session "${record.title}"${suffix}.` };
  },
});

// Mistri pauses at one tool at a time. Never extend a decision to sibling
// calls or execute a stale request against a different checkpoint.
function approvalCheckpoint(raw: string | null, record: Pick<Rows['approval'], 'call_id' | 'tool_name'>) {
  if (!raw) return null;
  const checkpoint = parseCheckpoint(raw);
  const pending = checkpoint?.pendingToolCalls;
  if (pending?.length !== 1 || pending[0]?.id !== record.call_id || pending[0]?.name !== record.tool_name) {
    refuse('This request no longer matches the paused action. Refresh the session to review it.');
  }
  return checkpoint;
}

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
    edited_command: field.text({ label: 'Edited command override', optional: true, max: 1200 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources, actor, now }, input) {
    if (record.status !== 'pending') refuse('Approval request is no longer pending.');

    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const sess = await sources.taksal.session.get(record.session_id);
    if (sess.status === 'stopped' || sess.status === 'completed') refuse('This session has ended.');
    const checkpoint = approvalCheckpoint(sess.checkpoint_json, record);
    const toolCalls: CapturedToolCall[] = [];
    const terminalLogs: CapturedTerminalLog[] = [];
    const edit = input.edited_command?.trim();
    const context = {
      sessionId: sess.id, workspaceName: ws.name, branch: ws.branch, worktreePath: ws.worktree_path,
      agentRole: sess.agent_role as AgentRoleKind, permissionMode: sess.permission_mode as PermissionMode,
      fullAccess: Boolean(sess.full_access), modelId: sess.model_override ?? 'default', steeringNotes: [],
      toolCalls, terminalLogs,
    };
    let editedInput: Record<string, unknown> | undefined;
    if (input.edited_command != null && !edit) refuse('Enter the edited command.');
    if (edit) {
      if (record.tool_name !== 'run_shell') refuse('Only shell commands can be edited.');
      let original = checkpoint?.pendingToolCalls[0]?.input;
      if (!original) {
        try { original = JSON.parse(record.command_preview)?.input; }
        catch { refuse('Cannot read the original shell command.'); }
      }
      if (typeof original?.command !== 'string') refuse('No shell command to edit.');
      const replacement = { ...original, command: edit };
      const gate = await checkCodingTool(context, { name: 'run_shell', input: replacement });
      editedInput = replacement;
      if (gate && 'allow' in gate && gate.allow === false) refuse(gate.reason);
    }
    const preview = editedInput ? JSON.stringify({ tool: 'run_shell', input: editedInput }) : record.command_preview;

    if (checkpoint) {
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

      const resumed = await resumeCodingTurn({
        context: { ...context, modelId: chain.modelId, steeringNotes },
        checkpoint,
        decisions: { [checkpoint.pendingToolCalls[0]!.id]: { approved: true, input: editedInput } },
        model: chain.model,
        principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
      });

      const diff = await inspectWorktreeDiff(ws.worktree_path);
      return {
        resumedFromCheckpoint: true,
        preview,
        summary: resumed.text || `Resumed turn after approving ${record.tool_name}.`,
        reasoning: joinReasoning(resumed.reasoning),
        totalTokens: resumed.totalTokens,
        modelId: chain.isOfflineFallback ? 'taksal-local' : chain.modelId,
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

    const standalone = await executeStandaloneApprovedTool(ws.worktree_path, preview);
    if (standalone.terminal) terminalLogs.push(standalone.terminal);
    const diff = await inspectWorktreeDiff(ws.worktree_path);

    return {
      resumedFromCheckpoint: false,
      preview,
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
      command_preview: prepared.preview,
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
      ...(input.always_allow ? { permission_mode: 'auto' as const, full_access: false } : {}),
      checkpoint_json: prepared.nextCheckpointJson,
      tokens_used: (sess.tokens_used ?? 0) + prepared.totalTokens,
      updated_at: stamp,
    });

    if (input.always_allow) {
      await db.message.insert({
        session_id: sess.id,
        role: 'system',
        content: `Approved "${record.tool_name}" and switched this session to Auto. Select Ask to restore prompts.`,
        reasoning: null,
        tool_name: 'approveRequest',
        model_used: prepared.modelId,
        tokens: 0,
        created_at: stamp,
      });
    }

    return {
      message: prepared.nextPending.length
        ? 'Action approved. Review the next request.'
        : input.always_allow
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
  read: ['workspace'],
  write: ['session', 'message', 'approval'],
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
    if (sess.status === 'stopped' || sess.status === 'completed') refuse('This session has ended.');
    const checkpoint = approvalCheckpoint(sess.checkpoint_json, record);
    if (!checkpoint) {
      return { resumedText: null, totalTokens: 0, modelId: sess.model_override, nextPending: [], nextCheckpointJson: null };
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
      decisions: { [checkpoint.pendingToolCalls[0]!.id]: { approved: false, reason: input.decision_note.trim() } },
      model: chain.model,
      principal: { accountId: actor.id ?? 'operator', roles: actor.roles?.length ? actor.roles : ['operator'] },
    });

    return {
      resumedText: resumed.text || null,
      totalTokens: resumed.totalTokens,
      modelId: chain.isOfflineFallback ? 'taksal-local' : chain.modelId,
      nextPending: mapPendingToolCalls(resumed.pendingToolCalls),
      nextCheckpointJson: resumed.checkpoint ? JSON.stringify(resumed.checkpoint) : null,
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

    for (const nextReq of prepared.nextPending) {
      await db.approval.insert({
        session_id: sess.id,
        workspace_id: record.workspace_id,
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

    const remainingPending = await db.approval.where({ session_id: sess.id, status: 'pending' });
    await db.session.update(sess, {
      status: remainingPending.length > 0 ? 'awaiting_approval' : 'idle',
      checkpoint_json: prepared.nextCheckpointJson,
      tokens_used: (sess.tokens_used ?? 0) + prepared.totalTokens,
      updated_at: stamp,
    });

    return { message: prepared.nextPending.length ? 'Action denied. Review the next request.' : `Denied "${record.tool_name}" and resumed session "${sess.title}".` };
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
    before_message_id: field.number({ optional: true, integer: true }),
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
      beforeMessageId: input.before_message_id != null ? Number(input.before_message_id) : null,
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

    const allSortedMessages = (await db.message.where({ session_id: record.id }))
      .sort((a, b) => {
        const cmp = String(a.created_at).localeCompare(String(b.created_at));
        return cmp !== 0 ? cmp : a.id - b.id;
      });
    const cutoffIdx =
      prepared.beforeMessageId != null
        ? allSortedMessages.findIndex((m) => m.id === prepared.beforeMessageId)
        : -1;
    const priorMessages = (cutoffIdx >= 0 ? allSortedMessages.slice(0, cutoffIdx) : allSortedMessages).slice(-40);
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

function folderAvailable(path: string) {
  try { return statSync(path).isDirectory(); }
  catch { return false; }
}

/** 31. Cross-Session Search: search across all sessions, subagents, repos, branches, and message transcripts. */
export const searchSessions = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'workspace', 'repository', 'session_workspace', 'message'] } as const,
  input: {
    offset: field.number({ optional: true, integer: true, min: 0 }),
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
        folder: text({ max: 4096 }),
        available: bool(),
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
        const index = m.content.toLowerCase().indexOf(needle);
        if (index >= 0) {
          const start = Math.max(0, index - Math.min(50, 210 - needle.length));
          msgMatchBySession.set(m.session_id, (start ? '…' : '') + m.content.slice(start, start + 210).replace(/\s+/g, ' ').trim());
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
      folder: string;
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
      const folder = primaryWs?.worktree_path ?? '';
      const branch = primaryWs && folder === repoById.get(primaryWs.repository_id)?.local_path
        ? primaryWs.base_branch : primaryWs?.branch ?? '';
      let matchSource = 'all';
      let snippet = `${s.agent_role} · ${branch || 'no branch'}`;

      if (needle) {
        if (s.title.toLowerCase().includes(needle) || s.agent_role.toLowerCase().includes(needle)) {
          matchSource = s.parent_session_id ? 'subagent' : 'title';
          snippet = s.title;
        } else if (folder.toLowerCase().includes(needle) || reposText.toLowerCase().includes(needle) || branch.toLowerCase().includes(needle)) {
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
        folder: folder.slice(0, 4096),
        branch: branch.slice(0, 120),
        match_source: matchSource,
        snippet: snippet.slice(0, 220),
      });
    }

    hits.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    return {
      total: hits.length,
      hits: hits.slice(input.offset ?? 0, (input.offset ?? 0) + 40)
        .map(hit => ({ ...hit, available: folderAvailable(hit.folder) })),
    };
  },
  async handle({ prepared }) {
    return prepared;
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

export default defineCommands({
  createWorkspace,
  launchRace,
  pickRaceWinner,
  refreshDiff,
  commitWorkspace,
  archiveWorkspace,
  startSession,
  browseLocalFolders,
  startFolderSession,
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
  openInExternalEditor,
  inspectAndSweepWorktrees,
  inspectCheckpointDiff,
  listPromptTemplates,
  savePromptTemplate,
  runWorktreeBranchStashCmd,
  handoffSession,
  syncPrProofBody,
  runMultiRepoGitSync,
  manageRepoPermissions,
  manageWorklistTasks,
  manageKnowledgeBase,
  manageRepoHooks,
  importExternalSetup,
  manageAgentMesh,
  queryCodeIntelligence,
  manageLspIntelligence,
  manageAutoFixAndRunners,
  manageLivingSpecAndSteering,
  inspectScopedWorktreeDiff,
  runWorktreeTestSuite,
  findSymbolReferencesCmd,
  generateEngineeringDigest,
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
