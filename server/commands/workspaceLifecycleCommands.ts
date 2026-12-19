/**
 * Wave 98: Modular Workspace Lifecycle, Diff Comment & Cooldown Commands
 * (`server/commands/workspaceLifecycleCommands.ts`).
 *
 * Extracted from `commands.ts` to keep the root command registry lean and modular:
 * - `pickRaceWinner`
 * - `refreshDiff`
 * - `commitWorkspace`
 * - `archiveWorkspace`
 * - `addDiffComment`
 * - `sendCommentToAgent`
 * - `resetCooldown`
 */
import { defineCommand, field, refuse, shape, text } from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import { commitWorktree, inspectWorktreeDiff, removeWorktree } from '../worktree.ts';
import { home, isoNow } from './shared.ts';

/** Select the winning candidate workspace in a race group. */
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

/** Refresh live Git diff stats and unified diff for a workspace (`prepare` -> `handle`). */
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

/** Stage and commit worktree changes, moving workspace to needs_review. */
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

/** Remove worktree and archive workspace (guards against active sessions). */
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
    if (repo.local_path === record.worktree_path) {
      refuse('Archive individual sessions to keep the original folder intact.');
    }
    await removeWorktree(repo.local_path, record.worktree_path);
    return { removed: true };
  },
  async handle({ db, record }) {
    await db.workspace.update(record, { status: 'archived' });
    return { message: `Archived workspace "${record.name}" and cleaned up worktree.` };
  },
});

/** Post an inline diff line comment and optionally dispatch it immediately to the active session. */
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
      message:
        dispatch && targetSession
          ? `Posted diff comment (${input.file_path.trim()}:${input.line_number}) and dispatched to "${targetSession.title}".`
          : `Saved diff comment on ${input.file_path.trim()}:${input.line_number}.`,
    };
  },
});

/** Send an existing open inline diff line comment directly to the workspace's active session. */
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

/** Clear provider rate-limit cooldown and restore account to failover pool. */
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
