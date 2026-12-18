/**
 * Session lifecycle management commands extracted from commands.ts (Wave 86 architecture diet):
 * - `renameSession`
 * - `togglePinSession`
 * - `archiveSession`
 * - `searchSessions`
 * - `cancelActiveSessionTurn`
 */
import { statSync } from 'node:fs';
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
  cancelActiveTurn,
  closePooledAcpRuntime,
  type AgentRoleKind,
} from '../agent.ts';
import { home, isoNow } from './shared.ts';

export function folderAvailable(path: string) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Rename any session or subagent (and optionally update its agent role). */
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

/** Pin or unpin a session or subagent to the top of the sidebar. */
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

/** Archive or restore a session without deleting history. */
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

/** Cross-Session Search across all sessions, subagents, repos, branches, and message transcripts. */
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
          msgMatchBySession.set(
            m.session_id,
            (start ? '…' : '') + m.content.slice(start, start + 210).replace(/\s+/g, ' ').trim(),
          );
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
      const branch =
        primaryWs && folder === repoById.get(primaryWs.repository_id)?.local_path
          ? primaryWs.base_branch
          : primaryWs?.branch ?? '';
      let matchSource = 'all';
      let snippet = `${s.agent_role} · ${branch || 'no branch'}`;

      if (needle) {
        if (s.title.toLowerCase().includes(needle) || s.agent_role.toLowerCase().includes(needle)) {
          matchSource = s.parent_session_id ? 'subagent' : 'title';
          snippet = s.title;
        } else if (
          folder.toLowerCase().includes(needle) ||
          reposText.toLowerCase().includes(needle) ||
          branch.toLowerCase().includes(needle)
        ) {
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
      hits: hits.slice(input.offset ?? 0, (input.offset ?? 0) + 40).map((hit) => ({
        ...hit,
        available: folderAvailable(hit.folder),
      })),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Cancel an in-flight coding turn immediately via AbortController + ACP runtime.cancel(). */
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
