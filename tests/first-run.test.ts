import { providerCheck, runtimeForProvider } from '../shared/providerRuntime.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseCheckoutStatus } from '../shared/checkout.ts';
import { composePrompt, promptError } from '../pages/workbench/sessionWorkflow.ts';
import { inspectLocalFolder, listLocalFolders } from '../server/localFolders.ts';
import { inspectCheckout, inspectWorktreeDiff, removeWorktree } from '../server/worktree.ts';

test('Git counts a rename once and reports mixed edits in both columns', () => {
  assert.deepEqual(parseCheckoutStatus('## topic...origin/topic [ahead 1]\0RM new name\0old name\0?? extra\0'), {
    branch: 'topic', changed: 2, staged: 1, modified: 1, untracked: 1,
  });
  assert.equal(parseCheckoutStatus(''), null);
});

test('first launch and review agree on staged, unstaged and new files', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'taksal-git-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd });
  const write = (file: string, value: string) => writeFileSync(join(cwd, file), value + '\n');
  git('init', '-q', '-b', 'topic');
  write('a.txt', 'alpha');
  write('b.txt', 'bravo');
  git('add', '.');
  assert.equal((await inspectCheckout(cwd))?.staged, 2);
  assert.match((await inspectWorktreeDiff(cwd)).unifiedDiff, /\+alpha/);
  git('-c', 'user.name=QA', '-c', 'user.email=qa@example.org', 'commit', '-qm', 'fixture');
  assert.equal((await inspectCheckout(cwd))?.changed, 0);
  write('a.txt', 'staged');
  git('add', 'a.txt');
  write('b.txt', 'unstaged');
  write('c.txt', 'untracked');
  assert.deepEqual(await inspectCheckout(cwd), { branch: 'topic', changed: 3, staged: 1, modified: 1, untracked: 1 });
  const report = await inspectWorktreeDiff(cwd);
  assert.equal(report.filesChanged, 3);
  for (const word of ['staged', 'unstaged', 'untracked']) assert.ok(report.unifiedDiff.includes('+' + word));
  assert.equal(git('diff', '--cached', '--name-only').toString().trim(), 'a.txt');
});

test('agent selection follows the login or environment check for that provider', () => {
  assert.equal(runtimeForProvider('cli_codex'), 'acp_codex');
  assert.equal(providerCheck('cli_claude'), 'acp_claude');
  assert.equal(providerCheck('acp_gemini'), 'acp_gemini');
  assert.equal(runtimeForProvider('openai'), 'native');
  assert.equal(providerCheck('google', 'GEMINI_API_KEY'), 'env_gemini');
  assert.equal(providerCheck('openai', 'TEAM_KEY'), 'env_team_key');
});

test('queued prompts retain their original context and honor send and steer limits', () => {
  const code = [{ label: 'nav.ts', text: 'const page = 1' }];
  const prompt = composePrompt('Review this', code, [{ label: 'ui.png', mimeType: 'image/png', sizeBytes: 2048 }]);
  code[0]!.text = 'something else';
  assert.match(prompt, /const page = 1/);
  assert.match(prompt, /metadata only/);
  assert.match(prompt, /ui.png \(image\/png, 2 KB\)/);
  assert.ok(promptError('a'));
  assert.equal(promptError('x'.repeat(6000)), undefined);
  assert.ok(promptError(composePrompt('x'.repeat(6000), code, [])));
  assert.equal(promptError('x'.repeat(2000), true), undefined);
  assert.ok(promptError('x'.repeat(2001), true));
});

test('folder picker lists visible folders and protects the original directory', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'taksal-picker-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'notes.txt');
  writeFileSync(file, 'keep');
  mkdirSync(join(cwd, '.hidden'));
  const child = join(cwd, 'nested project');
  mkdirSync(child);
  assert.deepEqual((await listLocalFolders(cwd)).folders, ['nested project']);
  await assert.rejects(inspectLocalFolder(file), /Choose a folder/);
  await assert.rejects(inspectLocalFolder('relative'), /full folder path/);
  assert.equal((await inspectLocalFolder(cwd)).branch, '');
  execFileSync('git', ['init', '-q', '-b', 'topic'], { cwd });
  assert.equal((await inspectLocalFolder(cwd)).branch, 'topic');
  await assert.rejects(inspectLocalFolder(child), /Git root/);
  await assert.rejects(removeWorktree(cwd, join(cwd, '.')), /original project folder/);
  assert.equal(readFileSync(file, 'utf8'), 'keep');
});
