/**
 * Wave 60 + Server-Side `libghostty-vt` Verification Suite (`tests/wave60-libghostty-kanban-dompicker.test.ts`):
 * - Server-side `libghostty-vt` WASM terminal multiplexer inside `server/ptyManager.ts`:
 *   verifies real Ghostty VT100 parsing, ANSI-free `getPtyScreenSnapshot()` plain text,
 *   resize reflow, and canonical `vt()` reconnect snapshots.
 * - Wave 60.2: Interactive Preview DOM Element Picker (`injectDomPickerIntoHtml`,
 *   `parseDomPickMessage`, `buildPickedElementPrompt`).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildPickedElementPrompt,
  injectDomPickerIntoHtml,
  parseDomPickMessage,
  TAKSAL_DOM_PICK_EVENT,
} from '../pages/workbench/previewDomPicker.ts';
import {
  closeAllWorkspacePtySessions,
  createOrAttachPtySession,
  getPtyEngineInfo,
  getPtyScreenSnapshot,
  resizePtySession,
  subscribePtySession,
  writePtyInput,
} from '../server/ptyManager.ts';

test('Wave 60 (libghostty-vt): server-side Ghostty VT engine parses PTY ANSI output and returns clean screen snapshots', async () => {
  const info = getPtyEngineInfo();
  assert.equal(info.ptyAvailable, true);
  assert.equal(info.vtEngine, 'libghostty-vt');
  assert.ok(info.vtVersion, 'Expected non-empty libghostty-vt version');

  const dir = mkdtempSync(join(tmpdir(), 'taksal-w60-ghostty-'));
  const wsId = 9860;
  try {
    const opened = createOrAttachPtySession({
      workspaceId: wsId,
      tabId: 'ghostty-1',
      label: 'Ghostty Shell',
      cwd: dir,
      cols: 100,
      rows: 24,
    });
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.equal(opened.session.vtEngine, 'libghostty-vt');

    writePtyInput(wsId, 'ghostty-1', 'printf "\\033[32mGHOSTTY_VT_OK\\033[0m\\r\\n"\r');

    let snapText = '';
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const snap = getPtyScreenSnapshot(wsId, 'ghostty-1');
      if (snap.ok && snap.text.includes('GHOSTTY_VT_OK')) {
        snapText = snap.text;
        assert.equal(snap.vtEngine, 'libghostty-vt');
        assert.equal(snap.activeScreen, 'primary');
        assert.equal(snap.cols, 100);
        assert.equal(snap.rows, 24);
        break;
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    assert.match(snapText, /GHOSTTY_VT_OK/);
    // Ensure ANSI escape codes were cleanly stripped/parsed by libghostty-vt
    assert.doesNotMatch(snapText, /\x1b\[32m/);

    // Verify resize reflow updates libghostty-vt dimensions cleanly
    const resized = resizePtySession(wsId, 'ghostty-1', 120, 32);
    assert.equal(resized.ok, true);
    const snapAfterResize = getPtyScreenSnapshot(wsId, 'ghostty-1');
    assert.equal(snapAfterResize.ok, true);
    if (snapAfterResize.ok) {
      assert.equal(snapAfterResize.cols, 120);
      assert.equal(snapAfterResize.rows, 32);
    }

    // Verify late subscriber receives `ready` with `vtEngine: 'libghostty-vt'` and canonical replay
    let gotEngine: string | undefined;
    let replayed = '';
    const unsub = subscribePtySession(wsId, 'ghostty-1', (ev) => {
      if (ev.type === 'ready') gotEngine = ev.vtEngine;
      if (ev.type === 'data' && ev.data) replayed += ev.data;
    });
    unsub();
    assert.equal(gotEngine, 'libghostty-vt');
    assert.match(replayed, /GHOSTTY_VT_OK/);
  } finally {
    closeAllWorkspacePtySessions(wsId);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 60.2: Preview DOM Element Picker injects safely, validates postMessage payloads, and builds edit prompts', () => {
  const html = '<!doctype html><html><body><main><button id="cta" data-testid="buy-btn">Upgrade</button></main></body></html>';
  const injected = injectDomPickerIntoHtml(html);
  assert.match(injected, /data-taksal-dom-picker="true"/);
  assert.ok(injected.indexOf('data-taksal-dom-picker="true"') < injected.lastIndexOf('</body>'));
  // Idempotent on second call
  assert.equal(injectDomPickerIntoHtml(injected), injected);

  // Rejects unrelated or malformed messages
  assert.equal(parseDomPickMessage(null), null);
  assert.equal(parseDomPickMessage({ type: 'other', element: {} }), null);
  assert.equal(parseDomPickMessage({ type: TAKSAL_DOM_PICK_EVENT, element: { selector: '' } }), null);

  // Accepts valid pick payload and filters non-data attributes
  const parsed = parseDomPickMessage({
    type: TAKSAL_DOM_PICK_EVENT,
    element: {
      selector: '#cta',
      tagName: 'BUTTON',
      id: 'cta',
      classes: ['btn', 'btn-primary'],
      text: 'Upgrade',
      dataAttrs: { 'data-testid': 'buy-btn', onclick: 'evil()' },
      rect: { width: 124.4, height: 36.2 },
      computedStyles: {
        display: 'inline-flex',
        fontSize: '14px',
        color: 'rgb(255, 255, 255)',
        backgroundColor: 'rgb(37, 99, 235)',
        padding: '8px 16px',
      },
    },
  });
  assert.ok(parsed);
  assert.equal(parsed.tagName, 'button');
  assert.equal(parsed.rect.width, 124);
  assert.deepEqual(parsed.dataAttrs, { 'data-testid': 'buy-btn' });

  const prompt = buildPickedElementPrompt(parsed, {
    url: 'http://127.0.0.1:3000/pricing',
    consoleErrors: ['TypeError: cannot read properties of undefined'],
  });
  assert.match(prompt, /#cta/);
  assert.match(prompt, /124×36px/);
  assert.match(prompt, /data-testid="buy-btn"/);
  assert.match(prompt, /TypeError: cannot read properties of undefined/);
});
