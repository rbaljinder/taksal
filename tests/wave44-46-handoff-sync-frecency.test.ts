/**
 * Unit tests for Waves 44–46:
 * - Session Handoff Brief & `.taksal-handoff.md` file writer (Wave 44.1)
 * - Per-Hunk AI Actions (`Explain` / `Test`) prompt builder (Wave 44.2)
 * - Related-Import Context Pinning resolver (Wave 44.3)
 * - Deploy Readiness probe (Wave 45.4)
 * - Frecency Command Palette ranking (Wave 46.1)
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildSessionHandoffBrief, writeSessionHandoffFile } from '../server/handoff.ts';
import { probeDeployReadiness } from '../server/doctor.ts';
import {
  buildHunkAiPrompt,
  extractRelatedImportPaths,
  rankPaletteItems,
} from '../pages/workbench/dailyWorkflowHelpers.ts';

test('Wave 44.1: buildSessionHandoffBrief & writeSessionHandoffFile distill turns and write .taksal-handoff.md safely', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w44-handoff-'));
  try {
    const brief = buildSessionHandoffBrief({
      sessionTitle: 'Refactor rate limiter',
      branch: 'feat/rate-limiter',
      baseBranch: 'main',
      repoName: 'taksal',
      messages: [
        { role: 'user', content: 'Implement sliding-window rate limiter in server/rateLimit.ts' },
        { role: 'assistant', content: 'Added token bucket + sliding window store and verified tests.' },
        { role: 'user', content: 'Add burst cap telemetry to metrics.' },
        { role: 'assistant', content: 'Exposed burst cap counter in server/metrics.ts.' },
      ],
      changedFiles: ['server/rateLimit.ts', 'server/metrics.ts'],
      insertions: 92,
      deletions: 14,
      verifySummary: 'passed: 4/4 checks green',
      openCommentsCount: 1,
    });

    assert.equal(brief.distilledTurns, 2);
    assert.match(brief.markdown, /# Session Handoff Brief — Refactor rate limiter/);
    assert.match(brief.markdown, /`feat\/rate-limiter` → `main`/);
    assert.match(brief.markdown, /`server\/rateLimit\.ts`/);
    assert.match(brief.markdown, /passed: 4\/4 checks green/);

    const written = writeSessionHandoffFile(dir, {
      sessionTitle: 'Refactor rate limiter',
      branch: 'feat/rate-limiter',
      baseBranch: 'main',
      repoName: 'taksal',
      messages: [{ role: 'user', content: 'Ship it' }],
      changedFiles: ['server/rateLimit.ts'],
      insertions: 10,
      deletions: 2,
    });

    assert.equal(written.writtenToDisk, true);
    assert.equal(written.filePath, '.taksal-handoff.md');
    const diskPath = join(dir, '.taksal-handoff.md');
    assert.equal(existsSync(diskPath), true);
    assert.equal(readFileSync(diskPath, 'utf8'), written.markdown);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 44.2 & 44.3: buildHunkAiPrompt formats explain/test prompts and extractRelatedImportPaths resolves local imports', () => {
  const explainPrompt = buildHunkAiPrompt('explain', {
    file: 'server/handoff.ts',
    startLine: 10,
    header: '@@ -10,4 +10,9 @@ export function writeSessionHandoffFile',
    patch: '+writeFileSync(abs, markdown, "utf8");',
  });
  assert.match(explainPrompt, /Explain this specific hunk in `server\/handoff\.ts:10`/);
  assert.match(explainPrompt, /writeFileSync/);

  const testPrompt = buildHunkAiPrompt('test', {
    file: 'server/handoff.ts',
    startLine: 10,
    header: '@@ -10,4 +10,9 @@',
    patch: '+return { writtenToDisk: true };',
  });
  assert.match(testPrompt, /Write a focused unit test covering this exact hunk/);

  const source = [
    "import { useState } from 'react';",
    "import { UiIcon } from './uiPrimitives.tsx';",
    "import { buildHunkAiPrompt } from './dailyWorkflowHelpers';",
    "import { formatTokens } from '../workbenchHelpers';",
  ].join('\n');

  const repoFiles = [
    'pages/workbench/ComposerDock.tsx',
    'pages/workbench/uiPrimitives.tsx',
    'pages/workbench/dailyWorkflowHelpers.ts',
    'pages/workbenchHelpers.ts',
    'server/agent.ts',
  ];

  const related = extractRelatedImportPaths(source, 'pages/workbench/ComposerDock.tsx', repoFiles, 5);
  assert.deepEqual(related, [
    'pages/workbench/uiPrimitives.tsx',
    'pages/workbench/dailyWorkflowHelpers.ts',
    'pages/workbenchHelpers.ts',
  ]);
});

test('Wave 45.4 & 46.1: probeDeployReadiness inspects target workspace and rankPaletteItems promotes frecency hits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w45-deploy-'));
  try {
    writeFileSync(join(dir, 'mistri.json'), '{"id":"taksal"}\n', 'utf8');
    const report = await probeDeployReadiness(dir);
    assert.equal(report.totalCount, 4);
    const manifestCheck = report.checks.find((c) => c.id === 'mistri-manifest');
    const distCheck = report.checks.find((c) => c.id === 'dist-bundle');
    assert.equal(manifestCheck?.ok, true);
    assert.equal(distCheck?.ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const now = Date.now();
  const items = [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
    { id: 'c', label: 'Gamma' },
  ];
  const ranked = rankPaletteItems(
    items,
    {
      c: { count: 5, lastMs: now - 1000 },
      b: { count: 1, lastMs: now - 5000 },
    },
    now,
  );
  assert.deepEqual(
    ranked.map((x) => x.id),
    ['c', 'b', 'a'],
  );
});
