/**
 * Persistent Interactive PTY Terminal Manager with Server-Side `libghostty-vt` (`server/ptyManager.ts`).
 *
 * Wave 58 + Wave 60 (`libghostty-vt` multiplexer upgrade):
 * - Spawns real pseudo-TTY (`node-pty`) interactive shell sessions per `(workspaceId, tabId)`
 *   locked inside the Git worktree with zero-secret `buildSafeChildEnv`.
 * - Runs **server-side `libghostty-vt` (WASM via `libghostty-vt-node`)** so the Node server owns
 *   the canonical VT100 terminal screen grid, cursor position, alternate screen state, and reflowed
 *   scrollback:
 *   1. Reconnecting or switching tabs replays `vt.vt()` (exact minimal VT snapshot, zero TUI flicker).
 *   2. Coding agents & UI can inspect `vt.text({ trim: true, unwrap: true })` programmatically
 *      (ANSI-free canonical screen state — zero browser CSP / WASM friction).
 * - Gracefully degrades to bounded raw scrollback if `libghostty-vt-node` is unavailable.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { buildSafeChildEnv } from '@mistriwork/acp';

interface NativePtyProcess {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(cb: (data: string) => void): { dispose(): void } | void;
  onExit(cb: (ev: { exitCode: number; signal?: number }) => void): { dispose(): void } | void;
}

interface NativePtyModule {
  spawn(
    file: string,
    args: string[] | string,
    options: {
      name?: string;
      cols?: number;
      rows?: number;
      cwd?: string;
      env?: Record<string, string | undefined>;
    },
  ): NativePtyProcess;
}

interface GhosttyVtTerminal {
  feed(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  reset(): void;
  readonly cols: number;
  readonly rows: number;
  readonly cursor: { readonly x: number; readonly y: number; readonly visible: boolean };
  readonly title: string;
  readonly pwd: string;
  readonly activeScreen: 'primary' | 'alternate';
  readonly scrollbackRows: number;
  readonly totalRows: number;
  text(options?: { readonly trim?: boolean; readonly unwrap?: boolean }): string;
  vt(options?: { readonly trim?: boolean; readonly unwrap?: boolean }): string;
  dispose(): void;
  readonly isDisposed: boolean;
}

interface GhosttyVtModule {
  readonly Terminal: new (options?: {
    readonly cols?: number;
    readonly rows?: number;
    readonly scrollbackMaxLines?: number;
  }) => GhosttyVtTerminal;
  readonly libghosttyVersion: () => string;
}

export interface PtyStreamEvent {
  readonly type: 'ready' | 'data' | 'exit';
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label?: string;
  readonly pid?: number;
  readonly cols?: number;
  readonly rows?: number;
  readonly vtEngine?: 'libghostty-vt' | 'raw';
  readonly vtVersion?: string | null;
  readonly previousSnapshot?: string | null;
  readonly data?: string;
  readonly exitCode?: number;
}

export interface PtyTabSummary {
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label: string;
  readonly pid: number;
  readonly cols: number;
  readonly rows: number;
  readonly alive: boolean;
  readonly exitCode: number | null;
  readonly vtEngine: 'libghostty-vt' | 'raw';
  readonly title: string;
  readonly activeScreen: 'primary' | 'alternate';
  readonly createdAt: string;
  readonly lastActivityAt: string;
}

export interface PtyScreenSnapshot {
  readonly ok: true;
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label: string;
  readonly alive: boolean;
  readonly exitCode: number | null;
  readonly vtEngine: 'libghostty-vt' | 'raw';
  readonly vtVersion: string | null;
  readonly cols: number;
  readonly rows: number;
  readonly cursor: { readonly x: number; readonly y: number; readonly visible: boolean };
  readonly activeScreen: 'primary' | 'alternate';
  readonly title: string;
  readonly pwd: string;
  readonly scrollbackRows: number;
  readonly text: string;
}

type PtyListener = (ev: PtyStreamEvent) => void;

interface ActivePtySession {
  readonly key: string;
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label: string;
  readonly cwd: string;
  cols: number;
  rows: number;
  readonly proc: NativePtyProcess;
  readonly vt: GhosttyVtTerminal | null;
  readonly vtEngine: 'libghostty-vt' | 'raw';
  readonly vtVersion: string | null;
  readonly createdAt: string;
  lastActivityAt: number;
  alive: boolean;
  exitCode: number | null;
  scrollback: string;
  previousSnapshot: string | null;
  readonly subscribers: Set<PtyListener>;
}

const MAX_TABS_PER_WORKSPACE = 6;
const MAX_TOTAL_PTY_SESSIONS = 32;
const MAX_SCROLLBACK_CHARS = 128_000;
const MAX_INPUT_BYTES = 16_384;
const IDLE_TTL_MS = 30 * 60 * 1000;

let cachedPtyMod: NativePtyModule | null | undefined;
let cachedGhosttyMod: GhosttyVtModule | null | undefined;
const sessions = new Map<string, ActivePtySession>();

function loadNodePty(): NativePtyModule | null {
  if (cachedPtyMod !== undefined) return cachedPtyMod;
  try {
    const req = createRequire(import.meta.url);
    const mod = req('node-pty') as NativePtyModule;
    cachedPtyMod = typeof mod?.spawn === 'function' ? mod : null;
  } catch {
    cachedPtyMod = null;
  }
  return cachedPtyMod;
}

function loadGhosttyVt(): GhosttyVtModule | null {
  if (cachedGhosttyMod !== undefined) return cachedGhosttyMod;
  try {
    const req = createRequire(import.meta.url);
    // Indirect package name so bundlers keep `libghostty-vt-node` as an external runtime import
    // (preserves its relative `../wasm/ghostty-vt.wasm` resolution inside node_modules).
    const pkg = 'libghostty-vt-node';
    const mod = req(pkg) as GhosttyVtModule;
    cachedGhosttyMod = typeof mod?.Terminal === 'function' ? mod : null;
  } catch {
    cachedGhosttyMod = null;
  }
  return cachedGhosttyMod;
}

export function isPtyAvailable(): boolean {
  return loadNodePty() !== null;
}

export function getPtyEngineInfo(): {
  readonly ptyAvailable: boolean;
  readonly vtEngine: 'libghostty-vt' | 'raw';
  readonly vtVersion: string | null;
} {
  const ghostty = loadGhosttyVt();
  let vtVersion: string | null = null;
  if (ghostty) {
    try {
      vtVersion = ghostty.libghosttyVersion();
    } catch {
      vtVersion = null;
    }
  }
  return {
    ptyAvailable: isPtyAvailable(),
    vtEngine: ghostty ? 'libghostty-vt' : 'raw',
    vtVersion,
  };
}

export function sanitizePtyTabId(raw?: string | null): string {
  const clean = String(raw ?? 'shell-1')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
  return clean || 'shell-1';
}

function clampDim(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

function makeKey(workspaceId: number, tabId: string): string {
  return `${workspaceId}:${sanitizePtyTabId(tabId)}`;
}

function resolveDefaultShell(): string {
  if (process.platform === 'win32') return 'powershell.exe';
  const candidates = [process.env.SHELL, '/bin/bash', '/bin/sh'].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0,
  );
  for (const sh of candidates) {
    if (existsSync(sh)) return sh;
  }
  return '/bin/sh';
}

function emitEvent(session: ActivePtySession, ev: PtyStreamEvent): void {
  for (const fn of session.subscribers) {
    try {
      fn(ev);
    } catch {
      // ignore subscriber callback error
    }
  }
}

function disposeVt(session: ActivePtySession): void {
  if (session.vt && !session.vt.isDisposed) {
    try {
      session.vt.dispose();
    } catch {
      // ignore dispose error
    }
  }
}

function toSummary(s: ActivePtySession): PtyTabSummary {
  return {
    workspaceId: s.workspaceId,
    tabId: s.tabId,
    label: s.label,
    pid: s.proc.pid,
    cols: s.cols,
    rows: s.rows,
    alive: s.alive,
    exitCode: s.exitCode,
    vtEngine: s.vtEngine,
    title: s.vt && !s.vt.isDisposed ? s.vt.title : '',
    activeScreen: s.vt && !s.vt.isDisposed ? s.vt.activeScreen : 'primary',
    createdAt: s.createdAt,
    lastActivityAt: new Date(s.lastActivityAt).toISOString(),
  };
}

function stripAnsiBasic(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)/g, '');
}

const MAX_PERSISTED_SNAPSHOT_CHARS = 32_000;
const PTY_SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-[a-zA-Z0-9_-]{12,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /(Bearer\s+)[A-Za-z0-9._-]{20,}/gi,
];

function redactPtySecrets(raw: string): string {
  let out = raw;
  for (const rx of PTY_SECRET_PATTERNS) {
    out = out.replace(rx, (match, prefix?: string) => (prefix ? `${prefix}[REDACTED]` : '[REDACTED]'));
  }
  return out;
}

/**
 * Wave 123.2: Persist a bounded (<=32 KB), secret-redacted plain-text scrollback snapshot
 * inside `<worktreePath>/.taksal/pty-snapshots/<tabId>.txt` so restarts preserve terminal context.
 */
export function savePtyScrollbackSnapshot(
  worktreePath: string,
  tabId: string,
  rawText: string,
): string | null {
  const root = resolve(worktreePath);
  if (!existsSync(root)) return null;
  const safeTab = sanitizePtyTabId(tabId);
  const dir = resolve(root, '.taksal', 'pty-snapshots');
  const abs = resolve(dir, `${safeTab}.txt`);
  if (!abs.startsWith(`${root}/`)) return null;

  const clean = redactPtySecrets(stripAnsiBasic(rawText)).trim();
  if (!clean) return null;
  const bounded =
    clean.length > MAX_PERSISTED_SNAPSHOT_CHARS
      ? clean.slice(clean.length - MAX_PERSISTED_SNAPSHOT_CHARS)
      : clean;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(abs, `${bounded}\n`, 'utf8');
    return join('.taksal', 'pty-snapshots', `${safeTab}.txt`).replace(/\\/g, '/');
  } catch {
    return null;
  }
}

/** Wave 123.2: Load a prior persisted PTY scrollback snapshot from `<worktreePath>/.taksal/pty-snapshots/<tabId>.txt`. */
export function loadPtyScrollbackSnapshot(worktreePath: string, tabId: string): string | null {
  const root = resolve(worktreePath);
  const safeTab = sanitizePtyTabId(tabId);
  const abs = resolve(root, '.taksal', 'pty-snapshots', `${safeTab}.txt`);
  if (!abs.startsWith(`${root}/`) || !existsSync(abs)) return null;
  try {
    const raw = readFileSync(abs, 'utf8').trim();
    if (!raw) return null;
    return raw.length > MAX_PERSISTED_SNAPSHOT_CHARS
      ? raw.slice(raw.length - MAX_PERSISTED_SNAPSHOT_CHARS)
      : raw;
  } catch {
    return null;
  }
}

function persistSessionSnapshot(entry: ActivePtySession): void {
  try {
    let text = '';
    if (entry.vt && !entry.vt.isDisposed) {
      text = entry.vt.text({ trim: true, unwrap: true });
    }
    if (!text && entry.scrollback) {
      text = stripAnsiBasic(entry.scrollback);
    }
    if (text.trim()) {
      savePtyScrollbackSnapshot(entry.cwd, entry.tabId, text);
    }
  } catch {
    // ignore snapshot write errors
  }
}

function reapIdleSessions(): void {
  const now = Date.now();
  for (const [key, s] of sessions.entries()) {
    if (s.subscribers.size > 0) continue;
    if (!s.alive || now - s.lastActivityAt > IDLE_TTL_MS) {
      persistSessionSnapshot(s);
      try {
        if (s.alive) s.proc.kill();
      } catch {
        // ignore kill errors
      }
      disposeVt(s);
      sessions.delete(key);
    }
  }
}

const reaperTimer = setInterval(reapIdleSessions, 5 * 60 * 1000);
reaperTimer.unref?.();

export function listPtyTabs(workspaceId: number): readonly PtyTabSummary[] {
  const out: PtyTabSummary[] = [];
  for (const s of sessions.values()) {
    if (s.workspaceId === workspaceId) {
      out.push(toSummary(s));
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function createOrAttachPtySession(input: {
  readonly workspaceId: number;
  readonly tabId?: string;
  readonly label?: string;
  readonly cwd: string;
  readonly cols?: number;
  readonly rows?: number;
}): { readonly ok: true; readonly session: PtyTabSummary; readonly reused: boolean } | { readonly ok: false; readonly error: string } {
  const ptyMod = loadNodePty();
  if (!ptyMod) {
    return { ok: false, error: 'Native node-pty is unavailable on this host.' };
  }
  const tabId = sanitizePtyTabId(input.tabId);
  const key = makeKey(input.workspaceId, tabId);
  const cols = clampDim(input.cols, 20, 300, 100);
  const rows = clampDim(input.rows, 5, 120, 24);

  const existing = sessions.get(key);
  if (existing && existing.alive) {
    existing.lastActivityAt = Date.now();
    if (existing.cols !== cols || existing.rows !== rows) {
      try {
        existing.proc.resize(cols, rows);
        existing.vt?.resize(cols, rows);
        existing.cols = cols;
        existing.rows = rows;
      } catch {
        // ignore resize errors on dying pty
      }
    }
    return { ok: true, session: toSummary(existing), reused: true };
  }

  if (existing) {
    disposeVt(existing);
  }

  // Enforce per-workspace and global live tab caps before spawning a new tab.
  reapIdleSessions();
  const activeForWorkspace = listPtyTabs(input.workspaceId).filter((t) => t.alive && t.tabId !== tabId);
  if (activeForWorkspace.length >= MAX_TABS_PER_WORKSPACE) {
    return {
      ok: false,
      error: `Workspace already has ${MAX_TABS_PER_WORKSPACE} open interactive PTY tabs. Close a tab first.`,
    };
  }
  let totalAlive = 0;
  for (const s of sessions.values()) {
    if (s.alive) totalAlive += 1;
  }
  if (totalAlive >= MAX_TOTAL_PTY_SESSIONS) {
    return {
      ok: false,
      error: `Global interactive PTY cap (${MAX_TOTAL_PTY_SESSIONS}) reached. Close unused terminal tabs first.`,
    };
  }

  const cwd = resolve(input.cwd);
  if (!existsSync(cwd)) {
    return { ok: false, error: `Worktree directory does not exist: ${cwd}` };
  }

  const shell = resolveDefaultShell();
  const safeEnv = buildSafeChildEnv({
    extraEnv: {
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      PAGER: 'cat',
      GIT_PAGER: 'cat',
      TAKSAL_PTY: '1',
      LANG: process.env.LANG ?? 'en_US.UTF-8',
    },
  });

  const proc = ptyMod.spawn(shell, process.platform === 'win32' ? [] : ['-i'], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: safeEnv,
  });

  // Initialize server-side libghostty-vt terminal state machine (WASM).
  let vt: GhosttyVtTerminal | null = null;
  let vtVersion: string | null = null;
  const ghosttyMod = loadGhosttyVt();
  if (ghosttyMod) {
    try {
      vt = new ghosttyMod.Terminal({ cols, rows, scrollbackMaxLines: 2000 });
      vtVersion = ghosttyMod.libghosttyVersion();
    } catch {
      vt = null;
      vtVersion = null;
    }
  }

  const nowIso = new Date().toISOString();
  const entry: ActivePtySession = {
    key,
    workspaceId: input.workspaceId,
    tabId,
    label: (input.label?.trim() || tabId).slice(0, 32),
    cwd,
    cols,
    rows,
    proc,
    vt,
    vtEngine: vt ? 'libghostty-vt' : 'raw',
    vtVersion,
    createdAt: nowIso,
    lastActivityAt: Date.now(),
    alive: true,
    exitCode: null,
    scrollback: '',
    previousSnapshot: loadPtyScrollbackSnapshot(cwd, tabId),
    subscribers: existing ? existing.subscribers : new Set(),
  };
  sessions.set(key, entry);

  proc.onData((chunk) => {
    entry.lastActivityAt = Date.now();
    if (entry.vt && !entry.vt.isDisposed) {
      try {
        entry.vt.feed(chunk);
      } catch {
        // libghostty treats malformed bytes defensively, but guard anyway
      }
    }
    entry.scrollback += chunk;
    if (entry.scrollback.length > MAX_SCROLLBACK_CHARS) {
      entry.scrollback = entry.scrollback.slice(entry.scrollback.length - MAX_SCROLLBACK_CHARS);
    }
    emitEvent(entry, {
      type: 'data',
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      data: chunk,
    });
  });

  proc.onExit(({ exitCode }) => {
    entry.alive = false;
    entry.exitCode = typeof exitCode === 'number' ? exitCode : 0;
    entry.lastActivityAt = Date.now();
    persistSessionSnapshot(entry);
    emitEvent(entry, {
      type: 'exit',
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      exitCode: entry.exitCode,
    });
  });

  return { ok: true, session: toSummary(entry), reused: false };
}

export function subscribePtySession(
  workspaceId: number,
  tabId: string,
  listener: PtyListener,
): () => void {
  const key = makeKey(workspaceId, tabId);
  const entry = sessions.get(key);
  if (!entry) return () => {};
  entry.subscribers.add(listener);
  entry.lastActivityAt = Date.now();

  const snapshotToRestore = entry.previousSnapshot;
  entry.previousSnapshot = null;

  listener({
    type: 'ready',
    workspaceId: entry.workspaceId,
    tabId: entry.tabId,
    label: entry.label,
    pid: entry.proc.pid,
    cols: entry.cols,
    rows: entry.rows,
    vtEngine: entry.vtEngine,
    vtVersion: entry.vtVersion,
    ...(snapshotToRestore ? { previousSnapshot: snapshotToRestore } : {}),
  });

  // Replay canonical libghostty-vt screen state when available (eliminates TUI flicker on reconnect).
  let replay = entry.scrollback;
  if (entry.vt && !entry.vt.isDisposed) {
    try {
      const vtSnapshot = entry.vt.vt({ trim: true });
      if (vtSnapshot) replay = vtSnapshot;
    } catch {
      // fall back to raw scrollback
    }
  }
  if (replay) {
    listener({
      type: 'data',
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      data: replay,
    });
  }
  if (!entry.alive) {
    listener({
      type: 'exit',
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      exitCode: entry.exitCode ?? 0,
    });
  }

  return () => {
    entry.subscribers.delete(listener);
  };
}

/** Read a canonical, ANSI-free terminal screen snapshot powered by server-side `libghostty-vt`. */
export function getPtyScreenSnapshot(
  workspaceId: number,
  tabId?: string,
  options?: { readonly maxChars?: number },
): PtyScreenSnapshot | { readonly ok: false; readonly error: string } {
  const resolvedTabId = tabId ? sanitizePtyTabId(tabId) : (listPtyTabs(workspaceId)[0]?.tabId ?? 'shell-1');
  const key = makeKey(workspaceId, resolvedTabId);
  const entry = sessions.get(key);
  if (!entry) {
    return { ok: false, error: `No active PTY tab "${resolvedTabId}" for workspace #${workspaceId}.` };
  }
  const maxChars = Math.max(500, Math.min(32_000, options?.maxChars ?? 12_000));

  if (entry.vt && !entry.vt.isDisposed) {
    const rawText = entry.vt.text({ trim: true, unwrap: true });
    const bounded = rawText.length > maxChars ? rawText.slice(rawText.length - maxChars) : rawText;
    return {
      ok: true,
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      label: entry.label,
      alive: entry.alive,
      exitCode: entry.exitCode,
      vtEngine: 'libghostty-vt',
      vtVersion: entry.vtVersion,
      cols: entry.vt.cols,
      rows: entry.vt.rows,
      cursor: entry.vt.cursor,
      activeScreen: entry.vt.activeScreen,
      title: entry.vt.title,
      pwd: entry.vt.pwd,
      scrollbackRows: entry.vt.scrollbackRows,
      text: bounded,
    };
  }

  const plain = stripAnsiBasic(entry.scrollback);
  const bounded = plain.length > maxChars ? plain.slice(plain.length - maxChars) : plain;
  return {
    ok: true,
    workspaceId: entry.workspaceId,
    tabId: entry.tabId,
    label: entry.label,
    alive: entry.alive,
    exitCode: entry.exitCode,
    vtEngine: 'raw',
    vtVersion: null,
    cols: entry.cols,
    rows: entry.rows,
    cursor: { x: 0, y: 0, visible: true },
    activeScreen: 'primary',
    title: '',
    pwd: entry.cwd,
    scrollbackRows: 0,
    text: bounded,
  };
}

export function writePtyInput(
  workspaceId: number,
  tabId: string,
  data: string,
): { readonly ok: boolean; readonly error?: string } {
  const key = makeKey(workspaceId, tabId);
  const entry = sessions.get(key);
  if (!entry || !entry.alive) {
    return { ok: false, error: 'PTY session is not running.' };
  }
  const bounded = data.length > MAX_INPUT_BYTES ? data.slice(0, MAX_INPUT_BYTES) : data;
  entry.lastActivityAt = Date.now();
  try {
    entry.proc.write(bounded);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function resizePtySession(
  workspaceId: number,
  tabId: string,
  cols: number,
  rows: number,
): { readonly ok: boolean; readonly cols?: number; readonly rows?: number } {
  const key = makeKey(workspaceId, tabId);
  const entry = sessions.get(key);
  if (!entry || !entry.alive) return { ok: false };
  const nextCols = clampDim(cols, 20, 300, entry.cols);
  const nextRows = clampDim(rows, 5, 120, entry.rows);
  entry.lastActivityAt = Date.now();
  try {
    entry.proc.resize(nextCols, nextRows);
    entry.vt?.resize(nextCols, nextRows);
    entry.cols = nextCols;
    entry.rows = nextRows;
    return { ok: true, cols: nextCols, rows: nextRows };
  } catch {
    return { ok: false };
  }
}

export function closePtySession(workspaceId: number, tabId: string): { readonly closed: boolean } {
  const key = makeKey(workspaceId, tabId);
  const entry = sessions.get(key);
  if (!entry) return { closed: false };
  persistSessionSnapshot(entry);
  entry.alive = false;
  try {
    entry.proc.kill();
  } catch {
    // ignore kill errors
  }
  disposeVt(entry);
  sessions.delete(key);
  return { closed: true };
}

export function closeAllWorkspacePtySessions(workspaceId: number): number {
  let closed = 0;
  for (const [key, entry] of sessions.entries()) {
    if (entry.workspaceId !== workspaceId) continue;
    persistSessionSnapshot(entry);
    entry.alive = false;
    try {
      entry.proc.kill();
    } catch {
      // ignore
    }
    disposeVt(entry);
    sessions.delete(key);
    closed += 1;
  }
  return closed;
}

export function closeAllPtySessions(): number {
  let closed = 0;
  for (const [key, entry] of sessions.entries()) {
    persistSessionSnapshot(entry);
    entry.alive = false;
    try {
      entry.proc.kill();
    } catch {
      // ignore
    }
    disposeVt(entry);
    sessions.delete(key);
    closed += 1;
  }
  return closed;
}

process.once('exit', () => {
  closeAllPtySessions();
});
