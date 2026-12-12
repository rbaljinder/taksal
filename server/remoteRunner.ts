/**
 * Remote SSH / VM Execution Runner (`server/remoteRunner.ts`).
 *
 * Wave 64.2:
 * - Persists named remote SSH / cloud VM runner targets in `.taksal/runners.json`.
 * - Hardens host, username, port, identity file, and remote directory validation against
 *   shell/flag injection.
 * - Supports `probeRemoteRunner`, `buildRemoteSshArgs`, and `runOnRemoteRunner` (with `dryRun`
 *   preview and `killProcessTree` timeout guards) so unattended worklist runs survive laptop sleep.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';

export interface RemoteRunnerConfig {
  readonly name: string;
  readonly host: string;
  readonly user: string;
  readonly port: number;
  readonly remoteWorkdir: string;
  readonly identityFile?: string;
  readonly syncMethod: 'git-push' | 'rsync';
  readonly enabled: boolean;
}

export interface RemoteRunnerProbeResult {
  readonly name: string;
  readonly reachable: boolean;
  readonly target: string;
  readonly latencyMs: number;
  readonly note: string;
}

export interface RemoteRunnerExecResult {
  readonly ok: boolean;
  readonly dryRun: boolean;
  readonly runnerName: string;
  readonly args: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
}

const VALID_NAME_RX = /^[a-zA-Z0-9._-]{1,48}$/;
const VALID_HOST_RX = /^[a-zA-Z0-9._:-]{2,128}$/;
const VALID_USER_RX = /^[a-zA-Z0-9._-]{1,64}$/;
const VALID_REMOTE_DIR_RX = /^[a-zA-Z0-9._/~-]{1,200}$/;

export function sanitizeRemoteRunner(input: {
  readonly name: string;
  readonly host: string;
  readonly user?: string;
  readonly port?: number;
  readonly remoteWorkdir: string;
  readonly identityFile?: string;
  readonly syncMethod?: 'git-push' | 'rsync';
  readonly enabled?: boolean;
}): RemoteRunnerConfig {
  const name = input.name.trim();
  const host = input.host.trim();
  const user = (input.user?.trim() || 'ubuntu').trim();
  const remoteWorkdir = input.remoteWorkdir.trim();
  const port = Math.max(1, Math.min(65535, Math.floor(Number(input.port ?? 22) || 22)));

  if (!VALID_NAME_RX.test(name)) throw new Error(`Invalid runner name "${name}".`);
  if (!VALID_HOST_RX.test(host) || host.startsWith('-')) throw new Error(`Invalid SSH host "${host}".`);
  if (!VALID_USER_RX.test(user) || user.startsWith('-')) throw new Error(`Invalid SSH user "${user}".`);
  if (!VALID_REMOTE_DIR_RX.test(remoteWorkdir) || remoteWorkdir.includes('..') || remoteWorkdir.startsWith('-')) {
    throw new Error(`Invalid remote workdir "${remoteWorkdir}".`);
  }

  const identityFile = input.identityFile?.trim();
  if (
    identityFile &&
    (identityFile.startsWith('-') ||
      identityFile.includes('..') ||
      /[;&|`$(){}\[\]<>'"\n\r\0]/.test(identityFile))
  ) {
    throw new Error(`Invalid SSH identity file "${identityFile}".`);
  }

  return {
    name,
    host,
    user,
    port,
    remoteWorkdir,
    ...(identityFile ? { identityFile } : {}),
    syncMethod: input.syncMethod === 'rsync' ? 'rsync' : 'git-push',
    enabled: input.enabled !== false,
  };
}

function runnersFilePath(repoRoot: string): { readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'runners.json');
  if (!abs.startsWith(`${root}/`)) throw new Error('Runners config escapes repository root.');
  return { dir, abs };
}

export function loadRemoteRunners(repoRoot: string): readonly RemoteRunnerConfig[] {
  const { abs } = runnersFilePath(repoRoot);
  if (!existsSync(abs)) return [];
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as { runners?: RemoteRunnerConfig[] };
    return Array.isArray(parsed.runners) ? parsed.runners.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function upsertRemoteRunner(
  repoRoot: string,
  input: Parameters<typeof sanitizeRemoteRunner>[0],
): { readonly saved: RemoteRunnerConfig; readonly runners: readonly RemoteRunnerConfig[] } {
  const saved = sanitizeRemoteRunner(input);
  const { dir, abs } = runnersFilePath(repoRoot);
  const prev = loadRemoteRunners(repoRoot).filter((r) => r.name !== saved.name);
  const runners = [...prev, saved].slice(0, 20);
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, JSON.stringify({ version: 1, runners }, null, 2), 'utf8');
  return { saved, runners };
}

export function removeRemoteRunner(
  repoRoot: string,
  name: string,
): { readonly removed: boolean; readonly runners: readonly RemoteRunnerConfig[] } {
  const { dir, abs } = runnersFilePath(repoRoot);
  const prev = loadRemoteRunners(repoRoot);
  const runners = prev.filter((r) => r.name !== name.trim());
  const removed = runners.length !== prev.length;
  if (removed) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(abs, JSON.stringify({ version: 1, runners }, null, 2), 'utf8');
  }
  return { removed, runners };
}

/** Build hardened `ssh` CLI arguments for executing a command inside the runner's workdir. */
export function buildRemoteSshArgs(runner: RemoteRunnerConfig, command: string): readonly string[] {
  const clean = sanitizeRemoteRunner(runner);
  const cmd = command.trim();
  if (!cmd) throw new Error('Remote command cannot be empty.');
  const escapedDir = clean.remoteWorkdir.replace(/'/g, "'\\''");
  const args: string[] = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=6',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-p',
    String(clean.port),
  ];
  if (clean.identityFile) {
    args.push('-i', clean.identityFile);
  }
  args.push(`${clean.user}@${clean.host}`, '--', `cd '${escapedDir}' && ${cmd}`);
  return args;
}

/** Probe SSH connectivity to a configured remote runner without interactive password prompts. */
export function probeRemoteRunner(runner: RemoteRunnerConfig): RemoteRunnerProbeResult {
  const clean = sanitizeRemoteRunner(runner);
  const target = `${clean.user}@${clean.host}:${clean.port}`;
  const startedAt = Date.now();
  try {
    const args = buildRemoteSshArgs(clean, 'pwd');
    const out = execFileSync('ssh', [...args], {
      encoding: 'utf8',
      timeout: 7000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSafeChildEnv(),
    }).trim();
    return {
      name: clean.name,
      reachable: true,
      target,
      latencyMs: Math.max(0, Date.now() - startedAt),
      note: `Connected to ${target} (${out || clean.remoteWorkdir}).`,
    };
  } catch (err) {
    return {
      name: clean.name,
      reachable: false,
      target,
      latencyMs: Math.max(0, Date.now() - startedAt),
      note: err instanceof Error ? err.message.split('\n')[0]!.slice(0, 180) : 'SSH probe failed.',
    };
  }
}

/** Execute a command on a configured remote SSH/VM runner (supports `dryRun: true`). */
export async function runOnRemoteRunner(
  runner: RemoteRunnerConfig,
  command: string,
  options?: { readonly dryRun?: boolean; readonly timeoutMs?: number },
): Promise<RemoteRunnerExecResult> {
  const args = buildRemoteSshArgs(runner, command);
  if (options?.dryRun) {
    return {
      ok: true,
      dryRun: true,
      runnerName: runner.name,
      args,
      exitCode: 0,
      stdout: `ssh ${args.join(' ')}`,
      stderr: '',
      durationMs: 0,
    };
  }

  const timeoutMs = Math.max(3000, Math.min(300_000, options?.timeoutMs ?? 60_000));
  const startedAt = Date.now();

  return await new Promise<RemoteRunnerExecResult>((resolvePromise) => {
    const child = spawn('ssh', [...args], {
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSafeChildEnv(),
    });
    let stdout = '';
    let stderr = '';
    const MAX_OUT = 64_000;
    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (stdout.length < MAX_OUT) stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < MAX_OUT) stderr += String(chunk);
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessTree(child, 800);
    }, timeoutMs);
    timer.unref?.();

    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const exitCode = timedOut ? 124 : code;
      resolvePromise({
        ok: exitCode === 0,
        dryRun: false,
        runnerName: runner.name,
        args,
        exitCode,
        stdout: stdout.trimEnd(),
        stderr: timedOut ? `${stderr.trimEnd()}\n[remote runner timed out]`.trim() : stderr.trimEnd(),
        durationMs: Math.max(0, Date.now() - startedAt),
      });
    };

    child.on('error', (err) => {
      stderr += `\n${err.message}`;
      finish(255);
    });
    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : 1);
    });
  });
}
