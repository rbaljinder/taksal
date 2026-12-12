import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import {
  extractBoundedPdfText,
  listKnowledgeDocs,
  removeKnowledgeDoc,
  sanitizeKnowledgeFilename,
  saveKnowledgeDoc,
  searchKnowledgeDocs,
} from '../server/knowledgeBase.ts';
import { enqueueWorklistTask, loadWorklistTasks } from '../server/worklist.ts';
import { buildWorklistBranchName, runAutonomousWorklistBatch } from '../server/worklistRunner.ts';

test('Wave 55.2: Workspace Knowledge Base stores .md and FlateDecode .pdf docs and returns numbered citations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-kb-'));
  try {
    const bad = sanitizeKnowledgeFilename('../evil.exe');
    assert.equal(bad.ok, false);

    const savedMd = saveKnowledgeDoc(dir, {
      filename: 'architecture-rfc.md',
      textContent: '# Payment Failover RFC\nUse exponential backoff with idempotency keys for Stripe retries.',
    });
    assert.equal(savedMd.saved.filename, 'architecture-rfc.md');
    assert.ok(savedMd.saved.charsExtracted > 20);

    // Build a valid minimal PDF containing a FlateDecode compressed text stream
    const compressed = deflateSync(Buffer.from('BT (Zero-downtime Postgres migration checklist) Tj ET', 'latin1'));
    const pdfBuf = Buffer.concat([
      Buffer.from('%PDF-1.7\n1 0 obj\n<< /Length ' + compressed.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'),
      compressed,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    const extracted = extractBoundedPdfText(pdfBuf);
    assert.match(extracted, /Zero-downtime Postgres migration checklist/);

    saveKnowledgeDoc(dir, {
      filename: 'migration-guide.pdf',
      base64Content: pdfBuf.toString('base64'),
    });

    const docs = listKnowledgeDocs(dir);
    assert.equal(docs.length, 2);

    const citations = searchKnowledgeDocs(dir, 'postgres migration backoff');
    assert.equal(citations.length, 2);
    assert.equal(citations[0]!.index, 1);
    assert.match(citations[0]!.citationTag, /^\[1\] \.taksal\/knowledge\//);

    const remaining = removeKnowledgeDoc(dir, 'architecture-rfc.md');
    assert.equal(remaining.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 56: autonomous worklist factory retries failing tests automatically and opens Draft PRs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-wl-factory-'));
  try {
    const { created } = enqueueWorklistTask(dir, {
      title: 'Add webhook retry backoff',
      prompt: 'Implement bounded retry backoff for webhook delivery.',
    });
    assert.match(buildWorklistBranchName(created), /^taksal\/add-webhook-retry-backoff-/);

    const retryPromptsSeen: string[] = [];
    const report = await runAutonomousWorklistBatch(dir, 'taksal-core', {
      maxTasks: 2,
      autoRunTests: true,
      maxTestRetries: 2,
      executeTask: async (_task, ctx) => {
        if (ctx.retryFixPrompt) retryPromptsSeen.push(ctx.retryFixPrompt);
        return { ok: true, summary: `Turn attempt ${ctx.attempt}`, costUsd: 0.05 };
      },
      runTests: async (ctx) =>
        ctx.attempt === 1
          ? { ok: false, summary: '1 failed', command: 'npm test', failureExcerpt: 'AssertionError: expected 3 got 2' }
          : { ok: true, summary: '12 passed' },
      onCreateDraftPr: async (_task, ctx) => ({
        prUrl: `https://github.com/rbaljinder/taksal/pull/999`,
        note: `Opened for ${ctx.branch}`,
      }),
    });

    assert.equal(report.completedCount, 1);
    assert.equal(report.failedCount, 0);
    assert.equal(report.outcomes[0]!.attempts, 2);
    assert.equal(report.outcomes[0]!.prUrl, 'https://github.com/rbaljinder/taksal/pull/999');
    assert.equal(retryPromptsSeen.length, 1);
    assert.match(retryPromptsSeen[0]!, /AssertionError: expected 3 got 2/);

    const persisted = loadWorklistTasks(dir);
    assert.equal(persisted[0]!.status, 'completed');
    assert.equal(persisted[0]!.attempts, 2);
    assert.equal(persisted[0]!.prUrl, 'https://github.com/rbaljinder/taksal/pull/999');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 56: taksal worklist CLI add/list/run works standalone in --json mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-wl-cli-'));
  const cli = resolve(process.cwd(), 'bin/taksal.mjs');
  try {
    const addOut = JSON.parse(
      execFileSync(process.execPath, [cli, 'worklist', 'add', 'Document retry semantics', '--title', 'Docs task', '--json'], {
        cwd: dir,
        encoding: 'utf8',
      }),
    ) as { created: { id: string; title: string }; all: unknown[] };
    assert.equal(addOut.created.title, 'Docs task');
    assert.equal(addOut.all.length, 1);

    const runOut = JSON.parse(
      execFileSync(process.execPath, [cli, 'worklist', 'run', '--no-tests', '--json'], {
        cwd: dir,
        encoding: 'utf8',
      }),
    ) as { completedCount: number; processedCount: number };
    assert.equal(runOut.processedCount, 1);
    assert.equal(runOut.completedCount, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
