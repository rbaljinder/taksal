/**
 * Native Zero-Docker OS Sandbox Runner (`server/osSandbox.ts`).
 *
 * Wave 115:
 * - Provides millisecond-startup OS-level filesystem & network isolation without requiring Docker:
 *   - Linux: Bubblewrap (`bwrap`) with `--die-with-parent`, `--unshare-pid`, optional `--unshare-net`,
 *     read-only system binds, writable bind strictly limited to `worktreePath`, and isolated `/tmp`.
 *   - macOS: Seatbelt (`sandbox-exec`) with declarative SBPL denying writes outside `worktreePath`
 *     and explicitly blocking sensitive host credential folders (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`).
 * - Strictly scrubs host secrets via `@mistriwork/acp` `buildSafeChildEnv` and cleans up trees via `killProcessTree`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';

export type OsSandboxEngine = 'bwrap' | 'sandbox-exec' | 'none';

export interface OsSandboxProbe {
  readonly platform: NodeJS.Platform;
  readonly engine: OsSandboxEngine;
  readonly available: boolean;
  readonly binaryPath: string | null;
  readonly version: string | null;
  readonly note: string;
}

export interface OsSandboxRunOptions {
  readonly worktreePath: string;
  readonly command: string;
  readonly networkMode?: 'none' | 'host';
  readonly timeoutMs?: number;
  readonly dryRun?: boolean;
  readonly engineOverride?: OsSandboxEngine;
}

export interface OsSandboxRunResult {
  readonly ok: boolean;
  readonly engine: OsSandboxEngine;
  readonly dryRun: boolean;
  readonly command: string;
  readonly argv: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly note: string;
}

const SENSITIVE_HOME_DIRS = ['.ssh', '.aws', '.gnupg', '.kube', '.config/gh', '.docker'] as const;

function sanitizeSbplPath(rawPath: string): string {
  return rawPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Generate a macOS Seatbelt (`sandbox-exec`) SBPL profile scoped strictly to `worktreePath`. */
export function buildSeatbeltProfile(options: {
  readonly worktreePath: string;
  readonly allowNetwork?: boolean;
  readonly homeDir?: string;
}): string {
  const worktree = sanitizeSbplPath(resolve(options.worktreePath));
  const home = resolve(options.homeDir || homedir());
  const denyReads = SENSITIVE_HOME_DIRS.map(
    (rel) => `(deny file-read* (subpath "${sanitizeSbplPath(resolve(home, rel))}"))`,
  ).join('\n');

  return [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* (subpath "${worktree}") (subpath "/tmp") (subpath "/private/tmp") (literal "/dev/null"))`,
    denyReads,
    options.allowNetwork ? '(allow network*)' : '(deny network-outbound) (deny network-inbound)',
  ].join('\n');
}

function findBinary(name: string): string | null {
  try {
    const out = execFileSync('which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2_000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Probe whether native zero-Docker OS sandboxing (`bwrap` on Linux or `sandbox-exec` on macOS) is available. */
export function probeOsSandbox(platform: NodeJS.Platform = process.platform): OsSandboxProbe {
  if (platform === 'darwin') {
    const bin = existsSync('/usr/bin/sandbox-exec') ? '/usr/bin/sandbox-exec' : findBinary('sandbox-exec');
    return {
      platform,
      engine: bin ? 'sandbox-exec' : 'none',
      available: Boolean(bin),
      binaryPath: bin,
      version: bin ? 'macos-seatbelt' : null,
      note: bin
        ? 'macOS Seatbelt (sandbox-exec) ready for zero-Docker worktree isolation.'
        : 'macOS sandbox-exec binary not found.',
    };
  }
  if (platform === 'linux') {
    const bin = findBinary('bwrap');
    let version: string | null = null;
    if (bin) {
      try {
        version = execFileSync(bin, ['--version'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 2_000,
        }).trim();
      } catch {
        version = 'bwrap';
      }
    }
    return {
      platform,
      engine: bin ? 'bwrap' : 'none',
      available: Boolean(bin),
      binaryPath: bin,
      version,
      note: bin
        ? `Linux Bubblewrap (${version ?? 'bwrap'}) ready for zero-Docker worktree isolation.`
        : 'Bubblewrap (bwrap) not installed — install with `sudo apt-get install bubblewrap` or use Docker sandbox.',
    };
  }
  return {
    platform,
    engine: 'none',
    available: false,
    binaryPath: null,
    version: null,
    note: `Native OS sandbox not supported on ${platform}; use Docker sandbox.`,
  };
}

/** Build strict, shell-injection-safe invocation arguments for `bwrap` or `sandbox-exec`. */
export function buildOsSandboxArgs(options: {
  readonly engine: Exclude<OsSandboxEngine, 'none'>;
  readonly worktreePath: string;
  readonly command: string;
  readonly networkMode?: 'none' | 'host';
}): { readonly binary: string; readonly args: readonly string[] } {
  const cleanCmd = options.command.trim();
  if (!cleanCmd || cleanCmd.includes('\0')) {
    throw new Error('Invalid OS sandbox command.');
  }
  const absWorktree = existsSync(options.worktreePath)
    ? realpathSync(options.worktreePath)
    : resolve(options.worktreePath);
  const allowNet = options.networkMode === 'host';

  if (options.engine === 'sandbox-exec') {
    const profile = buildSeatbeltProfile({ worktreePath: absWorktree, allowNetwork: allowNet });
    return {
      binary: '/usr/bin/sandbox-exec',
      args: ['-p', profile, '/bin/sh', '-lc', cleanCmd],
    };
  }

  const roMounts = ['/usr', '/bin', '/lib', '/lib64', '/etc/alternatives', '/etc/ssl', '/opt'].filter((p) =>
    existsSync(p),
  );
  const args: string[] = [
    '--die-with-parent',
    '--unshare-pid',
    ...(allowNet ? [] : ['--unshare-net']),
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/tmp',
  ];
  for (const mount of roMounts) {
    args.push('--ro-bind', mount, mount);
  }
  args.push('--bind', absWorktree, absWorktree, '--chdir', absWorktree, '/bin/sh', '-lc', cleanCmd);

  return {
    binary: 'bwrap',
    args,
  };
}

/** Execute a command inside the native OS sandbox (or return dry-run invocation without executing). */
export async function runInOsSandbox(options: OsSandboxRunOptions): Promise<OsSandboxRunResult> {
  const startedAt = Date.now();
  const probe = probeOsSandbox();
  const engine: OsSandboxEngine = options.engineOverride ?? probe.engine;

  if (engine === 'none') {
    return {
      ok: false,
      engine: 'none',
      dryRun: Boolean(options.dryRun),
      command: options.command,
      argv: [],
      exitCode: 127,
      stdout: '',
      stderr: probe.note,
      durationMs: Date.now() - startedAt,
      note: probe.note,
    };
  }

  const built = buildOsSandboxArgs({
    engine,
    worktreePath: options.worktreePath,
    command: options.command,
    networkMode: options.networkMode ?? 'none',
  });
  const argv = [built.binary, ...built.args];

  if (options.dryRun) {
    return {
      ok: true,
      engine,
      dryRun: true,
      command: options.command,
      argv,
      exitCode: 0,
      stdout: `Dry-run (${engine}): ${built.binary} ${built.args.slice(0, 6).join(' ')} …`,
      stderr: '',
      durationMs: Date.now() - startedAt,
      note: `Dry-run validated (${engine}, network=${options.networkMode ?? 'none'}).`,
    };
  }

  const timeoutMs = Math.max(2_000, Math.min(180_000, options.timeoutMs ?? 60_000));
  const safeEnv = buildSafeChildEnv({
    extraEnv: { TAKSAL_SANDBOX: engine },
  });

  return new Promise<OsSandboxRunResult>((resolveRun) => {
    const child = spawn(built.binary, [...built.args], {
      cwd: resolve(options.worktreePath),
      env: safeEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const cap = 64_000;

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < cap) stdout += chunk.toString('utf8').slice(0, cap - stdout.length);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < cap) stderr += chunk.toString('utf8').slice(0, cap - stderr.length);
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void killProcessTree(child, 800).catch(() => undefined);
      resolveRun({
        ok: false,
        engine,
        dryRun: false,
        command: options.command,
        argv,
        exitCode: 124,
        stdout,
        stderr: `${stderr}\nOS sandbox timed out after ${timeoutMs}ms.`.trim(),
        durationMs: Date.now() - startedAt,
        note: `Timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);
    timer.unref?.();

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({
        ok: false,
        engine,
        dryRun: false,
        command: options.command,
        argv,
        exitCode: 1,
        stdout,
        stderr: err.message,
        durationMs: Date.now() - startedAt,
        note: err.message,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const exitCode = code ?? 1;
      resolveRun({
        ok: exitCode === 0,
        engine,
        dryRun: false,
        command: options.command,
        argv,
        exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
        note: exitCode === 0 ? `Completed in ${engine} sandbox.` : `Exited with code ${exitCode}.`,
      });
    });
  });
}
