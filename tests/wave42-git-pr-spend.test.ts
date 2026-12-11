/**
 * Unit tests for Wave 42 — Interactive Branch & Stash Ops, Base-Branch Drift + Rebase,
 * and Daily/Per-Repo Spend Cap Alerts (`tests/wave42-git-pr-spend.test.ts`).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_SPEND_CAP_POLICY,
  evaluateSpendBudget,
  normalizeSpendCapPolicy,
} from '../server/budgetTracker.ts';
import {
  inspectWorktreeBranchStash,
  runWorktreeBranchStashOp,
} from '../server/worktree.ts';

function initRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w42-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@taksal.dev'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Taksal Test'], { cwd: dir });
  writeFileSync(join(dir, 'index.ts'), 'export const step = 1;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-qm', 'initial commit'], { cwd: dir });
  return dir;
}

test('Wave 42.2 & 42.3: branch switch/create, stash push/show/pop, drift detection & rebase', async () => {
  const dir = initRepo();
  try {
    // Create feature branch via runWorktreeBranchStashOp
    const created = await runWorktreeBranchStashOp(dir, {
      op: 'create_branch',
      branchName: 'feat/w42',
      baseBranch: 'main',
    });
    assert.equal(created.ok, true);
    assert.equal(created.snapshot.currentBranch, 'feat/w42');
    assert.ok(created.snapshot.branches.some((b) => b.name === 'feat/w42' && b.isCurrent));

    // Modify file, stash WIP, preview stash diff, then pop it back
    writeFileSync(join(dir, 'wip.ts'), 'export const wip = true;\n', 'utf8');
    const stashed = await runWorktreeBranchStashOp(dir, {
      op: 'stash_push',
      message: 'save wip file',
      baseBranch: 'main',
    });
    assert.equal(stashed.ok, true);
    assert.equal(stashed.snapshot.stashes.length, 1);

    const shown = await runWorktreeBranchStashOp(dir, {
      op: 'stash_show',
      stashRef: 'stash@{0}',
      baseBranch: 'main',
    });
    assert.equal(shown.ok, true);

    const popped = await runWorktreeBranchStashOp(dir, {
      op: 'stash_pop',
      stashRef: 'stash@{0}',
      baseBranch: 'main',
    });
    assert.equal(popped.ok, true);
    assert.equal(popped.snapshot.stashes.length, 0);

    // Commit on feat/w42, advance main, verify behindBase > 0, then rebase cleanly
    execFileSync('git', ['add', 'wip.ts'], { cwd: dir });
    execFileSync('git', ['commit', '-qm', 'add wip'], { cwd: dir });

    await runWorktreeBranchStashOp(dir, { op: 'checkout', branchName: 'main', baseBranch: 'main' });
    writeFileSync(join(dir, 'main-only.ts'), 'export const m = 1;\n', 'utf8');
    execFileSync('git', ['add', 'main-only.ts'], { cwd: dir });
    execFileSync('git', ['commit', '-qm', 'advance main'], { cwd: dir });

    await runWorktreeBranchStashOp(dir, { op: 'checkout', branchName: 'feat/w42', baseBranch: 'main' });
    const drifted = await inspectWorktreeBranchStash(dir, 'main');
    assert.equal(drifted.behindBase, 1);
    assert.equal(drifted.aheadBase, 1);

    const rebased = await runWorktreeBranchStashOp(dir, { op: 'rebase_base', baseBranch: 'main' });
    assert.equal(rebased.ok, true);
    assert.equal(rebased.snapshot.behindBase, 0);
    assert.equal(rebased.snapshot.aheadBase, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 42.4: evaluateSpendBudget enforces daily warn, repo warn, and optional hard pause', () => {
  const today = '2026-12-11T17:00:00.000Z';
  const yesterday = '2026-12-10T17:00:00.000Z';

  const healthy = evaluateSpendBudget({
    policy: DEFAULT_SPEND_CAP_POLICY,
    activeRepoId: 1,
    nowIso: today,
    sessions: [
      { repositoryId: 1, estimatedCostUsd: 1.25, updatedAt: today },
      { repositoryId: 2, estimatedCostUsd: 9.0, updatedAt: yesterday },
    ],
  });
  assert.equal(healthy.status, 'ok');
  assert.equal(healthy.todaySpendUsd, 1.25);
  assert.equal(healthy.shouldBlockLaunch, false);

  const repoWarn = evaluateSpendBudget({
    policy: normalizeSpendCapPolicy({ dailyWarnUsd: 10, dailyHardCapUsd: 25, repoWarnUsd: 2.5, hardPauseEnabled: true }),
    activeRepoId: 1,
    nowIso: today,
    sessions: [{ repositoryId: 1, estimatedCostUsd: 3.1, updatedAt: today }],
  });
  assert.equal(repoWarn.status, 'warn');
  assert.equal(repoWarn.shouldBlockLaunch, false);
  assert.match(repoWarn.headline, /Repo spend warning/);

  const hardBlocked = evaluateSpendBudget({
    policy: normalizeSpendCapPolicy({ dailyWarnUsd: 5, dailyHardCapUsd: 10, repoWarnUsd: 3, hardPauseEnabled: true }),
    activeRepoId: 1,
    nowIso: today,
    sessions: [
      { repositoryId: 1, estimatedCostUsd: 6.5, updatedAt: today },
      { repositoryId: 2, estimatedCostUsd: 4.2, updatedAt: today },
    ],
  });
  assert.equal(hardBlocked.status, 'exceeded');
  assert.equal(hardBlocked.shouldBlockLaunch, true);
  assert.equal(hardBlocked.todaySpendUsd, 10.7);
});
