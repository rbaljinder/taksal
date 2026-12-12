import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validateImageAttachment, verifyAttachmentMagicBytes } from '../pages/workbenchHelpers.ts';
import { probeDeployReadiness } from '../server/doctor.ts';
import { saveRepoPermissionPolicy } from '../server/permissions.ts';
import { subscribeWorkspaceTerminal } from '../server/terminalRunner.ts';
import { runWorktreeTests } from '../server/testRunner.ts';
import { enqueueWorklistTask, loadWorklistTasks } from '../server/worklist.ts';
import { evaluateWorklistTaskGuardrails, runAutonomousWorklistBatch } from '../server/worklistRunner.ts';

test('Wave 51: multimodal attachment validator accepts PNG and PDF with magic-byte verification', () => {
  const pdfOk = validateImageAttachment({ name: 'spec-v2.pdf', mimeType: 'application/pdf', sizeBytes: 120_000 });
  assert.equal(pdfOk.ok, true);
  assert.equal(pdfOk.safeName, 'spec-v2.pdf');

  const pngMagic = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64')}`;
  assert.equal(verifyAttachmentMagicBytes(pngMagic, 'image/png'), true);
  assert.equal(verifyAttachmentMagicBytes(pngMagic, 'application/pdf'), false);

  const pdfMagic = `data:application/pdf;base64,${Buffer.from('%PDF-1.7\n1 0 obj').toString('base64')}`;
  assert.equal(verifyAttachmentMagicBytes(pdfMagic, 'application/pdf'), true);
  assert.equal(verifyAttachmentMagicBytes('data:application/pdf;base64,aGVsbG8=', 'application/pdf'), false);
});

test('Wave 51: Mistri 1.11.0 deploy readiness probes Fly.io, Kubernetes, and deploy verify --local', async () => {
  const report = await probeDeployReadiness(process.cwd());
  assert.ok(report.totalCount >= 5);
  const flyK8s = report.checks.find((c) => c.id === 'fly-k8s-targets');
  assert.ok(flyK8s, 'expected Fly.io/Kubernetes target check');
  const verifyCheck = report.checks.find((c) => c.id === 'mistri-manifest');
  assert.match(verifyCheck?.hint ?? '', /mistri deploy verify --local/);
});

test('Wave 53: streaming worktree test runner emits live SSE start/chunk/done events', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-stream-test-'));
  try {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'stream-demo', scripts: { test: 'node --test' } }),
      'utf8',
    );
    writeFileSync(
      join(dir, 'demo.test.mjs'),
      `import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('streams cleanly', () => { assert.equal(2 + 2, 4); });\n`,
      'utf8',
    );
    const seenTypes: string[] = [];
    const unsub = subscribeWorkspaceTerminal(9953, (ev) => {
      seenTypes.push(ev.type);
    });
    const report = await runWorktreeTests(dir, { targetFile: 'demo.test.mjs', workspaceId: 9953 });
    unsub();
    assert.equal(report.ok, true);
    assert.ok(seenTypes.includes('start'), 'expected SSE start event');
    assert.ok(seenTypes.includes('done'), 'expected SSE done event');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 53: autonomous worklist batch runner enforces deny guardrails, spend cap, and auto-tests', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-worklist-runner-'));
  try {
    saveRepoPermissionPolicy(dir, {
      allowCommands: ['npm test'],
      askCommands: [],
      denyCommands: ['git push --force*'],
      denyPaths: ['.env'],
    });
    enqueueWorklistTask(dir, { title: 'Safe task', prompt: 'Add retry helper and run `npm test`' });
    enqueueWorklistTask(dir, { title: 'Blocked task', prompt: 'Force push with `git push --force origin main`' });
    enqueueWorklistTask(dir, { title: 'Budget-paused task', prompt: 'Write docs update' });

    const blockedCheck = evaluateWorklistTaskGuardrails(dir, {
      title: 'Blocked',
      prompt: 'Run `git push --force origin main`',
    });
    assert.equal(blockedCheck.ok, false);
    assert.equal(blockedCheck.status, 'denied');

    const report = await runAutonomousWorklistBatch(dir, 'demo-repo', {
      maxTasks: 3,
      autoRunTests: true,
      dailyUsdCap: 1.0,
      currentSpendUsd: 0.5,
      executeTask: async (t) => ({ ok: true, summary: `Executed ${t.title}`, costUsd: 0.6 }),
      runTests: async () => ({ ok: true, summary: '4 passed' }),
    });

    assert.equal(report.processedCount, 3);
    assert.equal(report.completedCount, 1);
    assert.equal(report.failedCount, 1);
    assert.equal(report.pausedBudgetCount, 1);

    const saved = loadWorklistTasks(dir);
    assert.equal(saved[0]!.status, 'completed');
    assert.match(saved[0]!.summary ?? '', /Tests: 4 passed/);
    assert.equal(saved[1]!.status, 'failed');
    assert.match(saved[1]!.summary ?? '', /permissions\.json/);
    assert.equal(saved[2]!.status, 'paused_budget');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
