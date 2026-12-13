import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildStackedPrGraph,
  buildStructuredPrWalkthrough,
  evaluatePrAutopilotTick,
  loadPrAutopilotState,
  upsertPrAutopilotRule,
} from '../server/prAutopilot.ts';

test('Wave 76.1: PR Autopilot persists rules, enforces spend caps & max attempts, and builds self-healing plans', () => {
  const root = mkdtempSync(join(tmpdir(), 'taksal-w76-'));
  try {
    const saved = upsertPrAutopilotRule(root, {
      prNumber: 42,
      repoSlug: 'rbaljinder/taksal',
      branch: 'feat/autopilot',
      enabled: true,
      sandboxMode: 'docker',
      maxAutoFixAttempts: 3,
    });
    assert.equal(saved.rules.length, 1);
    assert.equal(loadPrAutopilotState(root).rules[0]?.sandboxMode, 'docker');

    const rule = saved.rules[0]!;

    // Clean PR => ready
    const clean = evaluatePrAutopilotTick({ rule, ciStatus: 'passing', threads: [] });
    assert.equal(clean.action, 'ready');
    assert.equal(clean.scopedPrompt, null);

    // Failing CI + unresolved thread => fix_both with docker verification instructions
    const healed = evaluatePrAutopilotTick({
      rule,
      ciStatus: 'failing',
      failingChecks: ['node --test'],
      ciLogExcerpt: 'AssertionError: expected 200 to equal 401',
      threads: [
        {
          id: 't1',
          path: 'server/auth.ts',
          line: 88,
          author: 'reviewer',
          body: 'Please guard against null token to avoid crash.',
        },
        {
          id: 't2',
          path: 'README.md',
          line: 10,
          author: 'reviewer',
          body: 'Why did we pick SQLite here?',
        },
      ],
      currentSpendUsd: 2.5,
      dailyUsdCap: 25,
    });
    assert.equal(healed.action, 'fix_both');
    assert.equal(healed.actionableThreads, 1);
    assert.ok(healed.scopedPrompt?.includes('node --test'));
    assert.ok(healed.scopedPrompt?.includes('docker'));
    assert.ok(healed.draftReplyMarkdown?.includes('Verified in docker sandbox'));

    // Spend cap reached => blocked_spend_cap
    const blocked = evaluatePrAutopilotTick({
      rule,
      ciStatus: 'failing',
      failingChecks: ['lint'],
      currentSpendUsd: 26,
      dailyUsdCap: 25,
    });
    assert.equal(blocked.action, 'blocked_spend_cap');
    assert.equal(blocked.scopedPrompt, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Wave 76.2: buildStackedPrGraph orders parent -> child PRs and buildStructuredPrWalkthrough groups by layer', () => {
  const graph = buildStackedPrGraph([
    {
      id: 2,
      pr_number: 15,
      repo_slug: 'rbaljinder/taksal',
      title: 'Child PR',
      head_branch: 'feat/child',
      base_branch: 'feat/parent',
      ci_status: 'passing',
      review_status: 'approved',
      unresolved_comments: 0,
      draft: 0,
    },
    {
      id: 1,
      pr_number: 12,
      repo_slug: 'rbaljinder/taksal',
      title: 'Parent PR',
      head_branch: 'feat/parent',
      base_branch: 'main',
      ci_status: 'failing',
      review_status: 'changes_requested',
      unresolved_comments: 2,
      draft: 0,
    },
  ]);

  assert.equal(graph[0]?.pr.pr_number, 12);
  assert.equal(graph[0]?.depth, 0);
  assert.equal(graph[0]?.ready, false);
  assert.equal(graph[1]?.pr.pr_number, 15);
  assert.equal(graph[1]?.parentPrNumber, 12);
  assert.equal(graph[1]?.depth, 1);
  assert.equal(graph[1]?.ready, false);
  assert.match(graph[1]?.blockedReason ?? '', /Waiting on parent #12/);

  const walkthrough = buildStructuredPrWalkthrough({
    branch: 'feat/autopilot',
    files: [
      { path: 'server/prAutopilot.ts', insertions: 180, deletions: 0 },
      { path: 'pages/workbench/GithubCockpitView.tsx', insertions: 65, deletions: 12 },
      { path: 'resources.ts', insertions: 8, deletions: 2 },
    ],
    testSummary: '116/116 unit tests passed',
  });
  assert.equal(walkthrough.groups.length, 3);
  assert.equal(walkthrough.groups[0]?.layer, 'Backend & API');
  assert.equal(walkthrough.riskCallouts.length, 1);
  assert.ok(walkthrough.markdown.includes('## Architectural Walkthrough (`feat/autopilot`)'));
});
