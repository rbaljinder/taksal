// Exercise competing drafts, task focus and paged approvals without inheriting provider credentials.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = mkdtempSync(join(tmpdir(), 'taksal-fresh-'));
const repo = join(root, 'atlas-dashboard');
const port = process.env.TAKSAL_HISTORY_PORT || '4220';
const url = 'http://127.0.0.1:' + port;
const env = { PATH: process.env.PATH, HOME: root, TAKSAL_DB: join(root, 'taksal.db') };
const git = (...args) => execFileSync('git', args, { cwd: repo, env });
let server, browser, page;
const errors = [];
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);

  page.on('pageerror', e => errors.push(e.message));
  const button = name => page.getByRole('button', { name });
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  const modal = page.locator('dialog[open]');
  await page.goto(url);
  await composer.waitFor();
  const shot = async name => {
    if (process.env.TAKSAL_HISTORY_SHOTS) await page.screenshot({ path: join(process.env.TAKSAL_HISTORY_SHOTS, name + '.png'), animations: 'disabled' });
  };
  const waitForDraft = (tab, draft) => tab.waitForFunction(value =>
    document.querySelector('.tk-composer-card textarea')?.value === value, draft);
  await page.getByText('Working tree clean', { exact: true }).waitFor();
  await button('Set up agent').click();
  await modal.getByText('Sign in with one coding agent').waitFor();
  await modal.getByRole('button', { name: 'Test Codex' }).waitFor();
  await modal.getByText(/Provider charges may apply/).waitFor();
  await shot('codex-check');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  const other = await context.newPage();
  await composer.fill('Review the dashboard');
  await other.addInitScript(() => {
    window.addEventListener('storage', event => {
      if (window.delayStorage) event.stopImmediatePropagation();
    }, true);
  });
  await other.goto(page.url());
  await waitForDraft(other, 'Review the dashboard');
  await composer.fill('Check chart labels');
  await waitForDraft(other, 'Check chart labels');
  // Delay storage notifications in the second tab to force two edits of the same revision.
  await other.evaluate(() => { window.delayStorage = true; });
  await composer.fill('Check chart labels and axis units');
  await waitForDraft(other, 'Check chart labels');
  await other.getByRole('textbox', { name: 'Message', exact: true }).fill('Check chart labels in dark mode');
  await button('Compare drafts').waitFor();
  await other.getByRole('button', { name: 'Compare drafts' }).waitFor();
  await page.reload();
  await button('Compare drafts').click();
  for (const text of ['Check chart labels and axis units', 'Check chart labels in dark mode']) {
    await modal.getByText(text, { exact: true }).waitFor();
  }
  await shot('compare-drafts');
  await modal.getByRole('button', { name: 'Combine drafts' }).click();
  await other.close();
  await page.bringToFront();
  await page.reload();
  await composer.waitFor();
  assert.match(await composer.inputValue(), /axis units/);
  assert.match(await composer.inputValue(), /dark mode/);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, text) {
      if (key.includes('.draft.')) throw new DOMException('Full', 'QuotaExceededError');
      return save.call(this, key, text);
    };
    window.restoreStorage = () => { Storage.prototype.setItem = save; };
  });
  await composer.fill('Recover me');
  await button('Retry save').waitFor();
  await page.getByRole('link', { name: 'Download draft' }).waitFor();
  await page.evaluate(() => window.restoreStorage());
  await button('Retry save').click();
  await page.reload();
  await waitForDraft(page, 'Recover me');
  console.log('Draft sync, collision, reload and quota recovery passed');

  for (let i = 0; i < 5; i++) {
    const previous = await page.locator('.tk-chat-dock').getAttribute('data-task-id');
    const start = button('New coding session');
    if (i === 1) await button('New session in ' + repo).click();
    else if (i === 2) await start.press('Enter');
    else await start.click();
    await page.waitForFunction(id => document.querySelector('.tk-chat-dock')?.dataset.taskId !== id &&
      document.activeElement === document.querySelector('.tk-composer-card textarea'), previous);
    await page.keyboard.type('X');
    await waitForDraft(page, 'X');
    await composer.fill('Task ' + i);
    await page.reload();
    await waitForDraft(page, 'Task ' + i);
  }
  console.log('Five new sessions captured their first keystroke');

  const db = new DatabaseSync(env.TAKSAL_DB, { timeout: 5000 });
  const launch = db.prepare('SELECT * FROM session ORDER BY id LIMIT 1').get();
  try {
    const add = db.prepare("INSERT INTO approval (session_id,workspace_id,tool_name,command_preview,created_at) VALUES (?, ?, 'shell', ?, ?)");
    db.prepare("UPDATE session SET pinned = 1, status = 'awaiting_approval', title='Check oldest approval' WHERE id = ?").run(launch.id);
    add.run(launch.id, launch.workspace_id, 'git status --short', '2025-01-01T00:00:00Z');
    let count = 1;
    for (const total of [79, 80, 81, 160]) {
      db.exec('BEGIN');
      while (count < total) {
        const date = new Date(1740000000000 + count * 1000).toISOString();
        const id = db.prepare("INSERT INTO session (workspace_id,title,provider_account_id,created_at,updated_at,status) VALUES (?,?,?,?,?,'awaiting_approval')")
          .run(launch.workspace_id, 'Review task ' + count, launch.provider_account_id, date, date).lastInsertRowid;
        add.run(id, launch.workspace_id, 'echo fixture' + count++, date);
      }
      db.exec('COMMIT');
      await page.goto(url + '/?session=' + launch.id);
      await page.locator('.tk-task-heading').getByText('Check oldest approval').waitFor();
      await button('Approve once').first().waitFor();
      await button('Deny').first().waitFor();
      await waitForDraft(page, 'Recover me');
      console.log('Oldest request actionable at', total);
    }
    await shot('oldest-approval');
    await button(/^Inbox/).first().click();
    await button('Load more requests').click();
    await button('Load more requests').waitFor({ state: 'hidden' });
    assert.equal(await button('Open session').count(), 160);
    await button('Open session').last().click();
    await page.reload();
    await page.locator('.tk-task-heading').getByText('Check oldest approval').waitFor();
    await page.locator('.tk-chat-dock').getByRole('button', { name: 'Deny', exact: true }).click();
    await button('Approve once').waitFor({ state: 'hidden' });
    assert.equal(db.prepare("SELECT count(*) AS n FROM approval WHERE status = 'pending'").get().n, 159);
    assert.equal(db.prepare('SELECT status FROM approval WHERE session_id = ?').get(launch.id).status, 'denied');
    assert.equal(await composer.inputValue(), 'Recover me');
    assert.deepEqual(errors, []);
  } finally { db.close(); }
} catch (err) {
  if (process.env.TAKSAL_HISTORY_SHOTS) await page?.screenshot({path: join(process.env.TAKSAL_HISTORY_SHOTS, 'safety-error.png')});
  console.error(errors);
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
