/**
 * Optional Isolated Docker Worktree Sandbox Runner (`server/dockerSandbox.ts`).
 *
 * Wave 62.3: Executes commands/tests inside an ephemeral, capability-dropped Docker container
 * mounted strictly to the isolated Git worktree (`-v <worktree>:/workspace:rw`, `--cap-drop=ALL`,
 * `--security-opt=no-new-privileges`, `--network=none` by default, memory/CPU/PID limits, zero host secrets).
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';

export interface DockerSandboxProbe {
  readonly dockerInstalled: boolean;
  readonly daemonReachable: boolean;
  readonly version: string | null;
  readonly defaultImage: string;
  readonly note: string;
}

export interface DockerSandboxRunOptions {
  readonly worktreePath: string;
  readonly command: string;
  readonly image?: string;
  readonly networkMode?: 'none' | 'bridge';
  readonly memoryMb?: number;
  readonly cpus?: number;
  readonly timeoutMs?: number;
  readonly dryRun?: boolean;
}

export interface DockerSandboxRunResult {
  readonly ok: boolean;
  readonly dryRun: boolean;
  readonly image: string;
  readonly args: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
}

const DEFAULT_SANDBOX_IMAGE = 'node:22-alpine';
const VALID_IMAGE_RX = /^[a-zA-Z0-9._/:@-]{2,128}$/;

export function sanitizeDockerImage(raw?: string): string {
  const candidate = (raw ?? DEFAULT_SANDBOX_IMAGE).trim();
  if (!VALID_IMAGE_RX.test(candidate) || candidate.startsWith('-')) {
    throw new Error(`Invalid Docker image name: "${candidate}"`);
  }
  return candidate;
}

/** Probe whether Docker CLI and daemon are available for isolated sandbox runs. */
export function probeDockerSandbox(): DockerSandboxProbe {
  let version: string | null = null;
  try {
    version = execFileSync('docker', ['--version'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return {
      dockerInstalled: false,
      daemonReachable: false,
      version: null,
      defaultImage: DEFAULT_SANDBOX_IMAGE,
      note: 'Docker CLI not found on PATH. Falling back to host worktree sandbox.',
    };
  }

  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {
      dockerInstalled: true,
      daemonReachable: true,
      version,
      defaultImage: DEFAULT_SANDBOX_IMAGE,
      note: 'Docker daemon reachable — isolated container sandbox ready.',
    };
  } catch {
    return {
      dockerInstalled: true,
      daemonReachable: false,
      version,
      defaultImage: DEFAULT_SANDBOX_IMAGE,
      note: 'Docker CLI installed, but daemon is stopped or unreachable.',
    };
  }
}

/** Build hardened `docker run` CLI args strictly scoped to a single Git worktree. */
export function buildDockerSandboxArgs(options: DockerSandboxRunOptions): {
  readonly image: string;
  readonly args: readonly string[];
} {
  const worktree = resolve(options.worktreePath);
  if (/[:\0\r\n]/.test(worktree)) {
    throw new Error(`Invalid worktree path for Docker bind mount: "${options.worktreePath}"`);
  }
  if (!existsSync(worktree)) {
    throw new Error(`Worktree directory does not exist: ${worktree}`);
  }
  const cmd = options.command.trim();
  if (!cmd) {
    throw new Error('Docker sandbox command cannot be empty.');
  }
  const image = sanitizeDockerImage(options.image);
  const networkMode = options.networkMode === 'bridge' ? 'bridge' : 'none';
  const memoryMb = Math.max(128, Math.min(8192, Math.floor(options.memoryMb ?? 1024)));
  const cpus = Math.max(0.5, Math.min(8, Number(options.cpus ?? 2) || 2));

  const args: string[] = [
    'run',
    '--rm',
    '--init',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    `--network=${networkMode}`,
    `--memory=${memoryMb}m`,
    `--cpus=${cpus}`,
    '--pids-limit=256',
    '-v',
    `${worktree}:/workspace:rw`,
    '-w',
    '/workspace',
    '-e',
    'CI=1',
    '-e',
    'PAGER=cat',
    image,
    'sh',
    '-lc',
    cmd,
  ];
  return { image, args };
}

/** Execute a command inside a hardened ephemeral Docker container mounted to the worktree. */
export async function runInDockerSandbox(options: DockerSandboxRunOptions): Promise<DockerSandboxRunResult> {
  const { image, args } = buildDockerSandboxArgs(options);
  if (options.dryRun) {
    return {
      ok: true,
      dryRun: true,
      image,
      args,
      exitCode: 0,
      stdout: `docker ${args.join(' ')}`,
      stderr: '',
      durationMs: 0,
    };
  }

  const probe = probeDockerSandbox();
  if (!probe.daemonReachable) {
    return {
      ok: false,
      dryRun: false,
      image,
      args,
      exitCode: 125,
      stdout: '',
      stderr: probe.note,
      durationMs: 0,
    };
  }

  const timeoutMs = Math.max(2000, Math.min(300_000, options.timeoutMs ?? 60_000));
  const startedAt = Date.now();

  return await new Promise<DockerSandboxRunResult>((resolvePromise) => {
    const child = spawn('docker', [...args], {
      cwd: resolve(options.worktreePath),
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
        image,
        args,
        exitCode,
        stdout: stdout.trimEnd(),
        stderr: timedOut ? `${stderr.trimEnd()}\n[sandbox timed out]`.trim() : stderr.trimEnd(),
        durationMs: Math.max(0, Date.now() - startedAt),
      });
    };

    child.on('error', (err) => {
      stderr += `\n${err.message}`;
      finish(125);
    });
    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : 1);
    });
  });
}
