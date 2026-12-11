/**
 * Unit tests for Waves 48–50:
 * - Repo-native `.taksal/permissions.json` rules engine (Wave 48.2)
 * - Autonomous Task Worklist queue & digest (Wave 48.3)
 * - Auto-detected Interactive Test Runner & failure parser (Wave 49.2)
 * - Engineering Digest Markdown & CSV generator (Wave 50.3)
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildEngineeringDigest } from '../server/digest.ts';
import {
  DEFAULT_REPO_PERMISSION_POLICY,
  evaluateCommandPermission,
  evaluatePathPermission,
  loadRepoPermissionPolicy,
  saveRepoPermissionPolicy,
} from '../server/permissions.ts';
import {
  buildFixFailingTestPrompt,
  detectWorkspaceTestRunner,
  parseTestOutputCases,
  runWorktreeTests,
} from '../server/testRunner.ts';
import {
  buildWorklistDigestMarkdown,
  enqueueWorklistTask,
  loadWorklistTasks,
  removeWorklistTask,
  updateWorklistTaskStatus,
} from '../server/worklist.ts';

test('Wave 48.2: repo permission rules evaluate deny > ask > allow and persist .taksal/permissions.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w48-perms-'));
  try {
    const initial = loadRepoPermissionPolicy(dir);
    assert.equal(initial.existsOnDisk, false);
    assert.equal(evaluateCommandPermission(initial.policy, 'git status --short').decision, 'allow');
    assert.equal(evaluateCommandPermission(initial.policy, 'git push origin main').decision, 'ask');
    assert.equal(evaluateCommandPermission(initial.policy, 'rm -rf /tmp/foo').decision, 'ask');
    assert.equal(evaluateCommandPermission(initial.policy, 'sudo rm -rf /').decision, 'deny');
    assert.equal(evaluatePathPermission(initial.policy, '.env.production').decision, 'deny');
    assert.equal(evaluatePathPermission(initial.policy, 'server/agent.ts').decision, 'allow');

    const saved = saveRepoPermissionPolicy(dir, {
      allowCommands: [...DEFAULT_REPO_PERMISSION_POLICY.allowCommands, 'pnpm test*'],
    });
    assert.ok(existsSync(join(dir, '.taksal', 'permissions.json')));
    assert.equal(evaluateCommandPermission(saved, 'pnpm test --filter api').decision, 'allow');

    const reloaded = loadRepoPermissionPolicy(dir);
    assert.equal(reloaded.existsOnDisk, true);
    assert.equal(evaluateCommandPermission(reloaded.policy, 'pnpm test --filter api').decision, 'allow');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 48.3: Autonomous Task Worklist persists queued/running/completed tasks and builds digest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w48-worklist-'));
  try {
    assert.deepEqual(loadWorklistTasks(dir), []);
    const { created, all } = enqueueWorklistTask(dir, {
      title: 'Add webhook backoff',
      prompt: 'Implement exponential backoff on 5xx responses with unit tests.',
      branch: 'feat/webhook-backoff',
    });
    assert.equal(all.length, 1);
    assert.equal(created.status, 'queued');

    const updated = updateWorklistTaskStatus(dir, created.id, {
      status: 'completed',
      summary: 'Implemented jittered backoff and 4 unit tests pass.',
    });
    assert.equal(updated[0]?.status, 'completed');

    const digest = buildWorklistDigestMarkdown('taksal-core', updated);
    assert.match(digest, /Completed:\*\* 1/);
    assert.match(digest, /Add webhook backoff/);

    const afterRemove = removeWorklistTask(dir, created.id);
    assert.equal(afterRemove.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 49.2: testRunner detects framework, parses TAP/spec cases, runs real node test, and builds fix prompt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w49-tests-'));
  try {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'sample', scripts: { test: 'node --test' } }),
      'utf8',
    );
    writeFileSync(
      join(dir, 'math.test.mjs'),
      "import test from 'node:test'; import assert from 'node:assert/strict'; test('adds cleanly', () => assert.equal(2 + 2, 4));\n",
      'utf8',
    );

    const detected = detectWorkspaceTestRunner(dir);
    assert.equal(detected.framework, 'node-test');

    const report = await runWorktreeTests(dir, { targetFile: 'math.test.mjs' });
    assert.equal(report.ok, true);
    assert.equal(report.failedCount, 0);
    assert.ok(report.passedCount >= 1);

    const parsed = parseTestOutputCases('✔ alpha (12ms)\n✖ beta (4ms)\n--- PASS: TestGo (0.02s)\n');
    assert.equal(parsed.length, 3);
    assert.equal(parsed[1]?.status, 'failed');

    const fixPrompt = buildFixFailingTestPrompt({
      command: 'node --test math.test.mjs',
      failedTestName: 'beta',
      failureExcerpt: 'AssertionError: expected 5 to equal 4',
    });
    assert.match(fixPrompt, /Fix the failing test `beta`/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 50.3: buildEngineeringDigest summarizes sessions, PRs, verify pass rate, and exports Markdown + CSV', () => {
  const digest = buildEngineeringDigest({
    windowDays: 7,
    generatedAtIso: '2026-12-11T23:00:00.000Z',
    sessions: [
      { title: 'PR review', status: 'completed', tokensUsed: 12_000, cachedTokens: 6_000, estimatedCostUsd: 0.08 },
      { title: 'Fix CI', status: 'idle', tokensUsed: 8_000, cachedTokens: 2_000, estimatedCostUsd: 0.04 },
    ],
    prs: [
      { repoSlug: 'rbaljinder/taksal', prNumber: 12, title: 'Wave 48', state: 'merged', ciStatus: 'passing' },
      { repoSlug: 'rbaljinder/taksal', prNumber: 15, title: 'Wave 49', state: 'open', ciStatus: 'passing' },
    ],
    verifications: [
      { status: 'passed', passedChecks: 4, totalChecks: 4 },
      { status: 'failed', passedChecks: 3, totalChecks: 4 },
    ],
  });

  assert.equal(digest.totalSessions, 2);
  assert.equal(digest.mergedPrs, 1);
  assert.equal(digest.openPrs, 1);
  assert.equal(digest.cacheHitPct, 40);
  assert.equal(digest.verifyPassRatePct, 50);
  assert.match(digest.markdown, /Taksal Engineering Digest \(Last 7d\)/);
  assert.match(digest.csv, /verify_pass_rate_pct,50/);
});
