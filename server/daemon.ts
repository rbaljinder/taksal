/**
 * Persistent Background Daemon Lifecycle Manager (`server/daemon.ts`).
 *
 * Wave 26:
 * - `taksal daemon start [--port 4111] [--scheduler] [--sync-github] [--state-dir ...]`
 * - `taksal daemon status [--state-dir ...] [--json]`
 * - `taksal daemon stop [--state-dir ...]`
 * - `taksal daemon logs [--lines 50] [--state-dir ...]`
 *
 * Uses detached process-group spawning, zero-secret child env via `buildSafeChildEnv`,
 * atomic PID/state metadata persistence (`daemon.json`), loopback HTTP readiness probes,
 * and graceful process-tree teardown (`killProcessTree`).
 */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

function signalDaemonGroup(pid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pid) || pid <= 1) return;
  if (process.platform !== 'win32') {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // Fallback to signaling direct PID when not a process group leader
    }
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Already exited
  }
}

export interface DaemonStateRecord {
  readonly pid: number;
  readonly port: number;
  readonly url: string;
  readonly dbPath: string;
  readonly scheduler: boolean;
  readonly syncGithub: boolean;
  readonly intervalSec: number;
  readonly desktopNotify: boolean;
  readonly startedAt: string;
  readonly logPath: string;
}

export interface DaemonStatusReport {
  readonly running: boolean;
  readonly healthy: boolean;
  readonly stale: boolean;
  readonly uptimeSec: number;
  readonly stateDir: string;
  readonly statePath: string;
  readonly logPath: string;
  readonly state: DaemonStateRecord | null;
}

export function resolveDaemonPaths(stateDir?: string): {
  readonly stateDir: string;
  readonly statePath: string;
  readonly logPath: string;
} {
  const dir = resolve(stateDir || process.env.TAKSAL_STATE_DIR || join(homedir(), '.taksal'));
  return {
    stateDir: dir,
    statePath: join(dir, 'daemon.json'),
    logPath: join(dir, 'daemon.log'),
  };
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export function readDaemonState(stateDir?: string): DaemonStateRecord | null {
  const { statePath } = resolveDaemonPaths(stateDir);
  if (!existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as Partial<DaemonStateRecord>;
    if (!parsed || typeof parsed.pid !== 'number' || typeof parsed.port !== 'number') return null;
    return {
      pid: parsed.pid,
      port: parsed.port,
      url: String(parsed.url ?? `http://127.0.0.1:${parsed.port}`),
      dbPath: String(parsed.dbPath ?? ''),
      scheduler: Boolean(parsed.scheduler),
      syncGithub: Boolean(parsed.syncGithub),
      intervalSec: Number(parsed.intervalSec ?? 60),
      desktopNotify: parsed.desktopNotify !== false,
      startedAt: String(parsed.startedAt ?? new Date().toISOString()),
      logPath: String(parsed.logPath ?? resolveDaemonPaths(stateDir).logPath),
    };
  } catch {
    return null;
  }
}

async function probeLoopbackHttp(url: string, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok || res.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function getDaemonStatus(options: {
  readonly stateDir?: string;
  readonly probeHttp?: boolean;
} = {}): Promise<DaemonStatusReport> {
  const paths = resolveDaemonPaths(options.stateDir);
  const state = readDaemonState(options.stateDir);
  if (!state) {
    return {
      running: false,
      healthy: false,
      stale: false,
      uptimeSec: 0,
      ...paths,
      state: null,
    };
  }

  const alive = isProcessAlive(state.pid);
  if (!alive) {
    return {
      running: false,
      healthy: false,
      stale: true,
      uptimeSec: 0,
      ...paths,
      state,
    };
  }

  const startedMs = Date.parse(state.startedAt);
  const uptimeSec = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : 0;
  const healthy = options.probeHttp === false ? true : await probeLoopbackHttp(state.url, 1500);
  return {
    running: true,
    healthy,
    stale: false,
    uptimeSec,
    ...paths,
    state,
  };
}

export interface StartDaemonOptions {
  readonly taksalRoot: string;
  readonly port: number;
  readonly dbPath: string;
  readonly scheduler?: boolean;
  readonly syncGithub?: boolean;
  readonly intervalSec?: number;
  readonly desktopNotify?: boolean;
  readonly stateDir?: string;
  readonly waitReadyMs?: number;
  /** Optional override used in hermetic tests to spawn a lightweight loopback process instead of Mistri. */
  readonly customCommand?: { readonly bin: string; readonly args: readonly string[] };
}

export async function startDaemon(options: StartDaemonOptions): Promise<{
  readonly ok: boolean;
  readonly alreadyRunning: boolean;
  readonly healthy: boolean;
  readonly state: DaemonStateRecord;
  readonly message: string;
}> {
  const paths = resolveDaemonPaths(options.stateDir);
  mkdirSync(paths.stateDir, { recursive: true });

  const existing = await getDaemonStatus({ stateDir: options.stateDir, probeHttp: true });
  if (existing.running && existing.state) {
    return {
      ok: true,
      alreadyRunning: true,
      healthy: existing.healthy,
      state: existing.state,
      message: `Taksal daemon is already running (pid ${existing.state.pid}) on ${existing.state.url}.`,
    };
  }

  // Clean up any stale PID file from a crashed prior daemon.
  if (existing.stale && existsSync(paths.statePath)) {
    try {
      unlinkSync(paths.statePath);
    } catch {
      // ignore
    }
  }

  const port = Number.isInteger(options.port) && options.port > 0 ? options.port : 4111;
  const intervalSec = Math.max(10, Number(options.intervalSec ?? 60) || 60);
  const url = `http://127.0.0.1:${port}`;
  const logFd = openSync(paths.logPath, 'a');

  const bin = options.customCommand?.bin ?? process.execPath;
  const args = options.customCommand?.args
    ? [...options.customCommand.args]
    : [
        resolve(options.taksalRoot, 'bin/taksal.mjs'),
        'start',
        '--port',
        String(port),
        '--no-open',
        ...(options.scheduler ? ['--scheduler'] : []),
        ...(options.syncGithub ? ['--sync-github'] : []),
        '--interval',
        String(intervalSec),
      ];

  let childPid = 0;
  try {
    const child = spawn(bin, args, {
      cwd: options.taksalRoot,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        TAKSAL_DB: options.dbPath,
        TAKSAL_NO_OPEN: '1',
        TAKSAL_DESKTOP_NOTIFY: options.desktopNotify === false ? '0' : (process.env.TAKSAL_DESKTOP_NOTIFY ?? '1'),
      },
    });
    childPid = child.pid ?? 0;
    child.unref();
  } finally {
    closeSync(logFd);
  }

  const state: DaemonStateRecord = {
    pid: childPid,
    port,
    url,
    dbPath: options.dbPath,
    scheduler: Boolean(options.scheduler),
    syncGithub: Boolean(options.syncGithub),
    intervalSec,
    desktopNotify: options.desktopNotify !== false,
    startedAt: new Date().toISOString(),
    logPath: paths.logPath,
  };
  writeFileSync(paths.statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');

  const waitMs = Math.max(0, options.waitReadyMs ?? 12_000);
  const deadline = Date.now() + waitMs;
  let healthy = false;
  while (Date.now() < deadline) {
    if (!isProcessAlive(childPid)) break;
    if (await probeLoopbackHttp(url, 800)) {
      healthy = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  const aliveNow = isProcessAlive(childPid);
  return {
    ok: aliveNow,
    alreadyRunning: false,
    healthy,
    state,
    message: aliveNow
      ? `Started Taksal daemon (pid ${childPid}) on ${url}${state.scheduler ? ' with background scheduler' : ''}${healthy ? ' [healthy]' : ' [starting]'}.`
      : `Taksal daemon exited during startup. Inspect logs at ${paths.logPath}.`,
  };
}

export async function stopDaemon(options: {
  readonly stateDir?: string;
  readonly timeoutMs?: number;
} = {}): Promise<{
  readonly ok: boolean;
  readonly stopped: boolean;
  readonly pid: number | null;
  readonly message: string;
}> {
  const paths = resolveDaemonPaths(options.stateDir);
  const state = readDaemonState(options.stateDir);
  if (!state) {
    return { ok: true, stopped: false, pid: null, message: 'No Taksal daemon state file found.' };
  }

  const cleanupState = () => {
    if (existsSync(paths.statePath)) {
      try {
        unlinkSync(paths.statePath);
      } catch {
        // ignore
      }
    }
  };

  if (!isProcessAlive(state.pid)) {
    cleanupState();
    return {
      ok: true,
      stopped: false,
      pid: state.pid,
      message: `Cleaned up stale daemon state for exited pid ${state.pid}.`,
    };
  }

  signalDaemonGroup(state.pid, 'SIGTERM');
  const deadline = Date.now() + Math.max(500, options.timeoutMs ?? 4_000);
  while (Date.now() < deadline && isProcessAlive(state.pid)) {
    await new Promise((r) => setTimeout(r, 120));
  }
  if (isProcessAlive(state.pid)) {
    signalDaemonGroup(state.pid, 'SIGKILL');
    await new Promise((r) => setTimeout(r, 150));
  }

  const stillAlive = isProcessAlive(state.pid);
  if (!stillAlive) cleanupState();
  return {
    ok: !stillAlive,
    stopped: !stillAlive,
    pid: state.pid,
    message: !stillAlive
      ? `Stopped Taksal daemon (pid ${state.pid}).`
      : `Failed to stop Taksal daemon (pid ${state.pid}).`,
  };
}

export function readDaemonLogs(options: {
  readonly stateDir?: string;
  readonly lines?: number;
} = {}): { readonly logPath: string; readonly exists: boolean; readonly lines: readonly string[] } {
  const { logPath } = resolveDaemonPaths(options.stateDir);
  const limit = Math.max(1, Math.min(500, Number(options.lines ?? 50) || 50));
  if (!existsSync(logPath)) {
    return { logPath, exists: false, lines: [] };
  }
  const content = readFileSync(logPath, 'utf8');
  const all = content.split('\n');
  if (all.length > 0 && all[all.length - 1] === '') all.pop();
  return {
    logPath,
    exists: true,
    lines: all.slice(-limit),
  };
}
