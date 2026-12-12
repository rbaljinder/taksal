/**
 * Wave 61 Modular Command (`server/commands/wave61Commands.ts`):
 * - `manageAgentMesh`: unified command for Advisory Hotspot File Leases (`.taksal/locks.json`),
 *   Peer-to-Peer Agent Mailbox (`.taksal/mailbox.json`), and Sequential Verified Merge Queue
 *   (`.taksal/merge-queue.json`).
 */
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import {
  acknowledgeMailboxMessage,
  acquireFileLease,
  enqueueMergeBranch,
  listActiveFileLeases,
  listMergeQueue,
  postAgentMailboxMessage,
  readAgentMailbox,
  releaseFileLease,
  removeMergeQueueEntry,
  runSequentialMergeQueue,
  type MailboxMessageKind,
} from '../agentMesh.ts';
import { home } from './shared.ts';

export const manageAgentMesh = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice([
      'snapshot',
      'claim_lease',
      'release_lease',
      'send_message',
      'ack_message',
      'enqueue_merge',
      'remove_merge',
      'run_merge_queue',
    ] as const),
    file_path: field.text({ max: 260, optional: true }),
    session_id: field.int({ optional: true }),
    to_session_id: field.text({ max: 32, optional: true }),
    agent_label: field.text({ max: 64, optional: true }),
    branch: field.text({ max: 120, optional: true }),
    base_branch: field.text({ max: 120, optional: true }),
    reason: field.text({ max: 200, optional: true }),
    ttl_minutes: field.int({ optional: true }),
    kind: field.choice(['contract_update', 'lease_request', 'handoff', 'review_note', 'info'] as const, { optional: true }),
    subject: field.text({ max: 140, optional: true }),
    body: field.text({ max: 2000, optional: true }),
    message_id: field.text({ max: 64, optional: true }),
    merge_id: field.text({ max: 64, optional: true }),
    dry_run: field.bool({ optional: true }),
    run_tests: field.bool({ optional: true }),
  },
  output: shape({
    leases_json: text({ max: 24_000 }),
    mailbox_json: text({ max: 32_000 }),
    merge_queue_json: text({ max: 24_000 }),
    conflict: bool(),
    processed_count: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    let conflict = false;
    let processedCount = 0;
    let message = 'Loaded Agent Mesh state.';

    if (input.action === 'claim_lease') {
      const fp = (input.file_path ?? '').trim();
      const sid = Number(input.session_id ?? 0);
      if (!fp || sid <= 0) refuse('file_path and session_id are required to claim a hotspot lease.');
      const res = acquireFileLease(repoPath, {
        filePath: fp,
        sessionId: sid,
        agentLabel: input.agent_label,
        branch: input.branch,
        reason: input.reason,
        ttlMinutes: input.ttl_minutes,
      });
      if (!res.ok) {
        conflict = true;
        message = `Lease conflict: ${fp} is currently held by ${res.conflict.agentLabel} (session #${res.conflict.sessionId}) on ${res.conflict.branch}.`;
      } else {
        message = `Leased ${res.lease.filePath} for ${res.lease.agentLabel} until ${new Date(res.lease.expiresAt).toLocaleTimeString()}.`;
      }
    } else if (input.action === 'release_lease') {
      const fp = (input.file_path ?? '').trim();
      if (!fp) refuse('file_path is required to release a lease.');
      const res = releaseFileLease(repoPath, {
        filePath: fp,
        sessionId: input.session_id && input.session_id > 0 ? input.session_id : undefined,
      });
      message = res.released ? `Released hotspot lease on ${fp}.` : `No active lease found on ${fp}.`;
    } else if (input.action === 'send_message') {
      const fromSid = Number(input.session_id ?? 0);
      const subject = (input.subject ?? '').trim();
      const body = (input.body ?? '').trim();
      if (!subject || !body) refuse('subject and body are required to send a mesh mailbox message.');
      const rawTo = (input.to_session_id ?? 'all').trim();
      const toSessionId: number | 'all' =
        rawTo === 'all' || !rawTo ? 'all' : Number.isInteger(Number(rawTo)) && Number(rawTo) > 0 ? Number(rawTo) : 'all';
      const files = (input.file_path ?? '')
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = postAgentMailboxMessage(repoPath, {
        fromSessionId: fromSid > 0 ? fromSid : 0,
        fromLabel: input.agent_label || (fromSid > 0 ? `session-${fromSid}` : 'operator'),
        toSessionId,
        kind: (input.kind as MailboxMessageKind | undefined) ?? 'info',
        subject,
        body,
        files,
      });
      message = `Sent [${res.message.kind}] "${res.message.subject}" to ${toSessionId === 'all' ? 'all agents' : `session #${toSessionId}`}.`;
    } else if (input.action === 'ack_message') {
      const mid = (input.message_id ?? '').trim();
      const sid = Number(input.session_id ?? 0);
      if (!mid) refuse('message_id is required.');
      acknowledgeMailboxMessage(repoPath, mid, sid);
      message = `Acknowledged mailbox message ${mid}.`;
    } else if (input.action === 'enqueue_merge') {
      const branch = (input.branch ?? '').trim();
      if (!branch) refuse('branch is required to enqueue a merge.');
      const res = enqueueMergeBranch(repoPath, {
        branch,
        baseBranch: input.base_branch?.trim() || record.default_branch,
        title: input.subject?.trim() || undefined,
        sessionId: input.session_id && input.session_id > 0 ? input.session_id : undefined,
        runTests: input.run_tests !== false,
      });
      message = `Queued "${res.entry.branch}" → "${res.entry.baseBranch}" in Sequential Merge Queue.`;
    } else if (input.action === 'remove_merge') {
      const id = (input.merge_id ?? '').trim();
      if (!id) refuse('merge_id is required.');
      removeMergeQueueEntry(repoPath, id);
      message = `Removed merge queue item ${id}.`;
    } else if (input.action === 'run_merge_queue') {
      const out = await runSequentialMergeQueue(repoPath, {
        dryRun: input.dry_run !== false,
        maxItems: 10,
      });
      processedCount = out.processed;
      conflict = out.conflictCount > 0;
      message = out.message;
    }

    return {
      leases: listActiveFileLeases(repoPath),
      mailbox: readAgentMailbox(repoPath, { limit: 40 }),
      mergeQueue: listMergeQueue(repoPath),
      conflict,
      processedCount,
      message,
    };
  },
  async handle({ prepared }) {
    return {
      leases_json: JSON.stringify(prepared.leases),
      mailbox_json: JSON.stringify(prepared.mailbox),
      merge_queue_json: JSON.stringify(prepared.mergeQueue),
      conflict: prepared.conflict,
      processed_count: prepared.processedCount,
      message: prepared.message,
    };
  },
});
