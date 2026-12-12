/**
 * Wave 63 Regression Tests:
 * - Real JSON-RPC 2.0 `Content-Length` stdio LSP session (`StdioLspSession`) against a live child-process mock LSP server
 * - `detectInstalledLspServers` project/binary probing
 * - Word-boundary-safe cross-file symbol rename preview & apply (`computeSafeSymbolRenamePreview`)
 * - Fast-tier symbol-aware & structural inline Tab completion (`suggestInlineTabCompletion`)
 * - Headless CLI parity (`taksal lsp status`, `taksal lsp rename`)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { suggestInlineTabCompletion } from '../server/inlineComplete.ts';
import {
  computeSafeSymbolRenamePreview,
  detectInstalledLspServers,
  encodeLspMessage,
  extractLspMessages,
  StdioLspSession,
} from '../server/lspClient.ts';

function createFixtureRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w63-'));
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'w63-fixture', version: '1.0.0' }), 'utf8');
  writeFileSync(
    join(dir, 'src/math.ts'),
    `/** Compute subtotal before tax. */
export function computeOrderTotal(price: number, qty: number): number {
  return price * qty;
}

export function computeOrderTotalWithTax(price: number, qty: number): number {
  return Math.round(computeOrderTotal(price, qty) * 1.1);
}
`,
    'utf8',
  );
  writeFileSync(
    join(dir, 'src/cart.ts'),
    `import { computeOrderTotal } from './math.ts';

export function checkoutCart(): number {
  return computeOrderTotal(50, 2);
}
`,
    'utf8',
  );
  return dir;
}

test('Wave 63.1: StdioLspSession JSON-RPC framing, initialize handshake, hover & live publishDiagnostics', async () => {
  const repo = createFixtureRepo();
  const mockLspScript = join(repo, 'mock-lsp.mjs');
  writeFileSync(
    mockLspScript,
    `let buf = Buffer.alloc(0);
function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  process.stdout.write(Buffer.concat([Buffer.from('Content-Length: ' + body.byteLength + '\\r\\n\\r\\n', 'utf8'), body]));
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const sep = buf.indexOf('\\r\\n\\r\\n');
    if (sep === -1) break;
    const hdr = buf.subarray(0, sep).toString('utf8');
    const m = /content-length:\\s*(\\d+)/i.exec(hdr);
    if (!m) break;
    const len = Number(m[1]);
    if (buf.length < sep + 4 + len) break;
    const msg = JSON.parse(buf.subarray(sep + 4, sep + 4 + len).toString('utf8'));
    buf = buf.subarray(sep + 4 + len);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { hoverProvider: true } } });
    } else if (msg.method === 'textDocument/didOpen') {
      send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: msg.params.textDocument.uri,
          diagnostics: [{ range: { start: { line: 2, character: 4 } }, severity: 2, message: 'Unused local variable', source: 'mock-ts' }],
        },
      });
    } else if (msg.method === 'textDocument/hover') {
      send({ jsonrpc: '2.0', id: msg.id, result: { contents: { kind: 'markdown', value: 'function computeOrderTotal(price: number, qty: number): number' } } });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`,
    'utf8',
  );

  // Verify framing round-trip directly
  const encoded = Buffer.concat([
    encodeLspMessage({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    encodeLspMessage({ jsonrpc: '2.0', id: 2, method: 'pong' }),
  ]);
  const parsed = extractLspMessages(encoded);
  assert.equal(parsed.messages.length, 2);
  assert.equal(parsed.remainder.length, 0);

  const session = new StdioLspSession(repo, process.execPath, [mockLspScript]);
  try {
    await session.start(4000);
    assert.equal(session.isAlive, true);
    const hover = await session.hover('src/math.ts', 1, 18);
    assert.match(hover ?? '', /computeOrderTotal\(price: number, qty: number\): number/);
    // Allow publishDiagnostics notification to arrive
    await new Promise((r) => setTimeout(r, 120));
    const diags = session.getDiagnostics('src/math.ts');
    assert.equal(diags.length, 1);
    assert.equal(diags[0]!.severity, 'warning');
    assert.equal(diags[0]!.line, 3);
    assert.match(diags[0]!.message, /Unused local variable/);
  } finally {
    session.stop();
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 63.2: Word-boundary-safe cross-file symbol rename preview & apply preserves longer identifiers', () => {
  const repo = createFixtureRepo();
  try {
    const preview = computeSafeSymbolRenamePreview(repo, 'computeOrderTotal', 'calculateSubtotal', { apply: false });
    assert.equal(preview.applied, false);
    assert.equal(preview.filesAffected, 2);
    assert.equal(preview.totalOccurrences, 4);

    // Apply rename and verify `computeOrderTotalWithTax` was NOT corrupted
    const applied = computeSafeSymbolRenamePreview(repo, 'computeOrderTotal', 'calculateSubtotal', { apply: true });
    assert.equal(applied.applied, true);
    const mathSrc = readFileSync(join(repo, 'src/math.ts'), 'utf8');
    const cartSrc = readFileSync(join(repo, 'src/cart.ts'), 'utf8');
    assert.match(mathSrc, /export function calculateSubtotal\(/);
    assert.match(mathSrc, /export function computeOrderTotalWithTax\(/);
    assert.match(cartSrc, /import \{ calculateSubtotal \} from '\.\/math\.ts';/);

    const detected = detectInstalledLspServers(repo);
    assert.ok(detected.some((s) => s.language === 'typescript' && s.projectDetected === true));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 63.3: Fast-tier inline Tab completion resolves indexed symbols & structural blocks', () => {
  const repo = createFixtureRepo();
  try {
    const code = `import { computeOrderTotal } from './math.ts';\nconst x = computeOrd`;
    const symComp = suggestInlineTabCompletion({
      repoRoot: repo,
      filePath: 'src/cart.ts',
      content: code,
      cursorOffset: code.length,
    });
    assert.equal(symComp.ok, true);
    assert.equal(symComp.source, 'symbol-index');
    assert.equal(symComp.insertText, 'erTotal()');

    const jsdoc = `/**`;
    const docComp = suggestInlineTabCompletion({
      repoRoot: repo,
      filePath: 'src/cart.ts',
      content: jsdoc,
      cursorOffset: jsdoc.length,
    });
    assert.equal(docComp.ok, true);
    assert.match(docComp.insertText, /\*\//);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 63.4: taksal lsp CLI parity (status + rename preview --json)', () => {
  const repo = createFixtureRepo();
  const binPath = resolve('bin/taksal.mjs');
  try {
    const statusRaw = execFileSync(process.execPath, [binPath, 'lsp', 'status', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const status = JSON.parse(statusRaw) as { servers: { language: string }[] };
    assert.ok(status.servers.length >= 4);

    const renameRaw = execFileSync(
      process.execPath,
      [binPath, 'lsp', 'rename', 'computeOrderTotal', 'calcSub', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const rename = JSON.parse(renameRaw) as { filesAffected: number; totalOccurrences: number; applied: boolean };
    assert.equal(rename.applied, false);
    assert.equal(rename.filesAffected, 2);
    assert.equal(rename.totalOccurrences, 4);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
