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
} as const;

const ownerFields = {
  ...operatorFields,
  repository: {
    write: ['name', 'slug', 'local_path', 'default_branch', 'setup_script', 'remote_url', 'active'],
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
      'Taksal HTTP and MCP control plane API for isolated Git worktrees, multi-repo coding sessions, token efficiency & metrics, scheduled/event-driven worktree routines, session processes & Docker containers, multi-viewport visual verification, skills & context management, GitHub PR/CI workflows, sub-agents, races, and Needs You approvals.',
    resources: {
      repository: expose(['id', 'name', 'slug', 'local_path', 'default_branch', 'active']),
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
