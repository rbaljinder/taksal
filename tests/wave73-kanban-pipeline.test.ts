import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKanbanImportCandidates,
  computeKanbanTelemetryMap,
  slugifyBranchFragment,
} from '../pages/workbench/kanbanPipelineHelpers.ts';

test('Wave 73.1: buildKanbanImportCandidates converts GitHub Issues & Connectors with deduplication', () => {
  assert.equal(slugifyBranchFragment('GH-42 Fix Auth Retry!'), 'gh-42-fix-auth-retry');

  const existing = [
    {
      id: 't1',
      title: 'Fix webhook timeout',
      prompt: 'Already queued',
      source: 'github_issue' as const,
      status: 'queued' as const,
      branch: 'fix/gh-101-fix-webhook-timeout',
      createdAt: '2026-12-12T00:00:00Z',
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];

  const candidates = buildKanbanImportCandidates(
    [
      { id: 1, provider: 'github', external_key: '#101', title: 'Fix webhook timeout', summary: 'Timeout after 5s', url: 'https://github.com/org/repo/issues/101' },
      { id: 2, provider: 'jira', external_key: 'ENG-88', title: 'Add dark theme chart contrast', summary: 'Increase axis contrast' },
    ],
    existing,
  );

  assert.equal(candidates.length, 2);
  assert.equal(candidates[0]!.source, 'github_issue');
  assert.equal(candidates[0]!.alreadyQueued, true);
  assert.equal(candidates[1]!.source, 'connector');
  assert.equal(candidates[1]!.alreadyQueued, false);
  assert.match(candidates[1]!.suggestedBranch, /^feat\/eng-88-add-dark-theme/);
  assert.match(candidates[1]!.prompt, /Resolve ENG-88/);
});

test('Wave 73.2: computeKanbanTelemetryMap joins live worktree diff stats, PR checks, and active session status', () => {
  const tasks = [
    {
      id: 'task-1',
      title: 'Add retry backoff',
      prompt: 'Add retry backoff',
      source: 'manual' as const,
      status: 'running' as const,
      branch: 'feat/retry-backoff',
      createdAt: '2026-12-12T00:00:00Z',
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];

  const telemetry = computeKanbanTelemetryMap(tasks, {
    workspaces: [{ id: 10, branch: 'feat/retry-backoff', additions: 84, deletions: 12, files_changed: 4 }],
    sessions: [{ id: 3, title: 'Retry backoff worker', status: 'running', branch: 'feat/retry-backoff' }],
    prs: [{ pr_number: 57, head_branch: 'feat/retry-backoff', pr_url: 'https://github.com/org/repo/pull/57', checks_status: 'passed' }],
  });

  const info = telemetry['task-1'];
  assert.ok(info);
  assert.equal(info.additions, 84);
  assert.equal(info.deletions, 12);
  assert.equal(info.filesChanged, 4);
  assert.equal(info.checksStatus, 'passed');
  assert.equal(info.prNumber, 57);
  assert.equal(info.liveSessionStatus, 'running');
});
