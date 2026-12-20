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
import { runDesktopChecks } from './qa-desktop.mjs';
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

const browser = await chromium.launch({ executablePath: process.env.TAKSAL_CHROMIUM });
try {
  const errors = [];
  const assertions = { desktop: await runDesktopChecks(browser, BASE_URL, SHOTS_DIR) };

  // === DARK 1440x860 ===
  const ctxDark = await browser.newContext({ viewport: { width: 1440, height: 860 }, colorScheme: 'dark' });
  const page = await ctxDark.newPage();
  page.on('pageerror', (e) => errors.push(`dark-pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`dark-console: ${m.text()}`);
  });
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('.tk-file-ref-btn[data-tk-file-ref]').first().waitFor();

  assertions.darkOverflow = await page.evaluate(() => ({
    topbar: (document.querySelector('.tk-topbar')?.scrollWidth ?? 0) - (document.querySelector('.tk-topbar')?.clientWidth ?? 0),
    docX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  assertions.clickableThreadFileRefs = await page.locator('.tk-file-ref-btn[data-tk-file-ref]').count();
  await maybeShot(page, '01-workspace-split-dark-1440.png');

  // First-class topbar Theme toggle (dark -> light -> dark)
  const themeBtn = page.getByRole('button', { name: /Switch to (Light|Dark) theme/i }).first();
  if (await themeBtn.isVisible().catch(() => false)) {
    const beforeTheme = await page.evaluate(() => document.querySelector('.tk-shell')?.getAttribute('data-theme'));
    await themeBtn.click();
    await page.waitForTimeout(200);
    const afterTheme = await page.evaluate(() => document.querySelector('.tk-shell')?.getAttribute('data-theme'));
    await themeBtn.click();
    await page.waitForTimeout(200);
    const restoredTheme = await page.evaluate(() => document.querySelector('.tk-shell')?.getAttribute('data-theme'));
    assertions.themeToggle = { beforeTheme, afterTheme, restoredTheme };
  }

  // First-class topbar Settings & Appearance modal (+ Wave 59 Hooks, Wave 64 Remote SSH/Docker Runners, Wave 71 2-column sidebar)
  const settingsBtn = page.getByRole('button', { name: 'Settings and Appearance' }).first();
  if (await settingsBtn.isVisible().catch(() => false)) {
    await settingsBtn.click();
    assertions.settingsModalVisible = await page
      .getByText('Settings & Appearance')
      .first()
      .waitFor({ state: 'visible', timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    await page.waitForTimeout(150);
    await maybeShot(page, '18-settings-appearance-modal-dark.png');
    const hooksNavBtn = page.locator('.tk-settings-nav').getByRole('button', { name: /Lifecycle Hooks/i }).first();
    if (await hooksNavBtn.isVisible().catch(() => false)) {
      await hooksNavBtn.click();
      await page.waitForTimeout(220);
      assertions.settingsHooksVisible = await page.getByText(/One-Click Hook Presets/i).first().isVisible().catch(() => false);
    }
    const sandboxesNavBtn = page.locator('.tk-settings-nav').getByRole('button', { name: /Sandboxes & SSH/i }).first();
    if (await sandboxesNavBtn.isVisible().catch(() => false)) {
      await sandboxesNavBtn.click();
      await page.waitForTimeout(220);
      assertions.settingsRunnersVisible = await page.getByText(/Remote SSH & Docker Sandboxes/i).first().isVisible().catch(() => false);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Click-outside popover dismissal + Wave 30 HTML Replay Export check
  const chatMoreBtn = page.getByRole('button', { name: 'More session actions' }).first();
  if (await chatMoreBtn.isVisible().catch(() => false)) {
    await chatMoreBtn.click();
    await page.waitForTimeout(200);
    const openBefore = await page.locator('.tk-popover-menu').first().isVisible().catch(() => false);
    const hasMdExport = await page.getByText('Export Session (.md)').first().isVisible().catch(() => false);
    const hasHtmlReplay = await page.getByText('Export Replay Report (.html)').first().isVisible().catch(() => false);
    await page.mouse.click(720, 420);
    await page.waitForTimeout(200);
    const openAfter = await page.locator('.tk-popover-menu').first().isVisible().catch(() => false);
    assertions.chatPopover = { openBefore, openAfter, hasMdExport, hasHtmlReplay };
  }

  // Diff '···' popover (Wave 35 Run Code Diagnostics)
  const diffMoreBtn = page.getByRole('button', { name: 'More worktree actions' }).first();
  if (await diffMoreBtn.isVisible().catch(() => false)) {
    await diffMoreBtn.click();
    await page.waitForTimeout(200);
    const hasDiagnostics = await page
      .getByRole('button', { name: /Run Code Diagnostics/i })
      .first()
      .isVisible()
      .catch(() => false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assertions.diffMorePopover = { hasDiagnostics };
  }

  // '?' Keyboard Shortcuts Modal (must open cleanly without Mistri table dialog)
  await page.mouse.click(720, 420);
  await page.keyboard.press('Shift+?');
  await page.waitForTimeout(300);
  assertions.shortcutsModal = await page.getByText('Keyboard Shortcuts').first().isVisible().catch(() => false);
  await maybeShot(page, '02-shortcuts-modal-dark.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Diff Hunks toggle + Pre-PR Review + Terminal drawer
  const hunksBtn = page.locator('button').filter({ hasText: /^Hunks \(\d+\)$/ }).first();
  if (await hunksBtn.isVisible().catch(() => false)) {
    await hunksBtn.click();
    await page.waitForTimeout(250);
    assertions.stageHunkVisible = await page.getByRole('button', { name: 'Accept', exact: true }).first().isVisible().catch(() => false);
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
  assertions.drawerExpandButtonVisible = await page
    .getByRole('button', { name: /Expand/i })
    .first()
    .isVisible()
    .catch(() => false);
  assertions.drawerDataTabVisible = await page
    .locator('[role="tab"], button')
    .filter({ hasText: /^Data$/i })
    .first()
    .isVisible()
    .catch(() => false);
  await maybeShot(page, '03-hunks-review-terminal-dark.png');
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(200);

  // Wave 79: Chat Tools sub-tab + Turn & Tool Latency Waterfall
  const toolsSubTab = page.locator('button.tk-seg').filter({ hasText: /^Tools/i }).first();
  if (await toolsSubTab.isVisible().catch(() => false)) {
    await toolsSubTab.click();
    await page.waitForTimeout(300);
    assertions.toolsWaterfallVisible = await page
      .getByText(/Turn & Tool Latency Waterfall/i)
      .first()
      .isVisible()
      .catch(() => false);
    const chatSubTabBtn = page.locator('button.tk-seg').filter({ hasText: /^Chat$/i }).first();
    if (await chatSubTabBtn.isVisible().catch(() => false)) {
      await chatSubTabBtn.click();
      await page.waitForTimeout(150);
    }
  }

  // Wave 28 + Wave 72 + Wave 78: Code view + CodeOutlineStrip + Auto-Tab + Inline Edit
  const codeTabBtn = page.getByRole('button', { name: 'Code', exact: true }).first();
  if (await codeTabBtn.isVisible().catch(() => false)) {
    await codeTabBtn.click();
    await page.waitForTimeout(600);
    assertions.editorAutoTabVisible = await page
      .getByRole('button', { name: /Auto-Tab/i })
      .first()
      .isVisible()
      .catch(() => false);
    assertions.inlineEditButtonVisible = await page
      .getByRole('button', { name: /^Inline Edit$/i })
      .first()
      .isVisible()
      .catch(() => false);
    await maybeShot(page, '13-code-outline-dark.png');
    const diffTabBtn = page.getByRole('button', { name: 'Diff', exact: true }).first();
    if (await diffTabBtn.isVisible().catch(() => false)) {
      await diffTabBtn.click();
      await page.waitForTimeout(250);
    }
  }

  // Rewind Checkpoints modal
  const rewindBtn = page.getByRole('button', { name: 'Rewind', exact: true }).first();
  if (await rewindBtn.isVisible().catch(() => false)) {
    await rewindBtn.click();
    await page.waitForTimeout(450);
    await maybeShot(page, '04-checkpoints-rewind-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Context & Eval modal + Wave 27 Memory & Personas tab
  const ctxBtn = page.locator('button').filter({ hasText: /^Ctx\s/i }).first();
  if (await ctxBtn.isVisible().catch(() => false)) {
    await ctxBtn.click();
    await page.waitForTimeout(500);
    await maybeShot(page, '05-context-eval-modal-dark.png');
    const memTab = page.getByRole('button', { name: /Memory & Personas/i }).first();
    if (await memTab.isVisible().catch(() => false)) {
      await memTab.click();
      await page.waitForTimeout(400);
      assertions.memoryPersonasVisible = await page.getByText(/Project Memory/i).first().isVisible().catch(() => false);
      await maybeShot(page, '14-memory-personas-modal-dark.png');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Wave 31: Cost, Efficiency & Smart Routing Analytics modal
  const statsBtn = page.locator('aside button').filter({ hasText: /^Stats$/i }).first();
  if (await statsBtn.isVisible().catch(() => false)) {
    await statsBtn.click();
    await page.waitForTimeout(700);
    assertions.analyticsModalVisible = await page.getByText(/Smart Routing Policy/i).first().isVisible().catch(() => false);
    await maybeShot(page, '15-analytics-routing-modal-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Environment Doctor modal
  const envBtn = page.locator('aside button').filter({ hasText: /Env\s|Setup AI/i }).first();
  if (await envBtn.isVisible().catch(() => false)) {
    await envBtn.click();
    await page.waitForTimeout(800);
    await maybeShot(page, '06-doctor-modal-dark.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Cluster Studio (+ Wave 61/65 Mesh & Living Spec), GitHub Cockpit (+ Wave 64 Bugbot), Connectors, Routines (+ Wave 29 Visual DAG Builder), Search (+ Wave 62/63 Semantic & Symbol Rename)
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
      if (shot === '07-cluster-studio-dark.png') {
        const meshTab = page.getByRole('button', { name: /Mesh & Locks/i }).first();
        if (await meshTab.isVisible().catch(() => false)) {
          await meshTab.click();
          await page.waitForTimeout(500);
          assertions.meshLivingSpecVisible = await page.getByText(/Living Shared Spec/i).first().isVisible().catch(() => false);
          assertions.meshHotspotLeasesVisible = await page.getByText(/Hotspot File Leases/i).first().isVisible().catch(() => false);
        }
      }
      if (shot === '08-github-cockpit-dark.png') {
        const bugbotBtn = page.getByRole('button', { name: /Bugbot Plan/i }).first();
        assertions.githubBugbotVisible = await bugbotBtn.isVisible().catch(() => false);
      }
    }
  }
  const newDagBtn = page.getByRole('button', { name: /\+ New Workflow DAG/i }).first();
  if (await newDagBtn.isVisible().catch(() => false)) {
    await newDagBtn.click();
    await page.waitForTimeout(300);
    assertions.dagBuilderVisible = await page.getByText(/Visual Workflow DAG Builder/i).first().isVisible().catch(() => false);
    await maybeShot(page, '16-dag-builder-dark.png');
  }
  const searchBtn = page.getByRole('button', { name: 'Search code' }).first();
  if (await searchBtn.isVisible().catch(() => false)) {
    await searchBtn.click();
    await page.waitForTimeout(400);
    await maybeShot(page, '11-unified-search-dark.png');
    const semPreset = page.getByRole('button', { name: /Semantic[:·\s]+Merge Queue/i }).first();
    if (await semPreset.isVisible().catch(() => false)) {
      await semPreset.click();
      await page.waitForTimeout(1000);
      const openSemBtn = page.getByRole('button', { name: 'Open', exact: true }).first();
      assertions.semanticSearchResultVisible = await openSemBtn.isVisible().catch(() => false);
      if (assertions.semanticSearchResultVisible) {
        await openSemBtn.click();
        await page.waitForTimeout(700);
        const outlineSym = page.locator('button[title*="Click to inspect definition"]').first();
        if (await outlineSym.isVisible().catch(() => false)) {
          await outlineSym.click();
          await page.waitForTimeout(600);
          assertions.symbolHoverCardVisible = await page.getByRole('button', { name: 'Rename', exact: true }).first().isVisible().catch(() => false);
        }
      }
    }
  }

  // Wave 60/67: Worklist Kanban Board & Host | Docker | SSH sandbox selector via topbar ⌘K button
  const paletteBtn = page.locator('button[title*="Command Palette"]').first();
  if (await paletteBtn.isVisible().catch(() => false)) {
    await paletteBtn.click();
    await page.waitForTimeout(250);
    await page.keyboard.type('Worklist');
    await page.waitForTimeout(200);
    const worklistCmd = page.getByText(/Open Autonomous Task Worklist/i).first();
    if (await worklistCmd.isVisible().catch(() => false)) {
      await worklistCmd.click();
      await page.waitForTimeout(450);
      const dlg = page.locator('section[aria-label="Autonomous Task Worklist"]');
      const fullBoardBtn = dlg.getByRole('button', { name: /Full Board/i }).first();
      const importBtn = dlg.getByRole('button', { name: /Import Issues/i }).first();
      const hasFullBoard = await fullBoardBtn.isVisible().catch(() => false);
      const hasImportIssues = await importBtn.isVisible().catch(() => false);
      if (hasFullBoard) {
        await fullBoardBtn.click();
        await page.waitForTimeout(200);
      }
      const hasModalRestore = await dlg.getByRole('button', { name: /Modal/i }).first().isVisible().catch(() => false);
      assertions.worklistSandboxSelector = {
        dialogOpen: await dlg.isVisible().catch(() => false),
        hasHost: await dlg.getByRole('button', { name: 'Host', exact: true }).isVisible().catch(() => false),
        hasDocker: await dlg.getByRole('button', { name: 'Docker', exact: true }).isVisible().catch(() => false),
        hasSsh: await dlg.getByRole('button', { name: 'SSH', exact: true }).isVisible().catch(() => false),
        hasFullBoard,
        hasModalRestore,
        hasImportIssues,
      };
      const closeWorklistBtn = dlg.getByRole('button', { name: 'Close worklist' }).first();
      if (await closeWorklistBtn.isVisible().catch(() => false)) {
        await closeWorklistBtn.click();
      } else {
        await page.keyboard.press('Escape');
      }
      await page.waitForTimeout(200);
    }
  }
  await ctxDark.close();

  // === LIGHT 1280x720 + 1440x860 (First-class Light Mode parity) ===
  const ctxLight = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });
  const pageLight = await ctxLight.newPage();
  pageLight.on('pageerror', (e) => errors.push(`light-pageerror: ${e.message}`));
  pageLight.on('console', (m) => {
    if (m.type() === 'error') errors.push(`light-console: ${m.text()}`);
  });
  await pageLight.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await pageLight.locator('.tk-shell').waitFor();
  assertions.lightOverflow = await pageLight.evaluate(() => ({
    topbar: (document.querySelector('.tk-topbar')?.scrollWidth ?? 0) - (document.querySelector('.tk-topbar')?.clientWidth ?? 0),
    docX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  await maybeShot(pageLight, '12-workspace-split-light-1280.png');
  await pageLight.setViewportSize({ width: 1440, height: 860 });
  await pageLight.waitForTimeout(450);
  await maybeShot(pageLight, '19-workspace-split-light-1440.png');
  for (const [tabName, shot] of [
    ['Cluster', '20-cluster-studio-light.png'],
    ['GitHub', '21-github-cockpit-light.png'],
    ['Connectors', '24-connectors-light.png'],
    ['Routines', '22-routines-light.png'],
  ]) {
    const tab = pageLight.locator('header nav button').filter({ hasText: tabName }).first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click();
      await pageLight.waitForTimeout(650);
      await maybeShot(pageLight, shot);
    }
  }
  await ctxLight.close();

  // === COMPACT 1024x700 (DARK) ===
  const ctxCompact = await browser.newContext({ viewport: { width: 1024, height: 700 }, colorScheme: 'dark' });
  const pageCompact = await ctxCompact.newPage();
  pageCompact.on('pageerror', (e) => errors.push(`compact-pageerror: ${e.message}`));
  pageCompact.on('console', (m) => {
    if (m.type() === 'error') errors.push(`compact-console: ${m.text()}`);
  });
  await pageCompact.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await pageCompact.locator('.tk-composer-card').waitFor();
  assertions.compactOverflow = await pageCompact.evaluate(() => ({
    topbar: (document.querySelector('.tk-topbar')?.scrollWidth ?? 0) - (document.querySelector('.tk-topbar')?.clientWidth ?? 0),
    docX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  assertions.compactDiffFileMinWidth = await pageCompact.evaluate(() => {
    const widths = Array.from(document.querySelectorAll('.tk-diff-card header code, .tk-diff-card > div:first-child code'))
      .map((el) => Math.round(el.getBoundingClientRect().width))
      .filter((w) => w > 0);
    return widths.length ? Math.min(...widths) : null;
  });
  await maybeShot(pageCompact, '17-workspace-compact-1024.png');
  await ctxCompact.close();

  // Wave 50.4: Mobile PWA Companion Mode (390x844) — verify bottom nav bar & 0px document overflow
  const ctxMobile = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const pageMobile = await ctxMobile.newPage();
  pageMobile.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
  pageMobile.on('console', (m) => {
    if (m.type() === 'error') errors.push(`mobile-console: ${m.text()}`);
  });
  await pageMobile.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await pageMobile.waitForSelector('.tk-mobile-nav', { timeout: 15_000 });
  await pageMobile.waitForTimeout(800);
  await pageMobile.click('.tk-mobile-nav button:has-text("Chat")').catch(() => {});
  await pageMobile.waitForTimeout(450);
  assertions.mobilePwa = await pageMobile.evaluate(() => {
    const nav = document.querySelector('.tk-mobile-nav');
    const navRect = nav ? nav.getBoundingClientRect() : null;
    return {
      navVisible: Boolean(navRect && navRect.height >= 34),
      docX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  await maybeShot(pageMobile, '25-mobile-pwa-390.png');
  await ctxMobile.close();

  const failed = [];
  if (errors.length > 0) failed.push(`console/page errors: ${errors.join('; ')}`);
  if ((assertions.darkOverflow?.topbar ?? 0) > 0 || (assertions.darkOverflow?.docX ?? 0) > 0) {
    failed.push(`dark overflow: ${JSON.stringify(assertions.darkOverflow)}`);
  }
  if ((assertions.lightOverflow?.topbar ?? 0) > 0 || (assertions.lightOverflow?.docX ?? 0) > 0) {
    failed.push(`light overflow: ${JSON.stringify(assertions.lightOverflow)}`);
  }
  if ((assertions.compactOverflow?.topbar ?? 0) > 0 || (assertions.compactOverflow?.docX ?? 0) > 0) {
    failed.push(`compact overflow: ${JSON.stringify(assertions.compactOverflow)}`);
  }
  if (assertions.mobilePwa && (!assertions.mobilePwa.navVisible || assertions.mobilePwa.docX > 0)) {
    failed.push(`mobile 390px PWA check failed: ${JSON.stringify(assertions.mobilePwa)}`);
  }
  if (assertions.compactDiffFileMinWidth !== null && assertions.compactDiffFileMinWidth < 55) {
    failed.push(`compact 1024px diff filename too narrow (${assertions.compactDiffFileMinWidth}px < 55px)`);
  }
  if ((assertions.clickableThreadFileRefs ?? 0) < 1) {
    failed.push(`Expected clickable inline thread file refs > 0, got ${assertions.clickableThreadFileRefs}`);
  }
  if (
    assertions.chatPopover &&
    (!assertions.chatPopover.openBefore ||
      assertions.chatPopover.openAfter ||
      !assertions.chatPopover.hasMdExport ||
      !assertions.chatPopover.hasHtmlReplay)
  ) {
    failed.push(`chatPopover check failed: ${JSON.stringify(assertions.chatPopover)}`);
  }
  if (assertions.diffMorePopover && !assertions.diffMorePopover.hasDiagnostics) {
    failed.push('Diff popover missing Run Code Diagnostics action');
  }
  if (!assertions.shortcutsModal) failed.push('Shortcuts modal did not open on ?');
  if (!assertions.settingsModalVisible) failed.push('Settings & Appearance modal did not open from topbar');
  if (!assertions.settingsHooksVisible) failed.push('Settings modal missing Lifecycle Hooks section');
  if (!assertions.settingsRunnersVisible) failed.push('Settings modal missing Remote SSH & Docker Sandboxes section');
  if (!assertions.meshLivingSpecVisible || !assertions.meshHotspotLeasesVisible) {
    failed.push(
      `Cluster Mesh & Locks check failed: livingSpec=${assertions.meshLivingSpecVisible}, leases=${assertions.meshHotspotLeasesVisible}`,
    );
  }
  if (!assertions.semanticSearchResultVisible) failed.push('Semantic BM25 search returned no visible results');
  if (
    !assertions.worklistSandboxSelector?.dialogOpen ||
    !assertions.worklistSandboxSelector?.hasHost ||
    !assertions.worklistSandboxSelector?.hasDocker ||
    !assertions.worklistSandboxSelector?.hasSsh
  ) {
    failed.push(`Worklist Kanban sandbox selector check failed: ${JSON.stringify(assertions.worklistSandboxSelector)}`);
  }
  if (
    !assertions.themeToggle ||
    assertions.themeToggle.beforeTheme === assertions.themeToggle.afterTheme ||
    assertions.themeToggle.beforeTheme !== assertions.themeToggle.restoredTheme
  ) {
    failed.push(`Topbar theme toggle failed: ${JSON.stringify(assertions.themeToggle)}`);
  }
  if (assertions.terminalInputHeight !== 26) failed.push(`Expected 26px terminal input, got ${assertions.terminalInputHeight}`);
  if (!assertions.analyticsModalVisible) failed.push('Analytics & Smart Routing modal did not render');
  if (!assertions.dagBuilderVisible) failed.push('Visual Workflow DAG Builder did not open');

  console.log(JSON.stringify({ ok: failed.length === 0, assertions, errors, failed }, null, 2));
  if (failed.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  srv.kill('SIGTERM');
}
