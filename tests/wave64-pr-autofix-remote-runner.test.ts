/**
 * Wave 64 Regression Tests:
 * - PR Review-Comment Auto-Fixer ("Bugbot" Loop): thread classification, prioritized scoped prompt,
 *   verifiable reply formatting, and `.taksal/pr-autofix.json` audit ledger
 * - Remote SSH / VM Execution Runners (`.taksal/runners.json`): input hardening, SSH arg builder,
 *   dry-run execution, CRUD persistence
 * - Headless CLI parity (`taksal runner`, `taksal autofix`)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildPrAutoFixPlan,
  classifyPrReviewThread,
  formatPrAutoFixReply,
  loadPrAutoFixHistory,
  recordPrAutoFixRun,
} from '../server/prAutoFixer.ts';
import {
  buildRemoteSshArgs,
  loadRemoteRunners,
  removeRemoteRunner,
  runOnRemoteRunner,
  sanitizeRemoteRunner,
  upsertRemoteRunner,
} from '../server/remoteRunner.ts';

test('Wave 64.1: Bugbot PR auto-fixer classifies threads, prioritizes security/bugs, formats replies & persists ledger', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w64-pr-'));
  try {
    const q = classifyPrReviewThread({
      id: 't1',
      path: 'server/auth.ts',
      line: 42,
      author: 'alice',
      body: 'Why did we choose HS256 over EdDSA here?',
    });
    assert.equal(q.category, 'question_only');
    assert.equal(q.actionable, false);

    const plan = buildPrAutoFixPlan({
      prNumber: 128,
      repoSlug: 'acme/api',
      threads: [
        {
          id: 't-nit',
          path: 'src/ui.tsx',
          line: 10,
          author: 'bob',
          body: 'nit: rename helper for clarity',
        },
        {
          id: 't-sec',
          path: 'src/auth.ts',
          line: 55,
          author: 'carol',
          body: 'Potential auth bypass bug if token is null or undefined — please guard before returning.',
        },
        {
          id: 't-q',
          path: 'README.md',
          line: 3,
          author: 'dan',
          body: 'Is this needed for staging?',
        },
        {
          id: 't-resolved',
          path: 'src/old.ts',
          line: 1,
          author: 'eve',
          body: 'Please fix typo',
          resolved: true,
        },
      ],
    });

    assert.equal(plan.totalUnresolved, 3);
    assert.equal(plan.actionableCount, 2);
    assert.equal(plan.skippedQuestionsCount, 1);
    assert.equal(plan.threads[0]!.id, 't-sec');
    assert.equal(plan.threads[0]!.category, 'security_or_bug');
    assert.match(plan.scopedPrompt, /PR #128/);
    assert.match(plan.scopedPrompt, /src\/auth\.ts:55/);

    const reply = formatPrAutoFixReply({
      thread: plan.threads[0]!,
      summary: 'Added explicit null/undefined token guard and unit test.',
      commitSha: 'a1b2c3d4e5f6',
      testsSummary: '14/14 passed',
    });
    assert.match(reply, /`src\/auth\.ts:55`/);
    assert.match(reply, /`a1b2c3d`/);
    assert.match(reply, /14\/14 passed/);

    const rec = recordPrAutoFixRun(repo, {
      prNumber: 128,
      repoSlug: 'acme/api',
      threadsAddressed: 2,
      commitSha: 'a1b2c3d',
      testsPassed: true,
      summary: 'Fixed auth guard and nit rename.',
    });
    assert.ok(rec.created.id.startsWith('autofix-'));
    assert.equal(loadPrAutoFixHistory(repo).length, 1);
    assert.ok(existsSync(join(repo, '.taksal/pr-autofix.json')));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 64.2: Remote SSH/VM runner hardening, arg builder, dry-run & CRUD persistence', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w64-ssh-'));
  try {
    assert.throws(
      () =>
        sanitizeRemoteRunner({
          name: 'bad',
          host: '-oProxyCommand=evil',
          remoteWorkdir: '/srv/app',
        }),
      /Invalid SSH host/,
    );
    assert.throws(
      () =>
        sanitizeRemoteRunner({
          name: 'bad2',
          host: 'vm.example.com',
          remoteWorkdir: '/srv/../etc',
        }),
      /Invalid remote workdir/,
    );

    const saved = upsertRemoteRunner(repo, {
      name: 'gpu-box',
      host: '10.0.0.15',
      user: 'dev',
      port: 2222,
      remoteWorkdir: '/home/dev/repo',
      identityFile: '~/.ssh/id_ed25519',
    });
    assert.equal(saved.runners.length, 1);
    assert.equal(loadRemoteRunners(repo)[0]!.port, 2222);

    const args = buildRemoteSshArgs(saved.saved, 'npm test');
    assert.ok(args.includes('BatchMode=yes'));
    assert.ok(args.includes('2222'));
    assert.ok(args.includes('dev@10.0.0.15'));
    assert.ok(args.some((a) => a.includes("cd '/home/dev/repo' && npm test")));

    const dry = await runOnRemoteRunner(saved.saved, 'npm test', { dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.match(dry.stdout, /ssh -o BatchMode=yes/);

    const rm = removeRemoteRunner(repo, 'gpu-box');
    assert.equal(rm.removed, true);
    assert.equal(loadRemoteRunners(repo).length, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 64.3: taksal runner & taksal autofix headless CLI --json parity', () => {
  const repo = mkdtempSync(join(tmpdir(), 'taksal-w64-cli-'));
  const binPath = resolve('bin/taksal.mjs');
  try {
    const addRaw = execFileSync(
      process.execPath,
      [binPath, 'runner', 'add', 'cloud-vm', 'ubuntu@10.20.30.40', '/srv/taksal', '--port', '2200', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const added = JSON.parse(addRaw) as { saved: { name: string; port: number } };
    assert.equal(added.saved.name, 'cloud-vm');
    assert.equal(added.saved.port, 2200);

    const runRaw = execFileSync(
      process.execPath,
      [binPath, 'runner', 'run', 'cloud-vm', 'npm test', '--dry-run', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const runOut = JSON.parse(runRaw) as { ok: boolean; dryRun: boolean; runnerName: string };
    assert.equal(runOut.ok, true);
    assert.equal(runOut.dryRun, true);
    assert.equal(runOut.runnerName, 'cloud-vm');

    const afRaw = execFileSync(process.execPath, [binPath, 'autofix', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const af = JSON.parse(afRaw) as { history: unknown[] };
    assert.deepEqual(af.history, []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
