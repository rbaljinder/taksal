/**
 * Wave 65 Regression Tests:
 * - Living Shared Spec (`.taksal/spec.md` + `.taksal/spec-state.json`): save, contract append,
 *   acceptance checklist add/toggle, Markdown twin sync, and `beforeTurn` prompt block
 * - Multiplayer Collaborative Thread Steering (`.taksal/steering.json`): secret redaction,
 *   per-session filtering, `beforeTurn` consumption & one-shot delivery
 * - Headless CLI parity (`taksal spec init|add-check|check|contract|show --json`)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  addLivingSpecChecklistItem,
  appendLivingSpecContract,
  buildLivingSpecPromptBlock,
  loadLivingSpec,
  saveLivingSpec,
  toggleLivingSpecChecklistItem,
} from '../server/livingSpec.ts';
import {
  acknowledgeSteeringNote,
  consumePendingSteeringBlock,
  listSessionSteeringNotes,
  postCollaborativeSteeringNote,
} from '../server/multiplayerSteering.ts';

test('Wave 65.1: Living Shared Spec syncs .taksal/spec.md, contracts, checklist & beforeTurn prompt block', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w65-spec-'));
  try {
    const init = saveLivingSpec(repo, {
      title: 'Checkout v2 Migration',
      goal: 'Ship idempotent checkout API with zero downtime.',
      updatedBy: 'lead',
    });
    assert.equal(init.spec.title, 'Checkout v2 Migration');
    assert.ok(existsSync(join(repo, '.taksal/spec.md')));
    assert.match(readFileSync(join(repo, '.taksal/spec.md'), 'utf8'), /# Checkout v2 Migration/);

    appendLivingSpecContract(repo, 'POST /api/v2/checkout returns { orderId, status }', 'backend-agent');
    const c1 = addLivingSpecChecklistItem(repo, 'Add idempotency key column', 'backend-agent');
    const c2 = addLivingSpecChecklistItem(repo, 'Wire Stripe webhook retry test', 'qa-agent');

    const toggled = toggleLivingSpecChecklistItem(repo, c1.added.id, true, 'backend-agent');
    assert.equal(toggled.found, true);

    const md = readFileSync(join(repo, '.taksal/spec.md'), 'utf8');
    assert.match(md, /- \[x\] Add idempotency key column/);
    assert.match(md, /- \[ \] Wire Stripe webhook retry test/);
    assert.match(md, /POST \/api\/v2\/checkout/);

    const promptBlock = buildLivingSpecPromptBlock(repo);
    assert.ok(promptBlock);
    assert.match(promptBlock, /1\/2 done/);
    assert.match(promptBlock, new RegExp(c2.added.id));
    assert.doesNotMatch(promptBlock, new RegExp(c1.added.id));
    assert.equal(loadLivingSpec(repo).exists, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 65.2: Multiplayer Collaborative Steering redacts secrets & delivers pending notes once', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w65-steer-'));
  try {
    const n1 = postCollaborativeSteeringNote(repo, {
      sessionId: 7,
      author: 'alice',
      kind: 'constraint',
      body: 'Do not use token sk-ant-api03-1234567890abcdef1234567890abcdef in fixture tests.',
    });
    assert.doesNotMatch(n1.created.body, /sk-ant-api03-1234567890/);
    assert.match(n1.created.body, /REDACTED/i);

    const n2 = postCollaborativeSteeringNote(repo, {
      sessionId: 7,
      author: 'bob',
      kind: 'steer',
      body: 'Keep diff under 120 lines and add a light-mode check.',
    });
    postCollaborativeSteeringNote(repo, {
      sessionId: 99,
      author: 'carol',
      kind: 'steer',
      body: 'Other session note',
    });

    assert.equal(listSessionSteeringNotes(repo, 7, { pendingOnly: true }).length, 2);

    const ack = acknowledgeSteeringNote(repo, n2.created.id);
    assert.equal(ack.acknowledged, true);
    assert.equal(listSessionSteeringNotes(repo, 7, { pendingOnly: true }).length, 1);

    const block1 = consumePendingSteeringBlock(repo, 7);
    assert.ok(block1);
    assert.match(block1, /MULTIPLAYER CO-REVIEWER STEERING NOTES/);
    assert.match(block1, /@alice/);
    // Second call returns null because pending notes were consumed
    assert.equal(consumePendingSteeringBlock(repo, 7), null);
    // Session 99 still has its pending note untouched
    assert.equal(listSessionSteeringNotes(repo, 99, { pendingOnly: true }).length, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 65.3: taksal spec headless CLI --json parity', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w65-cli-'));
  const binPath = resolve('bin/taksal.mjs');
  try {
    execFileSync(process.execPath, [binPath, 'spec', 'init', 'Ship billing API', '--title', 'Billing Spec', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    execFileSync(process.execPath, [binPath, 'spec', 'contract', 'GET /v1/invoices -> Invoice[]', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const addRaw = execFileSync(process.execPath, [binPath, 'spec', 'add-check', 'Verify invoice pagination', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const added = JSON.parse(addRaw) as { added: { id: string } };
    execFileSync(process.execPath, [binPath, 'spec', 'check', added.added.id, '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const showRaw = execFileSync(process.execPath, [binPath, 'spec', 'show', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const shown = JSON.parse(showRaw) as { exists: boolean; spec: { title: string; contracts: string[]; checklist: { done: boolean }[] } };
    assert.equal(shown.exists, true);
    assert.equal(shown.spec.title, 'Billing Spec');
    assert.equal(shown.spec.contracts.length, 1);
    assert.equal(shown.spec.checklist[0]?.done, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
