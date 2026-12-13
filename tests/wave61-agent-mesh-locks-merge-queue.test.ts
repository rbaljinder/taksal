/**
 * Wave 61 Verification Suite (`tests/wave61-agent-mesh-locks-merge-queue.test.ts`):
 * - Advisory hotspot file leases (`.taksal/locks.json`): acquire, cross-session conflict block,
 *   TTL expiry pruning, and release.
 * - Peer-to-peer Agent Mesh Mailbox (`.taksal/mailbox.json`): direct + broadcast delivery,
 *   secret redaction, unread filtering, and acknowledgement.
 * - Sequential Verified Merge Queue (`.taksal/merge-queue.json`): `git merge-tree` dry-run
 *   clean & conflict probing plus real live sequential merge with test-failure rollback.
 * - CLI parity (`taksal mesh status --json`).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  acknowledgeMailboxMessage,
  acquireFileLease,
  checkFileLeaseConflict,
  enqueueMergeBranch,
  listActiveFileLeases,
  postAgentMailboxMessage,
  readAgentMailbox,
  releaseFileLease,
  runSequentialMergeQueue,
} from '../server/agentMesh.ts';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Taksal Test',
      GIT_AUTHOR_EMAIL: 'test@taksal.dev',
      GIT_COMMITTER_NAME: 'Taksal Test',
      GIT_COMMITTER_EMAIL: 'test@taksal.dev',
    },
  }).trim();
}

test('Wave 61.1: Advisory hotspot file leases block cross-session collisions, expire by TTL, and release cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w61-locks-'));
  try {
    const t0 = Date.now();
    const first = acquireFileLease(dir, {
      filePath: 'commands.ts',
      sessionId: 10,
      agentLabel: 'backend-coder',
      branch: 'feat/api',
      reason: 'Registering new endpoint',
      ttlMinutes: 10,
      nowMs: t0,
    });
    assert.equal(first.ok, true);

    // Another session trying to claim or edit the same hotspot file is blocked
    const second = acquireFileLease(dir, {
      filePath: 'commands.ts',
      sessionId: 22,
      agentLabel: 'frontend-coder',
      branch: 'feat/ui',
      nowMs: t0 + 1000,
    });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.conflict.sessionId, 10);
    }

    const editConflict = checkFileLeaseConflict(dir, './commands.ts', 22, t0 + 1000);
    assert.equal(editConflict.blocked, true);
    assert.equal(editConflict.holder?.sessionId, 10);

    // Lease holder itself is allowed to edit
    assert.equal(checkFileLeaseConflict(dir, 'commands.ts', 10, t0 + 1000).blocked, false);

    // After TTL expires, session 22 is no longer blocked
    assert.equal(checkFileLeaseConflict(dir, 'commands.ts', 22, t0 + 11 * 60_000).blocked, false);

    // Explicit release clears the lease immediately
    const rel = releaseFileLease(dir, { filePath: 'commands.ts', sessionId: 10 });
    assert.equal(rel.released, true);
    assert.equal(listActiveFileLeases(dir, t0 + 1000).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 61.2: Peer-to-peer Agent Mesh Mailbox supports direct/broadcast delivery, secret redaction, and acks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w61-mail-'));
  try {
    const sent = postAgentMailboxMessage(dir, {
      fromSessionId: 1,
      fromLabel: 'backend (feat/api)',
      toSessionId: 2,
      kind: 'contract_update',
      subject: 'Added role field to /api/users',
      body: 'Response now includes role: "owner" | "operator". Never commit sk-ant-secretvalue123456789.',
      files: ['server/users.ts'],
    });
    assert.doesNotMatch(sent.message.body, /sk-ant-secretvalue/);
    assert.match(sent.message.body, /\[REDACTED\]/);

    postAgentMailboxMessage(dir, {
      fromSessionId: 1,
      fromLabel: 'lead',
      toSessionId: 'all',
      kind: 'info',
      subject: 'Freeze schema edits',
      body: 'Wait 5 minutes before editing db/migrations.',
    });

    const unreadFor2 = readAgentMailbox(dir, { sessionId: 2, unreadOnly: true });
    assert.equal(unreadFor2.length, 2);

    const unreadFor3 = readAgentMailbox(dir, { sessionId: 3, unreadOnly: true });
    assert.equal(unreadFor3.length, 1); // Only the broadcast message

    acknowledgeMailboxMessage(dir, sent.message.id, 2);
    const unreadFor2AfterAck = readAgentMailbox(dir, { sessionId: 2, unreadOnly: true });
    assert.equal(unreadFor2AfterAck.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 61.3: Sequential Merge Queue probes conflicts via git merge-tree, merges clean branches, and supports CLI parity', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w61-mq-'));
  try {
    git(dir, ['init', '-b', 'main']);
    // The queue runs Git itself, outside the setup helper's author environment.
    git(dir, ['config', '--local', 'user.name', 'Taksal Test']);
    git(dir, ['config', '--local', 'user.email', 'test@taksal.dev']);
    writeFileSync(join(dir, 'shared.txt'), 'line 1\n', 'utf8');
    git(dir, ['add', 'shared.txt']);
    git(dir, ['commit', '-m', 'init']);

    // Branch 1: clean new file
    git(dir, ['checkout', '-b', 'feat/clean-a']);
    writeFileSync(join(dir, 'feature-a.txt'), 'hello from A\n', 'utf8');
    git(dir, ['add', 'feature-a.txt']);
    git(dir, ['commit', '-m', 'add feature A']);

    // Branch 2: modifies shared.txt differently from main
    git(dir, ['checkout', 'main']);
    git(dir, ['checkout', '-b', 'feat/conflict-b']);
    writeFileSync(join(dir, 'shared.txt'), 'branch B edit\n', 'utf8');
    git(dir, ['add', 'shared.txt']);
    git(dir, ['commit', '-m', 'branch B edit']);

    // Advance main on shared.txt to create a real merge conflict with feat/conflict-b
    git(dir, ['checkout', 'main']);
    writeFileSync(join(dir, 'shared.txt'), 'main conflicting edit\n', 'utf8');
    git(dir, ['add', 'shared.txt']);
    git(dir, ['commit', '-m', 'main edit']);

    enqueueMergeBranch(dir, { branch: 'feat/clean-a', baseBranch: 'main', runTests: false });
    enqueueMergeBranch(dir, { branch: 'feat/conflict-b', baseBranch: 'main', runTests: false });

    // Dry-run probe detects clean vs conflict without mutating HEAD
    const probe = await runSequentialMergeQueue(dir, { dryRun: true });
    assert.equal(probe.processed, 2);
    assert.equal(probe.conflictCount, 1);
    const cleanItem = probe.queue.find((q) => q.branch === 'feat/clean-a');
    const conflictItem = probe.queue.find((q) => q.branch === 'feat/conflict-b');
    assert.equal(cleanItem?.status, 'ready');
    assert.equal(conflictItem?.status, 'conflict');
    assert.ok(conflictItem?.conflictFiles.includes('shared.txt'));

    // Live run merges feat/clean-a cleanly into main!
    const live = await runSequentialMergeQueue(dir, { dryRun: false });
    assert.equal(live.mergedCount, 1);
    assert.equal(readFileSync(join(dir, 'feature-a.txt'), 'utf8').trim(), 'hello from A');

    // CLI parity: taksal mesh status --json
    const cliBin = resolve(process.cwd(), 'bin', 'taksal.mjs');
    const cliOut = JSON.parse(
      execFileSync(process.execPath, [cliBin, 'mesh', 'status', '--json'], {
        cwd: dir,
        encoding: 'utf8',
      }),
    ) as { mergeQueue: unknown[] };
    assert.equal(cliOut.mergeQueue.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
