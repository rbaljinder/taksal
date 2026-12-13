import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_RATIO, drawerLimit, fitDesktop } from '../pages/workbench/desktopLayout.ts';
import { buildClientStackedPrGraph } from '../pages/workbench/prAutopilotClient.ts';
import { preferredPreview } from '../pages/workbench/previewServices.ts';
import { liveBlocker, mergeBlocker } from '../shared/prReadiness.ts';

test('desktop split keeps both panes usable across saved preferences', () => {
  for (const width of [1366, 1440, 1536, 1920, 2560, 3440]) {
    for (const sidebar of ['hidden', 'thin', 'wide'] as const) {
      for (const ratio of [0.24, BUILD_RATIO, 0.72]) {
        for (const tree of [156, 220, 340]) {
          const result = fitDesktop(width, sidebar, 400, tree, true, true, ratio);
          const patch = result.available - result.chat - 32 - (result.tree ? result.fileWidth + 5 : 0);
          assert.ok(patch >= 480);
          assert.ok(result.chat >= 380 && result.chat <= 820);
        }
      }
    }
  }
  const fit = (width: number) => fitDesktop(width, 'wide', 320, 280, true, true, .45);
  const wide = fit(1920);
  assert.ok(wide.tree);
  assert.ok(!fit(1366).tree);
  assert.deepEqual(fit(1920), wide);
  assert.equal(drawerLimit(768, 300), 263);
  assert.equal(drawerLimit(1440, 220), 520);
});

test('preview ignores databases even when selected and respects explicit web choices', () => {
  const database = { id: 1, name: 'postgres-dev', port: 4202, status: 'running' };
  const idle = { id: 2, name: 'docs', port: 4203, status: 'stopped' };
  const web = { id: 3, name: 'app', port: 4204, status: 'healthy' };
  assert.equal(preferredPreview([database]), undefined);
  assert.equal(preferredPreview([database, idle, web], 1), web);
  assert.equal(preferredPreview([database, idle, web], 2), idle);
});

test('cards and train require an approved commit with known CI and threads', () => {
  const pr = { state: 'open', ci_status: 'passing', review_decision: 'approved',
    unresolved_comments: 0, head_sha: 'a'.repeat(40) };
  const stack = { id: 1, pr_number: 17, repo_slug: 'org/repo', title: 'PR', head_branch: 'feature', base_branch: 'main', ...pr };
  assert.equal(mergeBlocker(pr), '');
  assert.equal(buildClientStackedPrGraph([stack])[0]?.ready, true);
  for (const change of [{ ci_status: 'none' }, { review_decision: 'none' }, { state: 'draft' },
    { unresolved_comments: null }, { head_sha: null }, { head_sha: 'bad' }, { unresolved_comments: 2 }]) {
    const blocker = mergeBlocker({ ...pr, ...change });
    assert.ok(blocker);
    assert.equal(buildClientStackedPrGraph([{ ...stack, ...change }])[0]?.blockedReason, blocker);
  }
  assert.ok(mergeBlocker(pr, 'failed'));
  assert.equal(buildClientStackedPrGraph([stack], 'failed')[0]?.ready, false);
});

test('live preflight rejects a changed head, base, review, CI, or incomplete threads', () => {
  const pr = { state: 'OPEN', headRefOid: 'a'.repeat(40), baseRefName: 'main', isDraft: false,
    reviewDecision: 'APPROVED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    reviewThreads: { nodes: [{ isResolved: true }], pageInfo: { hasNextPage: false } } };
  assert.equal(liveBlocker(pr, pr.headRefOid, 'main'), '');
  assert.equal(liveBlocker(pr, pr.headRefOid, 'parent', 'main'), '');
  assert.ok(liveBlocker(pr, pr.headRefOid, 'parent'));
  assert.ok(liveBlocker(pr, pr.headRefOid, 'parent', 'other'));
  assert.ok(liveBlocker(pr, 'b'.repeat(40), 'parent', 'main'));
  assert.ok(liveBlocker({ ...pr, baseRefName: undefined }, pr.headRefOid, 'main'));
  for (const change of [{ headRefOid: 'b'.repeat(40) }, { baseRefName: 'new' }, { isDraft: true },
    { reviewDecision: 'CHANGES_REQUESTED' }, { commits: {} }, { reviewThreads: { pageInfo: { hasNextPage: true } } },
    { reviewThreads: { nodes: [{ isResolved: false }], pageInfo: { hasNextPage: false } } }]) {
    assert.ok(liveBlocker({ ...pr, ...change }, pr.headRefOid, 'main'));
  }
});
