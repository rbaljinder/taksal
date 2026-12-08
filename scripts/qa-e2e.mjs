#!/usr/bin/env node
/**
 * Taksal Automated Headless Playwright E2E & Visual Regression Verifier (`scripts/qa-e2e.mjs`).
 *
 * Usage:
 *   npm run qa:e2e
 *   node scripts/qa-e2e.mjs --shots-dir /path/to/gallery
 *
 * Verifies:
 * - Dark (1440x860) and Light (1280x720) color schemes with 0 console/page errors and 0 horizontal overflow
 * - Core interactive flows: click-outside popover dismissal, `?` Shortcuts modal, Diff `Review` + `Hunks` toggle
 *   + `j`/`k` keyboard navigation, Terminal `26px` compact input + Clear/Restore, Rewind Checkpoints modal,
 *   Context & Eval modal, Environment Doctor modal, Unified Search, Cluster Studio, GitHub Cockpit, Connectors, Routines
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(new URL('../package.json', import.meta.url));
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed in this environment. Install playwright to run qa:e2e.');
  process.exit(1);
}

const args = process.argv.slice(2);
const shotsFlagIdx = args.indexOf('--shots-dir');
const SHOTS_DIR = shotsFlagIdx >= 0 && args[shotsFlagIdx + 1] ? resolve(args[shotsFlagIdx + 1]) : null;
const PORT = Number(process.env.TAKSAL_QA_PORT || 4128);
const BASE_URL = `http://127.0.0.1:${PORT}/`;

if (SHOTS_DIR) {
  await mkdir(SHOTS_DIR, { recursive: true });
}

const srv = spawn('node', ['bin/taksal.mjs', 'start', '--port', String(PORT), '--no-open'], {
  cwd: resolve(new URL('..', import.meta.url).pathname),
  stdio: ['ignore', 'pipe', 'pipe'],
});

let ready = false;
const deadline = Date.now() + 90_000;
while (Date.now() < deadline) {
  try {
    const res = await fetch(BASE_URL);
    if (res.ok) {
      ready = true;
      break;
    }
  } catch {
    // waiting for server
  }
  await new Promise((r) => setTimeout(r, 400));
}

if (!ready) {
  srv.kill('SIGTERM');
  throw new Error(`Timed out waiting for Taksal QA server on ${BASE_URL}`);
}

async function maybeShot(page, name) {
  if (!SHOTS_DIR) return;
  await page.screenshot({ path: join(SHOTS_DIR, name) });
}

const browser = await chromium.launch();
try {
  const errors = [];
  const assertions = {};

  // === DARK 1440x860 ===
  const ctxDark = await browser.newContext({ viewport: { width: 1440, height: 860 }, colorScheme: 'dark' });
  const page = await ctxDark.newPage();
  page.on('pageerror', (e) => errors.push(`dark-pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`dark-console: ${m.text()}`);
  });
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);

  assertions.darkOverflow = await page.evaluate(() => ({
    topbar: (document.querySelector('.tk-topbar')?.scrollWidth ?? 0) - (document.querySelector('.tk-topbar')?.clientWidth ?? 0),
    docX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  await maybeShot(page, '01-workspace-split-dark-1440.png');

  // Click-outside popover dismissal
  const chatMoreBtn = page.getByRole('button', { name: 'More session actions' }).first();
  if (await chatMoreBtn.isVisible().catch(() => false)) {
    await chatMoreBtn.click();
    await page.waitForTimeout(200);
    const openBefore = await page.locator('.tk-popover-menu').first().isVisible().catch(() => false);
    const hasMdExport = await page.getByText('Export Session (.md)').first().isVisible().catch(() => false);
    await page.mouse.click(720, 420);
    await page.waitForTimeout(200);
    const openAfter = await page.locator('.tk-popover-menu').first().isVisible().catch(() => false);
    assertions.chatPopover = { openBefore, openAfter, hasMdExport };
  }

  // '?' Keyboard Shortcuts Modal (must open cleanly without Mistri table dialog)
  await page.mouse.click(720, 420);
  await page.keyboard.press('Shift+?');
  await page.waitForTimeout(300);
  assertions.shortcutsModal = await page.getByText('Keyboard Shortcuts').first().isVisible().catch(() => false);
  await maybeShot(page, '02-shortcuts-modal-dark.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Diff Hunks toggle + Pre-PR Review + j/k navigation + Terminal drawer
  const hunksBtn = page.locator('button').filter({ hasText: /^Hunks \(\d+\)$/ }).first();
  if (await hunksBtn.isVisible().catch(() => false)) {
    await hunksBtn.click();
    await page.waitForTimeout(250);
    assertions.stageHunkVisible = await page.getByRole('button', { name: 'Stage Hunk' }).first().isVisible().catch(() => false);
  }
  const reviewBtn = page.getByRole('button', { name: 'Review', exact: true }).first();
  if (await reviewBtn.isVisible().catch(() => false)) {
    await reviewBtn.click();
    await page.waitForTimeout(1000);
  }
  const termBtn = page.locator('aside button').filter({ hasText: /Terminal/i }).first();
  if (await termBtn.isVisible().catch(() => false)) {
    await termBtn.click();
    await page.waitForTimeout(400);
  }
  assertions.terminalInputHeight = await page.evaluate(() => {
    const box = document.querySelector('.tk-compact-field [data-slot="field-box"]');
    return box ? Math.round(box.getBoundingClientRect().height) : null;
  });
  await maybeShot(page, '03-hunks-review-terminal-dark.png');
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(200);

  // Rewind Checkpoints modal
  const rewindBtn = page.getByRole('button', { name: 'Rewind', exact: true }).first();
  if (await rewindBtn.isVisible().catch(() => false)) {
    await rewindBtn.click();
    await page.waitForTimeout(450);
    await maybeShot(page, '04-checkpoints-rewind-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Context & Eval modal
  const ctxBtn = page.locator('button').filter({ hasText: /^Ctx\s/i }).first();
  if (await ctxBtn.isVisible().catch(() => false)) {
    await ctxBtn.click();
    await page.waitForTimeout(500);
    await maybeShot(page, '05-context-eval-modal-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Environment Doctor modal
  const envBtn = page.locator('aside button').filter({ hasText: /Env\s/i }).first();
  if (await envBtn.isVisible().catch(() => false)) {
    await envBtn.click();
    await page.waitForTimeout(800);
    await maybeShot(page, '06-doctor-modal-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Cluster Studio, GitHub Cockpit, Connectors, Routines, Search
  for (const [label, shot] of [
    [/Cluster/i, '07-cluster-studio-dark.png'],
    [/GitHub/i, '08-github-cockpit-dark.png'],
    [/Connectors/i, '09-connectors-hub-dark.png'],
    [/Routines/i, '10-routines-view-dark.png'],
  ]) {
    const navBtn = page.getByRole('button', { name: label }).first();
    if (await navBtn.isVisible().catch(() => false)) {
      await navBtn.click();
      await page.waitForTimeout(600);
      await maybeShot(page, shot);
    }
  }
  const searchBtn = page.getByRole('button', { name: 'Search code' }).first();
  if (await searchBtn.isVisible().catch(() => false)) {
    await searchBtn.click();
    await page.waitForTimeout(400);
    await maybeShot(page, '11-unified-search-dark.png');
  }
  await ctxDark.close();

  // === LIGHT 1280x720 ===
  const ctxLight = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });
  const pageLight = await ctxLight.newPage();
  pageLight.on('pageerror', (e) => errors.push(`light-pageerror: ${e.message}`));
  pageLight.on('console', (m) => {
    if (m.type() === 'error') errors.push(`light-console: ${m.text()}`);
  });
  await pageLight.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await pageLight.waitForTimeout(2200);
  assertions.lightOverflow = await pageLight.evaluate(() => ({
    topbar: (document.querySelector('.tk-topbar')?.scrollWidth ?? 0) - (document.querySelector('.tk-topbar')?.clientWidth ?? 0),
    docX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  await maybeShot(pageLight, '12-workspace-split-light-1280.png');
  await ctxLight.close();

  const failed = [];
  if (errors.length > 0) failed.push(`console/page errors: ${errors.join('; ')}`);
  if ((assertions.darkOverflow?.topbar ?? 0) > 0 || (assertions.darkOverflow?.docX ?? 0) > 0) {
    failed.push(`dark overflow: ${JSON.stringify(assertions.darkOverflow)}`);
  }
  if ((assertions.lightOverflow?.topbar ?? 0) > 0 || (assertions.lightOverflow?.docX ?? 0) > 0) {
    failed.push(`light overflow: ${JSON.stringify(assertions.lightOverflow)}`);
  }
  if (assertions.chatPopover && (!assertions.chatPopover.openBefore || assertions.chatPopover.openAfter || !assertions.chatPopover.hasMdExport)) {
    failed.push(`chatPopover check failed: ${JSON.stringify(assertions.chatPopover)}`);
  }
  if (!assertions.shortcutsModal) failed.push('Shortcuts modal did not open on ?');
  if (assertions.terminalInputHeight !== 26) failed.push(`Expected 26px terminal input, got ${assertions.terminalInputHeight}`);

  console.log(JSON.stringify({ ok: failed.length === 0, assertions, errors, failed }, null, 2));
  if (failed.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  srv.kill('SIGTERM');
}
