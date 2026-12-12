/**
 * Cancellable Worktree Terminal Runner (`server/terminalRunner.ts`).
 *
 * Tracks active terminal child processes per workspace ID in a detached process group
 * using Mistri 1.7.0's `@mistriwork/acp` `buildSafeChildEnv` (zero-secret child env)
 * and `killProcessTree` (`SIGTERM` -> `SIGKILL` cross-platform subtree teardown) so
 * long-running dev/test commands can be stopped cleanly via `cancelTerminalCommand`
 * without leaking server secrets or leaving orphan child processes.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';

interface ActiveTerminalRun {
  readonly workspaceId: number;
  readonly command: string;
  readonly startedAt: number;
  readonly child: ChildProcess;
  streamBuffer: string;
  cancelled: boolean;
}

export interface TerminalStreamEvent {
  readonly type: 'start' | 'chunk' | 'done';
  readonly workspaceId: number;
  readonly command?: string;
  readonly stream?: 'stdout' | 'stderr';
  readonly data?: string;
  readonly exitCode?: number;
  readonly cancelled?: boolean;
  readonly durationMs?: number;
}

type TerminalStreamListener = (event: TerminalStreamEvent) => void;

const activeRuns = new Map<number, ActiveTerminalRun>();
const streamSubscribers = new Map<number, Set<TerminalStreamListener>>();

export function emitWorkspaceTerminalEvent(workspaceId: number, event: TerminalStreamEvent): void {
  const subs = streamSubscribers.get(workspaceId);
  if (!subs || subs.size === 0) return;
  for (const listener of subs) {
    try {
      listener(event);
    } catch {
      // ignore subscriber callback error
    }
  }
}

function emitTerminalEvent(workspaceId: number, event: TerminalStreamEvent): void {
  emitWorkspaceTerminalEvent(workspaceId, event);
}

export function subscribeWorkspaceTerminal(
  workspaceId: number,
  listener: TerminalStreamListener,
): () => void {
  let subs = streamSubscribers.get(workspaceId);
  if (!subs) {
    subs = new Set();
    streamSubscribers.set(workspaceId, subs);
  }
  subs.add(listener);

  // Immediately replay any currently running command's buffered output so late-joining SSE clients stay in sync.
  const active = activeRuns.get(workspaceId);
  if (active) {
    listener({ type: 'start', workspaceId, command: active.command });
    if (active.streamBuffer) {
      listener({ type: 'chunk', workspaceId, stream: 'stdout', data: active.streamBuffer });
    }
  }

  return () => {
    const set = streamSubscribers.get(workspaceId);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) streamSubscribers.delete(workspaceId);
  };
}

export interface TerminalExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly cancelled: boolean;
  readonly durationMs: number;
}

export function isWorkspaceTerminalRunning(workspaceId: number): boolean {
  return activeRuns.has(workspaceId);
}

export function cancelWorkspaceTerminalCommand(workspaceId: number): {
  readonly cancelled: boolean;
  readonly command: string | null;
  readonly elapsedMs: number;
} {
  const active = activeRuns.get(workspaceId);
  if (!active) {
    return { cancelled: false, command: null, elapsedMs: 0 };
  }
  active.cancelled = true;
  const elapsedMs = Math.max(0, Date.now() - active.startedAt);
  void killProcessTree(active.child, 800);
  return { cancelled: true, command: active.command, elapsedMs };
}

export async function runCancellableTerminalCommand(input: {
  readonly workspaceId: number;
  readonly cwd: string;
  readonly command: string;
  readonly timeoutMs?: number;
}): Promise<TerminalExecResult> {
  const timeoutMs = input.timeoutMs ?? 60_000;
  const startedAt = Date.now();

  // If a previous command is still running on this workspace, terminate it cleanly first.
  if (activeRuns.has(input.workspaceId)) {
    cancelWorkspaceTerminalCommand(input.workspaceId);
  }

  return await new Promise<TerminalExecResult>((resolvePromise) => {
    const child = spawn('bash', ['-lc', input.command], {
      cwd: input.cwd,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSafeChildEnv({
        extraEnv: {
          PAGER: 'cat',
          GIT_PAGER: 'cat',
          CI: process.env.CI ?? '1',
        },
      }),
    });

    const entry: ActiveTerminalRun = {
      workspaceId: input.workspaceId,
      command: input.command,
      startedAt,
      child,
      streamBuffer: '',
      cancelled: false,
    };
    activeRuns.set(input.workspaceId, entry);
    emitTerminalEvent(input.workspaceId, {
      type: 'start',
      workspaceId: input.workspaceId,
      command: input.command,
    });

    let stdout = '';
    let stderr = '';
    const MAX_CAPTURE = 64_000;

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const text = String(chunk);
      if (stdout.length < MAX_CAPTURE) {
        stdout += text;
      }
      if (entry.streamBuffer.length < MAX_CAPTURE) {
        entry.streamBuffer += text;
      }
      emitTerminalEvent(input.workspaceId, {
        type: 'chunk',
        workspaceId: input.workspaceId,
        stream: 'stdout',
        data: text,
      });
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const text = String(chunk);
      if (stderr.length < MAX_CAPTURE) {
        stderr += text;
      }
      if (entry.streamBuffer.length < MAX_CAPTURE) {
        entry.streamBuffer += text;
      }
      emitTerminalEvent(input.workspaceId, {
        type: 'chunk',
        workspaceId: input.workspaceId,
        stream: 'stderr',
        data: text,
      });
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessTree(child, 800);
    }, timeoutMs);
    timer.unref();

    let settled = false;
    const finish = (exitCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (activeRuns.get(input.workspaceId) === entry) {
        activeRuns.delete(input.workspaceId);
      }
      const durationMs = Math.max(0, Date.now() - startedAt);
      const finalCode = entry.cancelled ? 130 : timedOut ? 124 : exitCode;
      const suffix = entry.cancelled
        ? '\n[terminated by operator]'
        : timedOut
          ? `\n[timed out after ${Math.round(timeoutMs / 1000)}s]`
          : '';
      if (suffix) {
        emitTerminalEvent(input.workspaceId, {
          type: 'chunk',
          workspaceId: input.workspaceId,
          stream: 'stderr',
          data: suffix,
        });
      }
      emitTerminalEvent(input.workspaceId, {
        type: 'done',
        workspaceId: input.workspaceId,
        command: input.command,
        exitCode: finalCode,
        cancelled: entry.cancelled,
        durationMs,
      });
      resolvePromise({
        exitCode: finalCode,
        stdout: stdout.trimEnd(),
        stderr: `${stderr.trimEnd()}${suffix}`.trim(),
        cancelled: entry.cancelled,
        durationMs,
      });
    };

    child.on('error', (err) => {
      stderr += `\n${err.message}`;
      finish(1);
    });
    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : 1);
    });
  });
}
