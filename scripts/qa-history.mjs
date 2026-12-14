// Exercise long conversations and older projects without inheriting provider credentials.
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
const port = process.env.TAKSAL_HISTORY_PORT || '4198';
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
  const db = new DatabaseSync(env.TAKSAL_DB, { timeout: 5000 });
  const launch = db.prepare('SELECT * FROM session LIMIT 1').get();
  const message = db.prepare("INSERT INTO message (session_id,role,content,created_at) VALUES (?, 'assistant', ?, ?)");
  const oldPath = join(root, 'project-1', 'atlas-dashboard');
  try {
    db.exec('BEGIN');
    for (let i = 1; i <= 300; i++) message.run(launch.id, 'Timeline entry ' + i + (i <= 110 ? ' · ' + 'context '.repeat(700) : ''), '2025-12-01T00:00:00.000Z');
    for (let i = 1; i < 100; i++) {
      const path = join(root, 'project-' + i, 'atlas-dashboard');
      if (i !== 4) {
        mkdirSync(path, { recursive: true });
        writeFileSync(join(path, 'README.md'), 'Workspace ' + i);
      }
      const repoId = db.prepare("INSERT INTO repository (name,slug,local_path) VALUES ('atlas-dashboard',?,?)").run('atlas-' + i, path).lastInsertRowid;
      db.prepare("INSERT INTO workspace (repository_id,name,branch,base_branch,worktree_path,created_at) VALUES (?,?,?,'',?,?)")
        .run(repoId, 'Project ' + i, 'local-' + i, path, new Date(1700000000000 + i * 1000).toISOString());
    }
    for (let i = 1; i < 250; i++) {
      const stamp = new Date(1700000000000 + i * 1000).toISOString();
      const ws = 2 + (i - 1) % 99;
      const title = i === 1 ? 'Oldest billing investigation' : i === 2 ? 'Archived release' : 'Historical task ' + i;
      const id = db.prepare('INSERT INTO session (workspace_id,title,provider_account_id,created_at,updated_at,archived) VALUES (?,?,?,?,?,?)')
        .run(ws, title, launch.provider_account_id, stamp, stamp, Number(i === 2)).lastInsertRowid;
      db.prepare("INSERT INTO session_workspace (session_id, workspace_id, role, alias, created_at) VALUES (?,?,'primary',?,?)").run(id, ws, 'atlas-' + (ws - 1), stamp);
      if (i === 3) db.prepare('UPDATE session SET parent_session_id = ? WHERE id = ?').run(launch.id, id);
      if (i === 1) message.run(id, 'Only transcript with invoice ledger rollover', stamp);
    }
    db.exec('COMMIT');
  } finally { db.close(); }
  await page.goto(url);
  const thread = page.locator('.tk-thread-scroll');
  const capture = async name => {
    if (process.env.TAKSAL_HISTORY_SHOTS) await page.screenshot({ path: join(process.env.TAKSAL_HISTORY_SHOTS, name + '.png') });
  };
  const entry = n => thread.getByText('Timeline entry ' + n, { exact: true });
  await entry(300).waitFor();
  const firstVisible = () => thread.evaluate(el => [...el.querySelectorAll('[data-message-id]')].find(row =>
    row.offsetTop + row.offsetHeight > el.scrollTop)?.dataset.messageId);
  for (let i = 0; i < 2; i++) {
    await thread.evaluate(el => { el.scrollTop = 0; });
    const before = await firstVisible();
    const position = await thread.locator('[data-message-id="' + before + '"]').evaluate(row => row.offsetTop);
    await button('Load earlier messages').click();
    await entry(240 - i * 60).waitFor();
    await page.waitForFunction(({ before, position }) => {
      const el = document.querySelector('.tk-thread-scroll');
      const target = el.querySelector('[data-message-id="' + before + '"]');
      return target && Math.abs(target.offsetTop - el.scrollTop - position) < 2;
    }, { before, position });
  }
  const seen = await firstVisible();
  await capture('history');
  console.log('PASS newest page and stable prepend', seen);
  for (const label of ['Export Session (.md)', 'Export Replay Report (.html)']) {
    await button('More session actions').click();
    const download = page.waitForEvent('download', { timeout: 45000 });
    await page.getByText(label, { exact: true }).click();
    const out = readFileSync(await (await download).path(), 'utf8');
    assert.ok(out.length > 600000);
    assert.deepEqual([...out.matchAll(/Timeline entry (\d+)/g)].map(m => Number(m[1])), Array.from({ length: 300 }, (_, i) => i + 1));
  }
  console.log('PASS complete Markdown and HTML exports');
  const search = page.getByPlaceholder('Find a task or folder…');
  const find = async query => {
    await search.fill(query);
    await search.press('Enter');
    await modal.waitFor();
  };
  await find('invoice ledger rollover');
  await modal.getByText('Oldest billing investigation').waitFor();
  await modal.getByText(oldPath).waitFor();
  await capture('task-search');
  await page.keyboard.press('Enter');
  await modal.waitFor({ state: 'hidden' });
  await thread.getByText(/Only transcript/).waitFor();
  await composer.waitFor();
  await page.locator('aside').getByRole('region', { name: oldPath, exact: true }).waitFor();
  await composer.fill('Draft for the old project');
  await page.reload();
  const waitDraft = text => page.waitForFunction(t => document.querySelector('.tk-composer-card textarea')?.value === t, text);
  await waitDraft('Draft for the old project');
  await thread.getByText(/Only transcript/).waitFor();
  console.log('PASS direct link to older project');
  await page.setViewportSize({ width: 1366, height: 768 });
  await find('Historical task');
  await modal.getByText('1–40 of 247 tasks').waitFor();
  await modal.getByRole('button', { name: 'Next' }).click();
  await modal.getByText('41–80 of 247 tasks').waitFor();
  await capture('task-pages');
  await page.evaluate(() => { document.documentElement.style.zoom = '1.25'; });
  assert.ok(await modal.locator('footer').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await page.evaluate(() => { document.documentElement.style.zoom = ''; });
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await find('Historical task 4');
  const missing = modal.getByRole('button', { name: /^Historical task 4 Folder unavailable/ });
  await missing.waitFor();
  assert.ok(await missing.isDisabled());
  await page.keyboard.press('Escape');
  await waitDraft('Draft for the old project');
  await find('Historical task 3');
  await modal.getByText('Subagent', { exact: true }).click();
  await composer.waitFor();
  await page.locator('.tk-task-heading').getByText('project-3/atlas-dashboard', { exact: true }).waitFor();
  await button('Previous session').click();
  await waitDraft('Draft for the old project');
  await find('Oldest billing investigation');
  await modal.getByText('Oldest billing investigation', { exact: true }).click();
  await waitDraft('Draft for the old project');
  await search.fill('');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Jump to file, session, or command/).fill('Archived release');
  await page.keyboard.press('Control+Enter');
  await modal.getByText('Archived release', { exact: true }).click();
  await page.getByText(/Archived task · Restore/).waitFor();
  assert.equal(await composer.count(), 0);
  await button('Restore task').click();
  await composer.waitFor();
  await find(launch.title);
  await modal.getByText(launch.title, { exact: true }).click();
  await entry(300).waitFor();
  await entry(Number(seen)).waitFor();
  await page.waitForFunction(id => {
    const el = document.querySelector('.tk-thread-scroll');
    return [...el.querySelectorAll('[data-message-id]')].find(row => row.offsetTop + row.offsetHeight > el.scrollTop)?.dataset.messageId === id;
  }, seen);
  await button('Jump to latest').click();
  console.log('PASS paginated results, archived task and restored reading point');
  await composer.fill('Describe this checkout');
  await composer.press('Enter');
  await thread.getByText(/Offline demo mode/i).first().waitFor({ timeout: 30000 });
  await thread.getByText('Describe this checkout', { exact: true }).waitFor();
  await entry(300).waitFor();
  await capture('newest');
  let attempts = 0;
  await page.route('**/api/commands/execute*', route => {
    if (route.request().postData()?.includes('sendPrompt')) attempts++;
    else return route.continue();
  });
  await composer.fill('Check the folder before continuing');
  await composer.press('Enter');
  await button('Stop turn').waitFor();
  await page.reload();
  await button('Review draft').click();
  await waitDraft('Check the folder before continuing');
  assert.equal(attempts, 1);
  console.log('PASS new answer on a long thread');
  assert.deepEqual(errors, []);
} catch (err) {
  if (process.env.TAKSAL_HISTORY_SHOTS) await page?.screenshot({path: join(process.env.TAKSAL_HISTORY_SHOTS, 'history-error.png')});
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
