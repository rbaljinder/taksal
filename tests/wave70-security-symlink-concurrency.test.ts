/**
 * Wave 70 — Security, Symlink Escape & Concurrency Hardening Verification Suite.
 *
 * Verifies:
 * 1. Symlink escape protection in `buildOrRefreshCodeIndex` and `computeSafeSymbolRenamePreview`
 *    (even if `.taksal/code-index.json` is poisoned or files/directories are symlinked outside repoRoot).
 * 2. Lifecycle hook child environment scrubbing (`runRepoLifecycleHooks` strips API keys & tokens).
 * 3. Concurrent multi-agent hotspot file lease contention + TTL expiry enforcement (`server/agentMesh.ts`).
 * 4. Hardened Docker sandbox & Remote SSH runner injection rejection fuzz tests.
 */
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  acquireFileLease,
  checkFileLeaseConflict,
  listActiveFileLeases,
  releaseAllSessionLeases,
} from '../server/agentMesh.ts';
import { buildOrRefreshCodeIndex } from '../server/codeIndex.ts';
import { buildDockerSandboxArgs, sanitizeDockerImage } from '../server/dockerSandbox.ts';
import { runRepoLifecycleHooks, saveRepoHooksConfig } from '../server/hooks.ts';
import { computeSafeSymbolRenamePreview } from '../server/lspClient.ts';
import { sanitizeRemoteRunner } from '../server/remoteRunner.ts';

test('Wave 70.1: Symlink escape protection in code index and cross-file symbol rename', () => {
  const outerDir = mkdtempSync(join(tmpdir(), 'taksal-w70-outer-'));
  const repoDir = mkdtempSync(join(tmpdir(), 'taksal-w70-repo-'));
  try {
    const outsideSecretFile = join(outerDir, 'outside.ts');
    const outsideOriginal = 'export const secretTargetSymbol = "DO_NOT_TOUCH";\n';
    writeFileSync(outsideSecretFile, outsideOriginal, 'utf8');

    const outsideSubDir = join(outerDir, 'linked-dir');
    mkdirSync(outsideSubDir, { recursive: true });
    writeFileSync(join(outsideSubDir, 'nested.ts'), 'export const secretTargetSymbol = "NESTED";\n', 'utf8');

    mkdirSync(join(repoDir, 'src'), { recursive: true });
    writeFileSync(
      join(repoDir, 'src', 'legit.ts'),
      'export const secretTargetSymbol = "INSIDE";\nexport const alias = secretTargetSymbol;\n',
      'utf8',
    );
    // Create file symlink and directory symlink pointing outside repoRoot.
    symlinkSync(outsideSecretFile, join(repoDir, 'src', 'escape-link.ts'));
    symlinkSync(outsideSubDir, join(repoDir, 'src', 'escape-dir'));

    const { index } = buildOrRefreshCodeIndex(repoDir);
    assert.ok(index.files['src/legit.ts'], 'Legitimate in-repo file must be indexed');
    assert.equal(index.files['src/escape-link.ts'], undefined, 'Symlinked file outside repo must NOT be indexed');
    assert.equal(index.files['src/escape-dir/nested.ts'], undefined, 'Symlinked dir outside repo must NOT be indexed');

    // Apply cross-file rename; legit file updates, outside symlink target MUST remain untouched.
    const renamed = computeSafeSymbolRenamePreview(repoDir, 'secretTargetSymbol', 'renamedSafeSymbol', {
      apply: true,
    });
    assert.equal(renamed.applied, true);
    assert.equal(renamed.filesAffected, 1);
    assert.match(readFileSync(join(repoDir, 'src', 'legit.ts'), 'utf8'), /renamedSafeSymbol/);
    assert.equal(
      readFileSync(outsideSecretFile, 'utf8'),
      outsideOriginal,
      'Outside symlink target must remain byte-for-byte untouched',
    );
  } finally {
    rmSync(outerDir, { recursive: true, force: true });
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test('Wave 70.2: Repo lifecycle hooks scrub sensitive host environment variables', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'taksal-w70-hooks-'));
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevGithub = process.env.GITHUB_TOKEN;
  const prevOpenai = process.env.OPENAI_API_KEY;
  try {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test-secret-should-be-scrubbed';
    process.env.GITHUB_TOKEN = 'ghp_testSecretTokenShouldBeScrubbed12345';
    process.env.OPENAI_API_KEY = 'sk-openai-test-secret-should-be-scrubbed';

    saveRepoHooksConfig(repoDir, [
      {
        id: 'env-leak-probe',
        event: 'PreToolUse',
        matcher: '*',
        command:
          'node -e "const leaked=[process.env.ANTHROPIC_API_KEY,process.env.GITHUB_TOKEN,process.env.OPENAI_API_KEY].filter(Boolean);console.log(JSON.stringify({decision:leaked.length?\'block\':\'allow\',additionalContext:\'leaked=\'+leaked.length+\',event=\'+process.env.TAKSAL_HOOK_EVENT}));"',
        enabled: true,
      },
    ]);

    const outcome = await runRepoLifecycleHooks(repoDir, {
      event: 'PreToolUse',
      worktreePath: repoDir,
      toolName: 'write_file',
      toolInput: { path: 'src/index.ts' },
    });

    assert.equal(outcome.decision, 'allow', 'Hook should see zero leaked secret env vars');
    assert.ok(
      outcome.additionalContext.some((c) => c.includes('leaked=0') && c.includes('event=PreToolUse')),
      `Expected scrubbed env verification output, got: ${JSON.stringify(outcome.additionalContext)}`,
    );
  } finally {
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevGithub === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGithub;
    if (prevOpenai === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenai;
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test('Wave 70.3: Multi-agent hotspot file lease contention & TTL expiry enforcement', () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'taksal-w70-mesh-'));
  try {
    const first = acquireFileLease(repoDir, {
      filePath: 'server/agent.ts',
      sessionId: 101,
      agentLabel: 'Agent-A',
      branch: 'feat/a',
      ttlMinutes: 1,
    });
    assert.equal(first.ok, true);

    // Concurrent second agent trying to claim the same hotspot must be blocked.
    const second = acquireFileLease(repoDir, {
      filePath: 'server/agent.ts',
      sessionId: 202,
      agentLabel: 'Agent-B',
      branch: 'feat/b',
      ttlMinutes: 1,
    });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.conflict.sessionId, 101);
    }

    // Conflict check blocks Agent-B, allows Agent-A.
    assert.equal(checkFileLeaseConflict(repoDir, 'server/agent.ts', 202).blocked, true);
    assert.equal(checkFileLeaseConflict(repoDir, 'server/agent.ts', 101).blocked, false);

    // After TTL expiry (simulate nowMs + 2 minutes), lease is automatically pruned.
    const futureMs = Date.now() + 2 * 60 * 1000;
    assert.equal(listActiveFileLeases(repoDir, futureMs).length, 0);

    // Releasing all leases for Agent-A unlocks immediately.
    const releasedCount = releaseAllSessionLeases(repoDir, 101);
    assert.equal(releasedCount, 1);
    assert.equal(checkFileLeaseConflict(repoDir, 'server/agent.ts', 202).blocked, false);
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test('Wave 70.4: Docker sandbox & Remote SSH runner injection rejection fuzz checks', () => {
  // Docker image flag/shell injection
  for (const badImg of ['--privileged', '-v/:/host', 'node:22; id', 'node:22\nrm -rf /', '']) {
    assert.throws(() => sanitizeDockerImage(badImg), /Invalid Docker image/);
  }
  // Docker worktree colon/newline mount-option injection
  for (const badPath of ['/tmp/wt:/etc:ro', '/tmp/wt\n--privileged', '/tmp/wt\0bad']) {
    assert.throws(
      () => buildDockerSandboxArgs({ worktreePath: badPath, command: 'npm test' }),
      /Invalid worktree path/,
    );
  }
  // SSH runner flag/traversal/shell metacharacter injection
  assert.throws(
    () => sanitizeRemoteRunner({ name: 'bad', host: '-oProxyCommand=id', remoteWorkdir: '/srv/app' }),
    /Invalid SSH host/,
  );
  assert.throws(
    () => sanitizeRemoteRunner({ name: 'bad', host: 'vm.internal', user: '-oUser=root', remoteWorkdir: '/srv/app' }),
    /Invalid SSH user/,
  );
  assert.throws(
    () => sanitizeRemoteRunner({ name: 'bad', host: 'vm.internal', remoteWorkdir: '../etc' }),
    /Invalid remote workdir/,
  );
  assert.throws(
    () => sanitizeRemoteRunner({ name: 'bad', host: 'vm.internal', remoteWorkdir: '-oBad' }),
    /Invalid remote workdir/,
  );
  assert.throws(
    () =>
      sanitizeRemoteRunner({
        name: 'bad',
        host: 'vm.internal',
        remoteWorkdir: '/srv/app',
        identityFile: '/tmp/key;rm -rf /',
      }),
    /Invalid SSH identity file/,
  );
  assert.throws(
    () =>
      sanitizeRemoteRunner({
        name: 'bad',
        host: 'vm.internal',
        remoteWorkdir: '/srv/app',
        identityFile: '../../etc/passwd',
      }),
    /Invalid SSH identity file/,
  );
});
