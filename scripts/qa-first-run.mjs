// Exercise the CLI's real empty-database path without inheriting provider credentials.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = mkdtempSync(join(tmpdir(), 'taksal-fresh-'));
const repo = join(root, 'atlas-dashboard');
const port = process.env.TAKSAL_FIRST_RUN_PORT || '4196';
const url = 'http://127.0.0.1:' + port;
const env = { PATH: process.env.PATH, HOME: root, TAKSAL_DB: join(root, 'taksal.db') };
const git = (...args) => execFileSync('git', args, { cwd: repo, env });
let server, browser, page;
try {
  mkdirSync(repo);
  git('init', '-q', '-b', 'feature/activity');
  writeFileSync(join(repo, 'README.md'), 'Dashboard\n');
  writeFileSync(join(repo, 'nav.ts'), 'export const page = 1;\n');
  git('add', '.');
  git('-c', 'user.name=Taksal QA', '-c', 'user.email=qa@example.org', 'commit', '-qm', 'Initial');
  server = spawn(process.execPath, ['bin/taksal.mjs', 'start', repo, '--port', port, '--no-open'],
    { env, detached: true, stdio: 'inherit' });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (server.exitCode !== null) throw Error('CLI exited before startup');
    if ((await fetch(url).catch(() => null))?.ok) break;
    await wait(500);
  }
  browser = await chromium.launch({ executablePath: process.env.TAKSAL_CHROMIUM || undefined });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const button = name => page.getByRole('button', { name });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  const modal = page.locator('dialog[open]');
  await page.goto(url);
  await page.getByText('Working tree clean', { exact: true }).waitFor();
  assert.equal(await button(/Review my changes/).count(), 0);
  await button('Set up agent').click();
  await modal.getByText('Sign in with one coding agent').waitFor();
  await modal.getByRole('button', { name: 'API keys' }).click();
  await modal.getByText('Use an API key').waitFor();
  await modal.getByRole('button', { name: 'Tool checks' }).click();
  await modal.getByText('Developer tools').waitFor();
  await modal.getByRole('button', { name: 'CLI sign-in' }).click();
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  await button(/Run demo/).waitFor();
  await button(/Explore the codebase/).click();
  assert.match(await composer.inputValue(), /Map this repository/);
  await button('Add repository context').click();
  await page.locator('.tk-mention-row').first().waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.locator('.tk-mention-row').first().waitFor({ state: 'hidden' });
  const original = await composer.inputValue();
  assert.match(original, /@\S+/);
  await button('Session options').click();
  await modal.getByText('Supervised (ask)', { exact: true }).first().waitFor();
  await modal.getByPlaceholder('What will this session work on?').fill('Check activity feed');
  await button('Start Session').click();
  await modal.waitFor({ state: 'hidden' });
  await page.locator('aside').getByText('Check activity feed', { exact: true }).first().waitFor();
  await page.waitForFunction(() => document.querySelector('.tk-composer-card textarea')?.value === '');
  await composer.fill('Second draft');
  const select = title => page.locator('aside').getByText(title, { exact: true }).first().click();
  const waitDraft = text => page.waitForFunction(t => document.querySelector('.tk-composer-card textarea')?.value === t, text);
  // One click opens an independent task with the composer ready for input.
  const waitComposer = () => page.waitForFunction(() => document.activeElement === document.querySelector('.tk-composer-card textarea'));
  await button('New coding session').click();
  await waitDraft('');
  await waitComposer();
  assert.equal(await modal.count(), 0);
  await composer.fill('/plan Review export flow');
  await composer.press('Enter');
  await waitDraft('Review export flow');
  await page.locator('aside').getByText('Review export flow', { exact: true }).waitFor();
  await page.keyboard.press('Control+;');
  await waitDraft('Second draft');
  await waitComposer();
  await button('Previous session').click();
  await waitDraft('Review export flow');
  await page.getByText('Cluster', { exact: true }).first().click();
  await select('Check activity feed');
  await waitDraft('Second draft');
  // Switch projects without restarting, even if the folder and branch names coincide.
  const sibling = join(root, 'other', 'atlas-dashboard');
  mkdirSync(sibling, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'feature/activity'], { cwd: sibling, env });
  const plain = join(root, 'Release notes');
  mkdirSync(plain);
  const folderPath = modal.getByPlaceholder('~/Projects/my-app');
  const start = async (title, path) => {
    await modal.getByRole('button', { name: 'Start Session' }).click();
    await modal.waitFor({ state: 'hidden' });
    await page.locator('.tk-start-footer code').filter({ hasText: path }).waitFor();
    await waitDraft('');
    await waitComposer();
    const db = new DatabaseSync(env.TAKSAL_DB, { readOnly: true, timeout: 5000 });
    try {
      const links = db.prepare(`SELECT s.parent_session_id, s.permission_mode, sw.role, w.worktree_path
        FROM session s JOIN session_workspace sw ON s.id = sw.session_id
        JOIN workspace w ON sw.workspace_id = w.id WHERE s.title = ?`).all(title);
      assert.deepEqual(links.map(row => ({ ...row })), [
        { parent_session_id: null, permission_mode: 'ask', role: 'primary', worktree_path: path },
      ]);
      assert.equal(db.prepare('SELECT count(*) AS n FROM workspace WHERE worktree_path = ?').get(path).n, 1);
    } finally { db.close(); }
  };
  await button('Open folder').click();
  await modal.getByRole('button', { name: 'other', exact: true }).waitFor();
  assert.equal(await folderPath.inputValue(), '');
  assert.equal(await modal.getByRole('button', { name: 'Start Session' }).isDisabled(), true);
  await folderPath.fill(join(root, 'missing'));
  await modal.getByPlaceholder('What will this session work on?').fill('Independent task');
  await button('Start Session').click();
  await modal.getByRole('alert').filter({ hasText: 'Cannot open this folder' }).waitFor();
  await folderPath.fill('~/other');
  await modal.getByRole('button', { name: 'Browse', exact: true }).click();
  await modal.getByRole('button', { name: 'atlas-dashboard', exact: true }).click();
  await page.waitForFunction(path => document.querySelector('dialog input[placeholder="~/Projects/my-app"]')?.value === path, sibling);
  await start('Independent task', sibling);
  assert.equal(await page.getByText(/Cannot open this folder/).count(), 0);
  await button('Session options').click();
  await modal.getByRole('button', { name: 'Open folder' }).click();
  await modal.getByRole('button', { name: 'Release notes', exact: true }).click();
  await start('Work on Release notes', plain);
  assert.ok(!existsSync(join(plain, '.git')));
  await button(/Explore this folder/).waitFor();
  assert.equal(await button(/GitHub reviews/).count(), 0);
  const alias = join(root, 'alias');
  symlinkSync(sibling, alias, 'dir');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Jump to file, session, or command/).fill('Open folder');
  await page.getByText('Open folder in a new session', { exact: true }).first().click();
  await folderPath.fill(alias);
  await modal.getByPlaceholder('What will this session work on?').fill('Another task');
  await start('Another task', sibling);
  await button('Session options').click();
  const recent = modal.getByRole('group', { name: 'Recent workspaces' });
  assert.equal(await recent.getByRole('button').count(), 3);
  await recent.getByRole('button').filter({ hasText: plain }).click();
  await modal.getByPlaceholder('What will this session work on?').fill('Prepare release');
  await start('Prepare release', plain);
  // Create directly in a different, collapsed project with the same basename as the launch checkout.
  const project = path => page.getByRole('region', { name: path, exact: true });
  await project(sibling).getByText('Independent task', { exact: true }).waitFor();
  await project(repo).getByText('Review export flow', { exact: true }).waitFor();
  await project(sibling).getByRole('button', { expanded: true }).first().click();
  await project(sibling).getByText('Independent task', { exact: true }).waitFor({ state: 'hidden' });
  await composer.fill('Finish release notes');
  await project(sibling).getByRole('button', { name: 'New session in ' + sibling, exact: true }).click();
  await page.locator('.tk-start-footer code').filter({ hasText: sibling }).waitFor();
  await waitDraft('');
  await waitComposer();
  await page.keyboard.type('Triage a regression');
  await project(sibling).getByText('Triage a regression', { exact: true }).waitFor();
  await project(sibling).getByRole('button', { name: 'Actions for Triage a regression' }).click();
  await project(sibling).getByRole('button', { name: 'Rename session', exact: true }).click();
  await modal.waitFor();
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  await button('Previous session').click();
  await waitDraft('Finish release notes');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Jump to file, session, or command/).fill('Review export flow');
  await page.keyboard.press('Enter');
  await waitDraft('Review export flow');
  await waitComposer();
  await select('Work on atlas-dashboard');
  await waitDraft(original);
  await select('Check activity feed');
  await waitDraft('Second draft');
  const tabId = await page.evaluate(() => sessionStorage.getItem('taksal:presence-tab'));
  assert.ok(tabId);
  await page.reload();
  await waitDraft('Second draft');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('taksal:presence-tab')), tabId);
  assert.equal(await page.getByText(/Another window/).count(), 0);
  writeFileSync(join(repo, 'README.md'), 'New dashboard\n');
  git('add', 'README.md');
  writeFileSync(join(repo, 'nav.ts'), 'export const page = 2;\n');
  writeFileSync(join(repo, 'reports.ts'), 'export const reports = [];\n');
  await button(/Browse files/).click();
  await page.getByText('nav.ts', { exact: true }).first().waitFor();
  await page.getByText(/export const page = 2;/).first().waitFor();
  await waitDraft('Second draft');
  await button('Refresh Git status').click();
  await page.getByText('1 staged · 1 unstaged · 1 untracked').waitFor();
  await button(/View changes/).click();
  await page.waitForFunction(() => document.querySelectorAll('[id^="tk-diff-file-"]').length === 3);
  if (process.env.TAKSAL_HISTORY_SHOTS) await page.screenshot({ path: join(process.env.TAKSAL_HISTORY_SHOTS, 'review.png') });
  assert.equal(await page.getByTitle(/also changed in another workspace/).count(), 0);
  await select('Work on atlas-dashboard');
  await waitDraft(original);
  assert.equal(await page.locator('[id^="tk-diff-file-"]').count(), 0);
  await select('Check activity feed');
  await waitDraft('Second draft');
  await page.locator('[id^="tk-diff-file-"]').first().waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  // Hold a command in the browser. No provider is invoked, even on a configured machine.
  const pending = [];
  await page.route('**/api/commands/execute*', async route => {
    const body = route.request().postData() ?? '';
    if (!body.includes('sendPrompt')) return route.continue();
    pending.push(route);
  });
  await composer.fill('Audit the navigation');
  await composer.press('Enter');
  await button('Stop turn').waitFor();
  for (let i = 1; i <= 8; i++) {
    await composer.fill('Follow-up ' + i);
    await composer.press('Enter');
    await waitDraft('');
  }
  await composer.fill('Keep this ninth message');
  await composer.press('Enter');
  assert.equal(await composer.inputValue(), 'Keep this ninth message');
  assert.equal(await button('Remove queued follow-up').count(), 8);
  assert.equal(pending.length, 1);
  const activity = page.getByRole('region', { name: 'Task activity' });
  await select('Prepare release');
  await waitDraft('Finish release notes');
  await activity.getByRole('button', { name: /^Running · Check activity feed/ }).waitFor();
  await pending[0].abort('failed');
  await activity.getByRole('button', { name: /^Check draft · Check activity feed/ }).click();
  await waitDraft('Audit the navigation\nKeep this ninth message');
  await page.getByText(/Follow-ups \(8\/8\) · Paused/i).waitFor();
  assert.equal(pending.length, 1);
  await page.reload();
  await waitDraft('Audit the navigation\nKeep this ninth message');
  await page.getByText(/Follow-ups \(8\/8\) · Paused/i).waitFor();
  await page.getByTitle('Review recovered follow-up').first().click();
  await waitDraft('Audit the navigation\nKeep this ninth message\nFollow-up 1');
  assert.equal(pending.length, 1);
  // A genuine second tab must still appear, even with a shared draft.
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByText(/Another window/).first().waitFor({ timeout: 15000 });
  assert.notEqual(await other.evaluate(() => sessionStorage.getItem('taksal:presence-tab')), tabId);
  await other.close();
  // Return to the untouched launch session and complete a real local turn.
  // The CLI above has a fresh HOME and no inherited provider keys.
  await page.unroute('**/api/commands/execute*');
  await select('Work on atlas-dashboard');
  await waitDraft(original);
  await button(/Run demo/).waitFor();
  // Keep the response in flight while switching to an unrelated folder.
  const held = Promise.withResolvers();
  await page.route('**/api/commands/execute*', route => {
    if (route.request().postData()?.includes('sendPrompt')) held.resolve(route);
    else return route.continue();
  });
  await composer.fill('List files in this project');
  await composer.press('Enter');
  await button('Stop turn').waitFor();
  await select('Prepare release');
  await waitDraft('Finish release notes');
  await activity.getByRole('button', { name: /^Running/ }).waitFor();
  await (await held.promise).continue();
  await page.unroute('**/api/commands/execute*');
  const ready = activity.getByRole('button', { name: /^Ready · List files in this project/ });
  await ready.waitFor({ timeout: 30000 });
  await waitDraft('Finish release notes');
  await page.reload();
  await ready.waitFor();
  await waitDraft('Finish release notes');
  const mirror = await context.newPage();
  await mirror.goto(page.url());
  const mirrored = mirror.getByRole('button', { name: /^Ready · List files in this project/ });
  await mirrored.waitFor();
  await page.bringToFront();
  await ready.click();
  await mirrored.waitFor({ state: 'hidden' });
  await mirror.close();
  await ready.waitFor({ state: 'hidden' });
  await page.getByText(/Offline demo mode/i).first().waitFor({ timeout: 30000 });
  await project(repo).getByText('List files in this project', { exact: true }).waitFor();
  const db = new DatabaseSync(env.TAKSAL_DB, { readOnly: true, timeout: 5000 });
  try {
    const demo = db.prepare(`SELECT m.model_used, m.content, s.estimated_cost_usd, p.requests_used
      FROM message m JOIN session s ON s.id = m.session_id
      JOIN provider_account p ON p.id = s.provider_account_id
      WHERE m.role = 'assistant' AND s.title = ?`).get('List files in this project');
    assert.equal(demo.model_used, 'taksal-local');
    assert.match(demo.content, /nav\.ts/);
    assert.equal(demo.estimated_cost_usd, 0);
    assert.equal(demo.requests_used, 0);
  } finally { db.close(); }
  // One denial must not discard the next paused tool. Edit the second
  // command after a reload and check what the local runner actually executed.
  const banner = page.locator('.tk-approval-banner').filter({ hasText: 'Deny' });
  await composer.fill('Create skipped.ts and run `node --version`');
  await composer.press('Enter');
  await banner.filter({ hasText: 'skipped.ts' }).waitFor();
  await select('Prepare release');
  await waitDraft('Finish release notes');
  await activity.getByRole('button', { name: /^Review · List files in this project/ }).click();
  if (process.env.TAKSAL_HISTORY_SHOTS) await page.screenshot({ path: join(process.env.TAKSAL_HISTORY_SHOTS, 'decision.png') });
  await banner.getByText('Preview file').click();
  await banner.getByText(/Generated by Taksal \(local demo\)/).first().waitFor();
  await composer.fill('Save this while I review');
  await composer.press('Enter');
  await waitDraft('Save this while I review');
  await banner.filter({ hasText: 'skipped.ts' }).getByRole('button', { name: 'Deny' }).click();
  await banner.filter({ hasText: 'node --version' }).waitFor();
  await page.reload();
  await waitDraft('Save this while I review');
  await banner.getByRole('button', { name: 'Edit', exact: true }).click();
  await banner.getByPlaceholder('Edit command before approving…').fill('git status --short');
  await banner.getByRole('button', { name: 'Run edited' }).click();
  await banner.waitFor({ state: 'hidden' });
  assert.equal(existsSync(join(repo, 'skipped.ts')), false);
  const decisions = new DatabaseSync(env.TAKSAL_DB, { readOnly: true, timeout: 5000 });
  try {
    assert.deepEqual(decisions.prepare('SELECT status FROM approval ORDER BY id').all().map(r => r.status), ['denied', 'approved']);
    assert.deepEqual(decisions.prepare('SELECT command FROM terminal_log').all().map(r => r.command), ['git status --short']);
    assert.equal(decisions.prepare('SELECT checkpoint_json FROM session WHERE title = ?').get('List files in this project').checkpoint_json, null);
  } finally { decisions.close(); }
  assert.deepEqual(errors, []);
  console.log('PASS fresh checkout, setup, mentions, independent folder sessions, drafts, review, layout, queue recovery, background activity, local demo and separate approvals');
} catch (err) {
  console.error((await page?.locator('body').innerText())?.slice(-1800));
  throw err;
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null) {
    process.kill(-server.pid, 'SIGTERM');
    await Promise.race([new Promise(resolve => server.once('exit', resolve)), wait(1500)]);
  }
  rmSync(root, { recursive: true, force: true });
}
