/**
 * Wave 67 Regression Tests:
 * - Last-mile wiring for Kanban sandboxMode ('host' | 'docker' | 'ssh') in worklistRunner
 * - `@codebase` semantic auto-pack ranking & `@spec` Living Spec prompt injection
 * - Inline Tab completion structural & symbol-index edge cases
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { searchCodebaseSemantic } from '../server/codeIndex.ts';
import { suggestInlineTabCompletion } from '../server/inlineComplete.ts';
import { buildLivingSpecPromptBlock, saveLivingSpec } from '../server/livingSpec.ts';
import { enqueueWorklistTask } from '../server/worklist.ts';
import { runAutonomousWorklistBatch } from '../server/worklistRunner.ts';

test('Wave 67.1: worklistRunner accepts host | docker | ssh sandboxMode with clean fallback when offline', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w67-wl-'));
  try {
    enqueueWorklistTask(repo, {
      title: 'Verify sandbox fallback',
      prompt: 'Run quick verification',
      source: 'manual',
    });
    const report = await runAutonomousWorklistBatch(repo, 'demo-repo', {
      maxTasks: 1,
      autoRunTests: true,
      sandboxMode: 'ssh',
      remoteRunnerName: 'nonexistent-vm',
      runTests: async () => ({ ok: true, summary: '1/1 passed' }),
    });
    assert.equal(report.completedCount, 1);
    assert.equal(report.failedCount, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 67.2: @codebase semantic auto-pack and @spec living spec context generation', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w67-ctx-'));
  try {
    mkdirSync(join(repo, 'src'), { recursive: true });
    writeFileSync(
      join(repo, 'src/rateLimiter.ts'),
      `/** Token-bucket HTTP rate limiter per tenant. */\nexport function enforceTenantRateLimit(tenantId: string): boolean { return Boolean(tenantId); }\n`,
      'utf8',
    );
    saveLivingSpec(repo, {
      title: 'Rate Limiting Rollout',
      goal: 'Protect all public endpoints with 120 req/min token buckets.',
      contracts: ['enforceTenantRateLimit(tenantId: string): boolean'],
      checklist: [{ id: 'c1', text: 'Wire middleware into routes', done: false }],
    });

    const sem = searchCodebaseSemantic(repo, 'tenant rate limiter token bucket', { limit: 3 });
    assert.equal(sem.results[0]?.path, 'src/rateLimiter.ts');

    const specBlock = buildLivingSpecPromptBlock(repo);
    assert.ok(specBlock);
    assert.match(specBlock, /Rate Limiting Rollout/);

    const comp = suggestInlineTabCompletion({
      repoRoot: repo,
      filePath: 'src/app.ts',
      content: 'const allowed = enforceTen',
      cursorOffset: 'const allowed = enforceTen'.length,
    });
    assert.equal(comp.ok, true);
    assert.equal(comp.insertText, 'antRateLimit()');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
