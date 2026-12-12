/**
 * Persistent Interactive PTY Terminal Manager (`server/ptyManager.ts`).
 *
 * Wave 58: Provides real pseudo-TTY (`node-pty`) interactive shell sessions per
 * `(workspaceId, tabId)` locked inside the Git worktree with zero-secret
 * `buildSafeChildEnv`, multi-tab support, scrollback replay on reconnect,
 * `SIGWINCH` resize, and graceful fallback when native `node-pty` is absent.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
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

export interface PtyStreamEvent {
  readonly type: 'ready' | 'data' | 'exit';
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label?: string;
  readonly pid?: number;
  readonly cols?: number;
  readonly rows?: number;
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
  readonly createdAt: string;
  readonly lastActivityAt: string;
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
  readonly createdAt: string;
  lastActivityAt: number;
  alive: boolean;
  exitCode: number | null;
  scrollback: string;
  readonly subscribers: Set<PtyListener>;
}

const MAX_TABS_PER_WORKSPACE = 6;
const MAX_SCROLLBACK_CHARS = 128_000;
const MAX_INPUT_BYTES = 16_384;
const IDLE_TTL_MS = 30 * 60 * 1000;

let cachedPtyMod: NativePtyModule | null | undefined;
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

export function isPtyAvailable(): boolean {
  return loadNodePty() !== null;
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
    createdAt: s.createdAt,
    lastActivityAt: new Date(s.lastActivityAt).toISOString(),
  };
}

function reapIdleSessions(): void {
  const now = Date.now();
  for (const [key, s] of sessions.entries()) {
    if (s.subscribers.size > 0) continue;
    if (!s.alive || now - s.lastActivityAt > IDLE_TTL_MS) {
      try {
        if (s.alive) s.proc.kill();
      } catch {
        // ignore kill errors
      }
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
        existing.cols = cols;
        existing.rows = rows;
      } catch {
        // ignore resize errors on dying pty
      }
    }
    return { ok: true, session: toSummary(existing), reused: true };
  }

  // Enforce per-workspace tab cap before spawning a new tab.
  const activeForWorkspace = listPtyTabs(input.workspaceId).filter((t) => t.alive && t.tabId !== tabId);
  if (activeForWorkspace.length >= MAX_TABS_PER_WORKSPACE) {
    return {
      ok: false,
      error: `Workspace already has ${MAX_TABS_PER_WORKSPACE} open interactive PTY tabs. Close a tab first.`,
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
    createdAt: nowIso,
    lastActivityAt: Date.now(),
    alive: true,
    exitCode: null,
    scrollback: '',
    subscribers: existing ? existing.subscribers : new Set(),
  };
  sessions.set(key, entry);

  proc.onData((chunk) => {
    entry.lastActivityAt = Date.now();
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

  // Immediately emit ready + scrollback replay so late-joining or reconnecting clients see full state.
  listener({
    type: 'ready',
    workspaceId: entry.workspaceId,
    tabId: entry.tabId,
    label: entry.label,
    pid: entry.proc.pid,
    cols: entry.cols,
    rows: entry.rows,
  });
  if (entry.scrollback) {
    listener({
      type: 'data',
      workspaceId: entry.workspaceId,
      tabId: entry.tabId,
      data: entry.scrollback,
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
  entry.alive = false;
  try {
    entry.proc.kill();
  } catch {
    // ignore kill errors
  }
  sessions.delete(key);
  return { closed: true };
}

export function closeAllWorkspacePtySessions(workspaceId: number): number {
  let closed = 0;
  for (const [key, entry] of sessions.entries()) {
    if (entry.workspaceId !== workspaceId) continue;
    entry.alive = false;
    try {
      entry.proc.kill();
    } catch {
      // ignore
    }
    sessions.delete(key);
    closed += 1;
  }
  return closed;
}
