/* A record page: its header and figures, the records that point at it as tabs, and beside them the record it belongs to, the one that is current and the rest of its fields. */
import { card, current, fields, header, page, related } from '@mistriwork/mistri/app';
import type { Page } from '../mistri-schema.d.ts';

export const sessionPage = page('session', [
  header({ status: 'status', facts: ['provider_account_id', 'created_at', 'parent_session_id'] }),
  fields(['approvals', 'diff_comments', 'messages']),
  related('Approvals', 'approval', 'session_id', {
    show: ['tool_name', 'decided_at', 'workspace_id', 'status'],
    sort: 'decided_at desc',
  }),
  related('Diff comments', 'diff_comment', 'session_id', {
    show: ['line_number', 'workspace_id', 'file_path', 'status'],
    sort: 'created_at desc',
  }),
  related('Messages', 'message', 'session_id', {
    show: ['content', 'role', 'reasoning', 'tool_name'],
    sort: 'created_at desc',
  }),
  related('Sessions (parent session)', 'session', 'parent_session_id', {
    show: ['title', 'workspace_id', 'agent_role', 'status'],
    sort: 'created_at desc',
  }),
  card('Workspace', 'workspace_id', ['status', 'branch']),
  current('Current approval', 'approval', 'session_id', {
    query: 'status = pending',
    sort: 'decided_at desc',
    show: ['decided_at', 'workspace_id'],
  }),
  fields([
    'agent_role', 'permission_mode', 'model_override', 'race_group', 'last_error', 'updated_at',
  ], { title: 'Session', region: 'aside' }),
], { listTabs: true }) satisfies Page;
