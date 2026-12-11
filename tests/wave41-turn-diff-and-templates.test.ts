/**
 * Unit tests for Wave 41 — Per-Turn Checkpoint Diff, Multi-Agent Diff Overlap Matrix,
 * and Reusable Prompt Templates Library (`tests/wave41-turn-diff-and-templates.test.ts`).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildMultiAgentOverlapMatrix,
  expandPromptTemplateClient,
} from '../pages/workbench/dailyWorkflowHelpers.ts';
import {
  captureWorktreeCheckpoint,
  inspectWorktreeCheckpointDiff,
} from '../server/checkpoints.ts';
import {
  discoverPromptTemplates,
  expandPromptTemplate,
  sanitizeTemplateSlug,
  saveWorkspacePromptTemplate,
} from '../server/promptTemplates.ts';

function createTempGitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w41-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@taksal.dev'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Taksal Test'], { cwd: dir });
  writeFileSync(join(dir, 'app.ts'), 'export const v = 1;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-qm', 'init'], { cwd: dir });
  return dir;
}

test('Wave 41.1: inspectWorktreeCheckpointDiff scopes exact patch delta for a turn', async () => {
  const dir = createTempGitRepo();
  try {
    const cp1 = await captureWorktreeCheckpoint({
      worktreePath: dir,
      sessionId: 41,
      turnNumber: 1,
      label: 'Before turn 1',
    });
    assert.ok(cp1, 'expected initial turn checkpoint');

    // Simulate agent turn 1 edit
    writeFileSync(join(dir, 'app.ts'), 'export const v = 2;\nexport const ok = true;\n', 'utf8');

    const cp2 = await captureWorktreeCheckpoint({
      worktreePath: dir,
      sessionId: 41,
      turnNumber: 2,
      label: 'Before turn 2',
    });
    assert.ok(cp2, 'expected second turn checkpoint');

    // Simulate agent turn 2 edit to a different file
    writeFileSync(join(dir, 'extra.ts'), 'export const extra = 42;\n', 'utf8');

    const turn1Diff = await inspectWorktreeCheckpointDiff({
      worktreePath: dir,
      sessionId: 41,
      checkpointId: cp1.id,
    });
    assert.equal(turn1Diff.ok, true);
    assert.deepEqual(turn1Diff.files, ['app.ts']);
    assert.equal(turn1Diff.insertions, 2);
    assert.equal(turn1Diff.deletions, 1);
    assert.match(turn1Diff.patch, /\+export const ok = true;/);
    assert.equal(turn1Diff.undoCheckpointId, cp1.id);

    const turn2Diff = await inspectWorktreeCheckpointDiff({
      worktreePath: dir,
      sessionId: 41,
      checkpointId: cp2.id,
    });
    assert.equal(turn2Diff.ok, true);
    assert.deepEqual(turn2Diff.files, ['extra.ts']);
    assert.match(turn2Diff.patch, /\+export const extra = 42;/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 41.2: buildMultiAgentOverlapMatrix highlights contested files first', () => {
  const rows = buildMultiAgentOverlapMatrix({
    10: ['src/auth.ts', 'src/routes.ts'],
    11: ['src/routes.ts', 'src/ui.tsx'],
    12: ['src/routes.ts', 'src/auth.ts'],
  });
  assert.equal(rows.length, 3);
  assert.equal(rows[0]!.file, 'src/routes.ts');
  assert.equal(rows[0]!.contested, true);
  assert.deepEqual(rows[0]!.sessionIds, [10, 11, 12]);
  assert.equal(rows[1]!.file, 'src/auth.ts');
  assert.equal(rows[1]!.contested, true);
  assert.equal(rows[2]!.file, 'src/ui.tsx');
  assert.equal(rows[2]!.contested, false);
});

test('Wave 41.3: prompt templates discovery, save, slug sanitization & variable expansion', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-tpl-'));
  try {
    assert.equal(sanitizeTemplateSlug('/My Fancy Prompt!!'), 'my-fancy-prompt');
    const saved = saveWorkspacePromptTemplate({
      repoPath: dir,
      name: 'Release Audit',
      description: 'Verify changelog and build before tag',
      body: 'Audit {{file}} on {{branch}} in {{repo}} before releasing.',
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.slug, 'release-audit');
    assert.equal(saved.filePath, '.taksal/prompts/release-audit.md');

    const discovered = discoverPromptTemplates(dir);
    assert.ok(discovered.some((t) => t.slug === 'review-pr' && t.source === 'builtin'));
    const custom = discovered.find((t) => t.slug === 'release-audit');
    assert.ok(custom, 'expected custom workspace template');
    assert.equal(custom.source, 'workspace');
    assert.equal(custom.description, 'Verify changelog and build before tag');

    const expandedServer = expandPromptTemplate(custom.body, {
      file: 'server/github.ts',
      branch: 'feat/pr-review',
      repo: 'Taksal',
    });
    const expandedClient = expandPromptTemplateClient(custom.body, {
      file: 'server/github.ts',
      branch: 'feat/pr-review',
      repo: 'Taksal',
    });
    assert.equal(expandedServer, 'Audit server/github.ts on feat/pr-review in Taksal before releasing.');
    assert.equal(expandedClient, expandedServer);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
