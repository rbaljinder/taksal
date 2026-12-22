/**
 * Taksal 1.4.0 unit, ACP worktree sandbox, failover `onFallback`, native pause/resume
 * (`resumeAgentTurn`), and sandboxed `runAgentEval` tests.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createCliAgentAdapter } from '@mistriwork/acp';
import {
  recordAiUsage,
  withAiUsageTracking,
  withModelFallback,
  type ModelFallbackEvent,
} from '@mistriwork/mistri/agents';
import {
  assessRisk,
  buildAcpPromptWithHistory,
  buildCodingAgent,
  cancelActiveTurn,
  closePooledAcpRuntime,
  createAcpRuntimeForKind,
  deriveSmartSessionTitle,
  executeStandaloneApprovedTool,
  getPooledAcpRuntimeCount,
  hasActiveTurn,
  isGenericSessionTitle,
  redactSecrets,
  resolveAcpBinaryAvailability,
  resolveRepoTarget,
} from '../server/agent.ts';
import {
  captureWorktreeCheckpoint,
  clearInterruptedStepSnapshot,
  listWorktreeCheckpoints,
  loadInterruptedStepSnapshot,
  restoreWorktreeCheckpoint,
  saveInterruptedStepSnapshot,
} from '../server/checkpoints.ts';
import { launchDesktopAppWindow } from '../server/desktopApp.ts';
import {
  analyzeUnifiedDiffForReview,
  classifyDiffReviewEdit,
  mergeDiffReviewFindings,
  parseAddedDiffLines,
  parseAndGroundLlmReviewFindings,
  parseLlmReviewFindingsJson,
  reviewWorktreeDiff,
} from '../server/diffReview.ts';
import { detectLocalCliAuth, launchCliSignInFlow, runEnvironmentDoctor } from '../server/doctor.ts';
import {
  compareSessionEvalRuns,
  evaluatePromptDiffGate,
  loadEvalBaseline,
  runSessionEvalSuite,
  runTaksalEvals,
  saveEvalBaseline,
} from '../server/evals.ts';
import {
  callExternalMcpTool,
  loadExternalMcpConfigs,
  probeWorktreeMcpServers,
} from '../server/mcpClient.ts';
import {
  buildAutoPrProofBundle,
  buildFixAllThreadsPrompt,
  buildLinkedPrBody,
  buildPrDependencyGraph,
  classifyGithubWebhookEvent,
  discoverRepoWorkflowDispatches,
  evaluatePreMergeGate,
  executeLocalCascadeRebase,
  extractLogFileLocations,
  fetchGithubPrDetail,
  fetchGithubPrSnapshot,
  fetchWorkflowRunJobsAndLogs,
  formatInlineReviewCommentBody,
  inspectBranchTracking,
  listGithubRunArtifacts,
  listGithubWorkflowRuns,
  parseGithubSlug,
  planStackedPrCascadeRebase,
  resolveGithubPrThread,
  stripAnsiCodes,
  submitBatchedGithubPrReview,
  summarizeStatusChecks,
  syncWatchedGithubPrs,
  updateGithubPrBranch,
} from '../server/github.ts';
import {
  buildSlackAlertPayload,
  buildTeamsAlertPayload,
  htmlToCompactMarkdown,
  resolveConnectorCredentialStatus,
  sendConnectorAlert,
  slugifyTicketBranch,
  syncExternalConnector,
} from '../server/connectors.ts';
import {
  buildAcpSelfMcpConfig,
  buildTaksalMcpClientConfig,
  callTaksalMcpTool,
  listTaksalMcpTools,
  normalizeMcpToolAlias,
  resolveTaksalMcpUrl,
  validateSelfMcpCall,
  writeTaksalMcpJsonToRepo,
} from '../server/selfMcp.ts';
import { evaluateDueRoutines, matchesCronExpression } from '../server/scheduler.ts';
import {
  buildSessionMarkdownExport,
  detectFleetFileOverlaps,
  splitFilePatchIntoHunks,
} from '../pages/workbenchHelpers.ts';
import { createLocalCodingModel, resolveProviderChain, type ProviderAccountRecord } from '../server/providers.ts';
import {
  cancelWorkspaceTerminalCommand,
  runCancellableTerminalCommand,
  subscribeWorkspaceTerminal,
} from '../server/terminalRunner.ts';
import {
  blameWorktreeFile,
  commitWorktree,
  indexWorktreeSymbols,
  inspectWorktreeCommitDiff,
  inspectWorktreeDiff,
  listWorktreeCommits,
  mergeWorktreeBranch,
  openWorktreeSandbox,
  provisionWorktree,
  removeWorktree,
  revertWorktreeFile,
  runWorktreeCommitOp,
  runWorktreeHunkOp,
  searchMultiWorktreeFiles,
  searchWorktreeFiles,
  shellQuote,
  splitPatchIntoHunks,
} from '../server/worktree.ts';
import {
  buildTaskDagPlan,
  detectDagFileCollisions,
  discoverRepoWorkflowTemplates,
  executeTaskDag,
  saveRepoWorkflowTemplate,
  synthesizeWorkerBranches,
} from '../server/workflows.ts';
import {
  allocateWorkspacePort,
  buildSiblingServiceEnv,
  composeProjectName,
  detectPortCollisions,
  detectServiceKind,
  discoverWorkspaceServices,
  discoverWorktreeDbHooks,
  extractPortFromLogs,
  injectDockerLabels,
  inspectLocalPreviewUrl,
  interactLocalPreviewUrl,
  normalizeLoopbackPreviewUrl,
  runWorktreeDbHookCommand,
  startManagedService,
  stopManagedService,
} from '../server/processes.ts';
import {
  buildCompactRepoMap,
  buildCompactionSummary,
  buildPromptInspectorBreakdown,
  discoverContextPacks,
  discoverRepoPlugins,
  discoverRepoRules,
  discoverRepoSkills,
  hydrateContextPackItems,
  saveContextPack,
  estimateContextBudget,
  readLivePinnedContent,
} from '../server/skills.ts';
import {
  checkSessionBudget,
  computeCacheHitPct,
  deriveTurnTokenSplit,
  estimateSplitTokenCost,
  getCommandTelemetrySnapshot,
  pruneStaleToolHistory,
  recordCommandTelemetry,
  selectAccountForRole,
} from '../server/efficiency.ts';
import { executeRoutineRun } from '../server/routines.ts';
import {
  buildVerificationProofMarkdown,
  captureViewportMatrix,
  parseSpecContract,
  parseSpecFlowSteps,
  runSpecFlowJourney,
  runVerificationContract,
} from '../server/verify.ts';
import { runWorktreeGitOp } from '../server/worktree.ts';
import {
  buildCompactReviewTree,
  detectRichPreviewKind,
  extractPrNumber,
  sanitizePreviewHref,
  shortRepoLabel,
  splitUnifiedPatchByFile,
} from '../pages/workbenchHelpers.ts';

const execFileAsync = promisify(execFile);

test('ACP createWorktreeSandbox provisions real Git worktree, blocks traversal, diffs untracked files, and commits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'taksal-wt-test-'));
  const repoDir = join(root, 'repo');
  const wtDir = join(root, 'wt-feat');

  try {
    await execFileAsync('git', ['init', '-b', 'main', repoDir]);
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.email', 'test@taksal.local'], { cwd: repoDir });
    await writeFile(join(repoDir, 'index.ts'), 'export const v = 1;\n', 'utf8');
    await execFileAsync('git', ['add', '-A'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    const prov = await provisionWorktree({
      repoPath: repoDir,
      repoSlug: 'test-repo',
      branch: 'feat/test-branch',
      baseBranch: 'main',
      worktreePath: wtDir,
    });
    assert.equal(prov.mode, 'git-worktree');

    const sandbox = openWorktreeSandbox(wtDir);
    await assert.rejects(
      () => sandbox.readFile('../../etc/passwd'),
      /escapes workspace root/i,
    );

    await sandbox.writeFile('src/hello.ts', 'export const hello = "world";\n');
    const content = await sandbox.readFile('src/hello.ts');
    assert.match(content, /hello = "world"/);

    const diff = await inspectWorktreeDiff(wtDir);
    assert.equal(diff.filesChanged, 1);
    assert.ok(diff.insertions >= 1);
    assert.match(diff.unifiedDiff, /hello = "world"/);

    const committed = await commitWorktree(wtDir, 'feat: add hello helper');
    assert.ok(committed.sha.length >= 4);

    const cleanDiff = await inspectWorktreeDiff(wtDir);
    assert.equal(cleanDiff.filesChanged, 0);

    await removeWorktree(repoDir, wtDir);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('resolveProviderChain respects priority, skips cooldowns, and fires Mistri 1.4.0 onFallback telemetry', async () => {
  const nowIso = '2026-12-05T12:00:00.000Z';
  const accounts: ProviderAccountRecord[] = [
    {
      id: 1,
      name: 'Disabled Primary',
      provider: 'anthropic',
      model_id: 'claude-sonnet-4-6',
      base_url: null,
      api_key_env: 'UNSET_TEST_KEY_1',
      priority: 1,
      status: 'disabled',
      cooldown_until: null,
    },
    {
      id: 2,
      name: 'Cooling OpenAI',
      provider: 'openai',
      model_id: 'gpt-5',
      base_url: null,
      api_key_env: 'UNSET_TEST_KEY_2',
      priority: 2,
      status: 'rate_limited',
      cooldown_until: '2026-12-05T13:00:00.000Z',
    },
    {
      id: 3,
      name: 'Ready Gemini',
      provider: 'google',
      model_id: 'gemini-2.5-pro',
      base_url: null,
      api_key_env: 'UNSET_TEST_KEY_3',
      priority: 3,
      status: 'ready',
      cooldown_until: null,
    },
  ];

  const chain = resolveProviderChain({ accounts, nowIso });
  assert.equal(chain.accountId, 3);
  assert.equal(chain.modelId, 'gemini-2.5-pro');
  assert.equal(chain.isOfflineFallback, true);

  const events: ModelFallbackEvent[] = [];
  const failingPrimary = {
    async stream() {
      const err = new Error('429 rate limited');
      err.name = 'ModelUnavailable';
      throw err;
    },
  };
  const resilient = withModelFallback(
    failingPrimary,
    [{ model: 'backup-model', provider: createLocalCodingModel('backup') }],
    { onFallback: (ev: ModelFallbackEvent) => events.push(ev) },
  );
  const reply = await resilient.stream(
    {
      model: 'primary-model',
      system: 'test',
      tools: [],
      messages: [{ role: 'user', content: 'Say hello' }],
      maxTokens: 256,
    },
    () => undefined,
    new AbortController().signal,
  );
  assert.equal(reply.stopReason, 'end_turn');
  assert.equal(events.length, 1);
  assert.equal(events[0]?.from, 'primary-model');
  assert.equal(events[0]?.to, 'backup-model');
});

test('redactSecrets strips Anthropic, OpenAI, GitHub, and Gemini keys', () => {
  const dirty = 'keys: sk-ant-api03-1234567890abcdef sk-1234567890abcdef12 ghp_1234567890abcdefghij1234 AIzaSyD1234567890abcdefghijkl';
  const clean = redactSecrets(dirty);
  assert.doesNotMatch(clean, /sk-ant-|sk-1234|ghp_|AIza/);
  assert.match(clean, /\[REDACTED_SECRET\]/);
});

test('Mistri 1.4.0 sandboxed runAgentEval passes Plan refusal, native Ask { pause } + resumeAgentTurn, and Auto delegation', async () => {
  const { report, pausedAndResumed } = await runTaksalEvals();
  assert.equal(report.failed, 0, `Eval failures: ${JSON.stringify(report.cases, null, 2)}`);
  assert.equal(report.passed, 3);
  assert.equal(pausedAndResumed, true, 'Expected native resumeAgentTurn to execute paused write_file and complete turn');

  // Verify standalone fallback executor works for seeded approvals without checkpoint_json.
  const root = await mkdtemp(join(tmpdir(), 'taksal-approve-test-'));
  try {
    const prov = await provisionWorktree({
      repoPath: root,
      repoSlug: 'approve-repo',
      branch: 'feat/approved-exec',
      baseBranch: 'main',
      worktreePath: join(root, 'wt'),
    });
    const execRes = await executeStandaloneApprovedTool(
      prov.worktreePath,
      JSON.stringify({ tool: 'write_file', input: { path: 'approved.txt', content: 'approved by operator\n' } }),
    );
    assert.equal(execRes.ok, true);
    const diff = await inspectWorktreeDiff(prov.worktreePath);
    assert.equal(diff.filesChanged, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ACP v1 runtime presets and CLI adapter initialize cleanly', async () => {
  const claude = createAcpRuntimeForKind('acp_claude', process.cwd());
  const codex = createAcpRuntimeForKind('acp_codex', process.cwd());
  const gemini = createAcpRuntimeForKind('acp_gemini', process.cwd());
  assert.equal(claude.id, 'claude-code');
  assert.equal(codex.id, 'codex');
  assert.equal(gemini.id, 'gemini');
  await Promise.all([claude.close?.(), codex.close?.(), gemini.close?.()]);

  const customCli = createCliAgentAdapter({
    kind: 'custom',
    command: process.execPath,
    buildArgs: (prompt) => ['-e', `console.log(${JSON.stringify(prompt)})`],
  });
  assert.equal(await customCli.isAvailable(), true);
  const run = await customCli.run('taksal-acp-ok');
  assert.equal(run.exitCode, 0);
  assert.match(run.stdout, /taksal-acp-ok/);
});

test('worktree search, per-file revert (blocking traversal), clean merge, and conflict abort', async () => {
  const root = await mkdtemp(join(tmpdir(), 'taksal-wave2-test-'));
  const repoDir = join(root, 'repo');
  const wtClean = join(root, 'wt-clean');
  const wtConflict = join(root, 'wt-conflict');

  try {
    await execFileAsync('git', ['init', '-b', 'main', repoDir]);
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.email', 'test@taksal.local'], { cwd: repoDir });
    await writeFile(join(repoDir, 'app.ts'), 'export const version = "1.0.0";\nexport const greeting = "hello";\n');
    await execFileAsync('git', ['add', '-A'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    const prov1 = await provisionWorktree({
      repoPath: repoDir,
      repoSlug: 'wave2',
      branch: 'feat/search-revert',
      baseBranch: 'main',
      worktreePath: wtClean,
    });
    const prov2 = await provisionWorktree({
      repoPath: repoDir,
      repoSlug: 'wave2',
      branch: 'feat/conflict-branch',
      baseBranch: 'main',
      worktreePath: wtConflict,
    });

    // Search works case-insensitively across worktree files.
    await writeFile(join(prov1.worktreePath, 'feature.ts'), 'export function computeRateLimit(x: number) { return x * 2; }\n');
    const search = await searchWorktreeFiles(prov1.worktreePath, 'computeratelimit');
    assert.equal(search.totalMatches, 1);
    assert.equal(search.hits[0]?.path, 'feature.ts');
    assert.equal(search.hits[0]?.line, 1);

    // Revert rejects path traversal.
    await assert.rejects(() => revertWorktreeFile(prov1.worktreePath, '../repo/app.ts'), /unsafe path/i);

    // Modify tracked file + keep untracked file -> revert untracked file cleanly.
    await writeFile(join(prov1.worktreePath, 'app.ts'), 'export const version = "1.4.0";\nexport const greeting = "hello";\n');
    const reverted = await revertWorktreeFile(prov1.worktreePath, 'feature.ts');
    assert.equal(reverted.diff.filesChanged, 1);
    assert.equal(reverted.diff.files[0]?.path, 'app.ts');

    // Commit prov1 and merge cleanly into main.
    await commitWorktree(prov1.worktreePath, 'feat: bump version to 1.4.0');
    const merged = await mergeWorktreeBranch(repoDir, 'feat/search-revert', 'main');
    assert.equal(merged.ok, true);
    assert.equal(merged.targetBranch, 'main');
    assert.ok(merged.sha.length >= 6);

    // Conflicting edit on prov2 -> merge detects conflict and aborts cleanly!
    await writeFile(join(prov2.worktreePath, 'app.ts'), 'export const version = "2.0.0-conflict";\nexport const greeting = "bye";\n');
    await commitWorktree(prov2.worktreePath, 'feat: conflicting version');
    const conflict = await mergeWorktreeBranch(repoDir, 'feat/conflict-branch', 'main');
    assert.equal(conflict.ok, false);
    assert.ok(conflict.conflicts.includes('app.ts'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('GitHub workflow helpers parse slugs, summarize CI rollups, build linked PR bodies, and track local branches', async () => {
  assert.equal(parseGithubSlug('https://github.com/rbaljinder/taksal.git'), 'rbaljinder/taksal');
  assert.equal(parseGithubSlug('git@github.com:rbaljinder/mistri.git'), 'rbaljinder/mistri');
  assert.equal(parseGithubSlug('https://gitlab.com/foo/bar'), null);

  const ci = summarizeStatusChecks([
    { name: 'typecheck', status: 'COMPLETED', conclusion: 'SUCCESS' },
    { name: 'unit-tests', status: 'COMPLETED', conclusion: 'FAILURE' },
    { name: 'build', status: 'IN_PROGRESS', conclusion: '' },
  ]);
  assert.equal(ci.ciOverall, 'failing');
  assert.equal(ci.ciPassed, 1);
  assert.equal(ci.ciFailed, 1);
  assert.equal(ci.ciPending, 1);
  assert.equal(ci.checks.length, 3);

  const linked = buildLinkedPrBody('## Summary\nAuth update', 'org/api', [
    { repoSlug: 'org/api', branch: 'feat/auth', prUrl: 'https://github.com/org/api/pull/42', prNumber: 42 },
    { repoSlug: 'org/web', branch: 'feat/auth-web', prUrl: 'https://github.com/org/web/pull/19', prNumber: 19 },
  ]);
  assert.match(linked, /Linked Multi-Repo Changes/);
  assert.match(linked, /org\/web.*#19/);
  assert.doesNotMatch(linked, /\*\*org\/api\*\*/);

  const root = await mkdtemp(join(tmpdir(), 'taksal-gh-test-'));
  try {
    await execFileAsync('git', ['init', '-b', 'main', root]);
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'test@taksal.local'], { cwd: root });
    await writeFile(join(root, 'README.md'), '# hello\n');
    await execFileAsync('git', ['add', '-A'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: root });
    await execFileAsync('git', ['checkout', '-b', 'feat/gh-ahead'], { cwd: root });
    await writeFile(join(root, 'new.ts'), 'export const ok = true;\n');
    await execFileAsync('git', ['add', '-A'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', 'feat: add new.ts'], { cwd: root });

    const tracking = await inspectBranchTracking(root, 'feat/gh-ahead', 'main');
    assert.equal(tracking.hasRemote, false);
    assert.equal(tracking.ahead, 1);
    assert.equal(tracking.behind, 0);

    const snap = await fetchGithubPrSnapshot({ repoPath: root, branch: 'feat/gh-ahead', baseBranch: 'main' });
    assert.equal(snap.ahead, 1);
    assert.equal(snap.prState, 'NONE');
    assert.equal(snap.ciOverall, 'none');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Multi-repo agent target resolution, attach_repository risk gating, and cross-repo worktree search', async () => {
  const root = await mkdtemp(join(tmpdir(), 'taksal-multirepo-test-'));
  const repoA = join(root, 'api');
  const repoB = join(root, 'web');

  try {
    await execFileAsync('git', ['init', '-b', 'main', repoA]);
    await execFileAsync('git', ['init', '-b', 'main', repoB]);
    await writeFile(join(repoA, 'token.ts'), 'export const SHARED_TOKEN_HEADER = "x-taksal-token";\n');
    await writeFile(join(repoB, 'client.ts'), 'const hdr = "x-taksal-token";\n');

    const ctx = {
      workspaceName: 'api-main',
      branch: 'feat/oauth',
      worktreePath: repoA,
      agentRole: 'lead' as const,
      permissionMode: 'ask' as const,
      modelId: 'test-model',
      steeringNotes: [],
      attachedWorkspaces: [
        {
          workspaceId: 1,
          repoSlug: 'org/taksal-api',
          alias: 'api',
          branch: 'feat/oauth',
          baseBranch: 'main',
          worktreePath: repoA,
          role: 'primary' as const,
        },
        {
          workspaceId: 2,
          repoSlug: 'org/taksal-web',
          alias: 'web',
          branch: 'feat/oauth-web',
          baseBranch: 'main',
          worktreePath: repoB,
          role: 'secondary' as const,
        },
      ],
    };

    assert.equal(resolveRepoTarget(ctx, undefined).worktreePath, repoA);
    assert.equal(resolveRepoTarget(ctx, 'web').worktreePath, repoB);
    assert.equal(resolveRepoTarget(ctx, 'org/taksal-web').worktreePath, repoB);
    assert.throws(() => resolveRepoTarget(ctx, 'unknown-repo'), /not attached to this session/i);
    assert.equal(assessRisk('attach_repository', { repo_slug: 'org/sdk' }), 'medium');

    const search = await searchMultiWorktreeFiles(
      [
        { workspaceId: 1, repoAlias: 'api', rootPath: repoA },
        { workspaceId: 2, repoAlias: 'web', rootPath: repoB },
      ],
      'x-taksal-token',
    );
    assert.equal(search.totalMatches, 2);
    assert.deepEqual(
      search.hits.map((h) => h.repoAlias).sort(),
      ['api', 'web'],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('workbenchHelpers splits multi-file unified diffs cleanly for Pierre PatchDiff', () => {
  const multi = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1 +1,2 @@',
    ' export const a = 1;',
    '+export const a2 = 2;',
    'diff --git a/src/b.ts b/src/b.ts',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/b.ts',
    '@@ -0,0 +1 @@',
    '+export const b = 3;',
  ].join('\n');

  const files = splitUnifiedPatchByFile(multi);
  assert.equal(files.length, 2);
  assert.equal(files[0]?.path, 'src/a.ts');
  assert.equal(files[0]?.additions, 1);
  assert.equal(files[0]?.status, 'M');
  assert.equal(files[1]?.path, 'src/b.ts');
  assert.equal(files[1]?.status, 'A');
  assert.equal(extractPrNumber('https://github.com/rbaljinder/taksal/pull/190'), 190);
  assert.equal(shortRepoLabel('rbaljinder/taksal'), 'taksal');

  // Compact hierarchical multi-repo review file tree groups repos and compacts single-child folders.
  const tree = buildCompactReviewTree([
    { key: '1:server/worktree.ts', path: 'server/worktree.ts', workspaceId: 1, shortRepo: 'taksal-core', additions: 4, deletions: 1, status: 'M' },
    { key: '1:commands.ts', path: 'commands.ts', workspaceId: 1, shortRepo: 'taksal-core', additions: 6, deletions: 1, status: 'M' },
    { key: '2:packages/agent-ui/src/pierreAdapter.tsx', path: 'packages/agent-ui/src/pierreAdapter.tsx', workspaceId: 2, shortRepo: 'mistri-platform', additions: 6, deletions: 1, status: 'M' },
  ]);
  assert.equal(tree.length, 2);
  const mistriRepo = tree.find((n) => n.kind === 'dir' && n.name === 'mistri-platform');
  assert.ok(mistriRepo && mistriRepo.kind === 'dir' && mistriRepo.isRepoRoot);
  assert.equal(mistriRepo.children[0]?.kind, 'dir');
  assert.equal(mistriRepo.children[0]?.name, 'packages/agent-ui/src');
  assert.equal(mistriRepo.children[0]?.kind === 'dir' && mistriRepo.children[0].children[0]?.name, 'pierreAdapter.tsx');
});

test('Sandbox-first permissions auto-approve local worktree edits/tests, pause git push & attach_repository, and Full Access overrides', async () => {
  assert.equal(assessRisk('run_shell', { command: 'npm test' }), 'medium');
  assert.equal(assessRisk('run_shell', { command: 'git push origin feat/auth' }), 'high');
  assert.equal(assessRisk('run_shell', { command: 'gh pr create --title "x"' }), 'high');

  const sandboxAgent = buildCodingAgent({
    workspaceName: 'sandbox-test',
    branch: 'feat/sandbox',
    worktreePath: '/tmp/taksal-sandbox',
    agentRole: 'lead',
    permissionMode: 'auto',
    fullAccess: false,
    modelId: 'taksal-local',
    steeringNotes: [],
  });
  const beforeTool = sandboxAgent.hooks?.beforeTool as (call: { name: string; input: Record<string, unknown> }) => Promise<unknown> | unknown;

  // Local worktree edits & local test commands run freely in Sandbox mode.
  assert.equal(await beforeTool({ name: 'write_file', input: { path: 'src/a.ts', content: 'x' } }), undefined);
  assert.equal(await beforeTool({ name: 'run_shell', input: { command: 'npm test' } }), undefined);

  // External / scope-expanding commands pause for operator approval in Sandbox mode.
  const pushGate = (await beforeTool({ name: 'run_shell', input: { command: 'git push origin feat/sandbox' } })) as { pause?: unknown };
  assert.ok(pushGate?.pause, 'Expected git push to pause in Sandbox mode');
  const attachGate = (await beforeTool({ name: 'attach_repository', input: { repo_slug: 'org/web' } })) as { pause?: unknown };
  assert.ok(attachGate?.pause, 'Expected attach_repository to pause in Sandbox mode');

  // Full Access bypasses Sandbox pauses.
  const fullAgent = buildCodingAgent({
    workspaceName: 'sandbox-test',
    branch: 'feat/sandbox',
    worktreePath: '/tmp/taksal-sandbox',
    agentRole: 'lead',
    permissionMode: 'auto',
    fullAccess: true,
    modelId: 'taksal-local',
    steeringNotes: [],
  });
  const fullBeforeTool = fullAgent.hooks?.beforeTool as (call: { name: string; input: Record<string, unknown> }) => Promise<unknown> | unknown;
  assert.equal(await fullBeforeTool({ name: 'run_shell', input: { command: 'git push origin feat/sandbox' } }), undefined);
  assert.equal(await fullBeforeTool({ name: 'attach_repository', input: { repo_slug: 'org/web' } }), undefined);
});

test('detectRichPreviewKind and sanitizePreviewHref classify Markdown/Mermaid/HTML/SVG safely', () => {
  assert.equal(detectRichPreviewKind('docs/ARCHITECTURE_1.4.md'), 'markdown');
  assert.equal(detectRichPreviewKind('flows/auth.mmd'), 'mermaid');
  assert.equal(detectRichPreviewKind('reports/dashboard.html'), 'html');
  assert.equal(detectRichPreviewKind('assets/logo.svg'), 'svg');
  assert.equal(detectRichPreviewKind('server/worktree.ts'), null);
  assert.equal(detectRichPreviewKind('snippet-1.txt', 'mermaid'), 'mermaid');
  assert.equal(detectRichPreviewKind('snippet-2.txt', 'html'), 'html');

  assert.equal(sanitizePreviewHref('https://github.com/rbaljinder/taksal'), 'https://github.com/rbaljinder/taksal');
  assert.equal(sanitizePreviewHref('docs/spec.md#section'), 'docs/spec.md#section');
  assert.equal(sanitizePreviewHref('#outline-1'), '#outline-1');
  assert.equal(sanitizePreviewHref(['java', 'script:alert(1)'].join('')), null);
  assert.equal(sanitizePreviewHref('data:text/html,<script>alert(1)</script>'), null);
});

test('Session process manager allocates isolated ports, tags Docker containers, guards loopback preview, and tears down cleanly', async () => {
  assert.equal(allocateWorkspacePort(1, 0), 4200);
  assert.equal(allocateWorkspacePort(2, 1), 4211);
  assert.equal(composeProjectName(3, 7), 'taksal-s3-w7');
  assert.equal(detectServiceKind('docker compose up -d'), 'compose');
  assert.equal(detectServiceKind('docker run -d postgres:16'), 'docker');
  assert.equal(detectServiceKind('npm run dev'), 'process');
  assert.match(injectDockerLabels('docker run -d redis:7', 5, 9), /--label taksal\.session=5 --label taksal\.workspace=9/);
  assert.equal(extractPortFromLogs('Server listening on http://127.0.0.1:4299/'), 4299);

  // SSRF guard: non-loopback hosts must be rejected.
  assert.throws(() => normalizeLoopbackPreviewUrl('http://169.254.169.254/latest/meta-data/'), /loopback/i);
  assert.equal(normalizeLoopbackPreviewUrl('http://127.0.0.1:4255', '/health').toString(), 'http://127.0.0.1:4255/health');

  // Live round-trip: spawn isolated Node HTTP server, inspect preview, then stop process tree cleanly.
  const snap = await startManagedService({
    sessionId: 99,
    workspaceId: 42,
    cwd: process.cwd(),
    name: 'unit-http',
    port: 4591,
    command:
      'node -e "const h=require(\'http\');h.createServer((q,s)=>{s.writeHead(200,{\'content-type\':\'text/html\'});s.end(\'<title>Unit Preview</title><h1>OK \'+process.env.TAKSAL_SESSION_ID+\'</h1>\');}).listen(process.env.PORT,()=>console.log(\'Listening on http://127.0.0.1:\'+process.env.PORT));"',
  });
  try {
    assert.equal(snap.port, 4591);
    assert.equal(snap.status, 'healthy');
    const preview = await inspectLocalPreviewUrl({ url: snap.previewUrl!, path: '/' });
    assert.equal(preview.ok, true);
    assert.equal(preview.statusCode, 200);
    assert.equal(preview.title, 'Unit Preview');
    assert.match(preview.html, /OK 99/);
  } finally {
    await stopManagedService({ pid: snap.pid, pgid: snap.pgid, kind: snap.kind });
  }
});

test('Skills/plugins discovery, context window budget, and conversation compaction work cleanly', () => {
  const skills = discoverRepoSkills(process.cwd());
  assert.ok(skills.some((s) => s.id === 'visual-qa' && s.source === 'repo'));
  assert.ok(skills.some((s) => s.id === 'code-review' && s.source === 'builtin'));

  const plugins = discoverRepoPlugins(process.cwd());
  assert.ok(plugins.some((p) => p.id === 'visual-preview'));

  const messages = Array.from({ length: 8 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `Turn ${i + 1}: Inspect server/worktree.ts and verify diff review feedback across multi-repo worktrees.`.repeat(4),
    tool_name: i % 2 === 1 ? 'git_diff' : null,
  }));

  const compacted = buildCompactionSummary(messages);
  assert.equal(compacted.compactedCount, 4);
  assert.equal(compacted.keptCount, 4);
  assert.ok(compacted.tokensSaved > 0);
  assert.match(compacted.summary, /Compacted 4 earlier turn/);

  const budget = estimateContextBudget({
    messages,
    contextItems: [
      { kind: 'spec', ref: 'SPEC.md', title: 'SPEC.md', tokens_est: 200, enabled: true },
      { kind: 'compaction', ref: 'history-compaction', title: 'Compacted', content: compacted.summary, tokens_est: 120, enabled: true },
    ],
    modelId: 'claude-sonnet-4-6',
    catalogSkillsCount: skills.length,
  });
  assert.equal(budget.limitTokens, 200_000);
  assert.equal(budget.status, 'healthy');
  assert.ok(budget.compactedTokens === 120);
});

test('Repo-native SPEC.md parser, multi-viewport screenshot matrix, and verification contract run end-to-end', async () => {
  const spec = parseSpecContract(
    [
      '# Feature Spec',
      'Updates `server/verify.ts` and `pages/workbench.page.tsx`.',
      '- [ ] `cmd: git status --short` — Verify worktree',
      '- [ ] `preview: / @ desktop,mobile` — Verify responsive UI',
    ].join('\n'),
    'SPEC.md',
  );
  assert.equal(spec.title, 'Feature Spec');
  assert.ok(spec.referencedFiles.includes('server/verify.ts'));
  assert.equal(spec.checks.length, 2);

  // Spin up isolated test app and run multi-viewport Playwright matrix + full verification contract!
  const srv = await startManagedService({
    sessionId: 77,
    workspaceId: 44,
    cwd: process.cwd(),
    name: 'verify-http',
    port: 4593,
    command: 'taksal:demo-http',
  });
  try {
    const caps = await captureViewportMatrix({
      url: srv.previewUrl!,
      path: '/',
      viewports: ['desktop', 'mobile'],
      colorScheme: 'dark',
    });
    assert.equal(caps.length, 2);
    assert.equal(caps[0]!.viewport, 'desktop');
    assert.equal(caps[0]!.width, 1280);
    assert.equal(caps[1]!.viewport, 'mobile');
    assert.equal(caps[1]!.width, 390);
    assert.equal(caps.every((c) => c.ok && c.httpStatus === 200), true);

    const report = await runVerificationContract({
      worktreePath: process.cwd(),
      specPath: 'SPEC.md',
      previewUrl: srv.previewUrl!,
      colorScheme: 'dark',
    });
    assert.equal(report.status, 'passed');
    assert.ok(report.passedChecks >= 3);
    assert.equal(report.consoleErrors, 0);
    assert.ok(report.viewportsCaptured >= 2);
  } finally {
    await stopManagedService({ pid: srv.pid, pgid: srv.pgid, kind: srv.kind });
  }
});

test('Token efficiency prunes stale tool outputs, prices cached splits, routes fast tier by role, and enforces budgets', () => {
  const msgs = [
    { role: 'user', content: 'Read server/worktree.ts' },
    { role: 'assistant', content: '```ts\n' + 'const x = 1;\n'.repeat(120) + '```', tool_name: 'read_file' },
    { role: 'user', content: 'Now check commands.ts' },
    { role: 'assistant', content: 'diff --git a/commands.ts b/commands.ts\n' + '+line\n'.repeat(120), tool_name: 'git_diff' },
    { role: 'user', content: 'Turn 3 question' },
    { role: 'assistant', content: 'Turn 3 reply' },
    { role: 'user', content: 'Turn 4 question' },
    { role: 'assistant', content: 'Turn 4 reply' },
  ];

  const pruned = pruneStaleToolHistory(msgs, { keepRecent: 4 });
  assert.equal(pruned.prunedCount, 2);
  assert.ok(pruned.tokensSaved > 400);
  assert.match(pruned.history[1]!.content, /\[Pruned read_file output/);

  const split = deriveTurnTokenSplit({
    totalTokens: 10_000,
    promptChars: 24_000,
    outputChars: 4_000,
    prefixChars: 12_000,
    turnIndex: 2,
  });
  assert.ok(split.cachedTokens > 0);
  assert.ok(computeCacheHitPct(split.inputTokens, split.cachedTokens) >= 40);

  const cachedCost = estimateSplitTokenCost({
    inputTokens: 100_000,
    cachedTokens: 80_000,
    outputTokens: 5_000,
    modelId: 'claude-sonnet-4-6',
  });
  const uncachedCost = estimateSplitTokenCost({
    inputTokens: 100_000,
    cachedTokens: 0,
    outputTokens: 5_000,
    modelId: 'claude-sonnet-4-6',
  });
  assert.ok(cachedCost < uncachedCost);

  const accounts = [
    { id: 1, status: 'ready', priority: 1, tier: 'flagship', model_id: 'claude-sonnet-4-6' },
    { id: 2, status: 'ready', priority: 2, tier: 'fast', model_id: 'gemini-2.5-flash' },
  ];
  assert.equal(selectAccountForRole({ accounts, role: 'researcher', preferredAccountId: 1 })?.id, 2);
  assert.equal(selectAccountForRole({ accounts, role: 'lead', preferredAccountId: 1 })?.id, 1);

  assert.equal(checkSessionBudget({ tokensUsed: 250_000, tokenBudget: 250_000 }).exceeded, true);
  assert.equal(checkSessionBudget({ tokensUsed: 15_000, tokenBudget: 250_000 }).exceeded, false);
});

test('Worktree routines execute cleanup and security_audit checks within token budgets', async () => {
  const cleanup = await executeRoutineRun({
    kind: 'cleanup',
    name: 'Orphan Reconciler',
    repoPath: process.cwd(),
    worktreePath: process.cwd(),
    branch: 'main',
    tokenBudget: 10_000,
    activeProcesses: [],
  });
  assert.equal(cleanup.status, 'passed');
  assert.equal(cleanup.tokensUsed, 0);

  const audit = await executeRoutineRun({
    kind: 'security_audit',
    name: 'Diff Hygiene Audit',
    repoPath: process.cwd(),
    worktreePath: process.cwd(),
    branch: 'main',
    tokenBudget: 60_000,
  });
  assert.equal(audit.status, 'passed');
  assert.ok(audit.tokensUsed > 0 && audit.tokensUsed <= 60_000);
  assert.ok(audit.estimatedCostUsd >= 0);
});

test('Unified Connectors normalize tickets to branches, convert Confluence HTML to Markdown, build Slack/Teams payloads, and stay zero-secret', async () => {
  assert.equal(slugifyTicketBranch('TAKS-412', 'Add GitHub Review Queue'), 'feat/taks-412-add-github-review-queue');
  assert.ok(slugifyTicketBranch('TAKS-412', 'Add GitHub Review Queue + Inline Merge Strategy Picker').length <= 56);

  const md = htmlToCompactMarkdown('<h2>RFC 19</h2><p>Use <strong>env vars</strong> only.</p><ul><li>No raw tokens</li><li>Worktree safe</li></ul>');
  assert.match(md, /## RFC 19/);
  assert.match(md, /env vars/);
  assert.match(md, /- No raw tokens/);

  assert.equal(resolveConnectorCredentialStatus('TAKSAL_DEFINITELY_UNSET_SECRET_999'), 'configured');
  assert.equal(resolveConnectorCredentialStatus('PATH'), 'connected');

  const slackPayload = buildSlackAlertPayload({
    eventKind: 'approval',
    title: 'Approval needed',
    body: 'git push origin feat/taks-412',
    channel: '#taksal-agents',
  });
  assert.ok(Array.isArray(slackPayload.blocks) && slackPayload.blocks.length >= 1);

  const teamsPayload = buildTeamsAlertPayload({
    eventKind: 'pr',
    title: 'CI failed on PR #214',
    body: 'typecheck failed in server/github.ts',
  });
  assert.equal(teamsPayload['@type'], 'MessageCard');

  // Dry-run alert delivery when env var is unset never throws and reports delivered=false.
  const dryAlert = await sendConnectorAlert(
    {
      id: 1,
      provider: 'slack',
      name: 'Slack Alerts',
      base_url: null,
      credential_env: 'TAKSAL_DEFINITELY_UNSET_SLACK_WEBHOOK',
      channel_or_project: '#taksal-agents',
      enabled: true,
    },
    {
      eventKind: 'approval',
      title: 'Unit Test Alert',
      body: 'Dry run verification',
    },
  );
  assert.equal(dryAlert.ok, true);
  assert.equal(dryAlert.delivered, false);

  // Offline connector sync falls back cleanly to configured status without throwing.
  const syncedJira = await syncExternalConnector({
    id: 1,
    provider: 'jira',
    name: 'Jira Sandbox',
    base_url: 'https://taksal.atlassian.net',
    credential_env: 'TAKSAL_DEFINITELY_UNSET_JIRA_TOKEN',
    channel_or_project: 'TAKS',
    enabled: true,
  });
  assert.equal(syncedJira.status, 'configured');
  assert.match(syncedJira.summary, /JIRA_TOKEN/);

  const syncedGithub = await syncWatchedGithubPrs({ repoSlugs: [] });
  assert.equal(syncedGithub.prs.length, 0);

  // POSIX shellQuote must neutralize backticks, $() substitution, and embedded single quotes.
  const quoted = shellQuote("Fix `server/github.ts` $(whoami) & user's PR");
  assert.equal(quoted, `'Fix \`server/github.ts\` $(whoami) & user'\\''s PR'`);
});

test('Zero-config CLI bootstrap auto-migrates a fresh DB, registers a Git repo, and is idempotent', async () => {
  const execFileAsync = promisify(execFile);
  const root = await mkdtemp(join(tmpdir(), 'taksal-boot-'));
  const repoDir = join(root, 'my-cool-app');
  const freshDb = join(root, 'fresh-taksal.db');
  try {
    await execFileAsync('git', ['init', '-b', 'main', repoDir]);
    await execFileAsync('git', ['-C', repoDir, 'remote', 'add', 'origin', 'https://github.com/acme/my-cool-app.git']);
    await writeFile(join(repoDir, 'README.md'), '# My Cool App\n');

    const env = { ...process.env, TAKSAL_DB: freshDb };
    const first = await execFileAsync(process.execPath, [join(process.cwd(), 'bin/taksal.mjs'), 'bootstrap', repoDir, '--json'], { env });
    const parsed = JSON.parse(first.stdout) as { mode: string; repoSlug: string; branch: string };
    assert.equal(parsed.mode, 'workspace');
    assert.equal(parsed.repoSlug, 'acme/my-cool-app');
    assert.equal(parsed.branch, 'main');

    // Second run must be completely idempotent (no duplicate repos/workspaces/sessions).
    await execFileAsync(process.execPath, [join(process.cwd(), 'bin/taksal.mjs'), 'bootstrap', repoDir, '--json'], { env });

    const statusOut = await execFileAsync(process.execPath, [join(process.cwd(), 'bin/taksal.mjs'), 'status', '--json'], { env });
    const status = JSON.parse(statusOut.stdout) as { activeWorkspaces: number; openSessions: number; readyProviders: number };
    assert.equal(status.activeWorkspaces, 1);
    assert.equal(status.openSessions, 1);
    assert.ok(status.readyProviders >= 4);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Taksal Self-MCP aliases wire tools, enforces loopback SSRF & anti-self-approval guardrails, and gates taksal_mcp_run', async () => {
  assert.equal(normalizeMcpToolAlias('list_github_pr_b3a7acf82992d13b94aa017b'), 'list_github_pr');
  assert.equal(normalizeMcpToolAlias('run_spawnSubagent_177f95f3017453be354570e1'), 'run_spawnSubagent');

  assert.equal(resolveTaksalMcpUrl('http://127.0.0.1:4111'), 'http://127.0.0.1:4111/api/apps/taksal/v1/$mcp');
  assert.throws(() => resolveTaksalMcpUrl('https://evil.example.com'), /loopback/i);

  const cfg = buildTaksalMcpClientConfig('http://127.0.0.1:4111');
  assert.match(cfg.mcpJson, /\/api\/apps\/taksal\/v1\/\$mcp/);
  assert.match(cfg.mcpJson, /"taksal-stdio"/);

  // Hard security guardrails: NEVER allow self-approval, self-denial, or recursive same-session sendPrompt.
  assert.equal(
    validateSelfMcpCall({ alias: 'run_approveRequest', readOnly: false, requireReadOnly: false }).ok,
    false,
  );
  assert.equal(
    validateSelfMcpCall({ alias: 'run_denyRequest', readOnly: false, requireReadOnly: false }).ok,
    false,
  );
  assert.equal(
    validateSelfMcpCall({
      alias: 'run_sendPrompt',
      readOnly: false,
      requireReadOnly: false,
      callerSessionId: 7,
      args: { key: { id: 7 }, input: { prompt: 'loop forever' } },
    }).ok,
    false,
  );
  assert.equal(
    validateSelfMcpCall({
      alias: 'run_spawnSubagent',
      readOnly: false,
      requireReadOnly: true,
    }).ok,
    false,
  );
  assert.equal(
    validateSelfMcpCall({
      alias: 'list_github_pr',
      readOnly: true,
      requireReadOnly: true,
    }).ok,
    true,
  );

  // Permission gating in buildCodingAgent: taksal_mcp_run pauses in Sandbox mode, is allowed in Full Access.
  const sandboxAgent = buildCodingAgent({
    sessionId: 1,
    workspaceName: 'self-mcp-test',
    branch: 'main',
    worktreePath: process.cwd(),
    agentRole: 'lead',
    permissionMode: 'auto',
    fullAccess: false,
    modelId: 'taksal-local',
    steeringNotes: [],
  });
  const beforeTool = sandboxAgent.hooks?.beforeTool as (call: { name: string; input: Record<string, unknown> }) => Promise<unknown> | unknown;
  assert.equal(await beforeTool({ name: 'taksal_mcp_list', input: {} }), undefined);
  assert.equal(await beforeTool({ name: 'taksal_mcp_read', input: { tool: 'list_session' } }), undefined);
  const paused = (await beforeTool({ name: 'taksal_mcp_run', input: { tool: 'run_spawnSubagent' } })) as { pause?: unknown };
  assert.ok(paused?.pause, 'Expected taksal_mcp_run to pause for operator approval in Sandbox mode');

  // Verify live stdio `taksal mcp` bridge against an in-process mock Streamable HTTP MCP server.
  const http = await import('node:http');
  const { spawn } = await import('node:child_process');
  const mockServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const rpc = JSON.parse(body) as { id?: number; method?: string };
      res.writeHead(200, { 'content-type': 'application/json' });
      if (rpc.method === 'initialize') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'taksal-mock', version: '0.0.1' } } }));
      } else if (rpc.method === 'tools/list') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools: [
              { name: 'list_session_aaaaaaaaaaaaaaaaaaaaaaaa', description: 'List sessions', annotations: { readOnlyHint: true }, inputSchema: { properties: { limit: {} } } },
              { name: 'run_approveRequest_bbbbbbbbbbbbbbbbbbbbbbbb', description: 'Approve', annotations: { readOnlyHint: false }, inputSchema: { properties: {} } },
            ],
          },
        }));
      } else {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { content: [{ type: 'text', text: '{"items":[{"id":1}]}' }] } }));
      }
    });
  });

  await new Promise<void>((resolveListen) => mockServer.listen(0, '127.0.0.1', () => resolveListen()));
  const addr = mockServer.address() as { port: number };
  const mockBase = `http://127.0.0.1:${addr.port}`;
  try {
    // 1. Direct server/selfMcp.ts client against mock MCP server (strips hash & filters out approveRequest).
    const listed = await listTaksalMcpTools({ baseUrl: mockBase });
    assert.equal(listed.tools.length, 1);
    assert.equal(listed.tools[0]?.name, 'list_session');
    const called = await callTaksalMcpTool({ tool: 'list_session', requireReadOnly: true, baseUrl: mockBase });
    assert.equal(called.ok, true);
    assert.match(called.output, /"items"/);

    // 2. Stdio `taksal mcp` bridge round-trip.
    const child = spawn(process.execPath, [join(process.cwd(), 'bin/taksal.mjs'), 'mcp', '--url', mockBase], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const reply = await new Promise<string>((resolveOut, rejectOut) => {
      let acc = '';
      child.stdout.on('data', (d) => {
        acc += d.toString('utf8');
        if (acc.includes('\n')) resolveOut(acc.trim());
      });
      child.on('error', rejectOut);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'initialize', params: {} }) + '\n');
      child.stdin.end();
    });
    const parsedReply = JSON.parse(reply) as { id: number; result?: { serverInfo?: { name?: string } } };
    assert.equal(parsedReply.id, 42);
    assert.equal(parsedReply.result?.serverInfo?.name, 'taksal-mock');
  } finally {
    await new Promise<void>((resolveClose) => mockServer.close(() => resolveClose()));
  }
});

test('Merge-Conflict Overlap Radar detects cross-branch file collisions, same-worktree overlaps, and ignores separate repos', () => {
  const sample = [
    {
      id: 1,
      modifiedFiles: [
        { repoId: 10, repoLabel: 'taksal-core', workspaceId: 100, path: 'server/providers.ts' },
        { repoId: 10, repoLabel: 'taksal-core', workspaceId: 100, path: 'README.md' },
      ],
    },
    {
      id: 2,
      modifiedFiles: [
        { repoId: 10, repoLabel: 'taksal-core', workspaceId: 101, path: 'server/providers.ts' },
        { repoId: 20, repoLabel: 'taksal-web', workspaceId: 200, path: 'README.md' },
      ],
    },
    {
      id: 3,
      modifiedFiles: [
        { repoId: 10, repoLabel: 'taksal-core', workspaceId: 100, path: 'README.md' },
      ],
    },
  ];

  // Default mode focuses strictly on cross-branch / cross-worktree merge conflicts.
  const branchOnly = detectFleetFileOverlaps(sample);
  assert.equal(branchOnly.length, 1);
  assert.equal(branchOnly[0]?.sessionAId, 1);
  assert.equal(branchOnly[0]?.sessionBId, 2);
  assert.deepEqual(branchOnly[0]?.files, ['server/providers.ts']);
  assert.equal(branchOnly[0]?.sameWorktree, false);

  // Opt-in mode also detects concurrent same-worktree overlaps.
  const withSameTree = detectFleetFileOverlaps(sample, { includeSameWorktree: true });
  assert.equal(withSameTree.length, 2);
  const sameTree = withSameTree.find((o) => o.sessionAId === 1 && o.sessionBId === 3);
  assert.ok(sameTree);
  assert.deepEqual(sameTree.files, ['README.md']);
  assert.equal(sameTree.sameWorktree, true);
});

test('Background Scheduler evaluates cron, on_ci_fail, on_pr_comment, enforces daily token cap, and runs CLI dry-run', async () => {
  const at0200 = new Date(2026, 11, 7, 2, 0, 0);
  const at0215 = new Date(2026, 11, 7, 2, 15, 0);
  assert.equal(matchesCronExpression('0 2 * * *', at0200), true);
  assert.equal(matchesCronExpression('0 2 * * *', at0215), false);
  assert.equal(matchesCronExpression('*/15 * * * *', at0215), true);
  assert.equal(matchesCronExpression('@every_15m', at0215), true);
  assert.equal(matchesCronExpression('@daily', new Date(2026, 11, 7, 0, 0, 0)), true);

  const decisions = evaluateDueRoutines({
    now: at0200,
    spentTokens24h: 450_000,
    dailyTokenCap: 500_000,
    routines: [
      {
        id: 1,
        repository_id: 1,
        name: 'Nightly Visual QA',
        kind: 'visual_qa',
        trigger_kind: 'schedule',
        cron_expr: '0 2 * * *',
        token_budget: 40_000,
        enabled: 1,
        last_run_at: null,
      },
      {
        id: 2,
        repository_id: 1,
        name: 'CI Triage',
        kind: 'ci_triage',
        trigger_kind: 'on_ci_fail',
        cron_expr: null,
        token_budget: 30_000,
        enabled: 1,
        last_run_at: '2026-12-06T12:00:00.000Z',
      },
    ],
    githubPrs: [
      {
        id: 10,
        repository_id: 1,
        repo_slug: 'acme/app',
        pr_number: 42,
        state: 'open',
        ci_status: 'failing',
        unresolved_comments: 2,
        updated_at: '2026-12-07T01:30:00.000Z',
      },
    ],
  });

  assert.equal(decisions.length, 2);
  // First routine fits inside remaining 50k cap (450k + 40k <= 500k)
  assert.equal(decisions[0]?.skipped, false);
  assert.equal(decisions[0]?.triggerSource, 'schedule');
  // Second routine exceeds rolling 24h cap (490k + 30k > 500k)
  assert.equal(decisions[1]?.skipped, true);
  assert.match(decisions[1]?.skipReason ?? '', /Daily scheduler cap reached/i);

  // Verify `taksal scheduler --once --dry-run --json` CLI works cleanly offline against a fresh DB.
  const execFileAsync = promisify(execFile);
  const root = await mkdtemp(join(tmpdir(), 'taksal-sched-'));
  const freshDb = join(root, 'sched.db');
  try {
    const env = { ...process.env, TAKSAL_DB: freshDb };
    await execFileAsync(process.execPath, [join(process.cwd(), 'bin/taksal.mjs'), 'bootstrap', process.cwd(), '--json'], { env });
    const out = await execFileAsync(
      process.execPath,
      [join(process.cwd(), 'bin/taksal.mjs'), 'scheduler', '--once', '--dry-run', '--json'],
      { env },
    );
    const report = JSON.parse(out.stdout) as { dryRun: boolean; errors: string[] };
    assert.equal(report.dryRun, true);
    assert.equal(report.errors.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Write .mcp.json preserves existing servers and ACP runtimes auto-inject Taksal Self-MCP config', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-mcpjson-'));
  try {
    // Seed an existing unrelated MCP server to verify non-destructive merge.
    await writeFile(
      join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { postgres: { command: 'npx', args: ['-y', '@mcp/postgres'] } } }, null, 2),
    );
    const res = await writeTaksalMcpJsonToRepo({ repoPath: dir, baseUrl: 'http://127.0.0.1:4111' });
    assert.equal(res.created, false);
    assert.equal(res.serverCount, 3);
    const written = JSON.parse(await readFile(res.path, 'utf8')) as {
      mcpServers: Record<string, { url?: string; command?: string }>;
    };
    assert.equal(written.mcpServers.postgres?.command, 'npx');
    assert.equal(written.mcpServers.taksal?.url, 'http://127.0.0.1:4111/api/apps/taksal/v1/$mcp');
    assert.equal(written.mcpServers['taksal-stdio']?.command, 'npx');

    // Loopback-only guard must still reject external URLs.
    await assert.rejects(
      () => writeTaksalMcpJsonToRepo({ repoPath: dir, baseUrl: 'https://evil.example.com' }),
      /loopback/i,
    );

    // ACP Self-MCP builder + runtime constructors must succeed cleanly across Claude, Codex, and Gemini.
    const acpCfg = buildAcpSelfMcpConfig({ baseUrl: 'http://127.0.0.1:4111', sessionId: 9 });
    assert.equal(acpCfg.mcpServers.length, 2);
    assert.equal(acpCfg.extraEnv.TAKSAL_SESSION_ID, '9');
    assert.equal(acpCfg.extraEnv.TAKSAL_MCP_URL, 'http://127.0.0.1:4111/api/apps/taksal/v1/$mcp');

    for (const kind of ['acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom'] as const) {
      const rt = createAcpRuntimeForKind(kind, dir, { sessionId: 9, baseUrl: 'http://127.0.0.1:4111' });
      assert.ok(rt && typeof rt.prompt === 'function', `Expected valid ACP runtime for ${kind}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 1: GitHub PR Inspector, ANSI stripping, file:line log annotations, and Actions/Logs viewer fallback', async () => {
  const dirty = '\u001b[31mError:\u001b[0m build failed in \u001b[1mserver/github.ts:88\u001b[0m';
  assert.equal(stripAnsiCodes(dirty), 'Error: build failed in server/github.ts:88');

  const logSample = [
    '::error file=server/providers.ts,line=42::Rate-limit cooldown mismatch',
    '    at resolveProviderChain (server/providers.ts:118:14)',
    'pages/workbench.page.tsx(512,9): error TS2345: Argument of type string is not assignable',
  ].join('\n');
  const locs = extractLogFileLocations(logSample);
  assert.ok(locs.length >= 2);
  assert.equal(locs[0]?.file, 'server/providers.ts');
  assert.equal(locs[0]?.line, 42);
  assert.ok(locs.some((l) => l.file === 'pages/workbench.page.tsx' && l.line === 512));

  // Offline fixture slug (no slash) exercises deterministic fallback cleanly without network dependency.
  const detail = await fetchGithubPrDetail({
    repoSlug: 'offline-taksal-fixture',
    prNumber: 214,
    fallbackTitle: 'Add GitHub Actions log viewer',
    fallbackAuthor: 'rbaljinder',
    headBranch: 'feat/actions-logs',
    baseBranch: 'main',
    fallbackState: 'open',
  });
  assert.equal(detail.source, 'fallback');
  assert.equal(detail.prNumber, 214);
  assert.ok(detail.commits.length >= 1);
  assert.ok(detail.diffPatch.includes('diff --git'));

  const runs = await listGithubWorkflowRuns({ repoSlug: 'offline-taksal-fixture', branch: 'feat/actions-logs' });
  assert.equal(runs.ok, true);
  assert.ok(runs.runs.length >= 2);

  const jobDetail = await fetchWorkflowRunJobsAndLogs({ repoSlug: 'offline-taksal-fixture', runId: 904210 });
  assert.ok(jobDetail.jobs.length >= 1);
  assert.ok(jobDetail.logText.length > 20);
  assert.ok(jobDetail.annotations.length >= 1);
});

test('Wave 2: Ripgrep regex/glob code search and multi-language symbol indexer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-rg-'));
  try {
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(
      join(dir, 'src', 'auth.ts'),
      [
        'export interface SessionToken { readonly id: string; }',
        'export async function verifySessionToken(raw: string): Promise<boolean> {',
        '  return raw.startsWith("tok_");',
        '}',
        'export const rotateToken = defineCommand({ target: "session" });',
      ].join('\n'),
    );
    await writeFile(
      join(dir, 'src', 'schema.sql'),
      'CREATE TABLE IF NOT EXISTS audit_events (id INTEGER PRIMARY KEY);\n',
    );
    await writeFile(join(dir, 'README.md'), 'verifySessionToken mentioned in docs\n');

    const globbed = await searchWorktreeFiles(dir, 'verifySession\\w+', {
      regex: true,
      caseSensitive: true,
      glob: '*.ts',
      maxHits: 20,
    });
    assert.ok(globbed.hits.length >= 1);
    assert.equal(globbed.hits.every((h) => h.path.endsWith('.ts')), true);
    assert.equal(globbed.hits[0]?.path, 'src/auth.ts');

    const symbols = await indexWorktreeSymbols(dir, 'Token');
    assert.ok(symbols.some((s) => s.name === 'SessionToken' && s.kind === 'interface'));
    assert.ok(symbols.some((s) => s.name === 'verifySessionToken' && s.kind === 'function'));
    assert.ok(symbols.some((s) => s.name === 'rotateToken' && s.kind === 'command'));

    const tables = await indexWorktreeSymbols(dir, 'audit_events');
    assert.ok(tables.some((s) => s.name === 'audit_events' && s.kind === 'table'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 3: Repo rules discovery, live disk pinned file slicing, and structured compaction checkpoints', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-ctx-'));
  try {
    await writeFile(join(dir, 'AGENTS.md'), '# Repo Guidelines\nAlways run npm test before pushing.\n');
    await writeFile(
      join(dir, 'handler.ts'),
      ['line 1', 'line 2', 'export function greet() {', '  return "hello";', '}', 'line 6'].join('\n'),
    );

    const rules = discoverRepoRules(dir);
    assert.equal(rules.length, 1);
    assert.equal(rules[0]?.path, 'AGENTS.md');
    assert.match(rules[0]?.content ?? '', /npm test/);

    const slice = readLivePinnedContent(dir, 'handler.ts:3-5');
    assert.ok(slice);
    assert.equal(slice.fromDisk, true);
    assert.match(slice.content, /3: export function greet/);
    assert.match(slice.content, /5: \}/);
    assert.equal(slice.content.includes('line 1'), false);

    // Reject path traversal outside worktree.
    assert.equal(readLivePinnedContent(dir, '../etc/passwd'), null);

    const compact = buildCompactionSummary(
      [
        { role: 'user', content: 'Refactor auth middleware and add retry backoff' },
        { role: 'assistant', content: 'Encountered TypeError: cannot read properties of undefined', tool_name: 'run_shell' },
        { role: 'user', content: 'Fix the null guard' },
        { role: 'assistant', content: 'Patched null guard in server/providers.ts', tool_name: 'write_file' },
        { role: 'user', content: 'Turn 3' },
        { role: 'assistant', content: 'Turn 3 ok' },
        { role: 'user', content: 'Turn 4' },
        { role: 'assistant', content: 'Turn 4 ok' },
      ],
      {
        modifiedFiles: ['server/providers.ts', 'tests/taksal.test.ts'],
        planSteps: ['[completed] Add null guard', '[in_progress] Run tests'],
      },
    );
    assert.equal(compact.compactedCount, 4);
    assert.match(compact.summary, /server\/providers\.ts/);
    assert.match(compact.summary, /Add null guard/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 4: Workspace service preset discovery and interactive Playwright preview inspection', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-svc-'));
  try {
    await mkdir(join(dir, '.taksal'), { recursive: true });
    await writeFile(
      join(dir, '.taksal', 'services.json'),
      JSON.stringify({ services: [{ name: 'api-gateway', command: 'node api.mjs', kind: 'process', port: 4310 }] }),
    );
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'demo', scripts: { dev: 'vite --port 5173', start: 'node index.js' } }),
    );
    await writeFile(
      join(dir, 'docker-compose.yml'),
      'services:\n  postgres:\n    image: postgres:16\n  redis:\n    image: redis:7\n',
    );

    const presets = discoverWorkspaceServices(dir);
    assert.ok(presets.some((p) => p.name === 'api-gateway' && p.source === 'taksal' && p.defaultPort === 4310));
    assert.ok(presets.some((p) => p.command === 'npm run dev' && p.source === 'package.json'));
    assert.ok(presets.some((p) => p.source === 'docker-compose' && p.kind === 'compose'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // Exercise interactive Playwright preview (navigate + click + scroll) against the built-in loopback demo app.
  const srv = await startManagedService({
    sessionId: 99,
    workspaceId: 99,
    cwd: process.cwd(),
    name: 'interactive-preview-test',
    command: 'taksal:demo-http',
  });
  try {
    const snap = await interactLocalPreviewUrl({
      url: srv.previewUrl!,
      path: '/',
      action: 'navigate',
      viewportWidth: 1280,
    });
    assert.equal(snap.ok, true);
    assert.equal(snap.statusCode, 200);
    assert.ok(snap.screenshotDataUrl && snap.screenshotDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(Array.isArray(snap.networkEntries) && snap.networkEntries.length >= 1);
  } finally {
    await stopManagedService({ pid: srv.pid, pgid: srv.pgid, kind: srv.kind });
  }
});

test('ACP pre-flight guard detects missing CLI binaries cleanly, discovers bundled harnesses, and desktop launcher enforces loopback', () => {
  // Missing ACP binary on empty PATH must report available=false with updated install hint (never throw/crash).
  const missing = resolveAcpBinaryAvailability('acp_claude', '');
  assert.equal(missing.available, false);
  assert.equal(missing.bundled, false);
  assert.equal(missing.binary, 'claude-agent-acp');
  assert.match(missing.installHint, /@agentclientprotocol\/claude-agent-acp/);

  // Bundled leading ACP harnesses (`claude-agent-acp`, `codex-acp`, `gemini`) must resolve automatically from node_modules/.bin.
  for (const kind of ['acp_claude', 'acp_codex', 'acp_gemini'] as const) {
    const bundled = resolveAcpBinaryAvailability(kind);
    assert.equal(bundled.available, true, `Expected bundled ${kind} binary to be available`);
    assert.equal(bundled.bundled, true, `Expected ${kind} to resolve from Taksal bundled node_modules/.bin`);
    assert.ok(bundled.resolvedPath, `Expected resolvedPath for ${kind}`);
  }

  // Desktop app launcher must reject non-loopback URLs (SSRF / command injection guard).
  assert.throws(() => launchDesktopAppWindow('https://evil.example.com', { dryRun: true }), /loopback/i);

  // Dry-run loopback URL returns structured result cleanly.
  const dry = launchDesktopAppWindow('http://localhost:4111/', { dryRun: true, fallbackToTab: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.url, 'http://localhost:4111/');
});

test('Wave 5: Batched inline PR review + suggestion blocks, thread resolve, branch update, Pre-Merge Gate, and Fix All Threads prompt', async () => {
  const formatted = formatInlineReviewCommentBody('Avoid mutating input array', 'const copy = [...items];');
  assert.match(formatted, /```suggestion\nconst copy = \[\.\.\.items\];\n```/);

  const batched = await submitBatchedGithubPrReview({
    repoSlug: 'offline-fixture',
    prNumber: 77,
    event: 'REQUEST_CHANGES',
    body: 'Two small polish items.',
    comments: [
      { path: 'server/github.ts', line: 44, body: 'Guard empty slug', suggestion: 'if (!slug) return null;' },
      { path: 'commands.ts', line: 120, body: 'Add max length check' },
    ],
  });
  assert.equal(batched.ok, true);
  assert.equal(batched.count, 2);

  const resolved = await resolveGithubPrThread({ repoSlug: 'offline-fixture', prNumber: 77, resolve: true });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.resolved, true);

  const updated = await updateGithubPrBranch({ repoSlug: 'offline-fixture', prNumber: 77 });
  assert.equal(updated.ok, true);

  const blockedGate = evaluatePreMergeGate({
    state: 'open',
    ciStatus: 'failing',
    reviewDecision: 'changes_requested',
    unresolvedComments: 2,
    taksalVerifyStatus: 'failed',
  });
  assert.equal(blockedGate.readyToMerge, false);
  assert.ok(blockedGate.blockers.length >= 3);

  const readyGate = evaluatePreMergeGate({
    state: 'open',
    ciStatus: 'passing',
    reviewDecision: 'approved',
    unresolvedComments: 0,
    taksalVerifyStatus: 'passed',
  });
  assert.equal(readyGate.readyToMerge, true);
  assert.equal(readyGate.blockers.length, 0);

  const fixPrompt = buildFixAllThreadsPrompt({
    repoSlug: 'rbaljinder/taksal',
    prNumber: 12,
    title: 'Add inline diff review',
    headBranch: 'feat/diff-review',
    threads: [{ file: 'server/worktree.ts', line: 148, author: 'maya', body: 'Cap untracked lines at 80.' }],
  });
  assert.match(fixPrompt, /server\/worktree\.ts:148/);
  assert.match(fixPrompt, /Cap untracked lines at 80/);
});

test('Wave 6: Compact Repo Map prioritizes modified files and Live Prompt Inspector calculates cacheable prefix ratio', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-repomap-'));
  try {
    await mkdir(join(dir, 'server'), { recursive: true });
    await writeFile(join(dir, 'AGENTS.md'), '# Rules\nKeep commands two-phase.\n');
    await writeFile(
      join(dir, 'server', 'billing.ts'),
      'export interface Invoice { id: number; }\nexport async function chargeInvoice(id: number) { return id; }\n',
    );
    await writeFile(join(dir, 'commands.ts'), 'export const runBilling = defineCommand({ target: "session" });\n');

    const map = buildCompactRepoMap(dir, { modifiedFiles: ['server/billing.ts'] });
    assert.ok(map.filesIndexed >= 2);
    assert.ok(map.symbolsIndexed >= 2);
    assert.match(map.text, /server\/billing\.ts \[MODIFIED\]:.*chargeInvoice/);
    assert.match(map.text, /runBilling/);

    const report = buildPromptInspectorBreakdown({
      worktreePath: dir,
      modelId: 'claude-sonnet-4-6',
      modifiedFiles: ['server/billing.ts'],
      contextItems: [{ kind: 'file', ref: 'server/billing.ts', title: 'billing.ts', content: 'code', tokens_est: 200, enabled: 1 }],
      discoveredSkills: [],
      messages: [{ role: 'user', content: 'Add invoice retry logic' }],
    });
    assert.ok(report.totalTokens > 1800);
    assert.ok(report.cacheablePct >= 80);
    assert.ok(report.blocks.some((b) => b.kind === 'repo_map' && b.cacheable));
    assert.ok(report.blocks.some((b) => b.kind === 'rules' && b.cacheable));
    assert.ok(report.blocks.some((b) => b.kind === 'history' && !b.cacheable));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 7: Cross-repo sibling service env injection, port collision detector, SPEC flow journeys, and PR proof Markdown', async () => {
  const sibEnv = buildSiblingServiceEnv([
    { alias: 'api-core', name: 'api', port: 4210, previewUrl: 'http://127.0.0.1:4210' },
    { alias: 'web-ui', name: 'web', port: 4220 },
  ]);
  assert.equal(sibEnv.TAKSAL_SVC_API_CORE_URL, 'http://127.0.0.1:4210');
  assert.equal(sibEnv.TAKSAL_SVC_API_CORE_PORT, '4210');
  assert.equal(sibEnv.TAKSAL_SVC_WEB_UI_URL, 'http://127.0.0.1:4220');

  const collisions = detectPortCollisions([
    { id: 1, session_id: 1, name: 'api', port: 4200, status: 'healthy' },
    { id: 2, session_id: 2, name: 'web', port: 4200, status: 'running' },
    { id: 3, session_id: 3, name: 'db', port: 4210, status: 'healthy' },
    { id: 4, session_id: 4, name: 'old', port: 4210, status: 'stopped' },
  ]);
  assert.equal(collisions.length, 1);
  assert.equal(collisions[0]?.port, 4200);
  assert.equal(collisions[0]?.processes.length, 2);

  const flows = parseSpecFlowSteps(
    '- [ ] Smoke flow | flow: goto / -> expect "Taksal Isolated Test App"\n',
  );
  assert.equal(flows.length, 1);
  assert.equal(flows[0]?.steps.length, 2);

  const srv = await startManagedService({
    sessionId: 101,
    workspaceId: 101,
    cwd: process.cwd(),
    name: 'flow-test-app',
    command: 'taksal:demo-http',
  });
  try {
    const flowRes = await runSpecFlowJourney({
      url: srv.previewUrl!,
      name: flows[0]!.name,
      steps: flows[0]!.steps,
    });
    assert.equal(flowRes.ok, true);
  } finally {
    await stopManagedService({ pid: srv.pid, pgid: srv.pgid, kind: srv.kind });
  }

  const proofMd = buildVerificationProofMarkdown({
    specPath: 'SPEC.md',
    status: 'passed',
    passedChecks: 4,
    totalChecks: 4,
    consoleErrors: 0,
    viewportsCaptured: 3,
    checks: [{ kind: 'preview', name: 'Flow: Smoke flow', status: 'passed', detail: 'Completed 2/2 steps' }],
  });
  assert.match(proofMd, /Taksal Verification Proof/);
  assert.match(proofMd, /Flow: Smoke flow/);
});

test('Wave 8: Stacked PR DAG, Workflow Dispatch & Artifacts, Reusable Context Packs, and Worktree DB hooks', async () => {
  const dag = buildPrDependencyGraph([
    {
      id: 1,
      repo_slug: 'acme/app',
      pr_number: 10,
      title: 'Base schema migration',
      state: 'open',
      head_branch: 'feat/schema',
      base_branch: 'main',
      ci_status: 'passing',
      review_decision: 'approved',
      unresolved_comments: 0,
    },
    {
      id: 2,
      repo_slug: 'acme/app',
      pr_number: 11,
      title: 'API endpoints stacked on schema',
      state: 'open',
      head_branch: 'feat/api',
      base_branch: 'feat/schema',
      ci_status: 'passing',
      review_decision: 'approved',
      unresolved_comments: 0,
    },
    {
      id: 3,
      repo_slug: 'acme/web',
      pr_number: 5,
      title: 'UI wiring',
      body: 'Depends on acme/app#11',
      state: 'open',
      head_branch: 'feat/api',
      base_branch: 'main',
      ci_status: 'passing',
      review_decision: 'approved',
      unresolved_comments: 0,
    },
  ]);
  assert.equal(dag.hasStackOrMultiRepo, true);
  assert.equal(dag.waves.length, 3);
  assert.deepEqual(
    dag.mergeOrder.map((n) => n.key),
    ['acme/app#10', 'acme/app#11', 'acme/web#5'],
  );

  const root = await mkdtemp(join(tmpdir(), 'taksal-w8-'));
  try {
    // Workflow dispatch discovery
    await mkdir(join(root, '.github', 'workflows'), { recursive: true });
    await writeFile(
      join(root, '.github', 'workflows', 'release.yml'),
      [
        'name: Release Check',
        'on:',
        '  workflow_dispatch:',
        '    inputs:',
        '      env:',
        '        description: Target environment',
        '        default: staging',
      ].join('\n'),
    );
    const wfs = discoverRepoWorkflowDispatches(root);
    assert.equal(wfs.length, 1);
    assert.equal(wfs[0]?.file, 'release.yml');
    assert.equal(wfs[0]?.inputs[0]?.name, 'env');
    assert.equal(wfs[0]?.inputs[0]?.defaultValue, 'staging');

    const arts = await listGithubRunArtifacts({ repoSlug: 'offline-fixture', runId: 904210 });
    assert.equal(arts.source, 'fallback');
    assert.ok(arts.artifacts.length >= 1);

    // Context Packs round-trip + path traversal guard
    await writeFile(join(root, 'README.md'), '# Pack Demo\nHello context packs.\n');
    const saved = saveContextPack(root, {
      name: 'Core Auth Pack',
      files: ['README.md', '../etc/passwd'],
      notes: [{ title: 'Invariant', content: 'Always verify worktree containment.' }],
    });
    assert.equal(saved.slug, 'core-auth-pack');
    assert.deepEqual(saved.files, ['README.md']);

    const packs = discoverContextPacks(root);
    assert.equal(packs.length, 1);
    const hydrated = hydrateContextPackItems(root, packs[0]!);
    assert.equal(hydrated.length, 2);
    assert.match(hydrated[0]?.content ?? '', /Hello context packs/);

    // Worktree DB hooks discovery & execution with sibling env
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name: 'demo', scripts: { 'db:seed': 'echo seeded-$TAKSAL_SVC_API_PORT' } }),
    );
    const hooks = discoverWorktreeDbHooks(root);
    assert.ok(hooks.some((h) => h.kind === 'seed' && h.command === 'npm run db:seed'));
    const run = await runWorktreeDbHookCommand({
      worktreePath: root,
      command: 'echo "seeded-$TAKSAL_SVC_API_PORT"',
      siblingServices: [{ alias: 'api', name: 'api', port: 4211 }],
    });
    assert.equal(run.ok, true);
    assert.match(run.output, /seeded-4211/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Environment & Provider Doctor probes zero-secret env presence, custom keys, ACP CLIs, and local toolchain', async () => {
  const sentinelSecret = 'sk-taksal-never-leak-9876543210';
  const prevCustom = process.env.TAKSAL_TEST_CUSTOM_KEY;
  process.env.TAKSAL_TEST_CUSTOM_KEY = sentinelSecret;
  try {
    const report = await runEnvironmentDoctor({
      extraEnvVars: ['TAKSAL_TEST_CUSTOM_KEY', 'TAKSAL_TEST_MISSING_KEY', 'invalid-name!'],
    });
    assert.ok(report.checkedAt.length > 0);
    assert.ok(report.nodeVersion.startsWith('v'));
    assert.ok(report.totalCount >= 10);
    assert.equal(report.canRunLiveAi, true);

    const customReady = report.items.find((i) => i.id === 'env_taksal_test_custom_key');
    assert.equal(customReady?.status, 'ready');
    assert.equal(customReady?.category, 'ai_providers');

    const customMissing = report.items.find((i) => i.id === 'env_taksal_test_missing_key');
    assert.equal(customMissing?.status, 'missing');
    assert.match(customMissing?.setupCommand ?? '', /export TAKSAL_TEST_MISSING_KEY=/);

    // Invalid env var name must be safely ignored
    assert.equal(report.items.some((i) => i.name.includes('invalid-name')), false);

    // Toolchain probes must be present, with git ready on this host
    const gitItem = report.items.find((i) => i.id === 'tool_git');
    assert.equal(gitItem?.status, 'ready');
    assert.ok(report.items.some((i) => i.id === 'tool_gh' && i.category === 'toolchain'));
    assert.ok(report.items.some((i) => i.id === 'tool_rg' && i.category === 'toolchain'));
    assert.ok(report.items.some((i) => i.id === 'tool_playwright' && i.category === 'toolchain'));

    // Strictly zero-secret: raw secret value must NEVER appear anywhere in serialized output
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(sentinelSecret), false);
  } finally {
    if (prevCustom === undefined) {
      delete process.env.TAKSAL_TEST_CUSTOM_KEY;
    } else {
      process.env.TAKSAL_TEST_CUSTOM_KEY = prevCustom;
    }
  }
});

test('ACP runtime pool and cold-start multi-turn history carryover stay bounded and clean up properly', async () => {
  // Empty history returns raw prompt unchanged
  assert.equal(buildAcpPromptWithHistory('Fix lint error', []), 'Fix lint error');

  // Prior turns are included cleanly on cold ACP start and bounded in size
  const withHistory = buildAcpPromptWithHistory('Now add a unit test', [
    { role: 'user', content: 'Inspect server/agent.ts' },
    { role: 'assistant', content: [{ type: 'text', text: 'Found executeCodingTurn in server/agent.ts.' }] },
  ]);
  assert.match(withHistory, /Recent conversation context/);
  assert.match(withHistory, /User: Inspect server\/agent\.ts/);
  assert.match(withHistory, /Assistant: Found executeCodingTurn/);
  assert.match(withHistory, /Current user request:\nNow add a unit test/);

  // Runtime pool cleanup is safe even when empty
  await closePooledAcpRuntime(99999);
  assert.equal(getPooledAcpRuntimeCount(), 0);

  // Local CLI auth probe detects env token presence without leaking values
  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-test-probe-only';
  try {
    const auth = detectLocalCliAuth('acp_codex');
    assert.equal(auth.signedIn, true);
    assert.equal(auth.source, 'OPENAI_API_KEY');
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
  }
});

test('Wave 9A: mid-turn cancel registry, allowlisted CLI sign-in flow, and granular Git worktree stage/unstage/stash/amend ops', async () => {
  // 1. Mid-turn cancel is safe when no turn is running
  assert.equal(hasActiveTurn(424242), false);
  const idleCancel = await cancelActiveTurn(424242);
  assert.equal(idleCancel.cancelled, false);

  // 2. Allowlisted CLI sign-in flow (dry-run + invalid target rejection)
  const dryClaude = await launchCliSignInFlow('acp_claude', { dryRun: true });
  assert.equal(dryClaude.ok, true);
  assert.equal(dryClaude.command, 'claude login');
  const dryGh = await launchCliSignInFlow('tool_gh', { dryRun: true });
  assert.equal(dryGh.command, 'gh auth login --web');
  await assert.rejects(() => launchCliSignInFlow('evil_cmd' as never, { dryRun: true }), /Unsupported sign-in target/);

  // 3. Real Git worktree stage, unstage, path traversal guard, stash, stash_pop, and amend
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w9a-'));
  try {
    await execFileAsync('git', ['init', '-b', 'main', dir]);
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.email', 'test@taksal.local'], { cwd: dir });
    await writeFile(join(dir, 'a.ts'), 'export const a = 1;\n', 'utf8');
    await execFileAsync('git', ['add', '-A'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: dir });

    await writeFile(join(dir, 'a.ts'), 'export const a = 2;\n', 'utf8');
    await writeFile(join(dir, 'b.ts'), 'export const b = 1;\n', 'utf8');

    // Stage single file
    const staged = await runWorktreeGitOp(dir, { op: 'stage', filePath: 'a.ts' });
    assert.equal(staged.ok, true);
    assert.deepEqual(staged.state.stagedFiles, ['a.ts']);

    // Traversal must be rejected
    await assert.rejects(() => runWorktreeGitOp(dir, { op: 'stage', filePath: '../etc/passwd' }), /Invalid relative file path/);

    // Unstage single file
    const unstaged = await runWorktreeGitOp(dir, { op: 'unstage', filePath: 'a.ts' });
    assert.equal(unstaged.ok, true);
    assert.deepEqual(unstaged.state.stagedFiles, []);

    // Stash and pop
    const stashed = await runWorktreeGitOp(dir, { op: 'stash', message: 'wip check' });
    assert.equal(stashed.ok, true);
    assert.equal(stashed.state.stashCount, 1);

    const popped = await runWorktreeGitOp(dir, { op: 'stash_pop' });
    assert.equal(popped.ok, true);
    assert.equal(popped.state.stashCount, 0);

    // Stage all & amend commit message
    await runWorktreeGitOp(dir, { op: 'stage' });
    const amended = await runWorktreeGitOp(dir, { op: 'amend', message: 'init amended' });
    assert.equal(amended.ok, true);
    assert.equal(amended.state.lastCommitSubject, 'init amended');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 9B: zero-secret external .mcp.json loader/probe/call bridge & Mistri 1.6.0 pass@k eval benchmark', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w9b-'));
  try {
    // 1. Write .mcp.json with Taksal self-MCP entries (must be skipped) + external stdio & http entries with env secrets
    await writeFile(
      join(dir, '.mcp.json'),
      JSON.stringify(
        {
          mcpServers: {
            taksal: { type: 'http', url: 'http://127.0.0.1:4111/api/apps/taksal/v1/$mcp' },
            'taksal-stdio': { command: 'npx', args: ['taksal', 'mcp'] },
            linear: {
              command: 'nonexistent-linear-mcp-binary-xyz',
              args: ['--stdio'],
              env: { LINEAR_API_KEY: 'lin_api_secret_must_never_leak' },
            },
            docs: {
              url: 'http://127.0.0.1:1/mcp',
            },
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const configs = loadExternalMcpConfigs(dir);
    assert.equal(configs.length, 2, 'Self-MCP entries must be skipped to prevent recursion');
    assert.deepEqual(
      configs.map((c) => c.name).sort(),
      ['docs', 'linear'],
    );
    const linearCfg = configs.find((c) => c.name === 'linear');
    assert.ok(linearCfg);
    assert.deepEqual(linearCfg.envKeys, ['LINEAR_API_KEY']);
    assert.equal(
      JSON.stringify(configs).includes('lin_api_secret_must_never_leak'),
      false,
      'Zero-secret invariant: raw env secret value must never be returned',
    );

    // 2. Probing unreachable servers must return structured unreachable results cleanly without throwing
    const probes = await probeWorktreeMcpServers(dir, 1000);
    assert.equal(probes.length, 2);
    assert.ok(probes.every((p) => p.status === 'unreachable' && typeof p.latencyMs === 'number'));

    // 3. Calling a missing or unreachable external MCP server must fail safely without throwing
    const missingCall = await callExternalMcpTool({
      worktreePath: dir,
      serverName: 'unknown-server',
      toolName: 'list_issues',
    });
    assert.equal(missingCall.ok, false);
    assert.match(missingCall.output, /not configured/);

    const unreachableCall = await callExternalMcpTool({
      worktreePath: dir,
      serverName: 'docs',
      toolName: 'search',
      timeoutMs: 1000,
    });
    assert.equal(unreachableCall.ok, false);

    // 4. Mistri 1.6.0 sandboxed multi-trial pass@k + USD cost ceiling benchmark
    const summary = await runSessionEvalSuite({ trials: 1, maxCostUsd: 1.0 });
    assert.equal(summary.trials, 1);
    assert.equal(summary.maxCostUsd, 1.0);
    assert.equal(summary.failed, 0);
    assert.equal(summary.passed, summary.total);
    assert.equal(summary.passAtK, 1);
    assert.equal(summary.pausedAndResumed, true);
    assert.ok(summary.meanCostUsd >= 0);
    assert.ok(summary.cases.length >= 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 10A: per-turn worktree Git tree checkpoints preserve untracked files and rewind reversibly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w10a-'));
  try {
    await execFileAsync('git', ['init', '-b', 'main', dir]);
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.email', 'test@taksal.local'], { cwd: dir });
    await writeFile(join(dir, 'tracked.ts'), 'export const v = 1;\n', 'utf8');
    await writeFile(join(dir, 'keep.ts'), 'export const keep = true;\n', 'utf8');
    await execFileAsync('git', ['add', '-A'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: dir });

    // Create an untracked draft + modify tracked file before turn #1 checkpoint
    await writeFile(join(dir, 'tracked.ts'), 'export const v = 2;\n', 'utf8');
    await writeFile(join(dir, 'draft.ts'), 'export const draft = "before";\n', 'utf8');

    const cp1 = await captureWorktreeCheckpoint({
      worktreePath: dir,
      sessionId: 77,
      turnNumber: 1,
      label: 'Refactor tracked.ts safely',
    });
    assert.ok(cp1);
    assert.equal(cp1.turnNumber, 1);
    assert.ok(cp1.treeOid.length >= 40);

    // Checkpoints stored inside .git must not pollute git status
    const statusBefore = await execFileAsync('git', ['status', '--porcelain'], { cwd: dir });
    assert.equal(statusBefore.stdout.includes('taksal-checkpoints'), false);

    // Simulate a bad agent turn: break tracked.ts, delete keep.ts, add unwanted.ts
    await writeFile(join(dir, 'tracked.ts'), 'export const v = 999;\n', 'utf8');
    await rm(join(dir, 'keep.ts'));
    await writeFile(join(dir, 'unwanted.ts'), 'export const bad = true;\n', 'utf8');

    // Rewind to cp1
    const rewound = await restoreWorktreeCheckpoint({
      worktreePath: dir,
      sessionId: 77,
      checkpointId: cp1.id,
    });
    assert.equal(rewound.ok, true);
    assert.ok(rewound.safetyCheckpointId);
    assert.equal(rewound.removedFiles, 1);
    assert.equal(await readFile(join(dir, 'tracked.ts'), 'utf8'), 'export const v = 2;\n');
    assert.equal(await readFile(join(dir, 'keep.ts'), 'utf8'), 'export const keep = true;\n');
    assert.equal(await readFile(join(dir, 'draft.ts'), 'utf8'), 'export const draft = "before";\n');
    await assert.rejects(() => readFile(join(dir, 'unwanted.ts'), 'utf8'));

    // Undo the rewind via the auto-saved pre_rewind safety checkpoint
    const listed = await listWorktreeCheckpoints(dir, 77);
    assert.equal(listed.length, 2);
    assert.equal(listed[0]?.kind, 'pre_rewind');
    const undone = await restoreWorktreeCheckpoint({
      worktreePath: dir,
      sessionId: 77,
      checkpointId: rewound.safetyCheckpointId!,
    });
    assert.equal(undone.ok, true);
    assert.equal(await readFile(join(dir, 'tracked.ts'), 'utf8'), 'export const v = 999;\n');
    assert.equal(await readFile(join(dir, 'unwanted.ts'), 'utf8'), 'export const bad = true;\n');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 10B: AI Pre-PR Diff Review parses exact hunk lines, flags security/hygiene issues, and passes clean diffs', () => {
  const riskyDiff = [
    'diff --git a/server/api.ts b/server/api.ts',
    '--- a/server/api.ts',
    '+++ b/server/api.ts',
    '@@ -10,2 +10,6 @@',
    ' export function run(userArg: string) {',
    '+  const res = execSync(`ls ${userArg}`);',
    '+  console.log("debug", res);',
    '+  const cast = res as any;',
    '+  // TODO: clean up before merge',
    '   return cast;',
    ' }',
    'diff --git a/server/helper.ts b/server/helper.ts',
    '--- a/server/helper.ts',
    '+++ b/server/helper.ts',
    '@@ -1,1 +1,2 @@',
    '+export const helper = 1;',
  ].join('\n');

  const parsed = parseAddedDiffLines(riskyDiff);
  assert.deepEqual(parsed.files, ['server/api.ts', 'server/helper.ts']);
  assert.equal(parsed.addedLines[0]?.line, 11);

  const report = analyzeUnifiedDiffForReview(riskyDiff);
  assert.equal(report.filesReviewed, 2);
  assert.equal(report.highCount, 1, 'Should flag shell interpolation as high severity');
  assert.ok(report.mediumCount >= 2, 'Should flag console.log and as any as medium severity');
  assert.ok(report.findings.some((f) => f.category === 'test'), 'Should note missing tests when 2+ prod files changed');
  assert.equal(report.findings[0]?.severity, 'high', 'Findings should be sorted high -> medium -> low');

  const cleanDiff = [
    'diff --git a/server/clean.ts b/server/clean.ts',
    '--- a/server/clean.ts',
    '+++ b/server/clean.ts',
    '@@ -1,1 +1,2 @@',
    '+export function add(a: number, b: number): number { return a + b; }',
  ].join('\n');
  const cleanReport = analyzeUnifiedDiffForReview(cleanDiff);
  assert.equal(cleanReport.findings.length, 0);
  assert.match(cleanReport.summary, /clean/i);
});

test('Wave 14: single-hunk Git stage/unstage/revert, patch check/apply, cancellable terminal stop, and Markdown export', async () => {
  const execFileAsync = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), 'taksal-wave14-'));
  try {
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.name', 'Taksal'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.email', 'taksal@local'], { cwd: dir });

    // Create a file with enough spacing so 2 edits form 2 distinct unified diff hunks.
    const baseLines = Array.from({ length: 24 }, (_, idx) => `line-${idx + 1}`).join('\n') + '\n';
    await writeFile(join(dir, 'multi.txt'), baseLines, 'utf8');
    await execFileAsync('git', ['add', 'multi.txt'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: dir });

    const editedLines = baseLines
      .replace('line-2\n', 'line-2-UPDATED-HUNK-1\n')
      .replace('line-22\n', 'line-22-UPDATED-HUNK-2\n');
    await writeFile(join(dir, 'multi.txt'), editedLines, 'utf8');

    const diffRes = await execFileAsync('git', ['diff', '--', 'multi.txt'], { cwd: dir });
    const hunks = splitPatchIntoHunks(diffRes.stdout);
    assert.equal(hunks.length, 2, 'Expected 2 separate hunks');
    assert.equal(splitFilePatchIntoHunks(diffRes.stdout).length, 2, 'Client hunk splitter should match server');

    // Stage ONLY hunk 1 — hunk 2 must remain unstaged!
    const staged = await runWorktreeHunkOp(dir, { op: 'stage_hunk', patchText: hunks[0]!.patch });
    assert.equal(staged.ok, true, staged.message);
    const cachedDiff = await execFileAsync('git', ['diff', '--cached', '--', 'multi.txt'], { cwd: dir });
    assert.match(cachedDiff.stdout, /line-2-UPDATED-HUNK-1/);
    assert.doesNotMatch(cachedDiff.stdout, /line-22-UPDATED-HUNK-2/);

    // Unstage hunk 1 cleanly
    const unstaged = await runWorktreeHunkOp(dir, { op: 'unstage_hunk', patchText: hunks[0]!.patch });
    assert.equal(unstaged.ok, true, unstaged.message);
    const cachedAfterUnstage = await execFileAsync('git', ['diff', '--cached', '--', 'multi.txt'], { cwd: dir });
    assert.equal(cachedAfterUnstage.stdout.trim(), '');

    // Revert ONLY hunk 2 — hunk 1 must remain intact in working tree!
    const reverted = await runWorktreeHunkOp(dir, { op: 'revert_hunk', patchText: hunks[1]!.patch });
    assert.equal(reverted.ok, true, reverted.message);
    const contentAfterRevert = await readFile(join(dir, 'multi.txt'), 'utf8');
    assert.match(contentAfterRevert, /line-2-UPDATED-HUNK-1/);
    assert.match(contentAfterRevert, /line-22\n/);
    assert.doesNotMatch(contentAfterRevert, /line-22-UPDATED-HUNK-2/);

    // Dry-run check & re-apply hunk 2 via check_patch + apply_patch
    const checked = await runWorktreeHunkOp(dir, { op: 'check_patch', patchText: hunks[1]!.patch });
    assert.equal(checked.ok, true, checked.message);
    const applied = await runWorktreeHunkOp(dir, { op: 'apply_patch', patchText: hunks[1]!.patch });
    assert.equal(applied.ok, true, applied.message);
    assert.match(await readFile(join(dir, 'multi.txt'), 'utf8'), /line-22-UPDATED-HUNK-2/);

    // Traversal patch must be blocked
    await assert.rejects(
      () =>
        runWorktreeHunkOp(dir, {
          op: 'apply_patch',
          patchText: '--- a/../escape.txt\n+++ b/../escape.txt\n@@ -1 +1 @@\n-a\n+b\n',
        }),
      /traversal/i,
    );

    // Cancellable terminal execution kills long-running process group cleanly
    const runPromise = runCancellableTerminalCommand({
      workspaceId: 9091,
      cwd: dir,
      command: 'echo started && sleep 10',
      timeoutMs: 15_000,
    });
    await new Promise((r) => setTimeout(r, 150));
    const stopRes = cancelWorkspaceTerminalCommand(9091);
    assert.equal(stopRes.cancelled, true);
    const termOut = await runPromise;
    assert.equal(termOut.cancelled, true);
    assert.equal(termOut.exitCode, 130);
    assert.match(termOut.stdout, /started/);
    assert.ok(termOut.durationMs < 3_000, 'Cancelled command should exit promptly');

    // Session Markdown export formatting
    const md = buildSessionMarkdownExport({
      title: 'Fix Hunk Staging',
      branch: 'feat/hunk-stage',
      model: 'claude-sonnet-4-6',
      tokensUsed: 4200,
      messages: [
        { role: 'user', content: 'Add hunk staging' },
        { role: 'assistant', content: 'Implemented git apply --cached.', model_used: 'claude-sonnet-4-6' },
      ],
    });
    assert.match(md, /# Fix Hunk Staging/);
    assert.match(md, /feat\/hunk-stage/);
    assert.match(md, /## Operator/);
    assert.match(md, /## Agent \(claude-sonnet-4-6\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 15: hybrid LLM + static diff review, smart auto-titling, and mid-turn step checkpoint persistence', async () => {
  const execFileAsync = promisify(execFile);
  // 1. Smart session auto-titling
  assert.equal(isGenericSessionTitle('New session'), true);
  assert.equal(isGenericSessionTitle('Untitled'), true);
  assert.equal(isGenericSessionTitle('Session #4'), true);
  assert.equal(isGenericSessionTitle('Refactor OAuth PKCE Refresh Guard'), false);

  const title1 = deriveSmartSessionTitle('Please help me fix the race condition in `server/worktree.ts` when staging hunks');
  assert.equal(title1, 'Fix the race condition in server/worktree.ts when');
  const title2 = deriveSmartSessionTitle('/review audit SQLite lock contention on prepare hooks');
  assert.equal(title2, 'Audit SQLite lock contention on prepare hooks');
  assert.ok(title1.length <= 56);

  // 2. Hybrid LLM + static diff review parsing, merging, and offline fallback
  const sampleDiff = [
    'diff --git a/server/cache.ts b/server/cache.ts',
    '--- a/server/cache.ts',
    '+++ b/server/cache.ts',
    '@@ -1,2 +1,4 @@',
    ' export function setCache(k: string, v: unknown) {',
    '+  console.log("cache set", k);',
    '+  globalCache.set(k, v);',
    ' }',
  ].join('\n');

  const parsedLlm = parseLlmReviewFindingsJson(
    '```json\n[{"file":"server/cache.ts","line":3,"severity":"high","category":"bug","title":"Unbounded memory growth in globalCache","detail":"No eviction limit or TTL configured.","suggestedFix":"Use an LRU cap."},{"file":"server/ignored.ts","line":1,"severity":"low","category":"hygiene","title":"Outside diff","detail":"skip","suggestedFix":"skip"}]\n```',
    ['server/cache.ts'],
  );
  assert.equal(parsedLlm.length, 1);
  assert.equal(parsedLlm[0]?.severity, 'high');

  const staticRep = analyzeUnifiedDiffForReview(sampleDiff);
  const merged = mergeDiffReviewFindings(staticRep, parsedLlm, true);
  assert.equal(merged.findings.length, 2);
  assert.equal(merged.findings[0]?.severity, 'high');
  assert.match(merged.summary, /Hybrid Deep \+ Static/i);

  // Graceful fallback when deep LLM runner fails
  const dir = await mkdtemp(join(tmpdir(), 'taksal-wave15-'));
  try {
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.name', 'Taksal'], { cwd: dir });
    await execFileAsync('git', ['config', 'user.email', 'taksal@local'], { cwd: dir });
    await writeFile(join(dir, 'base.ts'), 'export const a = 1;\n', 'utf8');
    await execFileAsync('git', ['add', 'base.ts'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: dir });

    await writeFile(join(dir, 'base.ts'), 'export const a = 1;\nconsole.log("debug", a);\n', 'utf8');
    const fallbackReport = await reviewWorktreeDiff(dir, sampleDiff, {
      mode: 'deep',
      runLlmReview: async () => {
        throw new Error('simulated offline provider');
      },
    });
    assert.equal(fallbackReport.findings.length, 1, 'Offline deep review should fall back cleanly to static findings');
    await writeFile(join(dir, 'base.ts'), 'export const a = 1;\n', 'utf8');

    // 3. Mid-turn step checkpoint persistence inside .git/taksal-checkpoints/
    const saved = await saveInterruptedStepSnapshot(dir, {
      sessionId: 55,
      prompt: 'Migrate worktree parser to streaming hunks',
      stepNumber: 3,
      toolCallsCount: 4,
      lastTool: 'edit_file',
      reason: 'cancelled',
      savedAt: '2026-12-08T00:00:00.000Z',
    });
    assert.equal(saved, true);

    // Must NOT dirty git status
    const statusOut = await execFileAsync('git', ['status', '--porcelain'], { cwd: dir });
    assert.equal(statusOut.stdout.trim(), '', 'Step checkpoint must live inside .git and keep worktree clean');

    const loaded = await loadInterruptedStepSnapshot(dir, 55);
    assert.ok(loaded);
    assert.equal(loaded.stepNumber, 3);
    assert.equal(loaded.lastTool, 'edit_file');
    assert.equal(loaded.reason, 'cancelled');

    await clearInterruptedStepSnapshot(dir, 55);
    assert.equal(await loadInterruptedStepSnapshot(dir, 55), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Mistri 1.7.0 adoption: zero-secret terminal child env, estimateModelCost, refusal-safe AI metering, and eval regression gating', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-m17-'));
  const prevSecret = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-should-not-leak';
  try {
    // 1. Terminal runner uses @mistriwork/acp buildSafeChildEnv — secrets never leak into child env.
    const termRes = await runCancellableTerminalCommand({
      workspaceId: 9170,
      cwd: dir,
      command: 'printf "KEY=%s|PAGER=%s" "${ANTHROPIC_API_KEY:-}" "${PAGER:-}"',
      timeoutMs: 10_000,
    });
    assert.equal(termRes.exitCode, 0);
    assert.equal(termRes.stdout, 'KEY=|PAGER=cat');

    // 2. estimateSplitTokenCost delegates cleanly to Mistri 1.7.0 estimateModelCost.
    const sonnetCost = estimateSplitTokenCost({
      inputTokens: 1_000_000,
      cachedTokens: 500_000,
      outputTokens: 100_000,
      modelId: 'claude-sonnet-4-6',
    });
    // 500k uncached * $3/M ($1.50) + 500k cached * $0.30/M ($0.15) + 100k out * $15/M ($1.50) = $3.15
    assert.equal(sonnetCost, 3.15);

    // 3. Refusal-safe AI usage metering survives thrown errors / transaction rollbacks.
    let capturedCalls = 0;
    let capturedTokens = 0;
    await assert.rejects(
      withAiUsageTracking(
        async () => {
          recordAiUsage({
            provider: 'anthropic',
            model: 'claude-sonnet-4-6',
            operation: 'pre-pr-review',
            inputTokens: 4000,
            cachedInputTokens: 2000,
            outputTokens: 600,
            status: 'refused',
          });
          throw new Error('simulated_refusal_rollback');
        },
        {
          onFinish(summary) {
            capturedCalls = summary.calls;
            capturedTokens = summary.totalTokens;
          },
        },
      ),
      /simulated_refusal_rollback/,
    );
    assert.equal(capturedCalls, 1);
    assert.equal(capturedTokens, 4600);

    // 4. compareSessionEvalRuns flags pass-rate and per-case regressions deterministically.
    const baseline = {
      passRate: 1,
      passAtK: 1,
      meanTokens: 1200,
      meanCostUsd: 0.004,
      cases: [
        { name: 'plan-mode-blocks-writes', passed: true },
        { name: 'ask-mode-pauses-with-checkpoint', passed: true },
      ] as never,
    };
    const regressed = {
      passRate: 0.5,
      passAtK: 0.5,
      meanTokens: 1500,
      meanCostUsd: 0.006,
      cases: [
        { name: 'plan-mode-blocks-writes', passed: true },
        { name: 'ask-mode-pauses-with-checkpoint', passed: false },
      ] as never,
    };
    const cmp = compareSessionEvalRuns(baseline, regressed);
    assert.equal(cmp.ok, false);
    assert.equal(cmp.passRateDelta, -0.5);
    assert.deepEqual(cmp.regressedCases, ['ask-mode-pauses-with-checkpoint']);
    assert.ok(cmp.meanCostDeltaUsd > 0);
  } finally {
    if (prevSecret === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevSecret;
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 17: live terminal SSE stream events, commit history/diff, squash_last, SHA validation, and git blame', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w17-'));
  try {
    // 1. Live terminal stream emits start -> chunk -> done in real time.
    const events: Array<{ type: string; data?: string; exitCode?: number }> = [];
    const unsub = subscribeWorkspaceTerminal(9177, (ev) => {
      events.push({ type: ev.type, data: ev.data, exitCode: ev.exitCode });
    });
    const res = await runCancellableTerminalCommand({
      workspaceId: 9177,
      cwd: dir,
      command: 'printf "chunk-one\\n"; printf "chunk-two\\n"',
      timeoutMs: 10_000,
    });
    unsub();
    assert.equal(res.exitCode, 0);
    assert.equal(events[0]?.type, 'start');
    assert.ok(events.some((e) => e.type === 'chunk' && (e.data ?? '').includes('chunk-one')));
    assert.equal(events[events.length - 1]?.type, 'done');
    assert.equal(events[events.length - 1]?.exitCode, 0);

    // 2. Provision a worktree with 3 commits and test history, diff, blame, SHA validation, and squash_last.
    const wt = await provisionWorktree({
      repoPath: dir,
      repoSlug: 'w17-repo',
      branch: 'feat/w17-commits',
      baseBranch: 'main',
      worktreePath: join(dir, 'wt-w17'),
    });
    await writeFile(join(wt.worktreePath, 'README.md'), '# w17\n', 'utf8');
    await commitWorktree(wt.worktreePath, 'chore: seed repo');
    await writeFile(join(wt.worktreePath, 'alpha.ts'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
    await commitWorktree(wt.worktreePath, 'feat: add alpha.ts');
    await writeFile(join(wt.worktreePath, 'alpha.ts'), 'export const a = 1;\nexport const b = 3;\n', 'utf8');
    await commitWorktree(wt.worktreePath, 'fix: update b to 3');

    const commits = await listWorktreeCommits(wt.worktreePath, 10);
    assert.ok(commits.length >= 3);
    assert.equal(commits[0]?.subject, 'fix: update b to 3');

    const diff = await inspectWorktreeCommitDiff(wt.worktreePath, commits[0]!.sha);
    assert.equal(diff.ok, true);
    assert.ok(diff.patch.includes('+export const b = 3;'));

    // Reject shell-injection / malformed SHA cleanly.
    const badSha = await inspectWorktreeCommitDiff(wt.worktreePath, 'HEAD; rm -rf /');
    assert.equal(badSha.ok, false);

    // Blame file returns line-by-line author + shortSha and blocks path traversal.
    const blame = await blameWorktreeFile(wt.worktreePath, 'alpha.ts');
    assert.equal(blame.ok, true);
    assert.equal(blame.lines.length, 2);
    assert.equal(blame.lines[0]?.line, 1);
    assert.ok(blame.lines[1]?.shortSha && blame.lines[1]!.shortSha.length >= 7);
    const badBlame = await blameWorktreeFile(wt.worktreePath, '../escape.ts');
    assert.equal(badBlame.ok, false);

    // Squash last 2 commits cleanly into one.
    const squashed = await runWorktreeCommitOp({
      worktreePath: wt.worktreePath,
      op: 'squash_last',
      count: 2,
      message: 'feat: combined alpha work',
    });
    assert.equal(squashed.ok, true);
    assert.equal(squashed.commits[0]?.subject, 'feat: combined alpha work');
    assert.equal(squashed.commits.length, commits.length - 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 18: verbatim-grounded LLM diff review, review edit classification, eval baselines, prompt diff gate, and command telemetry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w18-'));
  try {
    // 1. Verbatim quote & file grounding drops hallucinated citations and preserves verified findings.
    const diffText = [
      'diff --git a/server/auth.ts b/server/auth.ts',
      '+++ b/server/auth.ts',
      '@@ -10,0 +11,2 @@',
      '+const token = req.query.token;',
      '+if (token == expected) return true;',
    ].join('\n');
    const llmRaw = JSON.stringify([
      {
        file: 'server/auth.ts',
        line: 12,
        severity: 'high',
        category: 'security',
        title: 'Non-constant-time token comparison',
        detail: 'Use timingSafeEqual instead of ==.',
        suggestedFix: 'Replace == with crypto.timingSafeEqual.',
        quote: 'if (token == expected) return true;',
      },
      {
        file: 'server/auth.ts',
        line: 11,
        severity: 'medium',
        category: 'bug',
        title: 'Hallucinated quote finding',
        detail: 'Should be filtered because quote is not in diff.',
        suggestedFix: 'None',
        quote: 'const nonexistent = sql.raw(req.body);',
      },
      {
        file: 'server/nonexistent.ts',
        line: 1,
        severity: 'low',
        category: 'hygiene',
        title: 'Out-of-diff file finding',
        detail: 'Should be filtered by verifyFactsSubset.',
        suggestedFix: 'None',
      },
    ]);
    const grounded = parseAndGroundLlmReviewFindings(llmRaw, ['server/auth.ts'], diffText);
    assert.equal(grounded.findings.length, 1);
    assert.equal(grounded.findings[0]?.verified, true);
    assert.equal(grounded.droppedUngroundedCount, 2);

    // 2. classifyDiffReviewEdit tracks operator acceptance, rewrite, and rejection.
    const accepted = classifyDiffReviewEdit('Replace == with timingSafeEqual.', 'Replace == with timingSafeEqual.');
    assert.equal(accepted.outcome, 'accepted_unchanged');
    const edited = classifyDiffReviewEdit('Replace == with timingSafeEqual.', 'Completely different operator review.');
    assert.equal(edited.outcome, 'accepted_major_edit');
    const rejected = classifyDiffReviewEdit('Replace == with timingSafeEqual.', null);
    assert.equal(rejected.outcome, 'rejected');

    // 3. Eval baseline snapshot save/load + automatic baseline comparison + prompt diff gate.
    const savedRun = await runSessionEvalSuite({ trials: 1, repoPath: dir, saveBaseline: true });
    assert.equal(savedRun.baselineSaved, true);
    const loadedBaseline = await loadEvalBaseline(dir);
    assert.ok(loadedBaseline && loadedBaseline.cases.length === savedRun.cases.length);
    const secondRun = await runSessionEvalSuite({ trials: 1, repoPath: dir, saveBaseline: false });
    assert.ok(secondRun.baselineComparison);
    assert.equal(secondRun.baselineComparison!.ok, true);

    const gateBlocked = evaluatePromptDiffGate({ changedFiles: ['server/agent.ts'] });
    assert.equal(gateBlocked.required, true);
    assert.equal(gateBlocked.ok, false);
    const gatePassed = evaluatePromptDiffGate({
      changedFiles: ['server/agent.ts'],
      comparison: secondRun.baselineComparison!,
    });
    assert.equal(gatePassed.ok, true);

    // 4. Zero-PII command telemetry records calls & refusals cleanly.
    recordCommandTelemetry({ commandId: 'w18_probe', durationMs: 42 });
    recordCommandTelemetry({ commandId: 'w18_probe', durationMs: 0, refused: true });
    const snap = getCommandTelemetrySnapshot();
    const entry = snap.commands.find((c) => c.commandId === 'w18_probe');
    assert.ok(entry && entry.calls === 2 && entry.refusals === 1 && entry.totalDurationMs === 42);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 19: stacked PR cascade rebase (dry-run & live), auto PR proof bundle, and GitHub webhook classifier', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w19-'));
  const execFileAsync = promisify(execFile);
  const git = (args: string[]) =>
    execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_NAME: 'Taksal', GIT_AUTHOR_EMAIL: 'taksal@local.dev', GIT_COMMITTER_NAME: 'Taksal', GIT_COMMITTER_EMAIL: 'taksal@local.dev' },
    });
  try {
    // Set up main -> feat/stack-1 -> feat/stack-2, then advance main cleanly.
    await git(['init', '-b', 'main']);
    await git(['config', 'user.name', 'Taksal']);
    await git(['config', 'user.email', 'taksal@local.dev']);
    await writeFile(join(dir, 'base.ts'), 'export const base = 1;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: init main']);

    await git(['checkout', '-b', 'feat/stack-1']);
    await writeFile(join(dir, 'layer1.ts'), 'export const l1 = 1;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'feat: layer 1']);

    await git(['checkout', '-b', 'feat/stack-2']);
    await writeFile(join(dir, 'layer2.ts'), 'export const l2 = 2;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'feat: layer 2']);

    await git(['checkout', 'main']);
    await writeFile(join(dir, 'main-update.ts'), 'export const mainUpdate = true;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: advance main']);

    const plan = planStackedPrCascadeRebase([
      {
        id: 2,
        pr_number: 202,
        repo_slug: 'acme/app',
        title: 'Stack 2',
        head_branch: 'feat/stack-2',
        base_branch: 'feat/stack-1',
        state: 'open',
        ci_status: 'passing',
        review_decision: 'approved',
        unresolved_comments: 0,
      },
      {
        id: 1,
        pr_number: 201,
        repo_slug: 'acme/app',
        title: 'Stack 1',
        head_branch: 'feat/stack-1',
        base_branch: 'main',
        state: 'open',
        ci_status: 'passing',
        review_decision: 'approved',
        unresolved_comments: 0,
      },
    ]);
    assert.equal(plan.hasCycle, false);
    assert.deepEqual(
      plan.steps.map((s) => s.headBranch),
      ['feat/stack-1', 'feat/stack-2'],
    );

    const dry = await executeLocalCascadeRebase({ repoPath: dir, steps: plan.steps, dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.outcomes.every((o) => o.status === 'would_rebase'), true);

    const live = await executeLocalCascadeRebase({ repoPath: dir, steps: plan.steps, dryRun: false });
    assert.equal(live.ok, true);
    assert.equal(live.outcomes.every((o) => o.status === 'rebased'), true);

    // 2. Auto PR proof bundle synthesizes commits, stats, review verdict, verification, and tickets.
    const md = buildAutoPrProofBundle({
      branch: 'feat/stack-2',
      baseBranch: 'feat/stack-1',
      commits: [{ shortSha: 'abc1234', subject: 'feat: layer 2' }],
      filesChanged: 2,
      insertions: 48,
      deletions: 3,
      reviewVerdict: 'approve',
      reviewSummary: '0 high findings',
      verificationStatus: 'passed',
      verificationSummary: '4/4 checks green',
      ticketRefs: ['ENG-42'],
    });
    assert.match(md, /feat\/stack-2/);
    assert.match(md, /ENG-42/);
    assert.match(md, /abc1234/);
    assert.match(md, /Pre-PR Grounded Review/);

    // 3. GitHub webhook event classifier routes CI failure, PR comment, and PR sync cleanly.
    const ciFail = classifyGithubWebhookEvent('workflow_run', {
      action: 'completed',
      repository: { full_name: 'acme/app' },
      workflow_run: { conclusion: 'failure', name: 'CI' },
    });
    assert.equal(ciFail.action, 'ci_fail');
    assert.equal(ciFail.repoSlug, 'acme/app');

    const prComment = classifyGithubWebhookEvent('pull_request_review_comment', {
      action: 'created',
      repository: { full_name: 'acme/app' },
    });
    assert.equal(prComment.action, 'pr_comment');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 20: multi-agent Task DAG waves, cycle/collision detection, branch synthesis, and .taksal/workflows templates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w20-'));
  const execFileAsync = promisify(execFile);
  const git = (args: string[]) =>
    execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_NAME: 'Taksal', GIT_AUTHOR_EMAIL: 'taksal@local.dev', GIT_COMMITTER_NAME: 'Taksal', GIT_COMMITTER_EMAIL: 'taksal@local.dev' },
    });
  try {
    // 1. Topological waves + parallel file collision detection + cycle rejection.
    const plan = buildTaskDagPlan([
      { id: 'research', title: 'Research', role: 'researcher', prompt: 'Map files' },
      { id: 'api', title: 'API', role: 'coder', prompt: 'Edit server', dependsOn: ['research'], targetFiles: ['server/api.ts', 'shared/types.ts'] },
      { id: 'ui', title: 'UI', role: 'coder', prompt: 'Edit UI', dependsOn: ['research'], targetFiles: ['pages/app.tsx', 'shared/types.ts'] },
      { id: 'review', title: 'Review', role: 'reviewer', prompt: 'Review all', dependsOn: ['api', 'ui'] },
    ]);
    assert.equal(plan.ok, true);
    assert.equal(plan.waves.length, 3);
    assert.equal(plan.waves[1]!.length, 2);
    assert.equal(plan.collisions.length, 1);
    assert.equal(plan.collisions[0]?.file, 'shared/types.ts');
    assert.equal(detectDagFileCollisions(plan.waves).length, 1);

    const cyclic = buildTaskDagPlan([
      { id: 'a', title: 'A', role: 'coder', prompt: 'A', dependsOn: ['b'] },
      { id: 'b', title: 'B', role: 'coder', prompt: 'B', dependsOn: ['a'] },
    ]);
    assert.equal(cyclic.ok, false);
    assert.equal(cyclic.hasCycle, true);

    // 2. Execute Task DAG with parent -> child handoff & failure short-circuiting.
    const receivedUpstream: Record<string, Readonly<Record<string, string>>> = {};
    const execRes = await executeTaskDag({
      nodes: [
        { id: 'research', title: 'Research', role: 'researcher', prompt: 'Map files' },
        { id: 'coder', title: 'Code', role: 'coder', prompt: 'Patch', dependsOn: ['research'] },
        { id: 'review', title: 'Review', role: 'reviewer', prompt: 'Audit', dependsOn: ['coder'] },
      ],
      async runTask(node, upstream) {
        receivedUpstream[node.id] = upstream;
        return { ok: true, summary: `done:${node.id}`, tokensUsed: 250 };
      },
    });
    assert.equal(execRes.ok, true);
    assert.equal(execRes.totalTokens, 750);
    assert.equal(receivedUpstream['coder']?.['research'], 'done:research');
    assert.equal(receivedUpstream['review']?.['coder'], 'done:coder');

    // 3. Conflict-aware worker branch synthesis: clean merge + conflict detection & clean abort.
    await git(['init', '-b', 'main']);
    await writeFile(join(dir, 'shared.ts'), 'export const v = 0;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: init']);

    await git(['checkout', '-b', 'worker/api']);
    await writeFile(join(dir, 'api.ts'), 'export const api = true;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'feat: api']);

    await git(['checkout', 'main']);
    await git(['checkout', '-b', 'worker/ui']);
    await writeFile(join(dir, 'ui.ts'), 'export const ui = true;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'feat: ui']);

    await git(['checkout', 'main']);
    const cleanSynth = await synthesizeWorkerBranches({
      repoPath: dir,
      baseBranch: 'main',
      integrationBranch: 'feat/integrated-swarm',
      workerBranches: ['worker/api', 'worker/ui'],
    });
    assert.equal(cleanSynth.ok, true);
    assert.equal(cleanSynth.outcomes.length, 2);
    assert.equal(cleanSynth.outcomes.every((o) => o.status === 'merged'), true);

    // 4. Repo-native workflow templates (.taksal/workflows/*.json) save & discovery.
    const saved = await saveRepoWorkflowTemplate(dir, {
      slug: 'upgrade-deps-e2e',
      name: 'Upgrade Deps + E2E',
      description: 'Bump deps and run Playwright QA.',
      nodes: [{ id: 'bump', title: 'Bump deps', role: 'coder', prompt: 'Upgrade dependencies and run npm test.' }],
    });
    assert.equal(saved.filePath, '.taksal/workflows/upgrade-deps-e2e.json');
    const discovered = await discoverRepoWorkflowTemplates(dir);
    assert.ok(discovered.some((t) => t.slug === 'upgrade-deps-e2e' && t.source === 'repo'));
    assert.ok(discovered.some((t) => t.slug === 'fix-ci-and-pr' && t.source === 'builtin'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 21: CLI parity subcommands (taksal doctor, review, workflows --json) execute cleanly standalone', async () => {
  const execFileAsync = promisify(execFile);
  const cliPath = join(process.cwd(), 'bin', 'taksal.mjs');

  const docOut = await execFileAsync(process.execPath, [cliPath, 'doctor', '--json'], { cwd: process.cwd() });
  const docJson = JSON.parse(docOut.stdout) as { totalCount: number; items: unknown[] };
  assert.ok(docJson.totalCount >= 6);
  assert.ok(Array.isArray(docJson.items));

  const revOut = await execFileAsync(process.execPath, [cliPath, 'review', process.cwd(), '--json'], { cwd: process.cwd() });
  const revJson = JSON.parse(revOut.stdout) as { verdict: string; summary: string; findings: unknown[] };
  assert.ok(['approve', 'comment', 'request_changes'].includes(revJson.verdict));
  assert.ok(Array.isArray(revJson.findings));

  const wfOut = await execFileAsync(process.execPath, [cliPath, 'workflows', process.cwd(), '--json'], { cwd: process.cwd() });
  const wfJson = JSON.parse(wfOut.stdout) as Array<{ slug: string }>;
  assert.ok(wfJson.some((w) => w.slug === 'fix-ci-and-pr'));
  assert.ok(wfJson.some((w) => w.slug === 'feature-parallel-swarm'));
});

test('Wave 24: clickable inline thread file-reference parser accepts repo paths & file:line and rejects non-files', async () => {
  const { extractFileRefFromCodeSpan } = await import('../pages/workbenchHelpers.ts');

  assert.deepEqual(extractFileRefFromCodeSpan('server/worktree.ts'), { path: 'server/worktree.ts' });
  assert.deepEqual(extractFileRefFromCodeSpan('commands.ts:418'), { path: 'commands.ts', line: 418 });
  assert.deepEqual(extractFileRefFromCodeSpan('./packages/agent-ui/pierreAdapter.tsx:42:5'), {
    path: 'packages/agent-ui/pierreAdapter.tsx',
    line: 42,
  });
  assert.deepEqual(extractFileRefFromCodeSpan('SPEC.md'), { path: 'SPEC.md' });
  assert.deepEqual(extractFileRefFromCodeSpan('.taksal/workflows/fix-ci.json'), {
    path: '.taksal/workflows/fix-ci.json',
  });

  // Must reject packages, semvers, function calls, URLs, flags, and path traversal.
  assert.equal(extractFileRefFromCodeSpan('@mistriwork/acp'), null);
  assert.equal(extractFileRefFromCodeSpan('1.7.2'), null);
  assert.equal(extractFileRefFromCodeSpan('prepare()'), null);
  assert.equal(extractFileRefFromCodeSpan('createWorktreeSandbox'), null);
  assert.equal(extractFileRefFromCodeSpan('https://github.com/a/b.ts'), null);
  assert.equal(extractFileRefFromCodeSpan('../outside.ts'), null);
  assert.equal(extractFileRefFromCodeSpan('--fail-on-high'), null);
});

test('Wave 26: persistent background daemon lifecycle (start/status/logs/stop) & desktop/inbox alert bridge', async () => {
  const { canDeliverDesktopNotification, recordBackgroundAlert, sendDesktopNotification } = await import(
    '../server/notifications.ts'
  );
  const { getDaemonStatus, readDaemonLogs, startDaemon, stopDaemon } = await import('../server/daemon.ts');
  const { DatabaseSync } = await import('node:sqlite');
  const { createServer } = await import('node:net');

  // 1. Desktop notification gating & SQLite inbox persistence.
  assert.equal(canDeliverDesktopNotification('linux', { DISPLAY: '' }).ok, false);
  assert.equal(canDeliverDesktopNotification('darwin', { CI: 'true' }).ok, false);
  assert.equal(canDeliverDesktopNotification('darwin', { TAKSAL_DESKTOP_NOTIFY: '0' }).ok, false);
  assert.equal(canDeliverDesktopNotification('darwin', {}).ok, true);
  const noop = await sendDesktopNotification({ title: 'Taksal', body: 'Test', enabled: false });
  assert.equal(noop.delivered, false);
  assert.equal(noop.backend, 'noop');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w26-'));
  try {
    const dbPath = join(dir, 'alerts.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE notification (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        session_id INTEGER,
        read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `);
    db.close();

    const alertRes = await recordBackgroundAlert(dbPath, {
      kind: 'routine',
      severity: 'warning',
      title: 'Nightly QA Flagged',
      body: '1 visual diff warning detected.',
      desktopNotify: false,
    });
    assert.equal(alertRes.persisted, true);
    const verifyDb = new DatabaseSync(dbPath);
    const rows = verifyDb.prepare('SELECT kind, severity, title, read FROM notification').all() as Array<{
      kind: string;
      severity: string;
      title: string;
      read: number;
    }>;
    verifyDb.close();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.title, 'Nightly QA Flagged');
    assert.equal(rows[0]?.read, 0);

    // 2. Real detached background daemon start -> status -> idempotent start -> logs -> stop + CLI check.
    const freePort = await new Promise<number>((resolvePort, rejectPort) => {
      const srv = createServer();
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const p = typeof addr === 'object' && addr ? addr.port : 0;
        srv.close((e) => (e ? rejectPort(e) : resolvePort(p)));
      });
    });

    const stateDir = join(dir, 'state');
    const serverScript = `
      const http = require('node:http');
      const s = http.createServer((_req, res) => { res.writeHead(200); res.end('ok'); });
      s.listen(${freePort}, '127.0.0.1', () => console.log('DAEMON_READY_PORT_${freePort}'));
      process.on('SIGTERM', () => { s.close(() => process.exit(0)); });
    `;

    const started = await startDaemon({
      taksalRoot: process.cwd(),
      port: freePort,
      dbPath,
      scheduler: true,
      syncGithub: false,
      desktopNotify: false,
      stateDir,
      waitReadyMs: 5000,
      customCommand: { bin: process.execPath, args: ['-e', serverScript] },
    });
    assert.equal(started.ok, true);
    assert.equal(started.alreadyRunning, false);
    assert.equal(started.healthy, true);

    // Idempotent second start returns alreadyRunning: true with same PID.
    const second = await startDaemon({
      taksalRoot: process.cwd(),
      port: freePort,
      dbPath,
      stateDir,
      waitReadyMs: 2000,
      customCommand: { bin: process.execPath, args: ['-e', serverScript] },
    });
    assert.equal(second.alreadyRunning, true);
    assert.equal(second.state.pid, started.state.pid);

    const status = await getDaemonStatus({ stateDir, probeHttp: true });
    assert.equal(status.running, true);
    assert.equal(status.healthy, true);
    assert.equal(status.state?.scheduler, true);

    const logs = readDaemonLogs({ stateDir, lines: 20 });
    assert.equal(logs.exists, true);
    assert.ok(logs.lines.some((l) => l.includes(`DAEMON_READY_PORT_${freePort}`)));

    // Verify `taksal daemon status --state-dir ... --json` CLI reports live daemon cleanly.
    const execFileAsync = promisify(execFile);
    const cliPath = join(process.cwd(), 'bin', 'taksal.mjs');
    const cliStatus = await execFileAsync(process.execPath, [cliPath, 'daemon', 'status', '--state-dir', stateDir, '--json'], {
      cwd: process.cwd(),
    });
    const cliJson = JSON.parse(cliStatus.stdout) as { running: boolean; healthy: boolean };
    assert.equal(cliJson.running, true);
    assert.equal(cliJson.healthy, true);

    const stopped = await stopDaemon({ stateDir });
    assert.equal(stopped.ok, true);
    assert.equal(stopped.stopped, true);

    const afterStop = await getDaemonStatus({ stateDir, probeHttp: false });
    assert.equal(afterStop.running, false);
    assert.equal(afterStop.state, null);
  } finally {
    await stopDaemon({ stateDir: join(dir, 'state') }).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 27: persistent project memory (.taksal/memory.json + .md), secret redaction, custom personas, and CLI parity', async () => {
  const {
    addRepoMemoryEntry,
    buildMemoryPromptBlock,
    discoverRepoPersonas,
    loadRepoMemory,
    removeRepoMemoryEntry,
    saveRepoPersona,
  } = await import('../server/memory.ts');
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w27-'));
  try {
    // 1. Add memory with embedded secret — must redact cleanly and mirror to .taksal/memory.md.
    const added = addRepoMemoryEntry(dir, {
      category: 'pitfall',
      title: 'Never leak API tokens in logs',
      content: 'Use env presence checks only; rejected sample sk-ant-api03-1234567890abcdefghijklmnop.',
      tags: ['security', 'logging'],
    });
    assert.equal(added.entries.length, 1);
    assert.equal(added.entry.content.includes('sk-ant-api03'), false);

    const mdContent = await readFile(join(dir, '.taksal', 'memory.md'), 'utf8');
    assert.match(mdContent, /Never leak API tokens in logs/);
    assert.equal(mdContent.includes('sk-ant-api03'), false);

    const promptBlock = buildMemoryPromptBlock(dir, { maxChars: 1200 });
    assert.equal(promptBlock.count, 1);
    assert.match(promptBlock.text, /\[pitfall\] Never leak API tokens/);

    // 2. Remove entry cleanly.
    const removed = removeRepoMemoryEntry(dir, added.entry.id);
    assert.equal(removed.removed, true);
    assert.equal(loadRepoMemory(dir).length, 0);

    // 3. Built-in + repo-native custom personas.
    const savedPersona = saveRepoPersona(dir, {
      name: 'Database Migration Specialist',
      role: 'reviewer',
      instructions: 'Verify SQLite migrations remain backwards-compatible and indexed.',
      recommendedTier: 'flagship',
    });
    assert.equal(savedPersona.slug, 'database-migration-specialist');
    const personas = discoverRepoPersonas(dir);
    assert.ok(personas.some((p) => p.slug === 'staff-architect' && p.source === 'builtin'));
    assert.ok(personas.some((p) => p.slug === 'database-migration-specialist' && p.source === 'repo'));

    // 4. Standalone CLI parity: taksal personas --json.
    const execFileAsync = promisify(execFile);
    const cliPath = join(process.cwd(), 'bin', 'taksal.mjs');
    const out = await execFileAsync(process.execPath, [cliPath, 'personas', dir, '--json'], { cwd: process.cwd() });
    const parsed = JSON.parse(out.stdout) as Array<{ slug: string }>;
    assert.ok(parsed.some((p) => p.slug === 'database-migration-specialist'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 28: Git merge conflict parser/resolver (2-way & diff3, stage-when-clean) and code symbol outline', async () => {
  const { parseConflictBlocks, resolveConflictBlockInContent, resolveWorktreeConflict, scanWorktreeConflicts } =
    await import('../server/conflicts.ts');
  const { extractCodeOutlineSymbols } = await import('../pages/workbenchHelpers.ts');

  // 1. Parse 2-way & diff3 conflict blocks accurately.
  const sample = [
    'const header = true;',
    '<<<<<<< HEAD',
    'const timeout = 5000;',
    '||||||| base',
    'const timeout = 3000;',
    '=======',
    'const timeout = 8000;',
    '>>>>>>> feat/retries',
    'const footer = true;',
  ].join('\n');
  const blocks = parseConflictBlocks(sample);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.ours, 'const timeout = 5000;');
  assert.equal(blocks[0]?.base, 'const timeout = 3000;');
  assert.equal(blocks[0]?.theirs, 'const timeout = 8000;');

  const resolvedOurs = resolveConflictBlockInContent(sample, 0, 'ours');
  assert.equal(resolvedOurs.resolved, true);
  assert.equal(resolvedOurs.remainingCount, 0);
  assert.equal(resolvedOurs.content, 'const header = true;\nconst timeout = 5000;\nconst footer = true;');

  const resolvedBoth = resolveConflictBlockInContent(sample, 0, 'both');
  assert.match(resolvedBoth.content, /const timeout = 5000;\nconst timeout = 8000;/);

  // 2. Real git worktree conflict scan + resolve + path traversal guard.
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w28-'));
  const execFileAsync = promisify(execFile);
  const git = (args: string[]) =>
    execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_NAME: 'Taksal', GIT_AUTHOR_EMAIL: 'taksal@local.dev', GIT_COMMITTER_NAME: 'Taksal', GIT_COMMITTER_EMAIL: 'taksal@local.dev' },
    });
  try {
    await git(['init', '-b', 'main']);
    await writeFile(join(dir, 'config.ts'), 'export const v = 1;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'init']);
    await writeFile(join(dir, 'config.ts'), sample, 'utf8');

    const scanned = await scanWorktreeConflicts(dir);
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0]?.path, 'config.ts');

    const res = await resolveWorktreeConflict({
      worktreePath: dir,
      filePath: 'config.ts',
      blockIndex: 0,
      strategy: 'theirs',
      stageWhenClean: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.remainingCount, 0);
    assert.equal(res.staged, true);
    assert.equal((await scanWorktreeConflicts(dir)).length, 0);

    await assert.rejects(
      () => resolveWorktreeConflict({ worktreePath: dir, filePath: '../escape.ts', blockIndex: 0, strategy: 'ours' }),
      /Invalid|traversal/i,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // 3. Code symbol outline extraction across TS declarations.
  const symbols = extractCodeOutlineSymbols(
    [
      'export interface Config { timeout: number }',
      'export class Runner {}',
      'export async function runTask() {}',
      'export const DEFAULT_PORT = 4111;',
    ].join('\n'),
  );
  assert.deepEqual(
    symbols.map((s) => `${s.kind}:${s.name}:${s.line}`),
    ['type:Config:1', 'class:Runner:2', 'fn:runTask:3', 'const:DEFAULT_PORT:4'],
  );
});

test('Wave 29: headless taksal workflow run CLI (--dry-run & live) compiles and executes multi-agent DAG waves', async () => {
  const execFileAsync = promisify(execFile);
  const cliPath = join(process.cwd(), 'bin', 'taksal.mjs');

  const dryOut = await execFileAsync(
    process.execPath,
    [cliPath, 'workflow', 'run', 'feature-parallel-swarm', process.cwd(), '--dry-run', '--json'],
    { cwd: process.cwd() },
  );
  const dryJson = JSON.parse(dryOut.stdout) as {
    slug: string;
    dryRun: boolean;
    plan: { ok: boolean; waves: unknown[][]; collisions: unknown[] };
  };
  assert.equal(dryJson.slug, 'feature-parallel-swarm');
  assert.equal(dryJson.dryRun, true);
  assert.equal(dryJson.plan.ok, true);
  assert.equal(dryJson.plan.waves.length, 3);
  assert.equal(dryJson.plan.waves[1]?.length, 2); // parallel backend + frontend wave
  assert.equal(dryJson.plan.collisions.length, 0);

  const liveOut = await execFileAsync(
    process.execPath,
    [cliPath, 'workflow', 'run', 'fix-ci-and-pr', process.cwd(), '--json'],
    { cwd: process.cwd() },
  );
  const liveJson = JSON.parse(liveOut.stdout) as {
    dryRun: boolean;
    result: { ok: boolean; outcomes: Array<{ status: string }> };
  };
  assert.equal(liveJson.dryRun, false);
  assert.equal(liveJson.result.ok, true);
  assert.equal(liveJson.result.outcomes.length, 3);
  assert.equal(liveJson.result.outcomes.every((o) => o.status === 'completed'), true);
});

test('Wave 30: pure-Node PNG pixel-diff baselines, XSS-safe HTML session replay reports, and taksal export CLI', async () => {
  const { compareAgainstViewportBaseline, comparePngBuffers, encodePng } = await import('../server/visualDiff.ts');
  const { buildSessionReplayHtml, buildSessionReplayMarkdown } = await import('../server/replayReport.ts');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w30-'));
  try {
    // 1. Synthetic 10x10 PNG encode + identical comparison (0% diff) + 10px modified (10% diff) + dimension mismatch.
    const w = 10;
    const h = 10;
    const rgbaA = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgbaA[i * 4] = 30;
      rgbaA[i * 4 + 1] = 60;
      rgbaA[i * 4 + 2] = 90;
      rgbaA[i * 4 + 3] = 255;
    }
    const pngA = encodePng(w, h, rgbaA);
    const sameDiff = comparePngBuffers(pngA, pngA);
    assert.equal(sameDiff.matched, true);
    assert.equal(sameDiff.diffPct, 0);
    assert.equal(sameDiff.changedPixels, 0);
    assert.equal(sameDiff.boundingBox, null);

    const rgbaB = new Uint8Array(rgbaA);
    // Change row y=2, x=0..9 (10 pixels out of 100 = 10%)
    for (let x = 0; x < w; x++) {
      const idx = (2 * w + x) * 4;
      rgbaB[idx] = 250;
    }
    const pngB = encodePng(w, h, rgbaB);
    const modDiff = comparePngBuffers(pngA, pngB, { maxDiffPct: 1 });
    assert.equal(modDiff.matched, false);
    assert.equal(modDiff.changedPixels, 10);
    assert.equal(modDiff.diffPct, 10);
    assert.deepEqual(modDiff.boundingBox, { x: 0, y: 2, width: 10, height: 1 });

    const pngSmall = encodePng(4, 4, new Uint8Array(4 * 4 * 4));
    const dimDiff = comparePngBuffers(pngA, pngSmall);
    assert.equal(dimDiff.dimensionMismatch, true);
    assert.equal(dimDiff.matched, false);

    // 2. Repo-native baseline lifecycle (.taksal/baselines/desktop.png)
    const first = await compareAgainstViewportBaseline(dir, 'desktop', pngA);
    assert.equal(first.baselineSaved, true);
    assert.equal(first.matched, true);
    const second = await compareAgainstViewportBaseline(dir, 'desktop', pngA);
    assert.equal(second.baselineSaved, false);
    assert.equal(second.matched, true);
    assert.equal(second.diffPct, 0);
    const regressed = await compareAgainstViewportBaseline(dir, 'desktop', pngB, { maxDiffPct: 1 });
    assert.equal(regressed.matched, false);
    assert.equal(regressed.diffPct, 10);

    // 3. XSS-safe self-contained HTML replay report + Markdown variant
    const html = buildSessionReplayHtml({
      sessionId: 42,
      title: 'Fix <script>alert(1)</script> auth bug',
      status: 'completed',
      agentRole: 'coder',
      runtimeKind: 'native',
      repoName: 'taksal',
      branch: 'fix/auth',
      baseBranch: 'main',
      prUrl: 'javascript:alert(1)',
      filesChanged: 2,
      insertions: 18,
      deletions: 4,
      turnsCount: 2,
      tokensUsed: 12000,
      cachedTokens: 6000,
      estimatedCostUsd: 0.042,
      createdAt: '2026-12-08T10:00:00Z',
      updatedAt: '2026-12-08T10:05:00Z',
      messages: [
        { role: 'user', content: 'Harden <img src=x onerror=alert(1)>' },
        { role: 'assistant', content: 'Escaped safely in server/replayReport.ts', modelUsed: 'claude-sonnet-4-5' },
      ],
      planSteps: [{ position: 1, title: 'Escape HTML entities', status: 'completed' }],
      verificationRuns: [
        {
          specPath: 'SPEC.md',
          status: 'passed',
          passedChecks: 3,
          totalChecks: 3,
          consoleErrors: 0,
          summary: 'All checks passed',
          checks: [{ kind: 'shell', name: 'npm test', status: 'passed', detail: 'ok' }],
        },
      ],
      snapshots: [
        {
          label: 'desktop-dark',
          viewport: 'desktop',
          width: 10,
          height: 10,
          url: 'http://localhost:4111',
          imageDataUrl: `data:image/png;base64,${pngA.toString('base64')}`,
        },
      ],
    });
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('javascript:alert(1)'));
    assert.ok(html.includes('data:image/png;base64,'));
    const md = buildSessionReplayMarkdown({
      sessionId: 42,
      title: 'Fix auth bug',
      status: 'completed',
      agentRole: 'coder',
      runtimeKind: 'native',
      repoName: 'taksal',
      branch: 'fix/auth',
      baseBranch: 'main',
      filesChanged: 2,
      insertions: 18,
      deletions: 4,
      turnsCount: 2,
      tokensUsed: 12000,
      cachedTokens: 6000,
      estimatedCostUsd: 0.042,
      createdAt: '2026-12-08T10:00:00Z',
      updatedAt: '2026-12-08T10:05:00Z',
      messages: [{ role: 'assistant', content: 'Done.' }],
      planSteps: [],
      verificationRuns: [],
      snapshots: [],
    });
    assert.ok(md.includes('# Taksal Session Replay · #42 Fix auth bug'));

    // 4. Standalone CLI `taksal export 1 --format html --out <path> --json`
    const testDb = join(dir, 'replay.db');
    const schemaSql = await readFile(join(process.cwd(), 'db', 'migrations', 'V1__create.sql'), 'utf8');
    const db = new DatabaseSync(testDb);
    db.exec(schemaSql);
    db.exec(`
      INSERT INTO repository (id, name, slug, local_path) VALUES (1, 'demo', 'demo', '${dir.replace(/'/g, "''")}');
      INSERT INTO workspace (id, repository_id, name, branch, worktree_path, files_changed, insertions, deletions, created_at)
        VALUES (1, 1, 'ws', 'feat/replay', '${dir.replace(/'/g, "''")}', 3, 25, 4, '2026-12-08T00:00:00Z');
      INSERT INTO session (id, workspace_id, title, status, turns_count, tokens_used, cached_tokens, estimated_cost_usd, created_at, updated_at)
        VALUES (1, 1, 'CLI Replay Test', 'completed', 2, 5000, 2500, 0.015, '2026-12-08T00:00:00Z', '2026-12-08T00:02:00Z');
      INSERT INTO message (session_id, role, content, created_at)
        VALUES (1, 'assistant', 'Verified CLI replay output.', '2026-12-08T00:01:00Z');
    `);
    db.close();

    const outHtmlPath = join(dir, 'session-1.html');
    const execFileAsync = promisify(execFile);
    const cliOut = await execFileAsync(
      process.execPath,
      [join(process.cwd(), 'bin', 'taksal.mjs'), 'export', '1', '--format', 'html', '--out', outHtmlPath, '--json'],
      { cwd: process.cwd(), env: { ...process.env, TAKSAL_DB: testDb } },
    );
    const cliJson = JSON.parse(cliOut.stdout) as { ok: boolean; sessionId: number; format: string; bytes: number };
    assert.equal(cliJson.ok, true);
    assert.equal(cliJson.sessionId, 1);
    assert.equal(cliJson.format, 'html');
    assert.ok(cliJson.bytes > 500);
    const exportedHtml = await readFile(outHtmlPath, 'utf8');
    assert.ok(exportedHtml.includes('CLI Replay Test'));
    assert.ok(exportedHtml.includes('Verified CLI replay output.'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 31: workspace analytics rollups, .taksal/routing.json smart routing step-down, and taksal stats CLI', async () => {
  const {
    computeWorkspaceAnalyticsFromRows,
    loadRoutingPolicy,
    resolveRoutedTierForTurn,
    saveRoutingPolicy,
  } = await import('../server/analytics.ts');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w31-'));
  try {
    // 1. Analytics rollup math (cache hit %, model share, daily series)
    const today = new Date().toISOString().slice(0, 10);
    const report = computeWorkspaceAnalyticsFromRows({
      days: 7,
      sessions: [
        {
          status: 'running',
          archived: 0,
          turns_count: 4,
          tokens_used: 20_000,
          input_tokens: 10_000,
          cached_tokens: 10_000,
          output_tokens: 2_000,
          tokens_saved: 3_500,
          estimated_cost_usd: 0.065,
          updated_at: `${today}T12:00:00Z`,
        },
        {
          status: 'completed',
          archived: 0,
          turns_count: 2,
          tokens_used: 10_000,
          input_tokens: 5_000,
          cached_tokens: 5_000,
          output_tokens: 1_000,
          tokens_saved: 1_500,
          estimated_cost_usd: 0.025,
          updated_at: `${today}T14:00:00Z`,
        },
      ],
      messages: [
        { model_used: 'claude-sonnet-4-6', tokens: 20_000, input_tokens: 10_000, cached_tokens: 10_000, output_tokens: 2_000 },
        { model_used: 'claude-haiku-4-5', tokens: 10_000, input_tokens: 5_000, cached_tokens: 5_000, output_tokens: 1_000 },
      ],
      providers: [],
      routineRunsCount: 3,
      toolCallsCount: 18,
      pendingApprovalsCount: 1,
    });
    assert.equal(report.totals.sessions, 2);
    assert.equal(report.totals.activeSessions, 1);
    assert.equal(report.totals.tokensUsed, 30_000);
    assert.equal(report.totals.cacheHitPct, 50);
    assert.equal(report.totals.estimatedUsd, 0.09);
    assert.equal(report.models.length, 2);
    assert.equal(report.models[0]?.model, 'claude-sonnet-4-6');
    assert.equal(report.daily.length, 7);
    assert.equal(report.daily[report.daily.length - 1]?.tokens, 30_000);

    // 2. Smart Routing policy persistence (.taksal/routing.json) & budget/daily-cap step-down
    const initial = await loadRoutingPolicy(dir);
    assert.equal(initial.preset, 'balanced');
    const saved = await saveRoutingPolicy(dir, { preset: 'max_quality', dailyUsdCap: 40, budgetStepDownPct: 85 });
    assert.equal(saved.filePath, '.taksal/routing.json');
    const reloaded = await loadRoutingPolicy(dir);
    assert.equal(reloaded.preset, 'max_quality');
    assert.equal(reloaded.roleTiers.coder, 'flagship');
    assert.equal(reloaded.dailyUsdCap, 40);
    assert.equal(reloaded.budgetStepDownPct, 85);

    const normal = resolveRoutedTierForTurn({
      policy: reloaded,
      role: 'coder',
      sessionTokensUsed: 50_000,
      sessionTokenBudget: 200_000,
      dailySpendUsd: 5,
    });
    assert.equal(normal.tier, 'flagship');
    assert.equal(normal.steppedDown, false);

    const steppedByBudget = resolveRoutedTierForTurn({
      policy: reloaded,
      role: 'coder',
      sessionTokensUsed: 180_000,
      sessionTokenBudget: 200_000,
      dailySpendUsd: 5,
    });
    assert.equal(steppedByBudget.tier, 'balanced');
    assert.equal(steppedByBudget.steppedDown, true);

    const steppedByCap = resolveRoutedTierForTurn({
      policy: reloaded,
      role: 'lead',
      sessionTokensUsed: 1_000,
      sessionTokenBudget: 200_000,
      dailySpendUsd: 42,
    });
    assert.equal(steppedByCap.tier, 'balanced');
    assert.equal(steppedByCap.steppedDown, true);

    // 3. Standalone CLI `taksal stats --days 7 --json`
    const testDb = join(dir, 'stats.db');
    const schemaSql = await readFile(join(process.cwd(), 'db', 'migrations', 'V1__create.sql'), 'utf8');
    const db = new DatabaseSync(testDb);
    db.exec(schemaSql);
    db.exec(`
      INSERT INTO repository (id, name, slug, local_path) VALUES (1, 'demo', 'demo', '${dir.replace(/'/g, "''")}');
      INSERT INTO workspace (id, repository_id, name, branch, worktree_path, created_at)
        VALUES (1, 1, 'ws', 'feat/stats', '${dir.replace(/'/g, "''")}', '${today}T00:00:00Z');
      INSERT INTO session (id, workspace_id, title, status, turns_count, tokens_used, input_tokens, cached_tokens, estimated_cost_usd, created_at, updated_at)
        VALUES (1, 1, 'Stats Session', 'completed', 3, 15000, 10000, 5000, 0.045, '${today}T00:00:00Z', '${today}T01:00:00Z');
    `);
    db.close();

    const execFileAsync = promisify(execFile);
    const cliOut = await execFileAsync(
      process.execPath,
      [join(process.cwd(), 'bin', 'taksal.mjs'), 'stats', dir, '--days', '7', '--json'],
      { cwd: process.cwd(), env: { ...process.env, TAKSAL_DB: testDb } },
    );
    const cliJson = JSON.parse(cliOut.stdout) as {
      report: { totals: { sessions: number; tokensUsed: number; estimatedUsd: number } };
      policy: { preset: string; dailyUsdCap: number };
    };
    assert.equal(cliJson.report.totals.sessions, 1);
    assert.equal(cliJson.report.totals.tokensUsed, 15_000);
    assert.equal(cliJson.report.totals.estimatedUsd, 0.045);
    assert.equal(cliJson.policy.preset, 'max_quality');
    assert.equal(cliJson.policy.dailyUsdCap, 40);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 33: live Smart Routing tier selection in resolveProviderChain & crimson PNG pixel-diff highlight overlay', async () => {
  const { resolveProviderChain } = await import('../server/providers.ts');
  const { compareAgainstViewportBaseline, decodeDataUrlPng, decodePng, encodePng, renderDiffOverlayPng } = await import(
    '../server/visualDiff.ts'
  );
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w33-'));
  try {
    // 1. Live Smart Routing tier selection & budget step-down overrides preferred flagship account cleanly.
    const accounts = [
      {
        id: 1,
        name: 'Flagship Opus',
        provider: 'anthropic',
        model_id: 'claude-opus-4-6',
        base_url: null,
        api_key_env: 'TAKSAL_TEST_MISSING_KEY',
        priority: 1,
        tier: 'flagship',
        status: 'ready',
        cooldown_until: null,
      },
      {
        id: 2,
        name: 'Balanced Sonnet',
        provider: 'anthropic',
        model_id: 'claude-sonnet-4-6',
        base_url: null,
        api_key_env: 'TAKSAL_TEST_MISSING_KEY',
        priority: 2,
        tier: 'balanced',
        status: 'ready',
        cooldown_until: null,
      },
      {
        id: 3,
        name: 'Fast Haiku',
        provider: 'anthropic',
        model_id: 'claude-haiku-4-5',
        base_url: null,
        api_key_env: 'TAKSAL_TEST_MISSING_KEY',
        priority: 3,
        tier: 'fast',
        status: 'ready',
        cooldown_until: null,
      },
    ];

    const fastRouted = resolveProviderChain({
      accounts,
      preferredAccountId: null,
      preferredTier: 'fast',
    });
    assert.equal(fastRouted.modelId, 'claude-haiku-4-5');

    const steppedDown = resolveProviderChain({
      accounts,
      preferredAccountId: 1,
      preferredTier: 'balanced',
      enforceTierStepDown: true,
    });
    assert.equal(steppedDown.modelId, 'claude-sonnet-4-6');

    // 2. Crimson pixel-diff overlay PNG paints changed pixels crimson (244,63,94) and dims unchanged pixels.
    const w = 12;
    const h = 12;
    const baseRgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      baseRgba[i * 4] = 200;
      baseRgba[i * 4 + 1] = 200;
      baseRgba[i * 4 + 2] = 200;
      baseRgba[i * 4 + 3] = 255;
    }
    const currRgba = new Uint8Array(baseRgba);
    // Mutate pixel (5, 5)
    const mutIdx = (5 * w + 5) * 4;
    currRgba[mutIdx] = 10;
    currRgba[mutIdx + 1] = 20;
    currRgba[mutIdx + 2] = 30;

    const basePng = encodePng(w, h, baseRgba);
    const currPng = encodePng(w, h, currRgba);
    const overlayPng = renderDiffOverlayPng(basePng, currPng);
    const decoded = decodePng(overlayPng);
    assert.equal(decoded.width, w);
    assert.equal(decoded.height, h);
    // Changed pixel (5,5) must be vivid crimson (244, 63, 94)
    assert.equal(decoded.rgba[mutIdx], 244);
    assert.equal(decoded.rgba[mutIdx + 1], 63);
    assert.equal(decoded.rgba[mutIdx + 2], 94);
    // Far unchanged pixel (0,0) must be dimmed grayscale (< 100)
    assert.ok((decoded.rgba[0] ?? 255) < 100);

    // 3. compareAgainstViewportBaseline emits valid baseline, current, and diffOverlay data URLs.
    await compareAgainstViewportBaseline(dir, 'desktop', basePng, { updateBaseline: true });
    const compared = await compareAgainstViewportBaseline(dir, 'desktop', currPng, { maxDiffPct: 0.1 });
    assert.equal(compared.matched, false);
    assert.ok(compared.baselineDataUrl?.startsWith('data:image/png;base64,'));
    assert.ok(compared.currentDataUrl?.startsWith('data:image/png;base64,'));
    assert.ok(compared.diffOverlayDataUrl?.startsWith('data:image/png;base64,'));
    assert.ok(decodeDataUrlPng(compared.diffOverlayDataUrl!) !== null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 34: live DAG SSE progress stream lifecycle and Composer image attachment validation', async () => {
  const { executeTaskDag } = await import('../server/workflows.ts');
  const { emitWorkflowEvent, subscribeSessionWorkflow } = await import('../server/workflowStream.ts');
  const { validateImageAttachment } = await import('../pages/workbenchHelpers.ts');

  // 1. Live DAG SSE pub/sub emits dag_start -> wave_start -> node_start -> node_done -> dag_done in order.
  const seen: Array<{ type: string; nodeId?: string; status?: string }> = [];
  const unsub = subscribeSessionWorkflow(7734, (ev) => {
    seen.push({ type: ev.type, nodeId: ev.node?.id, status: ev.node?.status });
  });
  const res = await executeTaskDag({
    nodes: [
      { id: 'plan', title: 'Plan', role: 'researcher', prompt: 'Inspect files' },
      { id: 'code', title: 'Code', role: 'coder', prompt: 'Write code', dependsOn: ['plan'] },
    ],
    onEvent(ev) {
      emitWorkflowEvent(7734, { ...ev, sessionId: 7734, label: 'Test DAG', ts: Date.now() });
    },
    async runTask(node) {
      return { ok: true, summary: `Done ${node.id}`, tokensUsed: 150 };
    },
  });
  unsub();

  assert.equal(res.ok, true);
  assert.equal(seen[0]?.type, 'dag_start');
  assert.ok(seen.some((e) => e.type === 'node_start' && e.nodeId === 'plan' && e.status === 'running'));
  assert.ok(seen.some((e) => e.type === 'node_done' && e.nodeId === 'code' && e.status === 'completed'));
  assert.equal(seen[seen.length - 1]?.type, 'dag_done');

  // 2. Multimodal image attachment validation accepts PNG/WebP <= 2MB and rejects SVG/oversized/empty files.
  const goodPng = validateImageAttachment({ name: 'Bug Shot (1).png', mimeType: 'image/png', sizeBytes: 120_000 });
  assert.equal(goodPng.ok, true);
  assert.equal(goodPng.safeName, 'Bug-Shot-1-.png');

  const badMime = validateImageAttachment({ name: 'xss.svg', mimeType: 'image/svg+xml', sizeBytes: 512 });
  assert.equal(badMime.ok, false);

  const tooLarge = validateImageAttachment({ name: 'huge.png', mimeType: 'image/png', sizeBytes: 4 * 1024 * 1024 });
  assert.equal(tooLarge.ok, false);

  const emptyFile = validateImageAttachment({ name: 'empty.webp', mimeType: 'image/webp', sizeBytes: 0 });
  assert.equal(emptyFile.ok, false);
});

test('Wave 35: worktree code diagnostics parser (TS/Mistri/ESLint) and zero-secret .taksal/checks.json runner', async () => {
  const { detectDiagnosticCommand, parseDiagnosticOutput, runWorktreeDiagnostics } = await import(
    '../server/diagnostics.ts'
  );
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w35-'));
  try {
    // 1. Multi-format diagnostic parser (Mistri brief, tsc default, pretty tsc/eslint)
    const sample = [
      'TS2339 commands.ts:8113 Property name does not exist on type SaveResult.',
      'src/auth.ts(42,10): error TS2322: Type string is not assignable to number.',
      'src/ui.tsx:18:4 - warning TS6133: unused variable foo',
      'node_modules/foo/bar.ts:1:1 - error TS1000: should be ignored',
    ].join('\n');
    const parsed = parseDiagnosticOutput(sample);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0]?.severity, 'error');
    assert.equal(parsed[0]?.file, 'commands.ts');
    assert.equal(parsed[0]?.line, 8113);
    assert.equal(parsed[1]?.file, 'src/auth.ts');
    assert.equal(parsed[1]?.line, 42);
    assert.equal(parsed[2]?.severity, 'warning');
    assert.equal(parsed[2]?.file, 'src/ui.tsx');

    // 2. .taksal/checks.json detection & zero-secret runner execution
    await mkdir(join(dir, '.taksal'), { recursive: true });
    await writeFile(
      join(dir, '.taksal', 'checks.json'),
      JSON.stringify({ command: 'printf "src/broken.ts(7,2): error TS2304: Cannot find name x\\n"; exit 1' }),
      'utf8',
    );
    const detected = detectDiagnosticCommand(dir);
    assert.equal(detected?.label, '.taksal/checks.json');

    const report = await runWorktreeDiagnostics(dir);
    assert.equal(report.ok, false);
    assert.equal(report.errorCount, 1);
    assert.equal(report.items[0]?.file, 'src/broken.ts');
    assert.equal(report.items[0]?.line, 7);
    assert.equal(report.items[0]?.code, 'TS2304');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 37: end-to-end dogfooding workflow (worktree -> memory -> routing step-down -> conflict -> live SSE DAG -> visual overlay -> HTML replay) and clean-machine npm pack verification', async () => {
  const { addRepoMemoryEntry, buildMemoryPromptBlock } = await import('../server/memory.ts');
  const { resolveRoutedTierForTurn, saveRoutingPolicy } = await import('../server/analytics.ts');
  const { resolveProviderChain } = await import('../server/providers.ts');
  const { resolveWorktreeConflict, scanWorktreeConflicts } = await import('../server/conflicts.ts');
  const { executeTaskDag } = await import('../server/workflows.ts');
  const { emitWorkflowEvent, subscribeSessionWorkflow } = await import('../server/workflowStream.ts');
  const { compareAgainstViewportBaseline, decodeDataUrlPng, encodePng } = await import('../server/visualDiff.ts');
  const { buildSessionReplayHtml } = await import('../server/replayReport.ts');

  const root = await mkdtemp(join(tmpdir(), 'taksal-w37-'));
  const repoDir = join(root, 'repo');
  const wtDir = join(root, 'wt-feat');
  try {
    // 1. Initialize real Git repo and provision isolated worktree
    await mkdir(repoDir, { recursive: true });
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.email', 'dogfood@taksal.dev'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.name', 'Taksal Dogfood'], { cwd: repoDir });
    await writeFile(join(repoDir, 'app.ts'), 'export const version = "v1";\n', 'utf8');
    await execFileAsync('git', ['add', '.'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    const wt = await provisionWorktree({
      repoPath: repoDir,
      repoSlug: 'dogfood-repo',
      branch: 'feat/w37-dogfood',
      baseBranch: 'main',
      worktreePath: wtDir,
    });
    assert.equal(wt.branch, 'feat/w37-dogfood');

    // 2. Persistent repo memory with automatic secret redaction
    addRepoMemoryEntry(wtDir, {
      category: 'architecture',
      title: 'Zero-secret prompt hygiene',
      content: 'Keep API keys out of prompts (never paste sk-ant-api03-secretvalue1234567890).',
      tags: ['security'],
    });
    const memBlock = buildMemoryPromptBlock(wtDir);
    assert.ok(memBlock.text.includes('Keep API keys out of prompts'));
    assert.ok(!memBlock.text.includes('sk-ant-api03-secretvalue1234567890'));

    // 3. Smart Routing budget step-down wired into resolveProviderChain
    const savedRouting = await saveRoutingPolicy(wtDir, {
      preset: 'max_quality',
      dailyUsdCap: 2.0,
      budgetStepDownPct: 80,
    });
    const route = resolveRoutedTierForTurn({
      policy: savedRouting.policy,
      role: 'coder',
      sessionTokensUsed: 185_000,
      sessionTokenBudget: 200_000,
      dailySpendUsd: 2.5,
    });
    assert.equal(route.tier, 'balanced');
    assert.equal(route.steppedDown, true);
    const routed = resolveProviderChain({
      accounts: [
        {
          id: 1,
          name: 'Flagship Opus',
          provider: 'anthropic',
          model_id: 'claude-opus-4-6',
          base_url: null,
          api_key_env: 'TAKSAL_TEST_MISSING_KEY',
          priority: 1,
          tier: 'flagship',
          status: 'ready',
          cooldown_until: null,
        },
        {
          id: 2,
          name: 'Balanced Sonnet',
          provider: 'anthropic',
          model_id: 'claude-sonnet-4-6',
          base_url: null,
          api_key_env: 'TAKSAL_TEST_MISSING_KEY',
          priority: 2,
          tier: 'balanced',
          status: 'ready',
          cooldown_until: null,
        },
      ],
      preferredAccountId: 1,
      preferredTier: route.tier,
      enforceTierStepDown: true,
    });
    assert.equal(routed.modelId, 'claude-sonnet-4-6');

    // 4. Introduce & resolve a real Git merge conflict inside the worktree
    await writeFile(join(wtDir, 'app.ts'), 'export const version = "feat-v2";\n', 'utf8');
    await execFileAsync('git', ['add', 'app.ts'], { cwd: wtDir });
    await execFileAsync('git', ['commit', '-m', 'feat change'], { cwd: wtDir });

    await writeFile(join(repoDir, 'app.ts'), 'export const version = "main-v2";\n', 'utf8');
    await execFileAsync('git', ['add', 'app.ts'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'main change'], { cwd: repoDir });

    await assert.rejects(execFileAsync('git', ['merge', 'main'], { cwd: wtDir }));
    const scan = await scanWorktreeConflicts(wtDir);
    assert.equal(scan.length, 1);
    assert.equal(scan[0]?.path, 'app.ts');

    const resolved = await resolveWorktreeConflict({
      worktreePath: wtDir,
      filePath: 'app.ts',
      blockIndex: 0,
      strategy: 'ours',
      stageWhenClean: true,
    });
    assert.equal(resolved.remainingCount, 0);
    assert.equal(resolved.staged, true);

    // 5. Execute live SSE Multi-Agent DAG
    const sseTypes: string[] = [];
    const unsub = subscribeSessionWorkflow(9937, (ev) => sseTypes.push(ev.type));
    const dagRes = await executeTaskDag({
      nodes: [
        { id: 'analyze', title: 'Analyze', role: 'researcher', prompt: 'Inspect app.ts' },
        { id: 'verify', title: 'Verify', role: 'reviewer', prompt: 'Check diff', dependsOn: ['analyze'] },
      ],
      onEvent(ev) {
        emitWorkflowEvent(9937, { ...ev, sessionId: 9937, label: 'Dogfood DAG', ts: Date.now() });
      },
      async runTask(node) {
        return { ok: true, summary: `Completed ${node.id}`, tokensUsed: 120 };
      },
    });
    unsub();
    assert.equal(dagRes.ok, true);
    assert.equal(sseTypes[0], 'dag_start');
    assert.equal(sseTypes[sseTypes.length - 1], 'dag_done');

    // 6. Visual baseline save + crimson pixel-diff overlay
    const w = 10;
    const h = 10;
    const baseRgba = new Uint8Array(w * h * 4).fill(180);
    const currRgba = new Uint8Array(baseRgba);
    currRgba[0] = 15;
    currRgba[1] = 25;
    currRgba[2] = 35;
    currRgba[3] = 255;
    await compareAgainstViewportBaseline(wtDir, 'desktop', encodePng(w, h, baseRgba), { updateBaseline: true });
    const vis = await compareAgainstViewportBaseline(wtDir, 'desktop', encodePng(w, h, currRgba), { maxDiffPct: 0.1 });
    assert.equal(vis.matched, false);
    assert.ok(vis.diffOverlayDataUrl && decodeDataUrlPng(vis.diffOverlayDataUrl));

    // 7. XSS-safe self-contained HTML session replay report
    const html = buildSessionReplayHtml({
      sessionId: 9937,
      title: 'Dogfood <script>alert(1)</script>',
      status: 'completed',
      agentRole: 'coder',
      runtimeKind: 'native',
      repoName: 'dogfood/repo',
      branch: wt.branch,
      baseBranch: 'main',
      prUrl: 'https://github.com/rbaljinder/taksal/pull/37',
      filesChanged: 1,
      insertions: 1,
      deletions: 1,
      turnsCount: 2,
      tokensUsed: 1200,
      cachedTokens: 400,
      estimatedCostUsd: 0.004,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [{ role: 'assistant', content: 'Resolved conflict & passed DAG.', modelUsed: 'claude-haiku-4-5' }],
      planSteps: [{ position: 1, title: 'Resolve conflict & verify', status: 'completed' }],
      verificationRuns: [
        {
          specPath: 'SPEC.md',
          status: 'passed',
          passedChecks: 1,
          totalChecks: 1,
          consoleErrors: 0,
          summary: 'All packed checks passed',
          checks: [{ kind: 'shell', name: 'verify-pack', status: 'passed', detail: 'ok' }],
        },
      ],
      snapshots: [],
    });
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('Resolved conflict &amp; passed DAG.'));

    // 8. Clean-machine npm pack & isolated CLI verification
    const packExec = await execFileAsync(process.execPath, [join(process.cwd(), 'scripts', 'verify-pack.mjs'), '--json'], {
      cwd: process.cwd(),
      timeout: 90_000,
    });
    const packReport = JSON.parse(packExec.stdout.trim()) as {
      ok: boolean;
      fileCount: number;
      verifiedCommands: string[];
    };
    assert.equal(packReport.ok, true);
    assert.ok(packReport.fileCount >= 80);
    assert.ok(packReport.verifiedCommands.includes('status --json'));
    assert.ok(packReport.verifiedCommands.includes('stats --json'));
  } finally {
    await removeWorktree(repoDir, wtDir).catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test('PWA: native Mistri ui.pwa enabled in app.ts and static docs/ PWA manifest + PNG icons valid', async () => {
  const { decodePng } = await import('../server/visualDiff.ts');

  const appSrc = await readFile(join(process.cwd(), 'app.ts'), 'utf8');
  assert.ok(/\bpwa:\s*(true|\{[\s\S]*?offline:\s*\{[\s\S]*?reads:\s*true)/.test(appSrc), 'app.ts should enable Mistri native ui.pwa (with 1.9.0 offline reads)');

  const docsManifest = JSON.parse(
    await readFile(join(process.cwd(), 'docs', 'manifest.webmanifest'), 'utf8'),
  ) as { display: string; start_url: string; icons: Array<{ sizes: string; type: string }> };
  assert.equal(docsManifest.display, 'standalone');
  assert.equal(docsManifest.start_url, '/');
  assert.ok(docsManifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png'));
  assert.ok(docsManifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png'));

  const icon192 = decodePng(await readFile(join(process.cwd(), 'docs', 'media', 'icon-192.png')));
  assert.equal(icon192.width, 192);
  assert.equal(icon192.height, 192);

  const icon512 = decodePng(await readFile(join(process.cwd(), 'docs', 'media', 'icon-512.png')));
  assert.equal(icon512.width, 512);
  assert.equal(icon512.height, 512);
});

test('Streaming Markdown: splits unclosed fences cleanly and balances partial inline tokens mid-stream', async () => {
  const { normalizeStreamingMarkdown, parseStreamingMarkdownSegments } = await import(
    '../pages/workbenchHelpers.ts'
  );

  // 1. Unclosed streaming code fence stays a valid code segment without leaking raw backticks into prose.
  const midStream = [
    '## Summary',
    '',
    'Updating `pages/workbench.page.tsx:42` now:',
    '',
    '```ts',
    'export function greet(name: string) {',
    '  return `hello ${name}`;',
  ].join('\n');
  const segs = parseStreamingMarkdownSegments(midStream);
  assert.equal(segs.length, 2);
  const seg0 = segs[0];
  assert.ok(seg0 && seg0.kind === 'markdown' && seg0.text.includes('## Summary'));
  const seg1 = segs[1];
  assert.ok(seg1 && seg1.kind === 'code');
  if (seg1.kind === 'code') {
    assert.equal(seg1.lang, 'ts');
    assert.equal(seg1.unclosed, true);
    assert.ok(seg1.code.includes('export function greet'));
  }

  // 2. Closed fence followed by trailing prose splits into 3 clean segments.
  const closed = 'Before\n```json\n{"ok":true}\n```\nAfter **bold**';
  const segsClosed = parseStreamingMarkdownSegments(closed);
  assert.equal(segsClosed.length, 3);
  assert.equal(segsClosed[0]?.kind, 'markdown');
  const midSeg = segsClosed[1];
  assert.ok(midSeg && midSeg.kind === 'code');
  if (midSeg.kind === 'code') {
    assert.equal(midSeg.lang, 'json');
    assert.equal(midSeg.unclosed, false);
  }
  assert.equal(segsClosed[2]?.kind, 'markdown');

  // 3. Partial bold and inline code delimiters auto-close only while streaming.
  assert.equal(normalizeStreamingMarkdown('Checking **unclosed bold', true), 'Checking **unclosed bold**');
  assert.equal(normalizeStreamingMarkdown('Inspecting `pages/app.ts', true), 'Inspecting `pages/app.ts`');
  assert.equal(normalizeStreamingMarkdown('Checking **unclosed bold', false), 'Checking **unclosed bold');
});

test('Wave 38 Daily-Driver: hunk stepping, review progress, cross-session overlaps, draft map, and PR prompts', async () => {
  const {
    flattenFileHunks,
    stepHunkCursor,
    computeReviewProgress,
    computeFileOverlaps,
    extractChangedPathsFromPatch,
    parseDraftMap,
    updateDraftMap,
    buildPrReviewAgentPrompt,
    buildPrFixCiAgentPrompt,
  } = await import('../pages/workbench/dailyWorkflowHelpers.ts');
  const { splitFilePatchIntoHunks } = await import('../pages/workbenchHelpers.ts');

  const samplePatchA = [
    'diff --git a/src/auth.ts b/src/auth.ts',
    '--- a/src/auth.ts',
    '+++ b/src/auth.ts',
    '@@ -1,3 +1,4 @@',
    ' export const ok = true;',
    '+export const v = 2;',
    '@@ -20,3 +21,4 @@',
    ' export function login() {}',
    '+export function logout() {}',
  ].join('\n');

  const samplePatchB = [
    'diff --git a/src/ui.ts b/src/ui.ts',
    '--- a/src/ui.ts',
    '+++ b/src/ui.ts',
    '@@ -5,2 +5,3 @@',
    ' const theme = "light";',
    '+const contrast = "aa";',
  ].join('\n');

  // 1. Flat hunk stepping across files wraps cleanly both forward & backward.
  const flat = flattenFileHunks(
    [
      { key: '1:src/auth.ts', workspaceId: 1, path: 'src/auth.ts', patch: samplePatchA },
      { key: '1:src/ui.ts', workspaceId: 1, path: 'src/ui.ts', patch: samplePatchB },
    ],
    splitFilePatchIntoHunks,
  );
  assert.equal(flat.length, 3);
  const first = stepHunkCursor(flat, null, 1);
  assert.equal(first?.filePath, 'src/auth.ts');
  assert.equal(first?.hunkIndex, 0);
  const second = stepHunkCursor(flat, first, 1);
  assert.equal(second?.hunkIndex, 1);
  const third = stepHunkCursor(flat, second, 1);
  assert.equal(third?.filePath, 'src/ui.ts');
  const wrapped = stepHunkCursor(flat, third, 1);
  assert.equal(wrapped?.filePath, 'src/auth.ts');
  const prevWrap = stepHunkCursor(flat, first, -1);
  assert.equal(prevWrap?.filePath, 'src/ui.ts');

  // 2. Review progress calculation.
  const prog = computeReviewProgress(['1:src/auth.ts', '1:src/ui.ts'], { '1:src/auth.ts': true });
  assert.deepEqual(prog, { viewed: 1, total: 2, pct: 50 });

  // 3. Cross-session file overlap detection + patch path extraction.
  const extracted = extractChangedPathsFromPatch(`${samplePatchA}\n${samplePatchB}`);
  assert.deepEqual(extracted.sort(), ['src/auth.ts', 'src/ui.ts']);
  const overlaps = computeFileOverlaps(10, [
    {
      sessionId: 10,
      sessionTitle: 'Auth refactor',
      sessionStatus: 'running',
      repositoryId: 1,
      workspaceId: 1,
      branch: 'feat/auth',
      changedPaths: ['src/auth.ts', 'src/ui.ts'],
    },
    {
      sessionId: 11,
      sessionTitle: 'Session timeout fix',
      sessionStatus: 'idle',
      repositoryId: 1,
      workspaceId: 2,
      branch: 'fix/timeout',
      changedPaths: ['src/auth.ts'],
    },
    {
      sessionId: 13,
      sessionTitle: 'Draft in the same checkout',
      sessionStatus: 'idle',
      repositoryId: 1,
      workspaceId: 1,
      branch: 'feat/auth',
      changedPaths: ['src/auth.ts', 'src/ui.ts'],
    },
    {
      sessionId: 12,
      sessionTitle: 'Other repo auth',
      sessionStatus: 'idle',
      repositoryId: 2,
      workspaceId: 3,
      branch: 'feat/other',
      changedPaths: ['src/auth.ts'],
    },
  ]);
  assert.equal(Object.keys(overlaps).length, 1);
  assert.equal(overlaps['1:src/auth.ts']?.otherSessions.length, 1);
  assert.equal(overlaps['1:src/auth.ts']?.otherSessions[0]?.sessionId, 11);

  // 4. Per-session draft persistence helpers.
  const emptyParsed = parseDraftMap('not-valid-json');
  assert.deepEqual(emptyParsed, {});
  const withDraft = updateDraftMap({}, 42, 'Fix the light mode border contrast');
  assert.equal(withDraft['42'], 'Fix the light mode border contrast');
  const cleared = updateDraftMap(withDraft, 42, '   ');
  assert.equal(cleared['42'], undefined);

  // 5. PR review & CI-fix prompt builders.
  const revPrompt = buildPrReviewAgentPrompt({
    prNumber: 128,
    repoSlug: 'rbaljinder/taksal',
    title: 'Add hunk review shortcuts',
    headBranch: 'feat/hunks',
    baseBranch: 'main',
    unresolvedComments: 2,
    ciStatus: 'failing',
  });
  assert.ok(revPrompt.includes('PR #128') && revPrompt.includes('2 unresolved review thread'));

  const ciPrompt = buildPrFixCiAgentPrompt({
    prNumber: 128,
    repoSlug: 'rbaljinder/taksal',
    title: 'Add hunk review shortcuts',
    headBranch: 'feat/hunks',
    baseBranch: 'main',
    ciLogExcerpt: 'AssertionError: expected 200 got 500',
  });
  assert.ok(ciPrompt.includes('Failing CI Log Excerpt') && ciPrompt.includes('AssertionError'));
});

test('Wave 39: traceback auto-pin parser, turn diff lookup, external editor containment, and worktree disk hygiene sweeper', async () => {
  const {
    extractTracebackFrames,
    formatBytesCompact,
    buildAutoVerifyFixPrompt,
    buildTurnDiffLookup,
  } = await import('../pages/workbench/dailyWorkflowHelpers.ts');
  const { buildExternalEditorArgs, launchExternalEditor } = await import('../server/editorBridge.ts');
  const { inspectWorktreeHygiene, sweepSafeWorktrees } = await import('../server/worktreeHygiene.ts');

  // 1. Multi-language traceback extraction (JS/TS, Python, Go, ignoring node_modules & node: internals).
  const trace = [
    'TypeError: Cannot read properties of undefined',
    '    at handleSubmit (pages/workbench.page.tsx:312:14)',
    '    at processTicks (node:internal/process/task_queues:105:5)',
    '    at run (node_modules/react/index.js:12:4)',
    '  File "/workspace/repo/server/agent.py", line 88, in execute',
    'panic: nil pointer in src/router.go:45',
  ].join('\n');
  const frames = extractTracebackFrames(trace);
  assert.equal(frames.length, 3);
  assert.equal(frames[0]?.label, 'server/agent.py:88');
  assert.equal(frames[1]?.label, 'pages/workbench.page.tsx:312');
  assert.equal(frames[2]?.label, 'src/router.go:45');

  // 2. Byte formatting & Auto-Verify self-heal prompt builder.
  assert.equal(formatBytesCompact(0), '0 B');
  assert.equal(formatBytesCompact(2048), '2.0 KB');
  assert.equal(formatBytesCompact(5 * 1024 * 1024), '5.0 MB');
  const heal = buildAutoVerifyFixPrompt({
    summary: '2 TS errors',
    diagnosticsExcerpt: 'src/a.ts:10 Type mismatch',
    attempt: 1,
    maxAttempts: 2,
  });
  assert.ok(heal.includes('(1/2)') && heal.includes('src/a.ts:10'));

  // 3. Per-turn diff lookup correlates checkpoints to closest assistant turn.
  const lookup = buildTurnDiffLookup(
    [
      { id: 'cp-1', createdAt: '2026-12-11T10:00:05.000Z', filesChanged: 3, label: 'Turn 1' },
      { id: 'cp-0', createdAt: '2026-12-11T09:50:00.000Z', filesChanged: 0, label: 'Noop' },
    ],
    [
      { id: 101, role: 'user', createdAt: '2026-12-11T10:00:00.000Z' },
      { id: 102, role: 'assistant', createdAt: '2026-12-11T10:00:04.000Z' },
    ],
  );
  assert.equal(lookup['102']?.checkpointId, 'cp-1');
  assert.equal(lookup['102']?.filesChanged, 3);

  // 4. External editor bridge enforces strict worktree containment and zero shell execution.
  const tmpRoot = await mkdtemp(join(tmpdir(), 'taksal-w39-'));
  try {
    const wtDir = join(tmpRoot, 'wt-a');
    await mkdir(join(wtDir, 'src'), { recursive: true });
    await writeFile(join(wtDir, 'src', 'index.ts'), 'export const x = 1;\n', 'utf8');

    const vsArgs = buildExternalEditorArgs({
      editor: 'vscode',
      bin: 'code',
      worktreePath: wtDir,
      filePath: 'src/index.ts',
      line: 12,
    });
    assert.ok(vsArgs.includes('--goto') && vsArgs.some((a) => a.endsWith('src/index.ts:12')));

    assert.throws(() =>
      buildExternalEditorArgs({
        editor: 'cursor',
        bin: 'cursor',
        worktreePath: wtDir,
        filePath: '../../etc/passwd',
      }),
    );

    const dry = launchExternalEditor({
      editor: 'vscode',
      worktreePath: wtDir,
      filePath: 'src/index.ts',
      line: 1,
      dryRun: true,
    });
    assert.ok(dry.commandPreview.includes('src/index.ts:1'));

    // 5. Worktree Disk Hygiene scanner classifies active/pinned vs clean-stale safely and only sweeps safe entries.
    const repoDir = join(tmpRoot, 'repo');
    const cleanWtDir = join(tmpRoot, 'wt-clean');
    const activeWtDir = join(tmpRoot, 'wt-active');
    await mkdir(repoDir, { recursive: true });
    await mkdir(cleanWtDir, { recursive: true });
    await mkdir(activeWtDir, { recursive: true });
    await writeFile(join(cleanWtDir, 'artifact.bin'), 'x'.repeat(4096), 'utf8');
    await writeFile(join(activeWtDir, 'live.ts'), 'export const live = true;\n', 'utf8');

    const hygieneInputs = [
      {
        workspaceId: 1,
        name: 'Stale Clean WT',
        branch: 'feat/old',
        baseBranch: 'main',
        worktreePath: cleanWtDir,
        repoPath: repoDir,
        status: 'ready',
        isActiveSession: false,
        hasPinnedSession: false,
      },
      {
        workspaceId: 2,
        name: 'Pinned Active WT',
        branch: 'feat/live',
        baseBranch: 'main',
        worktreePath: activeWtDir,
        repoPath: repoDir,
        status: 'ready',
        isActiveSession: true,
        hasPinnedSession: true,
      },
    ];
    const report = await inspectWorktreeHygiene(hygieneInputs);
    assert.equal(report.reclaimableCount, 1);
    assert.ok(report.reclaimableBytes >= 4096);
    assert.equal(report.items.find((i) => i.workspaceId === 1)?.canSweep, true);
    assert.equal(report.items.find((i) => i.workspaceId === 2)?.canSweep, false);

    const swept = await sweepSafeWorktrees(hygieneInputs);
    assert.deepEqual(swept.removedWorkspaceIds, [1]);
    assert.ok(swept.reclaimedBytes >= 4096);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Wave 86.1: background jobs.ts module and pure cron/PR/connector sweep planners', async () => {
  const { default: jobsMod } = await import('../jobs.ts');
  assert.ok(jobsMod && Array.isArray(jobsMod.jobs));
  assert.deepEqual([...jobsMod.jobs].sort(), ['connector_sync_sweep', 'pr_autopilot_sweep', 'routine_sweep']);

  const { isCronDue, planRoutineSweep, planPrAutopilotSweep, planConnectorSyncSweep } = await import('../server/jobsRuntime.ts');
  const now = new Date('2026-12-18T14:05:00.000Z');
  assert.equal(isCronDue('*/5 * * * *', null, now, 5), true);
  assert.equal(isCronDue('*/5 * * * *', '2026-12-18T14:05:00.000Z', now, 5), false);
  assert.equal(isCronDue('@hourly', '2026-12-18T13:00:00.000Z', new Date('2026-12-18T14:02:00.000Z'), 5), true);
  assert.equal(isCronDue('0 2 * * *', null, now, 5), false);

  const rPlan = planRoutineSweep({
    now,
    routines: [
      { id: 1, repository_id: 1, name: 'Due Cron', kind: 'cleanup', trigger_kind: 'schedule', cron_expr: '*/5 * * * *', enabled: 1, last_status: 'passed', last_run_at: '2026-12-18T13:55:00.000Z' },
      { id: 2, repository_id: 1, name: 'Paused', kind: 'cleanup', trigger_kind: 'schedule', cron_expr: '*/5 * * * *', enabled: 0, last_status: 'passed' },
      { id: 3, repository_id: 1, name: 'Running', kind: 'cleanup', trigger_kind: 'schedule', cron_expr: '*/5 * * * *', enabled: 1, last_status: 'running' },
      { id: 4, repository_id: 1, name: 'Event Only', kind: 'ci_triage', trigger_kind: 'on_ci_fail', cron_expr: null, enabled: 1, last_status: 'passed' },
    ],
  });
  assert.deepEqual(rPlan.due.map((r) => r.id), [1]);
  assert.equal(rPlan.skipped.length, 3);

  const prPlan = planPrAutopilotSweep({
    prs: [
      { id: 10, repo_slug: 'rbaljinder/taksal', pr_number: 12, title: 'Fix diff', state: 'open', ci_status: 'failing', review_decision: 'changes_requested', unresolved_comments: 2 },
      { id: 11, repo_slug: 'rbaljinder/taksal', pr_number: 13, title: 'Clean PR', state: 'open', ci_status: 'passing', review_decision: 'approved', unresolved_comments: 0 },
      { id: 12, repo_slug: 'rbaljinder/taksal', pr_number: 14, title: 'Merged PR', state: 'merged', ci_status: 'failing', unresolved_comments: 3 },
    ],
  });
  assert.equal(prPlan.candidates.length, 1);
  assert.deepEqual(prPlan.candidates[0]?.reasons, ['ci_failing', 'unresolved_comments', 'changes_requested']);
  assert.equal(prPlan.healthyCount, 1);

  const cPlan = planConnectorSyncSweep({
    now,
    minIntervalMs: 25 * 60_000,
    connectors: [
      { id: 1, provider: 'jira', name: 'Jira', enabled: 1, last_sync_at: '2026-12-18T13:00:00.000Z' },
      { id: 2, provider: 'slack', name: 'Slack', enabled: 1, last_sync_at: '2026-12-18T13:55:00.000Z' },
      { id: 3, provider: 'teams', name: 'Teams', enabled: 0, last_sync_at: null },
    ],
  });
  assert.deepEqual(cPlan.due.map((c) => c.id), [1]);
  assert.equal(cPlan.skipped, 2);
});

test('Wave 86.2: long-session context hygiene detects token pressure, stale pinned files, and builds continuation brief', async () => {
  const { assessSessionContextHygiene, buildCompactContinuationBrief } = await import('../server/contextHygiene.ts');
  const tmpDir = await mkdtemp(join(tmpdir(), 'taksal-hygiene-'));
  try {
    const fileA = join(tmpDir, 'src-a.ts');
    await writeFile(fileA, 'export const a = 1;\n', 'utf8');
    const oldPinIso = new Date(Date.now() - 60_000).toISOString();

    const report = assessSessionContextHygiene({
      session: {
        id: 42,
        title: 'Refactor auth middleware',
        tokens_used: 98_000,
        token_budget: 120_000,
        auto_compact_pct: 80,
        turns_count: 28,
      },
      messages: [
        { id: 1, role: 'user', content: 'Refactor OAuth PKCE validation and add tests.' },
        { id: 2, role: 'assistant', content: 'Updated token verification and isolated clock skew handling.' },
      ],
      contextItems: [
        { id: 7, kind: 'file', title: 'src-a.ts', content: 'old', source_ref: 'src-a.ts', pinned: 1, updated_at: oldPinIso },
        { id: 8, kind: 'file', title: 'deleted.ts', content: 'old', source_ref: 'deleted.ts', pinned: 1, updated_at: oldPinIso },
        { id: 9, kind: 'file', title: 'escape', content: 'bad', source_ref: '../../etc/passwd', pinned: 1, updated_at: oldPinIso },
        { id: 10, kind: 'note', title: 'Auth invariant', content: 'Never log raw tokens', pinned: 1, updated_at: oldPinIso },
      ],
      worktreePath: tmpDir,
    });

    assert.equal(report.pressurePct, 82);
    assert.equal(report.status, 'critical');
    assert.equal(report.shouldCompact, true);
    assert.equal(report.stalePinnedFiles.length, 3);
    assert.equal(report.stalePinnedFiles.find((f) => f.id === 7)?.reason, 'modified');
    assert.equal(report.stalePinnedFiles.find((f) => f.id === 8)?.reason, 'missing');
    assert.equal(report.stalePinnedFiles.find((f) => f.id === 9)?.reason, 'outside_worktree');

    const brief = buildCompactContinuationBrief({
      session: { id: 42, title: 'Refactor auth middleware' },
      messages: [
        { id: 1, role: 'user', content: 'Refactor OAuth PKCE validation and add tests.' },
        { id: 2, role: 'assistant', content: 'Updated token verification and isolated clock skew handling.' },
      ],
      contextItems: [
        { id: 7, kind: 'file', title: 'src-a.ts', content: 'old', source_ref: 'src-a.ts', pinned: 1 },
        { id: 10, kind: 'note', title: 'Auth invariant', content: 'Never log raw tokens', pinned: 1 },
      ],
      staleFileIds: new Set([7]),
    });
    assert.match(brief, /Continuation Handoff from Session #42/);
    assert.match(brief, /Auth invariant/);
    assert.doesNotMatch(brief, /src-a\.ts/);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 87: Autonomy Control Room guardrails, cron next-run math, kill-switch & ring-buffer persistence', async () => {
  const {
    buildAutonomyControlSnapshot,
    computeNextCronRunIso,
    evaluateAutonomyGuardrails,
    readAutonomyPolicy,
    recordAutonomyJobEvent,
    updateAutonomyPolicy,
  } = await import('../server/autonomyPolicy.ts');

  const base = new Date('2026-12-18T10:02:15.000Z');
  assert.equal(computeNextCronRunIso('*/5 * * * *', base), '2026-12-18T10:05:00.000Z');
  assert.equal(computeNextCronRunIso('@daily', base), '2026-12-19T00:00:00.000Z');
  assert.equal(computeNextCronRunIso('invalid', base), null);

  const tmpDir = await mkdtemp(join(tmpdir(), 'taksal-w87-policy-'));
  const policyFile = join(tmpDir, 'policy.json');
  try {
    const initial = readAutonomyPolicy(policyFile);
    assert.equal(initial.paused, false);
    assert.equal(initial.dailySpendCapUsd, 10);

    assert.equal(
      evaluateAutonomyGuardrails({ policy: initial, todaySpendUsd: 2.5, activeAutonomousCount: 0 }).allowed,
      true,
    );
    const overCap = evaluateAutonomyGuardrails({ policy: initial, todaySpendUsd: 10.5, activeAutonomousCount: 0 });
    assert.equal(overCap.allowed, false);
    assert.equal(overCap.reason, 'daily_cap_reached');

    const pausedPol = updateAutonomyPolicy({ paused: true, dailySpendCapUsd: 25 }, policyFile, base.toISOString());
    assert.equal(pausedPol.paused, true);
    assert.equal(pausedPol.dailySpendCapUsd, 25);
    const pausedDecision = evaluateAutonomyGuardrails({ policy: pausedPol, todaySpendUsd: 0 });
    assert.equal(pausedDecision.allowed, false);
    assert.equal(pausedDecision.reason, 'paused');

    const withEvent = recordAutonomyJobEvent(
      {
        jobName: 'routine_sweep',
        ranAt: base.toISOString(),
        durationMs: 42,
        status: 'ok',
        triggered: 1,
        spendUsd: 0.012,
        summary: 'Executed nightly visual QA.',
      },
      policyFile,
    );
    assert.equal(withEvent.recentEvents.length, 1);

    const snap = buildAutonomyControlSnapshot({
      policy: withEvent,
      todaySpendUsd: 0.012,
      activeAutonomousCount: 0,
      now: base,
    });
    assert.equal(snap.jobs.length, 3);
    assert.equal(snap.jobs[0]?.lastEvent?.summary, 'Executed nightly visual QA.');
    assert.equal(snap.jobs[0]?.nextRunAt, null); // null while paused
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 88: Model Shootout Lab scoring, HTML report export, and parallel worktree runner', async () => {
  const { renderShootoutHtmlReport, runModelShootoutSuite, scoreShootoutCandidates } = await import(
    '../server/shootout.ts'
  );

  const ranked = scoreShootoutCandidates([
    {
      providerAccountId: 2,
      label: 'Slow Expensive',
      provider: 'openai',
      modelId: 'gpt-5',
      passed: true,
      durationMs: 2400,
      totalTokens: 5000,
      estimatedCostUsd: 0.03,
      filesChanged: 3,
      insertions: 250,
      deletions: 120,
      answerPreview: 'Refactored module.',
      diffPreview: '',
      failures: [],
    },
    {
      providerAccountId: 1,
      label: 'Fast Clean',
      provider: 'google',
      modelId: 'gemini-2.5-flash',
      passed: true,
      durationMs: 400,
      totalTokens: 1200,
      estimatedCostUsd: 0.001,
      filesChanged: 1,
      insertions: 18,
      deletions: 6,
      answerPreview: 'Minimal fix applied.',
      diffPreview: '+const ok = true;',
      failures: [],
    },
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]?.label, 'Fast Clean');
  assert.equal(ranked[0]?.isWinner, true);
  assert.ok((ranked[0]?.score ?? 0) > (ranked[1]?.score ?? 0));

  const html = renderShootoutHtmlReport({
    sessionId: 9,
    sessionTitle: 'Fix <script>xss</script>',
    prompt: 'Add unit tests',
    ranAt: '2026-12-18T12:00:00.000Z',
    candidates: ranked,
    winner: ranked[0] ?? null,
    summary: 'Winner: Fast Clean',
  });
  assert.match(html, /<!doctype html>/i);
  assert.doesNotMatch(html, /<script>xss<\/script>/);
  assert.match(html, /Fast Clean/);

  const live = await runModelShootoutSuite({
    sessionId: 1,
    sessionTitle: 'Repo summary shootout',
    prompt: 'Explore the repo and summarize its structure',
    candidates: [
      { providerAccountId: 1, label: 'Sonnet', provider: 'anthropic', modelId: 'claude-sonnet-4-6' },
      { providerAccountId: 2, label: 'Flash', provider: 'google', modelId: 'gemini-2.5-flash' },
    ],
  });
  assert.equal(live.report.candidates.length, 2);
  assert.ok(live.report.winner);
  assert.match(live.htmlReport, /Model Shootout/);
});

test('Wave 89: Native Tauri v2 desktop bridge taksal:// deep-link parser', async () => {
  const { parseTaksalDeepLink } = await import('../pages/workbench/desktopBridge.ts');

  assert.deepEqual(parseTaksalDeepLink('taksal://session/42'), { kind: 'session', sessionId: 42 });
  assert.deepEqual(parseTaksalDeepLink('taksal://pr/rbaljinder/taksal/17'), {
    kind: 'pr',
    prSlug: 'rbaljinder/taksal#17',
    viewTab: 'github',
  });
  assert.deepEqual(parseTaksalDeepLink('taksal://view/routines'), { kind: 'view', viewTab: 'routines' });
  assert.deepEqual(parseTaksalDeepLink('taksal://approvals'), { kind: 'approvals', viewTab: 'cluster' });
  assert.equal(parseTaksalDeepLink('https://example.com'), null);
});

test('Wave 90: Remote & Mobile Companion LAN/Tailscale discovery, Version 3-L QR matrix & Mistri $mcp config', async () => {
  const { buildRemoteCompanionInfo, discoverRemoteEndpoints, encodeQrMatrixV3L, isTailscaleIpv4 } = await import(
    '../server/remoteCompanion.ts'
  );

  assert.equal(isTailscaleIpv4('100.64.0.1'), true);
  assert.equal(isTailscaleIpv4('100.127.255.254'), true);
  assert.equal(isTailscaleIpv4('100.63.0.1'), false);
  assert.equal(isTailscaleIpv4('192.168.1.42'), false);

  const endpoints = discoverRemoteEndpoints(4111, {
    interfaces: {
      en0: [{ address: '192.168.1.25', netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false, cidr: '192.168.1.25/24' }],
      tailscale0: [{ address: '100.101.102.103', netmask: '255.255.255.255', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false, cidr: '100.101.102.103/32' }],
    },
  });
  assert.equal(endpoints[0]?.kind, 'tailscale');
  assert.equal(endpoints[0]?.url, 'http://100.101.102.103:4111');
  assert.equal(endpoints[1]?.kind, 'lan');

  const qr = encodeQrMatrixV3L('http://100.101.102.103:4111/?pair=abcd1234');
  assert.equal(qr.length, 29);
  assert.equal(qr[0]?.length, 29);
  // Top-left finder pattern starts with 7 dark modules
  assert.equal(qr[0]?.slice(0, 7), '1111111');
  // Top-right finder pattern ends with 7 dark modules
  assert.equal(qr[0]?.slice(22, 29), '1111111');

  const info = buildRemoteCompanionInfo({ port: 4111, pairingToken: 'deadbeef' });
  assert.match(info.pairingUrl, /\?pair=deadbeef$/);
  assert.match(info.mcpEndpointUrl, /\/api\/apps\/taksal\/v1\/\$mcp$/);
  const parsedMcp = JSON.parse(info.mcpConfigJson) as { mcpServers: { taksal: { url: string } } };
  assert.equal(parsedMcp.mcpServers.taksal.url, info.mcpEndpointUrl);
});

test('Wave 91: Mistri 1.16.0 ACP write scope keys, one-use exact-content grants, choice filter, requester separation & OTel gen_ai export', async () => {
  const {
    buildAcpWriteScopeKey,
    createOneUseContentGrant,
    evaluateRequesterSeparation,
    filterPersistablePermissionChoice,
    isAcpClientSubpathAvailable,
    verifyAndConsumeContentGrant,
  } = await import('../server/acpPolicy.ts');
  const { buildGenAiOtelExport, buildTurnTraceWaterfall } = await import('../pages/workbench/traceWaterfallHelpers.ts');

  assert.equal(isAcpClientSubpathAvailable(), true);
  assert.equal(buildAcpWriteScopeKey(42, '/src/../server//app.ts'), 'session:42:file:src/server/app.ts');

  const grant = createOneUseContentGrant(42, 'server/app.ts', 'export const x = 1;\n');
  const grants = [grant];
  // Wrong content or wrong session must fail
  assert.equal(verifyAndConsumeContentGrant(grants, 42, 'server/app.ts', 'export const x = 2;\n'), false);
  assert.equal(verifyAndConsumeContentGrant(grants, 99, 'server/app.ts', 'export const x = 1;\n'), false);
  // Exact match succeeds once, then cannot be replayed
  assert.equal(verifyAndConsumeContentGrant(grants, 42, 'server/app.ts', 'export const x = 1;\n'), true);
  assert.equal(verifyAndConsumeContentGrant(grants, 42, 'server/app.ts', 'export const x = 1;\n'), false);

  // Adapter-aware permission persistence filter
  assert.deepEqual(filterPersistablePermissionChoice('allow_always', ['allow_once', 'reject_once']), {
    effectiveChoice: 'allow_once',
    persist: false,
  });
  assert.deepEqual(filterPersistablePermissionChoice('allow_always', ['allow_once', 'allow_always']), {
    effectiveChoice: 'allow_always',
    persist: true,
  });

  // Distinct-requester guard for high-risk actions
  assert.equal(
    evaluateRequesterSeparation({ requestedBy: 'alice', decidedBy: 'alice', riskLevel: 'high', enforceDistinctRequester: false }).allowed,
    true,
  );
  assert.equal(
    evaluateRequesterSeparation({ requestedBy: 'alice', decidedBy: 'alice', riskLevel: 'high', enforceDistinctRequester: true }).allowed,
    false,
  );
  assert.equal(
    evaluateRequesterSeparation({ requestedBy: 'alice', decidedBy: 'bob', riskLevel: 'high', enforceDistinctRequester: true }).allowed,
    true,
  );

  // OTel gen_ai.chat / gen_ai.tool export
  const wf = buildTurnTraceWaterfall([
    { id: 't1', name: 'llm_turn (claude-sonnet-4-6)', kind: 'llm_turn', durationMs: 420, status: 'ok' },
    { id: 't2', name: 'read_file', kind: 'read_tool', durationMs: 35, status: 'ok' },
  ]);
  const otel = buildGenAiOtelExport(wf, { sessionId: 42, model: 'claude-sonnet-4-6', costUsd: 0.0042 });
  assert.equal(otel.schema, 'opentelemetry.genai.v1');
  assert.equal(otel.spans[0]?.name, 'gen_ai.chat');
  assert.equal(otel.spans[1]?.name, 'gen_ai.tool');
  assert.equal(otel.spans[0]?.attributes['taksal.session.id'], 42);
});

test('Wave 92: Autonomous Swarm Conductor DAG planner, lease collision check & Agent Mesh execution', async () => {
  const { detectSwarmLeaseCollisions, executeSwarmConductorRun, planSwarmDag } = await import(
    '../server/swarmConductor.ts'
  );
  const { listMergeQueue, readAgentMailbox } = await import('../server/agentMesh.ts');

  const planned = planSwarmDag('Harden auth and add E2E tests', { parallelCoders: 3 });
  assert.equal(planned.nodes.length, 6);
  assert.equal(detectSwarmLeaseCollisions(planned.nodes).length, 0);

  // Deliberate same-stage lease collision must be flagged
  const colliding = [
    { ...planned.nodes[1]!, leasedFiles: ['commands.ts'] },
    { ...planned.nodes[2]!, leasedFiles: ['commands.ts'] },
  ];
  assert.equal(detectSwarmLeaseCollisions(colliding).length, 1);

  const dir = await mkdtemp(join(tmpdir(), 'taksal-swarm-'));
  try {
    const report = executeSwarmConductorRun({
      repoRoot: dir,
      repoName: 'demo-repo',
      goal: 'Harden auth and add E2E tests',
      parallelCoders: 2,
      enqueueMerge: true,
    });
    assert.equal(report.nodes.length, 5);
    assert.equal(report.parallelWorkers, 2);
    assert.equal(report.collisions.length, 0);
    assert.ok(report.meshMessagesSent >= 4);
    assert.equal(report.mergeBranchesQueued, 2);
    assert.ok(readAgentMailbox(dir).length >= 4);
    assert.equal(listMergeQueue(dir).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 93: Test Explorer stacktrace extractor & Live Preview-to-Code source query builder', async () => {
  const { extractTestStackLocations } = await import('../pages/workbench/testExplorerHelpers.ts');
  const { buildSourceSearchQueryForPickedElement } = await import('../pages/workbench/previewDomPicker.ts');

  const locs = extractTestStackLocations(
    'AssertionError: expected 200\n    at TestContext.<anonymous> (server/autonomyPolicy.ts:142:12)\n    at pages/workbench/TestRunnerPanel.tsx:88:5\n    at node:internal/test_runner:10:1',
  );
  assert.deepEqual(locs, [
    { file: 'server/autonomyPolicy.ts', line: 142 },
    { file: 'pages/workbench/TestRunnerPanel.tsx', line: 88 },
  ]);

  assert.equal(
    buildSourceSearchQueryForPickedElement({
      selector: 'button.tk-primary-cta',
      tagName: 'button',
      classes: ['tk-primary-cta'],
      text: 'Run Shootout',
      dataAttrs: { 'data-testid': 'shootout-run-btn' },
      rect: { width: 120, height: 32 },
      computedStyles: {},
    }),
    'shootout-run-btn',
  );
  assert.equal(
    buildSourceSearchQueryForPickedElement({
      selector: 'div.tk-composer-card',
      tagName: 'div',
      classes: ['tk-composer-card'],
      text: 'Draft prompt',
      dataAttrs: {},
      rect: { width: 400, height: 80 },
      computedStyles: {},
    }),
    'tk-composer-card',
  );
});

test('Wave 94: taksal doctor --fix safe local workspace auto-remediation', async () => {
  const { runDoctorAutoRemediation } = await import('../server/doctorFix.ts');
  const dir = await mkdtemp(join(tmpdir(), 'taksal-docfix-'));
  try {
    const dry = runDoctorAutoRemediation(dir, { dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.fixedCount, 0);

    const applied = runDoctorAutoRemediation(dir, { dryRun: false });
    assert.equal(applied.dryRun, false);
    assert.ok(applied.fixedCount >= 2);

    const second = runDoctorAutoRemediation(dir, { dryRun: false });
    assert.equal(second.fixedCount, 0, 'Repeated --fix run should be idempotent');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 95: Live Worktree Swarm Conductor provisions worktrees, streams SSE & inspects Mistri durable workflows', async () => {
  const { existsSync } = await import('node:fs');
  const { executeLiveSwarmConductorRun } = await import('../server/swarmConductor.ts');
  const { inspectDurableWorkflowsSnapshot } = await import('../server/durableWorkflowInspector.ts');
  const { subscribeSessionWorkflow } = await import('../server/workflowStream.ts');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-live-swarm-'));
  const wtBase = join(dir, 'wts');
  try {
    const events: string[] = [];
    const unsub = subscribeSessionWorkflow(9595, (ev) => events.push(ev.type));
    const report = await executeLiveSwarmConductorRun({
      repoRoot: dir,
      repoSlug: 'demo-app',
      repoName: 'Demo App',
      goal: 'Ship isolated live worktrees with tests',
      parallelCoders: 2,
      parentSessionId: 9595,
      worktreeBaseDir: wtBase,
    });
    unsub();

    assert.equal(report.mode, 'live_worktree');
    assert.equal(report.worktreesProvisioned, 2);
    assert.equal(report.collisions.length, 0);
    const coders = report.nodes.filter((n) => n.role === 'coder');
    assert.equal(coders.length, 2);
    for (const c of coders) {
      assert.ok(c.worktreePath && existsSync(join(c.worktreePath, '.taksal-swarm-brief.md')));
    }
    assert.equal(events[0], 'dag_start');
    assert.equal(events[events.length - 1], 'dag_done');

    const wfSnap = await inspectDurableWorkflowsSnapshot({ dbPath: join(process.cwd(), 'taksal.db'), limit: 10 });
    assert.ok(wfSnap.registeredWorkflows.some((w) => w.name === 'pr_ci_healing_workflow'));
    assert.equal(wfSnap.registeredJobs.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 96: Bounded Auto-Repair Loop repairs failures, enforces spend cap & rolls back safety checkpoint', async () => {
  const { buildAutoRepairDiagnosticPrompt, runBoundedAutoRepairLoop } = await import('../server/autoRepairLoop.ts');

  const prompt = buildAutoRepairDiagnosticPrompt({
    attempt: 2,
    maxAttempts: 3,
    targetFile: 'tests/auth.test.ts',
    failureExcerpt: 'AssertionError: expected 200 got 401',
    stackLocations: [{ file: 'server/auth.ts', line: 42 }],
    lspDiagnostics: [{ file: 'server/auth.ts', line: 42, message: 'Type string is not assignable to number' }],
    priorAttemptSummaries: ['Attempt 1: tried header tweak -> still 401'],
  });
  assert.ok(prompt.includes('Attempt 2/3'));
  assert.ok(prompt.includes('server/auth.ts:42'));
  assert.ok(prompt.includes('Prior unsuccessful attempts'));

  // Case 1: succeeds on attempt 2
  let verifyCalls = 0;
  const repaired = await runBoundedAutoRepairLoop({
    maxAttempts: 3,
    spendCapUsd: 0.5,
    createSafetyCheckpoint: () => 'cp-safe-1',
    verify: async () => {
      verifyCalls += 1;
      return verifyCalls >= 3
        ? { ok: true, summary: '12/12 passed' }
        : { ok: false, summary: '1 failed', failureExcerpt: 'boom' };
    },
    applyRepair: async (attempt) => ({ summary: `patched attempt ${attempt}`, spendUsd: 0.04 }),
  });
  assert.equal(repaired.status, 'repaired');
  assert.equal(repaired.attemptsUsed, 2);
  assert.equal(repaired.rolledBack, false);

  // Case 2: exhausts maxAttempts and rolls back automatically
  let rolledBackId: string | null = null;
  const rolled = await runBoundedAutoRepairLoop({
    maxAttempts: 2,
    spendCapUsd: 1.0,
    createSafetyCheckpoint: () => 'cp-safe-2',
    rollbackToCheckpoint: (id) => {
      rolledBackId = id;
      return true;
    },
    verify: async () => ({ ok: false, summary: 'still failing', failureExcerpt: 'err' }),
    applyRepair: async (attempt) => ({ summary: `attempt ${attempt}`, spendUsd: 0.05 }),
  });
  assert.equal(rolled.status, 'rolled_back');
  assert.equal(rolled.rolledBack, true);
  assert.equal(rolledBackId, 'cp-safe-2');
});

test('Wave 97: Safe chat file code-block extractor & exact base content fingerprint verification', async () => {
  const {
    computeContentFingerprint,
    extractFencedFileCodeBlocks,
    verifyExactBaseFingerprint,
  } = await import('../pages/workbench/chatPatchHelpers.ts');

  const md = [
    'Updated both files:',
    '```ts:server/auth.ts',
    'export const ok = true;',
    '```',
    '```tsx',
    '// path: pages/Home.tsx',
    'export function Home() { return null; }',
    '```',
    '```ts:../etc/passwd',
    'should be ignored',
    '```',
  ].join('\n');

  const blocks = extractFencedFileCodeBlocks(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]!.filePath, 'server/auth.ts');
  assert.equal(blocks[1]!.filePath, 'pages/Home.tsx');

  const base = 'const x = 1;\n';
  const fp = computeContentFingerprint(base);
  assert.equal(verifyExactBaseFingerprint(base, fp).matched, true);
  assert.equal(verifyExactBaseFingerprint('const x = 2;\n', fp).matched, false);
});

test('Wave 98: Bundle & source monolith performance budget gate passes', async () => {
  const res = await execFileAsync(process.execPath, [join(process.cwd(), 'scripts', 'check-perf-budget.mjs'), '--json'], {
    cwd: process.cwd(),
    timeout: 20_000,
  });
  const parsed = JSON.parse(res.stdout.trim()) as { ok: boolean; checks: { name: string; ok: boolean }[] };
  assert.equal(parsed.ok, true);
  assert.ok(parsed.checks.some((c) => c.name.includes('workbench.page.tsx') && c.ok));
  assert.ok(parsed.checks.some((c) => c.name.includes('commands.ts') && c.ok));
});

test('Wave 99: Mistri 1.17.0 maintenance APIs (inspect, prune, doctor store hygiene)', async () => {
  const { inspectDurableWorkflowsSnapshot, runDurableWorkflowMaintenance, TAKSAL_JOB_POLICY } = await import(
    '../server/durableWorkflowInspector.ts'
  );
  const { runDoctorAutoRemediation } = await import('../server/doctorFix.ts');

  assert.equal(TAKSAL_JOB_POLICY.leaseMs, 60_000);
  const snap = await inspectDurableWorkflowsSnapshot({ limit: 25 });
  assert.ok(snap.inspectedAt.length > 0);
  assert.ok(Array.isArray(snap.instances));
  assert.ok(Array.isArray(snap.recentJobs));

  const pruneOut = await runDurableWorkflowMaintenance({ action: 'prune', olderThanDays: 7 });
  assert.equal(pruneOut.action, 'prune');
  assert.equal(typeof pruneOut.summary, 'string');

  const doctor = runDoctorAutoRemediation(process.cwd(), { dryRun: true });
  assert.ok(doctor.steps.some((s) => s.id === 'mistri-store-hygiene'));
});

test('Wave 100: Live Auto-Repair Loop command and Swarm Conductor landing controls are registered', async () => {
  const cmds = await import('../commands.ts');
  const { readFileSync } = await import('node:fs');
  assert.ok(cmds.runAutoRepairLoop, 'runAutoRepairLoop command exported');
  const panelSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'SwarmConductorPanel.tsx'), 'utf8');
  assert.ok(panelSrc.includes('Land All Clean'));
  assert.ok(panelSrc.includes('Prune 7d'));
  const runnerSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'TestRunnerPanel.tsx'), 'utf8');
  assert.ok(runnerSrc.includes('onRunAutoRepairLoop'));
  assert.ok(runnerSrc.includes('autoRepairDigest'));
});

test('Wave 101: Verified Chat Patch apply command enforces base fingerprint & path containment and InlineCodeEditBar supports Split diff', async () => {
  const { computeContentFingerprint, verifyExactBaseFingerprint } = await import('../pages/workbench/chatPatchHelpers.ts');
  const { applyLineRangeReplacement } = await import('../pages/workbench/editorTabsHelpers.ts');
  const cmds = await import('../commands.ts');
  const { readFileSync } = await import('node:fs');

  assert.ok(cmds.applyVerifiedChatPatch, 'applyVerifiedChatPatch command exported');
  const original = 'export const v = 1;\n';
  const fp = computeContentFingerprint(original);
  assert.equal(verifyExactBaseFingerprint(original, fp).matched, true);
  assert.equal(verifyExactBaseFingerprint('export const v = 2;\n', fp).matched, false);

  const replaced = applyLineRangeReplacement('line1\nline2\nline3', 2, 2, 'line2_updated');
  assert.deepEqual(replaced.removedLines, ['line2']);
  assert.deepEqual(replaced.addedLines, ['line2_updated']);

  const inlineSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'InlineCodeEditBar.tsx'), 'utf8');
  assert.ok(inlineSrc.includes("diffLayout === 'split'"));
  const chatSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ChatThreadView.tsx'), 'utf8');
  assert.ok(chatSrc.includes('Apply to Worktree'));
});

test('Wave 102: Monolith Diet Round 2 extraction and Tauri desktop tray/deep-link helpers', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const sessionLaunch = await import('../server/commands/sessionLaunchCommands.ts');
  assert.ok(sessionLaunch.createWorkspace);
  assert.ok(sessionLaunch.launchRace);
  assert.ok(sessionLaunch.startSession);
  assert.ok(sessionLaunch.startFolderSession);
  assert.ok(sessionLaunch.browseLocalFolders);

  assert.equal(existsSync(join(process.cwd(), 'pages', 'workbench', 'useWorkbenchPreviewAndOps.ts')), true);
  assert.equal(existsSync(join(process.cwd(), 'pages', 'workbench', 'useWorkbenchDiffKeyboard.ts')), true);

  const wbLines = readFileSync(join(process.cwd(), 'pages', 'workbench.page.tsx'), 'utf8').split('\n').length;
  const cmdLines = readFileSync(join(process.cwd(), 'commands.ts'), 'utf8').split('\n').length;
  assert.ok(wbLines <= 6550, `Expected workbench.page.tsx <= 6550 lines, got ${wbLines}`);
  assert.ok(cmdLines <= 2350, `Expected commands.ts <= 2350 lines, got ${cmdLines}`);

  const tauriSrc = readFileSync(join(process.cwd(), 'desktop', 'src-tauri', 'src', 'main.rs'), 'utf8');
  assert.ok(tauriSrc.includes('fn format_tray_status_tooltip('));
  assert.ok(tauriSrc.includes('fn build_approval_notification_payload('));
  assert.ok(tauriSrc.includes('taksal://workspace/'));
  assert.ok(tauriSrc.includes('taksal://file/'));
  assert.ok(tauriSrc.includes('TrayIconBuilder::with_id("taksal-tray")'));
});

test('Wave 103-106: Monochrome Precision UI/UX redesign tokens, quiet topbar, floating composer, and inline metric strips', async () => {
  const { readFileSync } = await import('node:fs');
  const cssSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'workbenchCss.ts'), 'utf8');
  const settingsSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'SettingsModal.tsx'), 'utf8');
  const wbSrc = readFileSync(join(process.cwd(), 'pages', 'workbench.page.tsx'), 'utf8');
  const topbarSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'TopNavBar.tsx'), 'utf8');
  const ghSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'GithubCockpitView.tsx'), 'utf8');
  const routinesSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'RoutinesView.tsx'), 'utf8');
  const connSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ConnectorsView.tsx'), 'utf8');

  assert.ok(cssSrc.includes('--tk-cta-bg'), 'Monochrome CTA tokens present');
  assert.ok(cssSrc.includes('--tk-cta-ink'), 'Monochrome CTA ink tokens present');
  assert.ok(cssSrc.includes('.tk-metric-strip'), 'Inline metric-filter strip CSS present');
  assert.ok(cssSrc.includes('.tk-brand-mark'), 'Monochrome T brand monogram CSS present');
  assert.ok(settingsSrc.includes("id: 'mono'"), 'Monochrome preset in Settings Appearance');
  assert.ok(settingsSrc.includes("id: 'warm'"), 'Warm Editorial preset in Settings Appearance');
  assert.ok(wbSrc.includes("savedPrefs?.accentPalette ?? 'mono'"), 'Monochrome default accent in workbench.page.tsx');
  assert.ok(topbarSrc.includes('tk-brand-mark'), 'Brand monogram rendered in TopNavBar');
  assert.ok(ghSrc.includes('tk-metric-strip'), 'GitHub Cockpit uses compact inline metric strip');
  assert.ok(routinesSrc.includes('tk-metric-strip') && routinesSrc.includes('Review {flaggedRuns} flagged'), 'Routines uses inline metric strip while preserving flagged review action');
  assert.ok(connSrc.includes('tk-metric-strip'), 'Connectors uses compact inline metric strip');
  const composerSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ComposerDock.tsx'), 'utf8');
  const chatPaneSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'WorkspaceChatPane.tsx'), 'utf8');
  assert.ok(composerSrc.includes('tk-composer-dock-unit') && composerSrc.includes('tk-approval-fused'), 'Approval rim fused onto floating composer unit');
  assert.ok(chatPaneSrc.includes('tk-chat-subtabs'), 'Quiet borderless chat subtabs in WorkspaceChatPane');
});

test('Wave 109+: Mistri 1.27.0 upgrade, SQLite migration lint script, and native AgentComposer variant="borderless"', async () => {
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    version: string;
    dependencies: Record<string, string>;
    scripts: Record<string, string>;
  };
  assert.equal(pkg.version, '0.1.0');
  assert.match(pkg.dependencies['@mistriwork/mistri'] ?? '', /1\.27\.0/);
  assert.match(pkg.dependencies['@mistriwork/agent-ui'] ?? '', /1\.2[67]\.0/);
  assert.match(pkg.dependencies['@mistriwork/acp'] ?? '', /1\.27\.0/);
  assert.match(pkg.scripts['check:migrations'] ?? '', /--dialect sqlite/);

  const composerSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ComposerDock.tsx'), 'utf8');
  assert.ok(composerSrc.includes('variant="borderless"'), 'AgentComposer uses Mistri variant="borderless"');
});

test('Wave 110: native <AgentDagView>, <PatchReviewBar>, and @mistriwork/agent-ui/diff-parser integration', async () => {
  const { readFileSync } = await import('node:fs');
  const { diffTextsToFile, parseUnifiedDiff } = await import('@mistriwork/agent-ui/diff-parser');

  const dagSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'WorkflowDagPanel.tsx'), 'utf8');
  const swarmSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'SwarmConductorPanel.tsx'), 'utf8');
  const diffSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'PierreDiffReviewList.tsx'), 'utf8');

  assert.ok(dagSrc.includes("from '@mistriwork/agent-ui/agent-dag'") && dagSrc.includes('<AgentDagView'), 'WorkflowDagPanel integrates native AgentDagView');
  assert.ok(swarmSrc.includes("from '@mistriwork/agent-ui/agent-dag'") && swarmSrc.includes('<AgentDagView'), 'SwarmConductorPanel integrates native AgentDagView');
  assert.ok(diffSrc.includes("from '@mistriwork/agent-ui/agent-dag'") && diffSrc.includes('<PatchReviewBar'), 'PierreDiffReviewList integrates native PatchReviewBar');
  assert.ok(diffSrc.includes("from '@mistriwork/agent-ui/diff-parser'"), 'PierreDiffReviewList uses granular diff-parser subpath');

  const syntheticFile = diffTextsToFile({
    path: 'server/demo.ts',
    oldText: 'export const a = 1;\nexport const b = 2;\n',
    newText: 'export const a = 1;\nexport const b = 3;\n',
  });
  assert.equal(syntheticFile.path, 'server/demo.ts');
  assert.equal(syntheticFile.additions, 1);
  assert.equal(syntheticFile.deletions, 1);

  const parsed = parseUnifiedDiff([
    'diff --git a/server/demo.ts b/server/demo.ts',
    '--- a/server/demo.ts',
    '+++ b/server/demo.ts',
    '@@ -1,2 +1,2 @@',
    ' export const a = 1;',
    '-export const b = 2;',
    '+export const b = 3;',
  ].join('\n'));
  assert.equal(parsed.length, 1);
  assert.ok((parsed[0]?.lines?.length ?? 0) >= 3);
});

test('Wave 111: durable SQLite ACP session store persistence, restart replay, and atomic turn-index forking', async () => {
  const {
    forkAcpSessionAtTurn,
    listDurableAcpSessions,
    openTaksalAcpSessionStore,
    recordAcpTurnToStore,
    replayAcpSessionHistory,
  } = await import('../server/acpSessionStore.ts');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w111-acp-'));
  const dbPath = join(dir, 'acp-sessions.db');
  try {
    const store1 = openTaksalAcpSessionStore(dbPath);
    await recordAcpTurnToStore({
      store: store1,
      sessionId: 701,
      title: 'ACP Auth Hardening',
      agentId: 'acp_claude',
      model: 'claude-sonnet-4-6',
      cwd: dir,
      branch: 'feat/auth-hardening',
      prompt: 'Audit JWT validation middleware',
      assistantText: 'Found missing audience check in server/auth.ts',
      inputTokens: 1200,
      outputTokens: 350,
    });
    await recordAcpTurnToStore({
      store: store1,
      sessionId: 701,
      title: 'ACP Auth Hardening',
      agentId: 'acp_claude',
      model: 'claude-sonnet-4-6',
      cwd: dir,
      branch: 'feat/auth-hardening',
      prompt: 'Add regression tests for audience mismatch',
      assistantText: 'Added 4 unit tests in tests/auth.test.ts',
      inputTokens: 900,
      outputTokens: 420,
    });
    await store1.close?.();

    // Reopen fresh SQLite connection to prove durability across restarts
    const store2 = openTaksalAcpSessionStore(dbPath);
    try {
      const listed = await listDurableAcpSessions({ store: store2 });
      assert.equal(listed.length, 1);
      assert.equal(listed[0]?.agentId, 'acp_claude');

      const replayed = await replayAcpSessionHistory(701, { store: store2 });
      assert.ok(replayed.bundle);
      assert.equal(replayed.bundle!.turns.length, 2);
      assert.equal(replayed.history.length, 4);
      assert.equal(replayed.bundle!.totalTokensIn, 2100);

      // Atomic historical fork up to turn index 0 (only the first turn)
      const forked = await forkAcpSessionAtTurn(701, {
        store: store2,
        targetSessionId: 702,
        title: 'ACP Auth Hardening (alt fork)',
        branch: 'feat/auth-hardening-alt',
        upToTurnIndex: 0,
      });
      assert.ok(forked);
      assert.equal(forked!.turns.length, 1);
      assert.equal(forked!.turns[0]?.prompt, 'Audit JWT validation middleware');
      assert.equal(forked!.session.parentSessionId, 'taksal-acp-701');
      assert.equal(forked!.session.forkedFromTurnIndex, 0);
    } finally {
      await store2.close?.();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 112: Mistri 1.20.3 hybrid lexical + Float32 vector cosine RRF Knowledge Base search', async () => {
  const { existsSync } = await import('node:fs');
  const {
    computeLocalProjectionVector,
    saveKnowledgeDoc,
    searchKnowledgeDocs,
    searchKnowledgeDocsAsync,
  } = await import('../server/knowledgeBase.ts');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w112-kb-'));
  try {
    saveKnowledgeDoc(dir, {
      filename: 'postgres-retry-policy.md',
      textContent:
        'PostgreSQL migration runner uses exponential backoff retries with jitter and advisory locks during schema upgrades.',
    });
    saveKnowledgeDoc(dir, {
      filename: 'ui-design-tokens.md',
      textContent:
        'Monochrome Precision light and dark color tokens use neutral paper surfaces with crisp 1px structural hairlines.',
    });

    // Vector sidecar cache persisted in .taksal/knowledge/.vectors.json
    assert.equal(existsSync(join(dir, '.taksal', 'knowledge', '.vectors.json')), true);

    // Hybrid match (lexical + Float32 cosine fused via fuseReciprocalRank)
    const hybridHits = searchKnowledgeDocs(dir, 'postgres migration backoff retries');
    assert.ok(hybridHits.length >= 1);
    assert.equal(hybridHits[0]?.filename, 'postgres-retry-policy.md');
    assert.equal(hybridHits[0]?.matchMode, 'hybrid');
    assert.ok((hybridHits[0]?.similarity ?? 0) > 0.2);

    // Morphological/near-miss semantic match via trigram + prefix Float32 cosine similarity
    const semanticHits = searchKnowledgeDocs(dir, 'migrating retrying advisory');
    assert.ok(semanticHits.some((h) => h.filename === 'postgres-retry-policy.md'));

    // Async pluggable createEmbeddingProvider custom embedder path
    const asyncHits = await searchKnowledgeDocsAsync(dir, 'monochrome hairline surfaces', {
      embeddingConfig: {
        provider: 'custom',
        embed: async (texts) => texts.map((t) => computeLocalProjectionVector(t, 64)),
      },
    });
    assert.ok(asyncHits.length >= 1);
    assert.equal(asyncHits[0]?.filename, 'ui-design-tokens.md');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 113: compact 1024px brand protection, narrow model picker minWidth, above-the-fold DAG builder, React.lazy splitting, sourcemap stripping & CI parity', async () => {
  const { readFileSync } = await import('node:fs');
  const topbarSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'TopNavBar.tsx'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'workbenchCss.ts'), 'utf8');
  const composerSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ComposerDock.tsx'), 'utf8');
  const routinesSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'RoutinesView.tsx'), 'utf8');
  const secSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'WorkbenchSecondaryViews.tsx'), 'utf8');
  const modalSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'WorkbenchModalHost.tsx'), 'utf8');
  const buildSrc = readFileSync(join(process.cwd(), 'scripts', 'build-dist.mjs'), 'utf8');
  const ciSrc = readFileSync(join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8');

  assert.ok(topbarSrc.includes('tk-topbar-left') && topbarSrc.includes('tk-brand-btn'), 'TopNavBar marks brand button non-shrinking');
  assert.ok(cssSrc.includes('.tk-topbar .tk-topbar-left'), 'CSS protects topbar left brand at <=1180px');
  assert.ok(composerSrc.includes('tk-composer-model-slot') && composerSrc.includes('minWidth: 82'), 'ModelPicker enforces readable minWidth');
  assert.ok(routinesSrc.indexOf('<WorkflowDagPanel') > 0 && routinesSrc.indexOf('<WorkflowDagPanel') < routinesSrc.indexOf('<AutonomyControlRoom\n'), 'WorkflowDagPanel renders above the fold in RoutinesView');
  assert.ok(secSrc.includes('lazy(() => import(') && secSrc.includes('<Suspense'), 'Secondary views are React.lazy code-split');
  assert.ok(modalSrc.includes('lazy(() => import(') && modalSrc.includes('<Suspense'), 'Workbench modals are React.lazy code-split');
  assert.ok(buildSrc.includes('mistri-build.json'), 'build-dist preserves mistri-build.json manifest integrity');
  assert.ok(ciSrc.includes('npm run check:migrations') && ciSrc.includes('npm run check:perf') && ciSrc.includes('qa:first-run') && ciSrc.includes('qa:history') && ciSrc.includes('qa-task-safety.mjs'), 'CI runs migration lint, perf budget, and all 4 Playwright QA suites');
});

test('Wave 114: live debounced fs.watch worktree watcher, GitHub PR/Issue URL detector & taksal acp-sessions CLI', async () => {
  const {
    closeAllWorktreeWatchers,
    getActiveWorktreeWatcherCount,
    shouldIgnoreWatchPath,
    subscribeWorktreeWatch,
  } = await import('../server/worktreeWatcher.ts');
  const { buildGithubUrlPrompt, extractGithubUrlRefs } = await import('../pages/workbench/dailyWorkflowHelpers.ts');

  assert.equal(shouldIgnoreWatchPath('.git/index'), true);
  assert.equal(shouldIgnoreWatchPath('node_modules/foo/index.js'), true);
  assert.equal(shouldIgnoreWatchPath('taksal.db-wal'), true);
  assert.equal(shouldIgnoreWatchPath('server/agent.ts'), false);

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w114-watch-'));
  try {
    const events: { workspaceId: number; changedPaths: readonly string[] }[] = [];
    const unsub = subscribeWorktreeWatch(914, dir, (ev) => events.push(ev));
    assert.equal(getActiveWorktreeWatcherCount(), 1);
    await writeFile(join(dir, 'live-edit.ts'), 'export const edited = true;\n', 'utf8');
    await new Promise((r) => setTimeout(r, 450));
    unsub();
    assert.equal(getActiveWorktreeWatcherCount(), 0);
    assert.ok(events.length >= 1, 'Expected debounced worktree_changed event on file edit');
  } finally {
    closeAllWorktreeWatchers();
    await rm(dir, { recursive: true, force: true });
  }

  const refs = extractGithubUrlRefs('Please check https://github.com/rbaljinder/taksal/pull/42 and https://github.com/rbaljinder/taksal/issues/99');
  assert.equal(refs.length, 2);
  assert.equal(refs[0]?.kind, 'pull');
  assert.equal(refs[0]?.number, 42);
  assert.match(buildGithubUrlPrompt(refs[0]!), /Review GitHub PR rbaljinder\/taksal#42/);
  assert.match(buildGithubUrlPrompt(refs[1]!), /Implement GitHub Issue rbaljinder\/taksal#99/);

  const execFileAsync = promisify(execFile);
  const { stdout } = await execFileAsync(process.execPath, [join(process.cwd(), 'bin', 'taksal.mjs'), 'acp-sessions', 'list', '--json'], {
    cwd: process.cwd(),
    env: { ...process.env, TAKSAL_ACP_SESSION_DB: join(tmpdir(), `taksal-cli-acp-${Date.now()}.db`) },
  });
  const parsed = JSON.parse(stdout) as { count: number; sessions: unknown[] };
  assert.equal(parsed.count, 0);
  assert.ok(Array.isArray(parsed.sessions));
});

test('Wave 115: native zero-Docker OS sandbox (sandbox-exec / bwrap) & parallel Swarm Conductor execution with automated Stage 2 diff review', async () => {
  const { buildOsSandboxArgs, buildSeatbeltProfile, probeOsSandbox, runInOsSandbox } = await import('../server/osSandbox.ts');
  const { executeLiveSwarmConductorRun } = await import('../server/swarmConductor.ts');

  const probe = probeOsSandbox();
  assert.equal(probe.platform, process.platform);
  assert.ok(typeof probe.note === 'string' && probe.note.length > 0);

  const sbpl = buildSeatbeltProfile({ worktreePath: '/tmp/wt-demo', allowNetwork: false, homeDir: '/Users/dev' });
  assert.ok(sbpl.includes('(deny file-write*)') && sbpl.includes('(allow file-write* (subpath "/tmp/wt-demo")'));
  assert.ok(sbpl.includes('/Users/dev/.ssh') && sbpl.includes('(deny network-outbound)'));

  const bwrapBuilt = buildOsSandboxArgs({
    engine: 'bwrap',
    worktreePath: process.cwd(),
    command: 'echo ok',
    networkMode: 'none',
  });
  assert.equal(bwrapBuilt.binary, 'bwrap');
  assert.ok(bwrapBuilt.args.includes('--unshare-net') && bwrapBuilt.args.includes('--bind'));

  const dry = await runInOsSandbox({
    worktreePath: process.cwd(),
    command: 'echo sandbox-ok',
    engineOverride: 'bwrap',
    dryRun: true,
  });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);

  // Verify parallel Stage 1 worker execution + automated Stage 2 diff review in Swarm Conductor
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w115-swarm-'));
  const execFileAsync = promisify(execFile);
  const git = (args: string[]) =>
    execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_NAME: 'Taksal', GIT_AUTHOR_EMAIL: 'taksal@local.dev', GIT_COMMITTER_NAME: 'Taksal', GIT_COMMITTER_EMAIL: 'taksal@local.dev' },
    });
  try {
    await git(['init', '-b', 'main']);
    await git(['config', 'user.name', 'Taksal']);
    await git(['config', 'user.email', 'taksal@local.dev']);
    await writeFile(join(dir, 'app.ts'), 'export const v = 1;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: init']);

    const executedWorkers: string[] = [];
    const report = await executeLiveSwarmConductorRun({
      repoRoot: dir,
      repoSlug: 'acme/swarm',
      repoName: 'Swarm Repo',
      goal: 'Add parallel modules and verify diff review',
      parallelCoders: 2,
      enqueueMerge: false,
      worktreeBaseDir: join(dir, '.wt'),
      executeWorkerTurn: async (ctx) => {
        executedWorkers.push(ctx.node.id);
        await writeFile(join(ctx.worktreePath, `${ctx.node.id}.ts`), `export const ${ctx.node.id.replace(/[^a-z0-9]/gi, '_')} = 1;\n`, 'utf8');
        return { ok: true, summary: `Implemented ${ctx.node.id} in parallel worktree.`, tokensUsed: 1500 };
      },
    });
    assert.equal(executedWorkers.length, 2);
    assert.equal(report.worktreesProvisioned, 2);
    const reviewerNode = report.nodes.find((n) => n.role === 'reviewer');
    assert.ok(reviewerNode && reviewerNode.summary.includes('Reviewed 2 parallel worktree patch(es)'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 116: self-contained HTML Session Replay & PR Proof Bundle renders syntax-colored escaped diff and interactive timeline filter', async () => {
  const { buildSessionReplayHtml } = await import('../server/replayReport.ts');
  const html = buildSessionReplayHtml({
    sessionId: 42,
    title: 'Hardening <script>alert(1)</script>',
    status: 'idle',
    agentRole: 'lead',
    runtimeKind: 'acp_claude',
    repoName: 'taksal-core',
    branch: 'feat/proof-bundle',
    baseBranch: 'main',
    filesChanged: 1,
    insertions: 2,
    deletions: 1,
    turnsCount: 2,
    tokensUsed: 3200,
    cachedTokens: 800,
    estimatedCostUsd: 0.012,
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-20T00:05:00Z',
    messages: [
      { role: 'user', content: 'Harden auth middleware' },
      { role: 'assistant', content: 'Added constant-time comparison.' },
    ],
    planSteps: [{ position: 1, title: 'Update auth', status: 'completed' }],
    verificationRuns: [],
    snapshots: [],
    unifiedDiff: [
      'diff --git a/server/auth.ts b/server/auth.ts',
      '@@ -1,2 +1,3 @@',
      '-if (a == b) return true;',
      '+if (timingSafeEqual(a, b)) return true;',
      '+// <img onerror=alert(1)>',
    ].join('\n'),
  });
  assert.ok(html.includes('Worktree Diff Proof'));
  assert.ok(html.includes('dl-add') && html.includes('dl-del'));
  assert.ok(html.includes('data-filter="user"') && html.includes('data-filter="assistant"'));
  assert.equal(html.includes('<script>alert(1)</script>'), false, 'XSS payload must be HTML-escaped');
  assert.equal(html.includes('<img onerror=alert(1)>'), false, 'Diff XSS payload must be HTML-escaped');
});

test('Wave 117: architecture diet modules export clean surfaces and devToolsCommands CLI routes subcommands', async () => {
  const { buildWorktreeTools } = await import('../server/agentTools.ts');
  const { resolveAcpBinaryAvailability, buildAcpPromptWithHistory } = await import('../server/agentAcpBridge.ts');
  assert.equal(typeof buildWorktreeTools, 'function');
  assert.equal(typeof resolveAcpBinaryAvailability, 'function');
  assert.ok(buildAcpPromptWithHistory('Fix bug', [{ role: 'user', content: 'Hi' }]).includes('Fix bug'));

  const execFileAsync = promisify(execFile);
  const res = await execFileAsync(process.execPath, [join(process.cwd(), 'bin', 'taksal.mjs'), 'sandbox', 'probe', '--json'], {
    cwd: process.cwd(),
  });
  const parsed = JSON.parse(res.stdout) as { osSandbox?: { engine: string }; docker?: { dockerInstalled: boolean } };
  assert.ok(parsed.osSandbox && typeof parsed.osSandbox.engine === 'string');
});

test('Wave 118: Swarm Stage 2 attaches structured reviewFindings on risky worker patches and Worklist accepts OS sandbox mode', async () => {
  const { executeLiveSwarmConductorRun } = await import('../server/swarmConductor.ts');
  const { runAutonomousWorklistBatch } = await import('../server/worklistRunner.ts');
  const execFileAsync = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w118-'));
  const git = (args: string[]) =>
    execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_NAME: 'Taksal', GIT_AUTHOR_EMAIL: 'taksal@local.dev', GIT_COMMITTER_NAME: 'Taksal', GIT_COMMITTER_EMAIL: 'taksal@local.dev' },
    });
  try {
    await git(['init', '-b', 'main']);
    await git(['config', 'user.name', 'Taksal']);
    await git(['config', 'user.email', 'taksal@local.dev']);
    await writeFile(join(dir, 'index.ts'), 'export const ok = true;\n', 'utf8');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: init']);

    const report = await executeLiveSwarmConductorRun({
      repoRoot: dir,
      repoSlug: 'acme/w118',
      repoName: 'Wave 118 Repo',
      goal: 'Test Stage 2 structured review findings',
      parallelCoders: 2,
      enqueueMerge: false,
      worktreeBaseDir: join(dir, '.wt'),
      executeWorkerTurn: async (ctx) => {
        if (ctx.node.id === 'coder-core') {
          await writeFile(join(ctx.worktreePath, 'index.ts'), 'export const ok = true;\nexport function run(x: string) { return eval(x); }\n', 'utf8');
        }
        return { ok: true, summary: `Worker ${ctx.node.id} done`, tokensUsed: 420 };
      },
    });
    assert.ok(Array.isArray(report.reviewFindings) && report.reviewFindings.length >= 1, 'Expected structured Stage 2 reviewFindings');
    assert.ok(report.reviewFindings.some((f) => f.severity === 'high' && f.file === 'index.ts'));
    const reviewerNode = report.nodes.find((n) => n.role === 'reviewer');
    assert.ok(reviewerNode?.reviewFindings && reviewerNode.reviewFindings.length >= 1);

    // Worklist accepts sandboxMode: 'os' cleanly (empty worklist)
    const wl = await runAutonomousWorklistBatch(dir, 'Wave 118 Repo', { sandboxMode: 'os', maxTasks: 1 });
    assert.equal(wl.processedCount, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 119: GitHub PR & Issue URL detection builds 1-click checkout prompts cleanly', async () => {
  const { extractGithubUrlRefs, buildGithubUrlPrompt } = await import('../pages/workbench/dailyWorkflowHelpers.ts');
  const refs = extractGithubUrlRefs('Please check https://github.com/rbaljinder/taksal/pull/42 and https://github.com/rbaljinder/taksal/issues/7', 2);
  assert.equal(refs.length, 2);
  assert.equal(refs[0]?.kind, 'pull');
  assert.equal(refs[0]?.number, 42);
  assert.equal(refs[1]?.kind, 'issues');
  assert.equal(refs[1]?.number, 7);
  const prPrompt = buildGithubUrlPrompt(refs[0]!);
  assert.ok(prPrompt.includes('rbaljinder/taksal#42'));
});

test('Wave 120: buildRedactedDoctorBundle strips secrets, taksal doctor --bundle writes JSON, and check-desktop.mjs passes', async () => {
  const { buildRedactedDoctorBundle } = await import('../server/doctor.ts');
  const execFileAsync = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), 'taksal-w120-'));
  const prevKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-super-secret-value-1234567890';
  try {
    const bundle = await buildRedactedDoctorBundle({ cwd: process.cwd() });
    assert.equal(bundle.schemaVersion, '1.0');
    assert.equal(bundle.redacted, true);
    assert.equal(bundle.envKeyPresence.ANTHROPIC_API_KEY, true);
    assert.ok(bundle.doctor.items.some((i) => i.id === 'tool_os_sandbox'));
    const rawJson = JSON.stringify(bundle);
    assert.equal(rawJson.includes('sk-ant-test-super-secret'), false, 'Bundle must NEVER leak raw API key values');

    const outFile = join(dir, 'doctor-bundle.json');
    const cliRes = await execFileAsync(
      process.execPath,
      [join(process.cwd(), 'bin', 'taksal.mjs'), 'doctor', '--bundle', '--out', outFile, '--json'],
      { cwd: process.cwd() },
    );
    const cliSummary = JSON.parse(cliRes.stdout) as { ok: boolean; redacted: boolean; outPath: string };
    assert.equal(cliSummary.ok, true);
    assert.equal(cliSummary.redacted, true);
    const savedText = await readFile(outFile, 'utf8');
    assert.equal(savedText.includes('sk-ant-test-super-secret'), false);
    const savedJson = JSON.parse(savedText) as { schemaVersion: string; sandboxes: { osSandbox: unknown } };
    assert.equal(savedJson.schemaVersion, '1.0');
    assert.ok(savedJson.sandboxes.osSandbox);

    const desktopRes = await execFileAsync(process.execPath, [join(process.cwd(), 'scripts', 'check-desktop.mjs')], {
      cwd: process.cwd(),
    });
    assert.ok(desktopRes.stdout.includes('[check:desktop] OK'));
  } finally {
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 121: repo sandboxShell/sandboxNetwork policy persistence & programmatic notifyWorktreeChanged mid-turn diff sync', async () => {
  const { loadRepoPermissionPolicy, saveRepoPermissionPolicy } = await import('../server/permissions.ts');
  const { closeAllWorktreeWatchers, notifyWorktreeChanged, subscribeWorktreeWatch } = await import('../server/worktreeWatcher.ts');
  const { readFileSync } = await import('node:fs');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w121-'));
  try {
    const initial = loadRepoPermissionPolicy(dir);
    assert.equal(initial.policy.sandboxShell, 'host');
    assert.equal(initial.policy.sandboxNetwork, 'none');

    const saved = saveRepoPermissionPolicy(dir, { sandboxShell: 'os', sandboxNetwork: 'host' });
    assert.equal(saved.sandboxShell, 'os');
    assert.equal(saved.sandboxNetwork, 'host');

    const reloaded = loadRepoPermissionPolicy(dir);
    assert.equal(reloaded.existsOnDisk, true);
    assert.equal(reloaded.policy.sandboxShell, 'os');
    assert.equal(reloaded.policy.sandboxNetwork, 'host');

    // Programmatic mid-turn watcher notification delivers debounced event
    const received: string[][] = [];
    const unsub = subscribeWorktreeWatch(99121, dir, (ev) => {
      received.push([...ev.changedPaths]);
    });
    try {
      const matched = notifyWorktreeChanged(dir, 'src/index.ts');
      assert.equal(matched, 1);
      // Ignored paths (.git/*) should return 0
      assert.equal(notifyWorktreeChanged(dir, '.git/HEAD'), 0);
      await new Promise((r) => setTimeout(r, 340));
      assert.ok(received.length >= 1, 'Expected debounced worktree_changed notification');
      assert.ok(received[0]?.includes('src/index.ts'));
    } finally {
      unsub();
      closeAllWorktreeWatchers();
    }

    const agentToolsSrc = readFileSync(join(process.cwd(), 'server', 'agentTools.ts'), 'utf8');
    assert.ok(agentToolsSrc.includes('runInOsSandbox') && agentToolsSrc.includes('notifyWorktreeChanged'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 122: checkoutGithubUrlWorktree command & batch review thread prompt builder', async () => {
  const { buildBatchReviewThreadsPrompt } = await import('../pages/workbench/dailyWorkflowHelpers.ts');
  const { checkoutGithubUrlWorktree } = await import('../commands.ts');
  const { readFileSync } = await import('node:fs');

  assert.ok(checkoutGithubUrlWorktree, 'checkoutGithubUrlWorktree must be exported from commands.ts');
  assert.equal(buildBatchReviewThreadsPrompt([]), '');

  const prompt = buildBatchReviewThreadsPrompt([
    { file_path: 'server/auth.ts', line_number: 42, body: '[GH @alice] Validate audience claim before returning.' },
    { file_path: 'pages/workbench.page.tsx', line_number: 18, body: 'Remove stale console.log call.' },
  ]);
  assert.ok(prompt.includes('2 review threads'));
  assert.ok(prompt.includes('`server/auth.ts:42`'));
  assert.ok(prompt.includes('`pages/workbench.page.tsx:18`'));

  const diffListSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'PierreDiffReviewList.tsx'), 'utf8');
  assert.ok(diffListSrc.includes('buildBatchReviewThreadsPrompt') && diffListSrc.includes('selectedThreadIds'));
});

test('Wave 123: secret-redacted persistent PTY scrollback snapshots, Split PTY & Zen Focus Mode toggle', async () => {
  const { loadPtyScrollbackSnapshot, savePtyScrollbackSnapshot } = await import('../server/ptyManager.ts');
  const { computeZenModeToggle } = await import('../pages/workbench/dailyWorkflowHelpers.ts');
  const { readFileSync } = await import('node:fs');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w123-'));
  try {
    const rel = savePtyScrollbackSnapshot(
      dir,
      'shell-1',
      '\x1b[32m$ npm test\x1b[0m\nAPI_KEY=sk-ant-supersecret1234567890\nAll 174 tests passed!',
    );
    assert.equal(rel, '.taksal/pty-snapshots/shell-1.txt');

    const loaded = loadPtyScrollbackSnapshot(dir, 'shell-1');
    assert.ok(loaded);
    assert.ok(loaded!.includes('$ npm test'));
    assert.ok(loaded!.includes('All 174 tests passed!'));
    assert.equal(loaded!.includes('sk-ant-supersecret'), false, 'PTY snapshot must redact secrets');
    assert.equal(loaded!.includes('\x1b['), false, 'PTY snapshot must strip ANSI escape codes');

    // Zen mode save & restore
    const enter = computeZenModeToggle(
      false,
      { sidebarMode: 'wide', filesRailOpen: true, bottomCollapsed: false },
      null,
    );
    assert.equal(enter.nextZen, true);
    assert.deepEqual(enter.nextLayout, { sidebarMode: 'hidden', filesRailOpen: false, bottomCollapsed: true });
    assert.deepEqual(enter.nextSaved, { sidebarMode: 'wide', filesRailOpen: true, bottomCollapsed: false });

    const exit = computeZenModeToggle(true, enter.nextLayout, enter.nextSaved);
    assert.equal(exit.nextZen, false);
    assert.deepEqual(exit.nextLayout, { sidebarMode: 'wide', filesRailOpen: true, bottomCollapsed: false });
    assert.equal(exit.nextSaved, null);

    const termPanelSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'TerminalPanel.tsx'), 'utf8');
    assert.ok(termPanelSrc.includes('splitPtyTabId') && termPanelSrc.includes('handleToggleSplitPty'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 124: inline Control Center inside SettingsModal & cross-platform Tauri v2 desktop CI workflow', async () => {
  const { readFileSync } = await import('node:fs');
  const execFileAsync = promisify(execFile);

  const settingsSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('Smart Routing Preset'), 'SettingsModal renders inline Smart Routing Preset controls');
  assert.ok(settingsSrc.includes('Token Budget:'), 'SettingsModal renders inline Context Budget meter');
  assert.ok(settingsSrc.includes('Agent <code>run_shell</code> Isolation'), 'SettingsModal renders OS sandbox run_shell toggle');

  const workflowSrc = readFileSync(join(process.cwd(), '.github', 'workflows', 'desktop.yml'), 'utf8');
  assert.ok(workflowSrc.includes('tauri-apps/tauri-action@v0'));
  assert.ok(workflowSrc.includes('aarch64-apple-darwin') && workflowSrc.includes('x86_64-apple-darwin'));
  assert.ok(workflowSrc.includes('ubuntu-22.04') && workflowSrc.includes('windows-latest'));

  const desktopRes = await execFileAsync(process.execPath, [join(process.cwd(), 'scripts', 'check-desktop.mjs')], {
    cwd: process.cwd(),
  });
  assert.ok(desktopRes.stdout.includes('desktop.yml workflow'));
  assert.ok(desktopRes.stdout.includes('[check:desktop] OK'));
});

test('Wave 125: inline [n] citations, turn feedback persistence & Analytics scorecard aggregation', async () => {
  const { splitTextWithCitations, extractTurnCitations, summarizeTurnFeedback } = await import(
    '../shared/agentCitations.ts'
  );
  const { loadTurnFeedback, recordTurnFeedback } = await import('../server/turnFeedback.ts');
  const { recordTurnFeedback: recordTurnFeedbackCmdExport } = await import('../commands.ts');
  const { readFileSync } = await import('node:fs');

  assert.ok(recordTurnFeedbackCmdExport, 'recordTurnFeedback command must be exported from commands.ts');

  const segments = splitTextWithCitations('See auth handler [1] and knowledge guide [2] (ignore [9]).', 2);
  assert.deepEqual(
    segments.filter((s) => s.kind === 'citation').map((s) => s.index),
    [1, 2],
  );
  assert.ok(
    segments.some((s) => s.kind === 'text' && s.value.includes('[9]')),
    'Out-of-range bracketed numbers remain plain text',
  );

  const md = [
    'Auth verification lives in [1] and follows policy [2].',
    '',
    '[1]: server/auth.ts:42 — Validate audience claim',
  ].join('\n');
  const cites = extractTurnCitations(md, [
    { index: 2, filename: 'security-guide.md', title: 'Security Guide', snippet: 'Always verify aud claim' },
  ]);
  assert.equal(cites.length, 2);
  assert.equal(cites[0]?.filePath, 'server/auth.ts');
  assert.equal(cites[0]?.line, 42);
  assert.equal(cites[1]?.knowledgeDoc, 'security-guide.md');
  assert.equal(cites[1]?.label, 'Security Guide');

  const dir = await mkdtemp(join(tmpdir(), 'taksal-w125-'));
  try {
    assert.equal(loadTurnFeedback(dir).length, 0);
    recordTurnFeedback(dir, { sessionId: 10, messageId: 'm-1', rating: 'up', model: 'claude-sonnet' });
    recordTurnFeedback(dir, { sessionId: 10, messageId: 'm-2', rating: 'down', model: 'claude-sonnet' });
    // Updating an existing (sessionId, messageId) replaces rather than duplicates
    const updated = recordTurnFeedback(dir, { sessionId: 10, messageId: 'm-2', rating: 'up', model: 'claude-sonnet' });
    recordTurnFeedback(dir, { sessionId: 11, messageId: 'm-3', rating: 'down', model: 'gpt-5' });

    const loaded = loadTurnFeedback(dir);
    assert.equal(loaded.length, 3);
    assert.equal(updated.summary.approvalRatePct, 100);

    const summary = summarizeTurnFeedback(loaded);
    assert.equal(summary.total, 3);
    assert.equal(summary.up, 2);
    assert.equal(summary.down, 1);
    assert.equal(summary.approvalRatePct, 67);
    assert.equal(summary.byModel[0]?.model, 'claude-sonnet');
    assert.equal(summary.byModel[0]?.approvalRatePct, 100);

    const chatSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ChatThreadView.tsx'), 'utf8');
    assert.ok(chatSrc.includes('kit-agent-cite-pill') && chatSrc.includes('onFeedback'));
    const analyticsSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'AnalyticsModal.tsx'), 'utf8');
    assert.ok(analyticsSrc.includes('Turn Quality Feedback'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Wave 126: versioned session artifact extraction & CSP-safe SessionArtifactCanvas', async () => {
  const { extractSessionArtifacts } = await import('../shared/sessionArtifacts.ts');
  const { readFileSync } = await import('node:fs');

  const extracted = extractSessionArtifacts([
    {
      id: 'm1',
      role: 'assistant',
      timestamp: '2026-12-22T01:00:00Z',
      content: [
        'Here is v1 of the interactive card:',
        '```html title="Pricing Card"',
        '<!doctype html><html><body><h1>Pricing v1</h1></body></html>',
        '```',
        '```csv title="Latency Table"',
        'Endpoint,P50,P99',
        '/api/chat,42,118',
        '/api/diff,18,54',
        '```',
      ].join('\n'),
    },
    {
      id: 'm2',
      role: 'assistant',
      timestamp: '2026-12-22T01:05:00Z',
      content: [
        'Updated v2 with chart and SVG:',
        '```html title="Pricing Card"',
        '<!doctype html><html><body><h1>Pricing v2 Pro</h1></body></html>',
        '```',
        '```chart title="Throughput"',
        '{"chartType":"line","xKey":"day","series":[{"key":"runs","label":"Runs"}],"data":[{"day":"Mon","runs":12},{"day":"Tue","runs":19}]}',
        '```',
        '```svg title="Badge"',
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="24"><rect width="80" height="24" rx="4"/></svg>',
        '```',
      ].join('\n'),
    },
  ]);

  assert.equal(extracted.artifacts.length, 4);
  const pricing = extracted.artifacts.find((a) => a.title === 'Pricing Card');
  assert.ok(pricing);
  assert.equal(pricing!.kind, 'html');
  assert.equal(pricing!.versions?.length, 2, 'Iterating same artifact title creates v1 -> v2 versions');
  assert.equal(pricing!.versions?.[0]?.label, 'v1');
  assert.equal(pricing!.versions?.[1]?.label, 'v2');
  assert.ok(pricing!.content.includes('Pricing v2 Pro'));

  const tableArt = extracted.artifacts.find((a) => a.kind === 'table');
  assert.equal(tableArt?.table?.columns.length, 3);
  assert.equal(tableArt?.table?.rows[0]?.[1], 42);

  const chartArt = extracted.artifacts.find((a) => a.kind === 'chart');
  assert.equal(chartArt?.chart?.chartType, 'line');
  assert.equal(chartArt?.chart?.data.length, 2);

  assert.equal(extracted.byMessageId['m1']?.length, 2);
  assert.equal(extracted.byMessageId['m2']?.length, 3);

  const canvasSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'SessionArtifactCanvas.tsx'), 'utf8');
  assert.ok(canvasSrc.includes('@mistriwork/mistri/charts'), 'Uses @mistriwork/mistri/charts directly');
  assert.equal(/\bsrcDoc\s*=/.test(canvasSrc), false, 'Must use CSP-safe blob: URLs without srcDoc attribute');
  const previewSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'AppPreviewPane.tsx'), 'utf8');
  assert.ok(previewSrc.includes('SessionArtifactCanvas') && previewSrc.includes("'artifacts'"));
});

test('Wave 127: Composer 1.26 paste/drop, preview runtime error capture & Mistri 1.26 doctor verify', async () => {
  const {
    TAKSAL_PREVIEW_ERROR_EVENT,
    injectPreviewErrorCaptureIntoHtml,
    parsePreviewErrorMessage,
    buildLivePreviewErrorsPrompt,
  } = await import('../pages/workbench/previewDomPicker.ts');
  const { probeDeployReadiness } = await import('../server/doctor.ts');
  const { readFileSync } = await import('node:fs');

  const html = '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>';
  const injected = injectPreviewErrorCaptureIntoHtml(html);
  assert.ok(injected.includes('data-taksal-error-capture="true"'));
  assert.ok(injected.includes(TAKSAL_PREVIEW_ERROR_EVENT));
  assert.equal(injectPreviewErrorCaptureIntoHtml(injected), injected, 'Injection is idempotent');

  const parsed = parsePreviewErrorMessage({
    type: TAKSAL_PREVIEW_ERROR_EVENT,
    error: { kind: 'error', message: 'TypeError: Cannot read properties of null', source: 'app.js', line: 88 },
  });
  assert.ok(parsed);
  assert.equal(parsed!.kind, 'error');
  assert.equal(parsed!.line, 88);
  assert.equal(parsePreviewErrorMessage({ type: 'other', error: { message: 'x' } }), null);

  const prompt = buildLivePreviewErrorsPrompt([parsed!], 'http://127.0.0.1:4111');
  assert.ok(prompt.includes('1 runtime error(s)') && prompt.includes('app.js:88'));

  const composerSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'ComposerDock.tsx'), 'utf8');
  assert.ok(composerSrc.includes('onPasteFiles=') && composerSrc.includes('onDropFiles='));

  const readiness = await probeDeployReadiness(process.cwd());
  const mistriUpgradeCheck = readiness.checks.find((c) => c.id === 'mistri-upgrade-verify');
  assert.ok(mistriUpgradeCheck, 'probeDeployReadiness includes mistri-upgrade-verify diagnostic');
});

test('Wave 128: GitHub PR suggestion apply, side-by-side patch compare & workbench modularity diet', async () => {
  const { parseGithubSuggestionBlocks, applyLineSuggestionToContent, compareSessionPatches } = await import(
    '../shared/prSuggestions.ts'
  );
  const { applyPrSuggestion } = await import('../commands.ts');
  const { readFileSync } = await import('node:fs');

  assert.ok(applyPrSuggestion, 'applyPrSuggestion command must be exported from commands.ts');

  const comment = [
    'Please guard against empty input:',
    '```suggestion',
    'if (!input.trim()) return null;',
    'return input.trim();',
    '```',
  ].join('\n');
  const blocks = parseGithubSuggestionBlocks(comment);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.lineCount, 2);

  // Single-line & CRLF preservation
  const crlfOrig = 'const a = 1;\r\nreturn input;\r\nconst z = 9;\r\n';
  const applied = applyLineSuggestionToContent(crlfOrig, 2, 2, blocks[0]!.replacement);
  assert.equal(applied.ok, true);
  assert.ok(applied.nextContent.includes('if (!input.trim()) return null;\r\nreturn input.trim();\r\n'));
  assert.ok(applied.previewDiff.includes('-return input;') && applied.previewDiff.includes('+if (!input.trim()) return null;'));

  const oob = applyLineSuggestionToContent(crlfOrig, 99, 99, 'x');
  assert.equal(oob.ok, false);

  // Side-by-side patch compare
  const patchA = [
    'diff --git a/src/same.ts b/src/same.ts',
    '+++ b/src/same.ts',
    '+const ok = true;',
    'diff --git a/src/shared.ts b/src/shared.ts',
    '+++ b/src/shared.ts',
    '+export const mode = "fast";',
    'diff --git a/src/only-a.ts b/src/only-a.ts',
    '+++ b/src/only-a.ts',
    '+export const a = 1;',
  ].join('\n');
  const patchB = [
    'diff --git a/src/same.ts b/src/same.ts',
    '+++ b/src/same.ts',
    '+const ok = true;',
    'diff --git a/src/shared.ts b/src/shared.ts',
    '+++ b/src/shared.ts',
    '+export const mode = "safe";',
    'diff --git a/src/only-b.ts b/src/only-b.ts',
    '+++ b/src/only-b.ts',
    '+export const b = 2;',
  ].join('\n');
  const cmp = compareSessionPatches(patchA, patchB, 'Claude', 'Codex');
  assert.equal(cmp.sharedFiles, 2);
  assert.equal(cmp.differingSharedFiles, 1);
  assert.equal(cmp.onlyInA, 1);
  assert.equal(cmp.onlyInB, 1);
  assert.equal(cmp.files.find((f) => f.path === 'src/same.ts')?.status, 'both-same');
  assert.equal(cmp.files.find((f) => f.path === 'src/shared.ts')?.status, 'both-different');

  const diffListSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'PierreDiffReviewList.tsx'), 'utf8');
  assert.ok(diffListSrc.includes('parseGithubSuggestionBlocks') && diffListSrc.includes('Apply suggestion'));
  const raceSrc = readFileSync(join(process.cwd(), 'pages', 'workbench', 'RaceArenaView.tsx'), 'utf8');
  assert.ok(raceSrc.includes('compareSessionPatches') && raceSrc.includes('Side-by-Side Patch Delta'));

  const workbenchLines = readFileSync(join(process.cwd(), 'pages', 'workbench.page.tsx'), 'utf8').split('\n').length;
  assert.ok(workbenchLines < 4300, `Expected workbench.page.tsx < 4300 lines after modularity diet, got ${workbenchLines}`);
});
