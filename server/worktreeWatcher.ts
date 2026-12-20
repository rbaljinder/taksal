/**
 * Live Debounced Worktree File Watcher (`server/worktreeWatcher.ts`).
 *
 * Wave 114:
 * - Watches active Git worktree directories with bounded `fs.watch` handles (max 8 concurrent
 *   watchers with idle eviction) and debounces burst edits (220ms) before notifying SSE subscribers.
 * - Strictly ignores noisy/internal directories (`.git`, `node_modules`, `dist`, `.taksal`, `.mistri`)
 *   and SQLite WAL sidecars so Pierre diffs refresh live without churn when external IDEs or
 *   terminals modify files inside the worktree.
 */
import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import { resolve } from 'node:path';

export interface WorktreeWatchEvent {
  readonly workspaceId: number;
  readonly changedPaths: readonly string[];
  readonly ts: number;
}

type WorktreeListener = (event: WorktreeWatchEvent) => void;

interface ActiveWatchEntry {
  readonly workspaceId: number;
  readonly worktreePath: string;
  readonly listeners: Set<WorktreeListener>;
  readonly pendingPaths: Set<string>;
  watcher: FSWatcher | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

const MAX_ACTIVE_WATCHERS = 8;
const DEBOUNCE_MS = 220;
const IGNORED_SEGMENTS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.taksal',
  '.mistri',
  '.next',
  '.turbo',
  'target',
  '__pycache__',
]);

const activeWatches = new Map<number, ActiveWatchEntry>();
const registeredWorktreePaths = new Map<number, string>();

/** Check whether a relative filesystem change path should trigger a diff refresh. */
export function shouldIgnoreWatchPath(rawPath: string | null | undefined): boolean {
  if (!rawPath) return false;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  if (normalized.endsWith('.db-wal') || normalized.endsWith('.db-shm') || normalized.endsWith('.swp') || normalized.endsWith('~')) {
    return true;
  }
  const parts = normalized.split('/');
  return parts.some((seg) => IGNORED_SEGMENTS.has(seg));
}

/** Register a trusted server-side worktree path for a workspace ID. */
export function registerWorktreeWatchPath(workspaceId: number, worktreePath: string): void {
  if (!Number.isInteger(workspaceId) || workspaceId <= 0 || !worktreePath.trim()) return;
  registeredWorktreePaths.set(workspaceId, resolve(worktreePath));
}

/** Resolve a registered trusted worktree path for a workspace ID. */
export function getRegisteredWorktreeWatchPath(workspaceId: number): string | null {
  return registeredWorktreePaths.get(workspaceId) ?? null;
}

function teardownEntry(entry: ActiveWatchEntry): void {
  if (entry.debounceTimer) {
    clearTimeout(entry.debounceTimer);
    entry.debounceTimer = null;
  }
  if (entry.watcher) {
    try {
      entry.watcher.close();
    } catch {
      // ignore close errors
    }
    entry.watcher = null;
  }
  activeWatches.delete(entry.workspaceId);
}

function evictOldestIfFull(): void {
  if (activeWatches.size < MAX_ACTIVE_WATCHERS) return;
  let oldest: ActiveWatchEntry | null = null;
  for (const entry of activeWatches.values()) {
    if (!oldest || entry.lastActivityAt < oldest.lastActivityAt) {
      oldest = entry;
    }
  }
  if (oldest) teardownEntry(oldest);
}

function flushEntry(entry: ActiveWatchEntry): void {
  entry.debounceTimer = null;
  if (entry.pendingPaths.size === 0 || entry.listeners.size === 0) return;
  const changedPaths = [...entry.pendingPaths].slice(0, 24);
  entry.pendingPaths.clear();
  entry.lastActivityAt = Date.now();
  const payload: WorktreeWatchEvent = {
    workspaceId: entry.workspaceId,
    changedPaths,
    ts: entry.lastActivityAt,
  };
  for (const listener of entry.listeners) {
    try {
      listener(payload);
    } catch {
      // isolate listener errors
    }
  }
}

/**
 * Subscribe to debounced filesystem change notifications for a trusted local worktree directory.
 * Falls back gracefully to a no-op unsubscribe if the directory does not exist or OS watch limits hit.
 */
export function subscribeWorktreeWatch(
  workspaceId: number,
  worktreePath: string,
  listener: WorktreeListener,
): () => void {
  const absPath = resolve(worktreePath);
  if (!existsSync(absPath)) {
    return () => {};
  }
  try {
    if (!statSync(absPath).isDirectory()) return () => {};
  } catch {
    return () => {};
  }

  let entry = activeWatches.get(workspaceId);
  if (entry && entry.worktreePath !== absPath) {
    teardownEntry(entry);
    entry = undefined;
  }

  if (!entry) {
    evictOldestIfFull();
    const created: ActiveWatchEntry = {
      workspaceId,
      worktreePath: absPath,
      listeners: new Set(),
      pendingPaths: new Set(),
      watcher: null,
      debounceTimer: null,
      lastActivityAt: Date.now(),
    };
    const onFsEvent = (_eventType: string, filename: string | Buffer | null) => {
      const name = typeof filename === 'string' ? filename : filename ? filename.toString('utf8') : '';
      if (shouldIgnoreWatchPath(name)) return;
      created.pendingPaths.add(name || '.');
      if (!created.debounceTimer) {
        created.debounceTimer = setTimeout(() => flushEntry(created), DEBOUNCE_MS);
        created.debounceTimer.unref?.();
      }
    };
    try {
      created.watcher = watch(absPath, { recursive: true }, onFsEvent);
    } catch {
      // Fallback to non-recursive watch on platforms/FS where recursive watch is unsupported
      try {
        created.watcher = watch(absPath, onFsEvent);
      } catch {
        return () => {};
      }
    }
    created.watcher.on('error', () => {
      teardownEntry(created);
    });
    activeWatches.set(workspaceId, created);
    entry = created;
  }

  entry.listeners.add(listener);
  entry.lastActivityAt = Date.now();

  return () => {
    const current = activeWatches.get(workspaceId);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      teardownEntry(current);
    }
  };
}

/**
 * Wave 121.2: Programmatically notify any active worktree watchers for `worktreePath`
 * (used by live agent `write_file` / `edit_file` / `run_shell` tools so the Pierre diff
 * refreshes mid-turn even on filesystems where recursive `fs.watch` coalesces or misses events).
 */
export function notifyWorktreeChanged(worktreePath: string, changedPath = '.'): number {
  const abs = resolve(worktreePath);
  const cleanRel = changedPath.trim().replace(/^\/+/, '') || '.';
  if (cleanRel !== '.' && shouldIgnoreWatchPath(cleanRel)) return 0;

  let matched = 0;
  for (const entry of activeWatches.values()) {
    if (entry.worktreePath !== abs && !abs.startsWith(`${entry.worktreePath}/`)) continue;
    matched += 1;
    entry.pendingPaths.add(cleanRel);
    entry.lastActivityAt = Date.now();
    if (!entry.debounceTimer) {
      entry.debounceTimer = setTimeout(() => flushEntry(entry), DEBOUNCE_MS);
      entry.debounceTimer.unref?.();
    }
  }
  return matched;
}

/** Return count of currently active worktree `fs.watch` handles (diagnostics & tests). */
export function getActiveWorktreeWatcherCount(): number {
  return activeWatches.size;
}

/** Close all active worktree watchers cleanly. */
export function closeAllWorktreeWatchers(): void {
  for (const entry of [...activeWatches.values()]) {
    teardownEntry(entry);
  }
}
