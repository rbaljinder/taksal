/**
 * Taksal — Multi-agent coding IDE & orchestrator built on Mistri 1.4.0.
 *
 * Combines:
 * - Superset: isolated Git worktrees (`@mistriwork/acp`), inline diff review with
 *   comment-to-agent feedback, and parallel Race mode comparison
 * - T3 Code: full-bleed resizable IDE workbench (`@mistriwork/agent-ui`), mid-thread
 *   model/runtime & permission switching, reasoning + tool timelines
 * - Herder: hierarchical sub-agents, cross-session "Needs You" approval queue backed by
 *   native Mistri 1.4.0 pause/resume (`resumeAgentTurn`), mid-flight steering, multi-provider
 *   failover (`withModelFallback` + `onFallback`), and HTTP + MCP API control
 */
import { defineApp, expose, navGroup } from '@mistriwork/mistri/app';
import type { App } from './mistri-schema.d.ts';
import { pages } from './pages/index.ts';
import { resources } from './resources.ts';
import { views } from './views.ts';

const operatorCommands = [
  'createWorkspace',
  'launchRace',
  'pickRaceWinner',
  'refreshDiff',
  'commitWorkspace',
  'startSession',
  'sendPrompt',
  'steerSession',
  'switchModel',
  'spawnSubagent',
  'stopSession',
  'approveRequest',
  'denyRequest',
  'addDiffComment',
  'sendCommentToAgent',
  'readWorktreeFile',
  'saveWorktreeFile',
  'runTerminalCommand',
  'searchWorktree',
  'revertWorktreeFile',
  'mergeWorkspace',
  'forkSession',
  'createPullRequest',
  'syncGithubPr',
  'fetchFailedCi',
  'renameSession',
  'togglePinSession',
  'archiveSession',
  'searchSessions',
  'attachWorkspaceToSession',
  'detachWorkspaceFromSession',
  'searchSessionWorkspaces',
  'createMultiRepoPRs',
  'startSessionService',
  'stopSessionService',
  'syncSessionServices',
  'inspectPreviewApp',
  'captureSessionViewports',
  'runSessionVerification',
  'syncSessionSkills',
  'upsertSessionContext',
  'compactSessionContext',
  'updateSessionBudget',
  'createRoutine',
  'toggleRoutine',
  'runRoutineNow',
  'discoverGithubRepos',
  'toggleWatchRepository',
  'registerGithubRepo',
  'syncGithubCockpit',
  'openPrInWorkbench',
  'submitPrReview',
  'mergeGithubPullRequest',
  'rerunGithubChecks',
  'upsertConnector',
  'syncConnector',
  'sendConnectorTestAlert',
  'startSessionFromExternalItem',
  'pinExternalItemToSession',
  'writeMcpConfigToRepo',
  'inspectGithubPr',
  'listGithubActionsRuns',
  'inspectGithubActionJob',
  'cancelGithubActionRun',
  'togglePrDraft',
  'replyGithubPr',
  'searchSymbolsAndFiles',
  'discoverSessionServices',
  'interactPreviewApp',
  'openDesktopAppWindow',
  'submitBatchedPrReview',
  'resolveGithubThread',
  'updatePrBranchFromBase',
  'fixAllPrThreads',
  'inspectSessionPrompt',
  'searchUnifiedHistory',
  'dispatchGithubWorkflowCmd',
  'mergePrTrain',
  'saveSessionContextPack',
  'applySessionContextPack',
  'runWorktreeDbHook',
  'adoptDiscoveredPort',
  'inspectEnvironmentDoctor',
  'cancelActiveSessionTurn',
  'launchCliSignIn',
  'runGitWorktreeOp',
  'probeExternalMcpServers',
  'runSessionEvalBenchmark',
  'listSessionCheckpoints',
  'rewindWorktreeCheckpoint',
  'runAiDiffReview',
  'runGitHunkOp',
  'cancelTerminalCommand',
] as const;

const operatorFields = {
  workspace: {
    write: [
      'repository_id', 'name', 'branch', 'base_branch', 'worktree_path', 'status',
      'files_changed', 'insertions', 'deletions', 'diff_summary', 'pr_url', 'is_race_winner', 'created_at',
    ],
  },
  session: {
    write: [
      'workspace_id', 'parent_session_id', 'title', 'agent_role', 'runtime_kind',
      'permission_mode', 'full_access', 'provider_account_id', 'model_override', 'race_group',
      'status', 'turns_count', 'tokens_used', 'input_tokens', 'cached_tokens', 'output_tokens',
      'tokens_saved', 'estimated_cost_usd', 'token_budget', 'auto_compact_pct', 'last_error',
      'pinned', 'archived', 'created_at', 'updated_at',
    ],
  },
  session_workspace: {
    write: ['session_id', 'workspace_id', 'role', 'alias', 'added_by', 'created_at'],
  },
  session_process: {
    write: [
      'session_id', 'workspace_id', 'kind', 'name', 'command', 'pid', 'pgid',
      'container_id', 'compose_project', 'port', 'preview_url', 'status', 'log_tail', 'started_at', 'stopped_at',
    ],
  },
  session_context_item: {
    write: ['session_id', 'kind', 'ref', 'title', 'content', 'tokens_est', 'pinned', 'enabled', 'created_at'],
  },
  visual_snapshot: {
    write: [
      'session_id', 'workspace_id', 'process_id', 'label', 'url', 'viewport', 'width', 'height',
      'color_scheme', 'http_status', 'console_errors_count', 'failed_requests_count', 'diagnostics_json',
      'image_data_url', 'created_by', 'created_at',
    ],
  },
  verification_run: {
    write: [
      'session_id', 'workspace_id', 'spec_path', 'status', 'passed_checks', 'total_checks',
      'console_errors', 'viewports_captured', 'duration_ms', 'checks_json', 'summary', 'created_at',
    ],
  },
  routine: {
    write: [
      'repository_id', 'name', 'description', 'kind', 'trigger_kind', 'cron_expr', 'prompt',
      'permission_mode', 'token_budget', 'enabled', 'last_status', 'last_run_at', 'created_at',
    ],
  },
  routine_run: {
    write: [
      'routine_id', 'session_id', 'workspace_id', 'status', 'trigger_source', 'tokens_used',
      'estimated_cost_usd', 'duration_ms', 'findings_count', 'summary', 'created_at',
    ],
  },
  github_pr: {
    write: [
      'repository_id', 'repo_slug', 'pr_number', 'title', 'author', 'direction', 'head_branch', 'base_branch',
      'state', 'review_decision', 'ci_status', 'unresolved_comments', 'additions', 'deletions', 'changed_files',
      'pr_url', 'checks_json', 'threads_json', 'updated_at',
    ],
  },
  connector: {
    write: [
      'provider', 'name', 'base_url', 'credential_env', 'channel_or_project', 'status',
      'notify_approvals', 'notify_routines', 'notify_prs', 'enabled', 'last_sync_at', 'created_at',
    ],
  },
  external_item: {
    write: [
      'connector_id', 'provider', 'kind', 'external_key', 'title', 'subtitle', 'url', 'status',
      'priority', 'body_markdown', 'repo_slug', 'session_id', 'updated_at',
    ],
  },
} as const;

const ownerFields = {
  ...operatorFields,
  repository: {
    write: ['name', 'slug', 'local_path', 'default_branch', 'setup_script', 'remote_url', 'active', 'watched'],
  },
  provider_account: {
    write: [
      'name', 'provider', 'model_id', 'base_url', 'api_key_env', 'priority', 'tier',
      'cooldown_until', 'requests_used', 'tokens_used',
    ],
  },
} as const;

export default defineApp({
  id: 'taksal',
  name: 'Taksal',
  connection: 'taksal',
  live: true,
  auth: {
    mode: 'local',
    defaultRole: 'owner',
    roles: {
      viewer: {
        label: 'Viewer',
        read: true,
      },
      operator: {
        label: 'Operator',
        read: true,
        write: [
          'workspace',
          'session',
          'session_workspace',
          'session_process',
          'session_context_item',
          'visual_snapshot',
          'verification_run',
          'routine',
          'routine_run',
          'github_pr',
          'connector',
          'external_item',
          'diff_comment',
        ],
        fields: operatorFields,
        commands: [...operatorCommands],
      },
      owner: {
        label: 'Owner',
        read: true,
        write: [
          'approval',
          'diff_comment',
          'provider_account',
          'repository',
          'session',
          'session_workspace',
          'session_process',
          'session_context_item',
          'visual_snapshot',
          'verification_run',
          'routine',
          'routine_run',
          'github_pr',
          'connector',
          'external_item',
          'workspace',
        ],
        fields: ownerFields,
        commands: [...operatorCommands, 'archiveWorkspace', 'resetCooldown'],
      },
      admin: {
        label: 'Administrator',
        extends: 'owner',
      },
    },
  },
  api: {
    version: 1,
    roles: ['viewer', 'operator', 'owner', 'admin'],
    integers: 'number',
    requestsPerMinute: 120,
    explorer: true,
    description:
      'Taksal HTTP and MCP control plane API for isolated Git worktrees, multi-repo coding sessions, GitHub Cockpit (PR outbox/review queue/reviews/merges), external connectors (Jira, Confluence, Slack, Teams), token efficiency & metrics, scheduled/event routines, session processes & Docker containers, multi-viewport visual verification, skills & context management, sub-agents, races, and Needs You approvals.',
    resources: {
      repository: expose(['id', 'name', 'slug', 'local_path', 'default_branch', 'active', 'watched']),
      workspace: expose([
        'id', 'repository_id', 'name', 'branch', 'base_branch', 'worktree_path',
        'status', 'files_changed', 'insertions', 'deletions', 'pr_url', 'is_race_winner',
      ]),
      session: expose([
        'id', 'workspace_id', 'parent_session_id', 'title', 'agent_role', 'runtime_kind',
        'permission_mode', 'full_access', 'provider_account_id', 'model_override', 'race_group',
        'status', 'pinned', 'archived', 'turns_count', 'tokens_used', 'input_tokens', 'cached_tokens',
        'output_tokens', 'tokens_saved', 'estimated_cost_usd', 'token_budget', 'auto_compact_pct',
      ]),
      session_workspace: expose([
        'id', 'session_id', 'workspace_id', 'role', 'alias', 'added_by',
      ]),
      session_process: expose([
        'id', 'session_id', 'workspace_id', 'kind', 'name', 'command', 'pid',
        'container_id', 'compose_project', 'port', 'preview_url', 'status',
      ]),
      session_context_item: expose([
        'id', 'session_id', 'kind', 'ref', 'title', 'tokens_est', 'pinned', 'enabled',
      ]),
      visual_snapshot: expose([
        'id', 'session_id', 'workspace_id', 'label', 'url', 'viewport', 'width', 'height',
        'color_scheme', 'http_status', 'console_errors_count', 'failed_requests_count', 'created_by',
      ]),
      verification_run: expose([
        'id', 'session_id', 'workspace_id', 'spec_path', 'status', 'passed_checks', 'total_checks',
        'console_errors', 'viewports_captured', 'duration_ms', 'summary',
      ]),
      routine: expose([
        'id', 'repository_id', 'name', 'kind', 'trigger_kind', 'cron_expr',
        'permission_mode', 'token_budget', 'enabled', 'last_status',
      ]),
      routine_run: expose([
        'id', 'routine_id', 'session_id', 'workspace_id', 'status', 'trigger_source',
        'tokens_used', 'estimated_cost_usd', 'duration_ms', 'findings_count', 'summary',
      ]),
      github_pr: expose([
        'id', 'repository_id', 'repo_slug', 'pr_number', 'title', 'author', 'direction',
        'head_branch', 'base_branch', 'state', 'review_decision', 'ci_status',
        'unresolved_comments', 'additions', 'deletions', 'changed_files', 'pr_url',
      ]),
      connector: expose([
        'id', 'provider', 'name', 'base_url', 'credential_env', 'channel_or_project',
        'status', 'notify_approvals', 'notify_routines', 'notify_prs', 'enabled',
      ]),
      external_item: expose([
        'id', 'connector_id', 'provider', 'kind', 'external_key', 'title', 'subtitle',
        'url', 'status', 'priority', 'repo_slug', 'session_id',
      ]),
      approval: expose([
        'id', 'session_id', 'workspace_id', 'call_id', 'tool_name',
        'command_preview', 'risk_level', 'status', 'decision_note',
      ]),
      provider_account: expose([
        'id', 'name', 'provider', 'model_id', 'priority', 'tier', 'status', 'requests_used', 'tokens_used',
      ]),
      diff_comment: expose(['id', 'workspace_id', 'session_id', 'file_path', 'line_number', 'body', 'status']),
      plan_step: expose(['id', 'session_id', 'position', 'title', 'status', 'detail']),
      tool_call: expose(['id', 'session_id', 'call_id', 'tool_name', 'label', 'status', 'duration_ms']),
      terminal_log: expose(['id', 'workspace_id', 'session_id', 'command', 'exit_code']),
    },
    commands: [
      'createWorkspace',
      'launchRace',
      'pickRaceWinner',
      'refreshDiff',
      'commitWorkspace',
      'archiveWorkspace',
      'startSession',
      'sendPrompt',
      'steerSession',
      'switchModel',
      'spawnSubagent',
      'stopSession',
      'approveRequest',
      'denyRequest',
      'addDiffComment',
      'sendCommentToAgent',
      'resetCooldown',
      'readWorktreeFile',
      'saveWorktreeFile',
      'runTerminalCommand',
      'searchWorktree',
      'revertWorktreeFile',
      'mergeWorkspace',
      'forkSession',
      'createPullRequest',
      'syncGithubPr',
      'fetchFailedCi',
      'renameSession',
      'togglePinSession',
      'archiveSession',
      'searchSessions',
      'attachWorkspaceToSession',
      'detachWorkspaceFromSession',
      'searchSessionWorkspaces',
      'createMultiRepoPRs',
      'startSessionService',
      'stopSessionService',
      'syncSessionServices',
      'inspectPreviewApp',
      'captureSessionViewports',
      'runSessionVerification',
      'syncSessionSkills',
      'upsertSessionContext',
      'compactSessionContext',
      'updateSessionBudget',
      'createRoutine',
      'toggleRoutine',
      'runRoutineNow',
      'discoverGithubRepos',
      'toggleWatchRepository',
      'registerGithubRepo',
      'syncGithubCockpit',
      'openPrInWorkbench',
      'submitPrReview',
      'mergeGithubPullRequest',
      'rerunGithubChecks',
      'upsertConnector',
      'syncConnector',
      'sendConnectorTestAlert',
      'startSessionFromExternalItem',
      'pinExternalItemToSession',
    ],
  },
  resources,
  views,
  pages,
  home: 'workbench',
  nav: [
    'overview',
    'approvals',
    navGroup('execution', 'Execution', ['workspaces', 'sessions', 'diff-comments'], { icon: 'terminal' }),
    navGroup('infrastructure', 'Infrastructure', ['repositories', 'provider-accounts', 'messages'], {
      icon: 'sliders',
      folded: true,
    }),
  ],
  ui: {
    logo: 'terminal',
    theme: { preset: 'lumen', palette: 'cobalt' },
    shell: { placement: 'side', rail: true, counts: true },
  },
} satisfies App);
