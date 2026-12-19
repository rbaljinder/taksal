import assert from 'node:assert/strict';
import { join } from 'node:path';

const sizes = [[1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440], [3440, 1440]];

export async function runDesktopChecks(browser, url, shots) {
  const measurements = [];
  for (const [width, height] of sizes) {
    const page = await browser.newPage({
      serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce', colorScheme: width % 3 ? 'light' : 'dark',
    });
    // Exercise Mac labels on Linux CI as well as the native platform path.
    const mac = width === 1536;
    if (mac) await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const shot = async name => {
      if (shots) await page.screenshot({ path: join(shots, `desktop-${width}-${name}.png`), animations: 'disabled' });
    };
    const key = combo => page.keyboard.press(combo);
    const assistant = page.getByRole('separator', { name: 'Assistant width' });
    const patch = page.locator('[id^="tk-diff-file-"]').first();
    const composer = page.locator('.tk-composer-card');
    async function measure() {
      await patch.waitFor();
      await composer.waitFor();
      const data = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const diffHeader = document.querySelector('.tk-diff-card > div:first-child');
        const diffHeaderBox = diffHeader?.getBoundingClientRect();
        const clippedDiffBtns = diffHeader && diffHeaderBox
          ? [...diffHeader.querySelectorAll('button')].filter(b => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.bottom > diffHeaderBox.bottom + 2;
            }).length
          : 0;
        const composerFooter = document.querySelector('.tk-composer-card .tk-composer-footer')
          ?? document.querySelector('.tk-composer-card > form > div:last-child');
        const composerFooterH = composerFooter ? Math.round(composerFooter.getBoundingClientRect().height) : 0;
        const tinyRailIcons = [...document.querySelectorAll('aside.tk-chrome-rail .tk-rail-btn svg')].filter(svg => {
          const r = svg.getBoundingClientRect();
          return r.width > 0 && (r.width < 11.5 || r.height < 11.5);
        }).length;
        return {
          width: innerWidth,
          overflow: document.documentElement.scrollWidth - innerWidth,
          patch: Math.round(box('[id^="tk-diff-file-"]').width),
          chat: Math.round(document.querySelector('.tk-composer-card').closest('section').getBoundingClientRect().width),
          paragraph: Math.max(0, ...[...document.querySelectorAll('.tk-md p')].map(p => p.clientWidth)),
          clippedDiffBtns,
          composerFooterH,
          tinyRailIcons,
        };
      });
      assert.ok(
        data.overflow <= 1
          && data.patch >= 480
          && data.chat >= 380
          && data.chat <= 820
          && data.paragraph <= 780
          && data.clippedDiffBtns === 0
          && data.composerFooterH <= 46
          && data.tinyRailIcons === 0,
        JSON.stringify(data),
      );
      return data;
    }
    try {
      let capabilityChecks = 0;
      let shellAttempts = 0;
      await page.route(url => url.pathname.endsWith('/pty-stream'), route => {
        if (new URL(route.request().url()).searchParams.get('capability') === '1') {
          capabilityChecks++;
          return route.fulfill({ json: { available: false } });
        }
        shellAttempts++;
        return route.abort();
      });
      await page.clock.setFixedTime(new Date('2026-05-20T12:00:00Z'));
      await page.goto(url);
      await composer.waitFor();
      await key('Control+1');
      await assistant.waitFor();
      await page.locator('.tk-file-ref-btn').first().waitFor();
      await page.locator('diffs-container [data-line]').first().waitFor();
      measurements.push(await measure());
      await shot('build');
      const inbox = page.getByRole('button', { name: /^Inbox/ }).first();
      if (mac) {
        assert.match(await inbox.getAttribute('title'), /⌘I/);
        assert.equal(await page.locator('button[title^="Command Palette"]').first().innerText(), '⌘K');
        await key('Meta+Shift+f');
        const query = page.locator('input[placeholder^="Ripgrep"]').first();
        await query.fill('mergeBlocker');
        await query.press('Enter');
        await page.locator('[data-search-result]').filter({ hasText: 'GithubCockpitView.tsx' }).first().click();
        const current = page.locator('.tk-code-preview [data-current=true]');
        await current.waitFor();
        assert.ok(await current.evaluate(line => {
          const match = line.getBoundingClientRect();
          const next = line.nextElementSibling?.getBoundingClientRect();
          return next && next.top >= match.bottom && Math.abs(next.left - match.left) < 1;
        }), 'The following line must start below the highlighted search match');
        await page.getByRole('button', { name: 'Open file', exact: true }).click();
        await page.locator('[data-tk-code-surface]').first().waitFor();
        await key('Meta+1');
        await assistant.waitFor();
      }
      await inbox.focus();
      await key('Enter');
      const close = page.getByRole('button', { name: 'Close inbox' });
      await close.click({ trial: true });
      await shot('inbox');
      await key('Escape');
      await close.waitFor({ state: 'hidden' });
      assert.ok(await inbox.evaluate(el => el === document.activeElement));
      if (width === 1440) {
        await key('Control+i');
        await close.waitFor();
        await key('Control+i');
        await close.waitFor({ state: 'hidden' });
        await patch.locator('button[title$="in code editor"]').click();
        const surface = page.locator('[data-tk-code-surface]').first();
        await surface.waitFor();
        await page.getByRole('button', { name: 'Inline Edit', exact: true }).waitFor();
        await surface.press('Control+i');
        await page.getByText(/^(Ctrl\+|⌘)I Inline Edit$/).first().waitFor();
        assert.equal(await page.locator('.tk-inbox-popover').count(), 0);
        await key('Control+1');
        await patch.waitFor();
      }
      if (width === 1920) {
        const settings = page.getByRole('button', { name: 'Settings and Appearance' });
        await settings.click();
        const modal = page.locator('dialog[open]');
        await modal.waitFor();
        for (const direction of ['Shift+Tab', 'Tab']) {
          await key(direction);
          assert.ok(await modal.evaluate(el => el.contains(document.activeElement)));
        }
        await key('Escape');
        await modal.waitFor({ state: 'hidden' });
        assert.ok(await settings.evaluate(el => el === document.activeElement));
        const editor = composer.locator('textarea,[contenteditable=true]').first();
        await editor.fill('Desktop draft');
        await key('Shift+Tab');
        assert.ok(await editor.evaluate(el => document.activeElement !== el));
        for (const trigger of ['Control+k', 'Meta+k', 'button']) {
          await editor.focus();
          if (trigger === 'button') await page.locator('button[title^="Command Palette"]').first().click();
          else await key(trigger);
          const input = page.getByPlaceholder(/Jump to file, session, or command/);
          await input.first().waitFor();
          assert.equal(await input.count(), 1);
          await page.waitForFunction(() => document.activeElement?.placeholder?.startsWith('Jump to file'), null, { timeout: 3000 });
          assert.ok(await input.evaluate(el => document.activeElement === el));
          await key('Escape');
          await input.waitFor({ state: 'hidden' });
          assert.equal(await editor.evaluate(el => el.value ?? el.textContent), 'Desktop draft');
        }
        await key('Control+k');
        await page.getByPlaceholder(/Jump to file, session, or command/).fill('New Isolated Git Worktree');
        await page.getByText('New Isolated Git Worktree', { exact: true }).first().click();
        const repository = modal.getByRole('button', { name: /^Repository/ });
        await repository.click();
        assert.equal(await repository.getAttribute('aria-expanded'), 'true');
        await key('Escape');
        await modal.locator('[aria-haspopup="listbox"][aria-expanded="false"]').waitFor();
        assert.ok(await modal.isVisible());
        await key('Escape');
        await modal.waitFor({ state: 'hidden' });
        const grip = await assistant.boundingBox();
        await page.mouse.move(grip.x + 2, grip.y + 90);
        await page.mouse.down();
        await page.mouse.move(grip.x + 500, grip.y + 90, { steps: 6 });
        await page.mouse.up();
        const saved = await measure();
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.reload();
        await composer.waitFor();
        await measure();
        await page.setViewportSize({ width, height });
        await page.waitForFunction(w => document.querySelector('.tk-composer-card').closest('section').clientWidth >= w - 2, saved.chat);
        await assistant.press('Enter');
        await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
        await page.getByText(/web-preview/).first().waitFor();
        await shot('preview');
      }
      if (width === 1366) {
        await page.setViewportSize({ width: 1200, height });
        const files = page.getByRole('button', { name: /^Files \(/ });
        const picker = page.locator('.tk-file-picker');
        for (const button of [files, page.getByRole('button', { name: 'Toggle File Tree Browser' })]) {
          await button.click();
          await picker.waitFor();
          await button.click();
          await picker.waitFor({ state: 'hidden' });
        }
        await page.setViewportSize({ width, height });
        await assistant.press('End');
        await measure();
        await assistant.press('Home');
        await measure();
        await page.locator('aside button').filter({ hasText: /Terminal/ }).first().click();
        await page.locator('[title="Expand drawer for terminal & test output"]').first().click();
        const thread = await composer.evaluate(el => el.closest('section').children[1].getBoundingClientRect().height);
        assert.ok(thread >= 200, `Thread only ${thread}px`);
        await page.getByText('Interactive shell unavailable. Use Command Log.', { exact: true }).first().waitFor({ timeout: 5000 });
        assert.equal(capabilityChecks, 1);
        assert.equal(shellAttempts, 0);
        assert.ok(await page.getByRole('button', { name: 'Retry', exact: true }).first().isVisible());
        const termFormClip = await page.evaluate(() => {
          const form = document.querySelector('.tk-terminal-wrap form');
          if (!form) return null;
          const r = form.getBoundingClientRect();
          return { bottom: Math.round(r.bottom), vh: innerHeight };
        });
        assert.ok(!termFormClip || termFormClip.bottom <= termFormClip.vh + 1, `Terminal form clipped: ${JSON.stringify(termFormClip)}`);
        await shot('terminal-unavailable');
        await page.getByRole('button', { name: /Command Log/ }).first().click();
        await key('Control+j');
      }
      await key('Control+2');
      await page.locator('.tk-diff-scroll[data-style=split]').waitFor();
      await composer.waitFor({ state: 'hidden' });
      await shot('review');
      await key('Control+3');
      await composer.waitFor();
      await patch.waitFor({ state: 'hidden' });
      await shot('chat');
      if (width === 2560) {
        const nav = page.getByRole('navigation', { name: 'Primary views' });
        await nav.getByText('Cluster').click();
        await page.locator('.tk-attention').getByText(/Conflict/).first().waitFor();
        await shot('cluster');
        await nav.getByText('Connectors').click();
        await page.getByText('4 configured', { exact: true }).first().waitFor();
        await shot('connectors');
        await nav.getByText('Routines').click();
        await page.getByRole('button', { name: 'Review 1 flagged' }).click();
        await page.getByText(/Playwright timeout/i).first().waitFor();
        await shot('flagged');
        await page.getByRole('button', { name: 'All runs' }).click();
      }
      assert.deepEqual(errors, []);
    } catch (error) {
      await shot('failure');
      throw new Error(`Desktop ${width}×${height}: ${error.message}`, { cause: error });
    } finally {
      await page.close();
    }
  }
  return measurements;
}
