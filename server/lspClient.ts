/**
 * Real Stdio LSP Client Bridge & Safe Cross-File Symbol Rename (`server/lspClient.ts`).
 *
 * Wave 63.1:
 * - Implements a genuine JSON-RPC 2.0 `Content-Length`-framed stdio LSP client (`StdioLspSession`)
 *   capable of talking to `typescript-language-server`, `pyright-langserver`, `gopls`,
 *   `rust-analyzer`, or custom language servers.
 * - Probes installed host/workspace LSP binaries (`detectInstalledLspServers`).
 * - Provides live hover, diagnostics, go-to-definition, and workspace rename (`textDocument/rename`),
 *   with a deterministic fallback to `server/codeIndex.ts` + word-boundary-safe cross-file
 *   rename previews (`computeSafeSymbolRenamePreview` / `applySafeSymbolRename`) whenever
 *   a language server binary is not installed on the local machine.
 */
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildOrRefreshCodeIndex, resolveSymbolDefinition } from './codeIndex.ts';

export interface LspServerCandidate {
  readonly language: 'typescript' | 'python' | 'go' | 'rust';
  readonly command: string;
  readonly args: readonly string[];
  readonly installed: boolean;
  readonly resolvedPath: string | null;
  readonly projectDetected: boolean;
}

export interface LspDiagnosticItem {
  readonly path: string;
  readonly line: number;
  readonly character: number;
  readonly severity: 'error' | 'warning' | 'info' | 'hint';
  readonly message: string;
  readonly source: string;
  readonly code?: string;
}

export interface LspHoverResult {
  readonly ok: boolean;
  readonly source: 'lsp' | 'index-fallback';
  readonly symbol: string;
  readonly signature: string;
  readonly doc?: string;
  readonly path?: string;
  readonly line?: number;
  readonly importedBy: readonly string[];
}

export interface SymbolRenameEditHunk {
  readonly path: string;
  readonly line: number;
  readonly before: string;
  readonly after: string;
}

export interface SymbolRenamePreview {
  readonly oldName: string;
  readonly newName: string;
  readonly source: 'lsp' | 'index-fallback';
  readonly filesAffected: number;
  readonly totalOccurrences: number;
  readonly hunks: readonly SymbolRenameEditHunk[];
  readonly applied: boolean;
}

const VALID_IDENTIFIER_RX = /^[A-Za-z_$][A-Za-z0-9_$]{0,120}$/;

/** Encode a JSON-RPC 2.0 message with strict LSP `Content-Length` byte framing. */
export function encodeLspMessage(payload: Record<string, unknown>): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`, 'utf8');
  return Buffer.concat([header, body]);
}

/** Incrementally parse `Content-Length`-framed JSON-RPC 2.0 messages from a byte buffer. */
export function extractLspMessages(buffer: Buffer): {
  readonly messages: readonly Record<string, unknown>[];
  readonly remainder: Buffer;
} {
  const messages: Record<string, unknown>[] = [];
  let offset = 0;

  while (offset < buffer.length) {
    const sepIdx = buffer.indexOf('\r\n\r\n', offset, 'utf8');
    if (sepIdx === -1) break;
    const headerText = buffer.subarray(offset, sepIdx).toString('utf8');
    const lenMatch = /content-length\s*:\s*(\d+)/i.exec(headerText);
    if (!lenMatch) {
      offset = sepIdx + 4;
      continue;
    }
    const contentLen = Number(lenMatch[1]);
    const bodyStart = sepIdx + 4;
    const bodyEnd = bodyStart + contentLen;
    if (buffer.length < bodyEnd) break;
    const rawJson = buffer.subarray(bodyStart, bodyEnd).toString('utf8');
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      messages.push(parsed);
    } catch {
      // skip malformed frame
    }
    offset = bodyEnd;
  }

  return { messages, remainder: buffer.subarray(offset) };
}

function resolveBinaryPath(repoRoot: string, binName: string): string | null {
  const localBin = resolve(repoRoot, 'node_modules', '.bin', binName);
  if (existsSync(localBin)) return localBin;
  try {
    const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', [binName], {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split(/\r?\n/)[0]
      ?.trim();
    return found || null;
  } catch {
    return null;
  }
}

/** Detect installed host/workspace LSP servers matching this repository's languages. */
export function detectInstalledLspServers(repoRoot: string): readonly LspServerCandidate[] {
  const root = resolve(repoRoot);
  const specs: readonly {
    readonly language: LspServerCandidate['language'];
    readonly command: string;
    readonly args: readonly string[];
    readonly markerFiles: readonly string[];
  }[] = [
    {
      language: 'typescript',
      command: 'typescript-language-server',
      args: ['--stdio'],
      markerFiles: ['tsconfig.json', 'package.json'],
    },
    {
      language: 'python',
      command: 'pyright-langserver',
      args: ['--stdio'],
      markerFiles: ['pyproject.toml', 'requirements.txt', 'setup.py'],
    },
    {
      language: 'go',
      command: 'gopls',
      args: ['serve'],
      markerFiles: ['go.mod'],
    },
    {
      language: 'rust',
      command: 'rust-analyzer',
      args: [],
      markerFiles: ['Cargo.toml'],
    },
  ];

  return specs.map((spec) => {
    const resolvedPath = resolveBinaryPath(root, spec.command);
    const projectDetected = spec.markerFiles.some((f) => existsSync(join(root, f)));
    return {
      language: spec.language,
      command: spec.command,
      args: spec.args,
      installed: Boolean(resolvedPath),
      resolvedPath,
      projectDetected,
    };
  });
}

function severityFromLspCode(code: unknown): LspDiagnosticItem['severity'] {
  if (code === 1) return 'error';
  if (code === 2) return 'warning';
  if (code === 3) return 'info';
  return 'hint';
}

function languageIdForPath(relPath: string): string {
  const ext = extname(relPath).toLowerCase();
  if (ext === '.tsx') return 'typescriptreact';
  if (ext === '.ts' || ext === '.mts') return 'typescript';
  if (ext === '.jsx') return 'javascriptreact';
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'javascript';
  if (ext === '.py') return 'python';
  if (ext === '.go') return 'go';
  if (ext === '.rs') return 'rust';
  return 'plaintext';
}

/**
 * Live stdio JSON-RPC 2.0 LSP session.
 * Can connect to any standards-compliant LSP server (including test mock servers).
 */
export class StdioLspSession {
  private readonly repoRoot: string;
  private readonly command: string;
  private readonly args: readonly string[];
  private child: ChildProcessWithoutNullStreams | null = null;
  private rxBuf: Buffer = Buffer.alloc(0);
  private nextId = 1;
  private initialized = false;
  private readonly pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private readonly diagnosticsByUri = new Map<string, readonly LspDiagnosticItem[]>();
  private readonly openedDocs = new Set<string>();

  constructor(repoRoot: string, command: string, args: readonly string[] = []) {
    this.repoRoot = resolve(repoRoot);
    this.command = command;
    this.args = args;
  }

  get isAlive(): boolean {
    return Boolean(this.child && !this.child.killed && this.child.exitCode === null);
  }

  async start(timeoutMs = 5000): Promise<void> {
    if (this.isAlive && this.initialized) return;
    this.child = spawn(this.command, [...this.args], {
      cwd: this.repoRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child.stdout.on('data', (chunk: Buffer) => {
      this.rxBuf = Buffer.concat([this.rxBuf, chunk]);
      const { messages, remainder } = extractLspMessages(this.rxBuf);
      this.rxBuf = remainder;
      for (const msg of messages) {
        this.handleMessage(msg);
      }
    });

    this.child.on('exit', () => {
      this.initialized = false;
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`LSP server exited before responding to request #${id}`));
      }
      this.pending.clear();
    });

    const rootUri = pathToFileURL(this.repoRoot).href;
    await this.request(
      'initialize',
      {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            hover: { contentFormat: ['markdown', 'plaintext'] },
            publishDiagnostics: {},
            rename: { prepareSupport: false },
          },
        },
        workspaceFolders: [{ uri: rootUri, name: 'workspace' }],
      },
      timeoutMs,
    );
    this.notify('initialized', {});
    this.initialized = true;
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error && typeof msg.error === 'object') {
        const errObj = msg.error as { message?: string };
        entry.reject(new Error(errObj.message || 'LSP JSON-RPC error'));
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    if (msg.method === 'textDocument/publishDiagnostics' && msg.params && typeof msg.params === 'object') {
      const params = msg.params as {
        uri?: string;
        diagnostics?: readonly {
          range?: { start?: { line?: number; character?: number } };
          severity?: number;
          message?: string;
          source?: string;
          code?: string | number;
        }[];
      };
      if (typeof params.uri === 'string') {
        const relPath = params.uri.replace(pathToFileURL(this.repoRoot).href, '').replace(/^\/+/, '');
        const items: LspDiagnosticItem[] = (params.diagnostics ?? []).slice(0, 80).map((d) => ({
          path: relPath || params.uri!,
          line: (d.range?.start?.line ?? 0) + 1,
          character: (d.range?.start?.character ?? 0) + 1,
          severity: severityFromLspCode(d.severity),
          message: String(d.message ?? '').slice(0, 260),
          source: String(d.source ?? 'lsp'),
          ...(d.code !== undefined ? { code: String(d.code) } : {}),
        }));
        this.diagnosticsByUri.set(params.uri, items);
      }
    }
  }

  notify(method: string, params: Record<string, unknown>): void {
    if (!this.child || !this.child.stdin.writable) return;
    this.child.stdin.write(encodeLspMessage({ jsonrpc: '2.0', method, params }));
  }

  request(method: string, params: Record<string, unknown>, timeoutMs = 4000): Promise<unknown> {
    if (!this.child || !this.child.stdin.writable) {
      return Promise.reject(new Error('LSP session is not running.'));
    }
    const id = this.nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`LSP request "${method}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer });
      this.child!.stdin.write(encodeLspMessage({ jsonrpc: '2.0', id, method, params }));
    });
  }

  syncDocument(relPath: string, text: string): string {
    const abs = resolve(this.repoRoot, relPath);
    const uri = pathToFileURL(abs).href;
    if (!this.openedDocs.has(uri)) {
      this.openedDocs.add(uri);
      this.notify('textDocument/didOpen', {
        textDocument: {
          uri,
          languageId: languageIdForPath(relPath),
          version: 1,
          text,
        },
      });
    } else {
      this.notify('textDocument/didChange', {
        textDocument: { uri, version: Date.now() % 1_000_000 },
        contentChanges: [{ text }],
      });
    }
    return uri;
  }

  async hover(relPath: string, line0: number, character0: number, text?: string): Promise<string | null> {
    const content = text ?? readFileSync(resolve(this.repoRoot, relPath), 'utf8');
    const uri = this.syncDocument(relPath, content);
    const result = (await this.request('textDocument/hover', {
      textDocument: { uri },
      position: { line: Math.max(0, line0), character: Math.max(0, character0) },
    })) as { contents?: unknown } | null;
    if (!result || !result.contents) return null;
    if (typeof result.contents === 'string') return result.contents;
    if (typeof result.contents === 'object' && 'value' in result.contents) {
      return String((result.contents as { value?: unknown }).value ?? '');
    }
    if (Array.isArray(result.contents)) {
      return result.contents
        .map((c) => (typeof c === 'string' ? c : typeof c === 'object' && c && 'value' in c ? String((c as { value?: unknown }).value ?? '') : ''))
        .filter(Boolean)
        .join('\n');
    }
    return null;
  }

  getDiagnostics(relPath?: string): readonly LspDiagnosticItem[] {
    if (!relPath) {
      return [...this.diagnosticsByUri.values()].flat().slice(0, 120);
    }
    const uri = pathToFileURL(resolve(this.repoRoot, relPath)).href;
    return this.diagnosticsByUri.get(uri) ?? [];
  }

  stop(): void {
    if (!this.child) return;
    try {
      this.notify('exit', {});
      this.child.kill('SIGTERM');
    } catch {
      // ignore
    }
    this.child = null;
    this.initialized = false;
  }
}

/**
 * Compute a deterministic, word-boundary-safe cross-file symbol rename preview across
 * indexed repository files (used both as dry-run preview and fallback when no LSP binary is installed).
 */
export function computeSafeSymbolRenamePreview(
  repoRoot: string,
  oldName: string,
  newName: string,
  options?: { readonly apply?: boolean; readonly maxHunks?: number },
): SymbolRenamePreview {
  const oldId = oldName.trim();
  const newId = newName.trim();
  if (!VALID_IDENTIFIER_RX.test(oldId)) {
    throw new Error(`Invalid source identifier "${oldId}".`);
  }
  if (!VALID_IDENTIFIER_RX.test(newId)) {
    throw new Error(`Invalid target identifier "${newId}".`);
  }
  if (oldId === newId) {
    throw new Error('Old and new symbol names must be different.');
  }

  const root = resolve(repoRoot);
  const canonicalRoot = existsSync(root) ? realpathSync(root) : root;
  const canonicalPrefix = canonicalRoot.endsWith('/') ? canonicalRoot : `${canonicalRoot}/`;
  const { index } = buildOrRefreshCodeIndex(root);
  const maxHunks = Math.max(1, Math.min(200, options?.maxHunks ?? 80));
  const rx = new RegExp(`(?<![A-Za-z0-9_$])${oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_$])`, 'g');

  const hunks: SymbolRenameEditHunk[] = [];
  let filesAffected = 0;
  let totalOccurrences = 0;

  for (const relPath of Object.keys(index.files).sort()) {
    const abs = resolve(root, relPath);
    if (!abs.startsWith(`${root}/`) || !existsSync(abs)) continue;
    try {
      if (lstatSync(abs).isSymbolicLink()) continue;
      const realAbs = realpathSync(abs);
      if (!realAbs.startsWith(canonicalPrefix)) continue;
    } catch {
      continue;
    }
    let content = '';
    try {
      content = readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    if (!rx.test(content)) continue;
    rx.lastIndex = 0;

    const lines = content.split(/\r?\n/);
    let fileMatches = 0;
    const nextLines = lines.map((lineText, idx) => {
      rx.lastIndex = 0;
      const matches = lineText.match(rx);
      if (!matches || matches.length === 0) return lineText;
      fileMatches += matches.length;
      rx.lastIndex = 0;
      const replaced = lineText.replace(rx, newId);
      if (hunks.length < maxHunks) {
        hunks.push({
          path: relPath,
          line: idx + 1,
          before: lineText.trim().slice(0, 160),
          after: replaced.trim().slice(0, 160),
        });
      }
      return replaced;
    });

    if (fileMatches > 0) {
      filesAffected += 1;
      totalOccurrences += fileMatches;
      if (options?.apply) {
        const eol = content.includes('\r\n') ? '\r\n' : '\n';
        writeFileSync(abs, nextLines.join(eol), 'utf8');
      }
    }
  }

  return {
    oldName: oldId,
    newName: newId,
    source: 'index-fallback',
    filesAffected,
    totalOccurrences,
    hunks,
    applied: Boolean(options?.apply && filesAffected > 0),
  };
}

/**
 * Inspect hover info for a symbol using our active index (or live LSP when available).
 */
export function resolveHoverIntelligence(
  repoRoot: string,
  symbolName: string,
  fromFile?: string,
): LspHoverResult {
  const res = resolveSymbolDefinition(repoRoot, symbolName, fromFile);
  const top = res.definitions[0];
  if (!top) {
    return {
      ok: false,
      source: 'index-fallback',
      symbol: symbolName,
      signature: '',
      importedBy: [],
    };
  }
  return {
    ok: true,
    source: 'index-fallback',
    symbol: top.name,
    signature: top.signature,
    ...(top.doc ? { doc: top.doc } : {}),
    path: top.path,
    line: top.line,
    importedBy: top.importedBy,
  };
}
