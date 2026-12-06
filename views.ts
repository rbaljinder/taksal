/**
 * Taksal views: Mission Control overview and curated resource lists.
 */
import { listView } from '@mistriwork/mistri/app';
import { overview } from './dashboard.ts';
import type { Views } from './mistri-schema.d.ts';

export const views = {
  overview,
  approvals: listView('Approvals', 'approval', {
    icon: 'shield-check',
    show: [
      'tool_name', 'risk_level', 'status', 'workspace_id.name', 'session_id.title',
      'command_preview', 'created_at',
    ],
    filters: ['risk_level', 'status', 'workspace_id'],
    sort: 'created_at desc',
    tabs: [
      'needs_you',
      'approved_queue',
      'denied_queue',
      'expired_queue',
      { label: 'All' },
    ],
    empty: {
      title: 'All clear — nothing needs you',
      description: 'Gated tool calls from sessions in Ask mode or high-risk commands appear here.',
    },
  }),
  sessions: listView('Sessions', 'session', {
    icon: 'terminal',
    show: [
      'title', 'status', 'agent_role', 'permission_mode', 'workspace_id.branch',
      'provider_account_id.name', 'race_group', 'tokens_used',
    ],
    filters: ['agent_role', 'permission_mode', 'provider_account_id', 'status'],
    sort: 'updated_at desc',
    tabs: [
      'waiting_human',
      'active_threads',
      'ready_threads',
      'finished_threads',
      'failed_threads',
      'stopped_threads',
      { label: 'All' },
    ],
    empty: {
      title: 'No coding sessions yet',
      description: 'Open a workspace and click Start session to launch an agent thread.',
    },
  }),
  workspaces: listView('Workspaces', 'workspace', {
    icon: 'git-diff',
    show: [
      'name', 'status', 'branch', 'repository_id.name', 'files_changed', 'insertions', 'deletions',
    ],
    filters: ['status', 'repository_id'],
    sort: 'created_at desc',
    tabs: [
      'in_review',
      'in_flight',
      'ready_trees',
      'merged_trees',
      'archived_trees',
      { label: 'All' },
    ],
    empty: {
      title: 'No isolated worktrees yet',
      description: 'Pick a repository and click New workspace or Launch race to provision one.',
    },
  }),
  'diff-comments': listView('Diff comments', 'diff_comment', {
    icon: 'chat-circle',
    show: ['file_path', 'line_number', 'status', 'workspace_id.branch', 'body', 'created_at'],
    filters: ['status', 'workspace_id'],
    sort: 'created_at desc',
    tabs: [
      'open_feedback',
      'dispatched_feedback',
      'resolved_feedback',
      { label: 'All' },
    ],
    empty: {
      title: 'No diff comments yet',
      description: 'Leave a line comment on a workspace diff to steer the agent.',
    },
  }),
  messages: listView('Transcripts', 'message', {
    icon: 'list',
    show: ['session_id.title', 'role', 'model_used', 'tool_name', 'content', 'tokens', 'created_at'],
    filters: ['role', 'session_id'],
    sort: 'created_at desc',
  }),
  'provider-accounts': listView('Provider pool', 'provider_account', {
    icon: 'plug',
    show: ['name', 'provider', 'model_id', 'priority', 'status', 'requests_used', 'tokens_used'],
    filters: ['provider', 'status'],
    sort: 'priority asc',
    tabs: [
      'pool_ready',
      'pool_cooling',
      'pool_disabled',
      { label: 'All' },
    ],
    empty: {
      title: 'No provider accounts configured',
      description: 'Add Anthropic, OpenAI, Gemini, or CLI accounts to build your failover pool.',
    },
  }),
  repositories: listView('Repositories', 'repository', {
    icon: 'folder',
    show: ['name', 'slug', 'local_path', 'default_branch', 'active'],
    filters: ['active'],
    empty: {
      title: 'No repositories registered',
      description: 'Register a local Git repository to spin up parallel worktrees.',
    },
  }),
} satisfies Views;
