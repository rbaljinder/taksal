/**
 * Cancellable Worktree Terminal Runner (`server/terminalRunner.ts`).
 *
 * Tracks active terminal child processes per workspace ID in a detached process group
 * so long-running dev/test commands can be stopped cleanly via `cancelTerminalCommand`
 * (`SIGTERM` -> `SIGKILL` fallback) without leaving orphan child processes.
 */
import { spawn, type ChildProcess } from 'node:child_process';

interface ActiveTerminalRun {
  readonly workspaceId: number;
  readonly command: string;
  readonly startedAt: number;
  readonly child: ChildProcess;
  cancelled: boolean;
}

const activeRuns = new Map<number, ActiveTerminalRun>();

export interface TerminalExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly cancelled: boolean;
  readonly durationMs: number;
}

function killProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (!pid) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already exited
    }
  }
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
  killProcessGroup(active.child, 'SIGTERM');
  setTimeout(() => {
    if (activeRuns.get(workspaceId) === active) {
      killProcessGroup(active.child, 'SIGKILL');
    }
  }, 800).unref();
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
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PAGER: 'cat',
        GIT_PAGER: 'cat',
        CI: process.env.CI ?? '1',
      },
    });

    const entry: ActiveTerminalRun = {
      workspaceId: input.workspaceId,
      command: input.command,
      startedAt,
      child,
      cancelled: false,
    };
    activeRuns.set(input.workspaceId, entry);

    let stdout = '';
    let stderr = '';
    const MAX_CAPTURE = 64_000;

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (stdout.length < MAX_CAPTURE) {
        stdout += String(chunk);
      }
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < MAX_CAPTURE) {
        stderr += String(chunk);
      }
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child, 'SIGTERM');
      setTimeout(() => killProcessGroup(child, 'SIGKILL'), 800).unref();
    }, timeoutMs);
    timer.unref();

    const finish = (exitCode: number) => {
      clearTimeout(timer);
      if (activeRuns.get(input.workspaceId) === entry) {
        activeRuns.delete(input.workspaceId);
      }
      const durationMs = Math.max(0, Date.now() - startedAt);
      const suffix = entry.cancelled
        ? '\n[terminated by operator]'
        : timedOut
          ? `\n[timed out after ${Math.round(timeoutMs / 1000)}s]`
          : '';
      resolvePromise({
        exitCode: entry.cancelled ? 130 : timedOut ? 124 : exitCode,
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
