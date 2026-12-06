/* A record page: its header and figures, the records that point at it as tabs, and beside them the record it belongs to, the one that is current and the rest of its fields. */
import { card, current, fields, header, page, related } from '@mistriwork/mistri/app';
import type { Page } from '../mistri-schema.d.ts';

export const workspacePage = page('workspace', [
  header({ status: 'status', facts: ['repository_id', 'created_at'] }),
  fields(['approvals', 'diff_comments', 'sessions']),
  related('Approvals', 'approval', 'workspace_id', {
    show: ['tool_name', 'decided_at', 'session_id', 'status'],
    sort: 'decided_at desc',
  }),
  related('Diff comments', 'diff_comment', 'workspace_id', {
    show: ['line_number', 'session_id', 'file_path', 'status'],
    sort: 'created_at desc',
  }),
  related('Sessions', 'session', 'workspace_id', {
    show: ['title', 'agent_role', 'status'],
    sort: 'created_at desc',
  }),
  card('Repository', 'repository_id', ['slug', 'local_path']),
  current('Current approval', 'approval', 'workspace_id', {
    query: 'status = pending',
    sort: 'decided_at desc',
    show: ['decided_at', 'session_id'],
  }),
  fields([
    'branch', 'base_branch', 'worktree_path', 'files_changed', 'insertions', 'deletions', 'pr_url',
    'diff_summary',
  ], { title: 'Workspace', region: 'aside' }),
], { listTabs: true }) satisfies Page;
