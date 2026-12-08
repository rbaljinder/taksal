/**
 * Session-scoped process, Docker container, port allocation, and built-in Browser Preview
 * verification manager (`server/processes.ts`).
 *
 * Uses `@mistriwork/acp`'s `spawnManagedSubprocess`, `buildSafeChildEnv`, and `killProcessTree`
 * so every test app, dev server, or Docker container started from a session is deterministically
 * port-isolated, tagged, observable, and torn down cleanly without orphan leaks.
 */
import { execFile, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildSafeChildEnv, killProcessTree, spawnManagedSubprocess } from '@mistriwork/acp';

const execFileAsync = promisify(execFile);

export type SessionProcessKind = 'process' | 'docker' | 'compose' | 'discovered';
export type SessionProcessStatus = 'starting' | 'running' | 'healthy' | 'unhealthy' | 'stopped' | 'failed';

export interface ManagedProcessSnapshot {
  readonly kind: SessionProcessKind;
  readonly pid: number | null;
  readonly pgid: number | null;
  readonly containerId: string | null;
  readonly composeProject: string;
  readonly port: number | null;
  readonly previewUrl: string | null;
  readonly status: SessionProcessStatus;
  readonly logTail: string;
}

export interface DiscoveredDockerContainer {
  readonly containerId: string;
  readonly name: string;
  readonly image: string;
  readonly state: string;
  readonly statusText: string;
  readonly port: number | null;
  readonly previewUrl: string | null;
  readonly composeProject: string | null;
  readonly logTail: string;
}

export interface PreviewInspectionResult {
  readonly url: string;
  readonly ok: boolean;
  readonly statusCode: number;
  readonly contentType: string;
  readonly title: string;
  readonly html: string;
  readonly elapsedMs: number;
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly string[];
  readonly screenshotDataUrl: string | null;
  readonly error?: string;
}

interface LiveHandle {
  readonly child: ChildProcess;
  readonly pid: number;
  readonly pgid: number;
  readonly sessionId: number;
  readonly workspaceId: number;
  readonly name: string;
  readonly command: string;
  readonly kind: SessionProcessKind;
  readonly composeProject: string;
  port: number | null;
  exited: boolean;
  exitCode: number | null;
  logs: string;
}

const MAX_LOG_CHARS = 12_000;
const liveHandlesByPid = new Map<number, LiveHandle>();

export interface ProcessLogEvent {
  readonly type: 'chunk' | 'exit';
  readonly pid: number;
  readonly data?: string;
  readonly exitCode?: number;
}

type ProcessLogListener = (event: ProcessLogEvent) => void;
const processLogSubscribers = new Map<number, Set<ProcessLogListener>>();

function emitProcessLogEvent(pid: number, event: ProcessLogEvent): void {
  const subs = processLogSubscribers.get(pid);
  if (!subs || subs.size === 0) return;
  for (const listener of subs) {
    try {
      listener(event);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeProcessLogsByPid(pid: number, listener: ProcessLogListener): () => void {
  let subs = processLogSubscribers.get(pid);
  if (!subs) {
    subs = new Set();
    processLogSubscribers.set(pid, subs);
  }
  subs.add(listener);

  const handle = liveHandlesByPid.get(pid);
  if (handle?.logs) {
    listener({ type: 'chunk', pid, data: handle.logs });
  }
  if (handle?.exited) {
    listener({ type: 'exit', pid, exitCode: handle.exitCode ?? 0 });
  }

  return () => {
    const set = processLogSubscribers.get(pid);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) processLogSubscribers.delete(pid);
  };
}

export interface OptionalPlaywrightModule {
  readonly chromium: {
    launch: (opts: { headless: boolean }) => Promise<{
      newContext: (opts: {
        viewport?: { width: number; height: number };
        colorScheme?: 'dark' | 'light';
      }) => Promise<{
        newPage: () => Promise<{
          on: (event: string, listener: (...args: any[]) => void) => void;
          goto: (url: string, opts?: { waitUntil?: string; timeout?: number }) => Promise<{ status?: () => number } | null>;
          waitForTimeout: (ms: number) => Promise<void>;
          title: () => Promise<string>;
          url: () => string;
          screenshot: (opts?: { type?: 'png' | 'jpeg' }) => Promise<Buffer>;
          locator: (selector: string) => {
            first: () => {
              click: (opts?: { timeout?: number }) => Promise<void>;
              fill: (val: string, opts?: { timeout?: number }) => Promise<void>;
            };
          };
          mouse: {
            click: (x: number, y: number) => Promise<void>;
            wheel: (dx: number, dy: number) => Promise<void>;
          };
        }>;
        close: () => Promise<void>;
      }>;
      close: () => Promise<void>;
    }>;
  };
}

/**
 * Dynamically load optional `playwright` at runtime without requiring it in `package.json`
 * so `git clone && npm install && npx taksal` typechecks and starts immediately in ~4s.
 */
export async function loadOptionalPlaywright(): Promise<OptionalPlaywrightModule | null> {
  try {
    const pkgName: string = 'playwright';
    const mod = (await import(pkgName)) as Partial<OptionalPlaywrightModule>;
    return mod?.chromium?.launch ? (mod as OptionalPlaywrightModule) : null;
  } catch {
    return null;
  }
}

/** Deterministic per-workspace port range so parallel worktrees never collide on :3000 / :5173. */
export function allocateWorkspacePort(workspaceId: number, slot = 0): number {
  const safeWs = Math.max(1, Math.trunc(workspaceId));
  const safeSlot = Math.max(0, Math.min(9, Math.trunc(slot)));
  return 4200 + ((safeWs - 1) % 200) * 10 + safeSlot;
}

/** Deterministic Docker Compose project name isolating networks, volumes, and containers per session worktree. */
export function composeProjectName(sessionId: number, workspaceId: number): string {
  return `taksal-s${Math.max(1, Math.trunc(sessionId))}-w${Math.max(1, Math.trunc(workspaceId))}`;
}

/** Detect whether a command launches a Docker Compose stack, a Docker container, or a native process. */
export function detectServiceKind(command: string): SessionProcessKind {
  const trimmed = command.trim().toLowerCase();
  if (/^docker\s+compose\b|^docker-compose\b/.test(trimmed)) return 'compose';
  if (/^docker\s+run\b/.test(trimmed)) return 'docker';
  return 'process';
}

/** Inject Taksal session & workspace labels into `docker run` commands so containers remain traceable. */
export function injectDockerLabels(command: string, sessionId: number, workspaceId: number): string {
  if (!/^\s*docker\s+run\b/i.test(command)) return command;
  if (command.includes('taksal.session=')) return command;
  return command.replace(
    /^(\s*docker\s+run\b)/i,
    `$1 --label taksal.session=${sessionId} --label taksal.workspace=${workspaceId}`,
  );
}

/** Extract a listening localhost port from dev server stdout/stderr lines. */
export function extractPortFromLogs(text: string): number | null {
  const patterns = [
    /https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::\]):(\d{2,5})/i,
    /listening\s+(?:on|at)\s+(?:port\s+)?(?:https?:\/\/[^:\s]+:)?(\d{2,5})/i,
    /port\s*[=:]\s*(\d{2,5})/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m?.[1]) {
      const p = Number(m[1]);
      if (Number.isInteger(p) && p >= 80 && p <= 65535) return p;
    }
  }
  return null;
}

export interface SiblingServiceInfo {
  readonly alias: string;
  readonly name: string;
  readonly port: number | null;
  readonly previewUrl?: string | null;
}

/**
 * Convert running sibling worktree services in a multi-repo session into deterministic
 * `TAKSAL_SVC_<ALIAS>_URL` / `TAKSAL_SVC_<ALIAS>_PORT` env vars so frontend worktrees
 * automatically connect to their sibling backend worktree's isolated port.
 */
export function buildSiblingServiceEnv(siblings: readonly SiblingServiceInfo[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of siblings) {
    if (!s.port && !s.previewUrl) continue;
    const rawKey = (s.alias || s.name || 'svc')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    if (!rawKey) continue;
    const url = s.previewUrl?.trim() || (s.port ? `http://127.0.0.1:${s.port}` : '');
    if (url) out[`TAKSAL_SVC_${rawKey}_URL`] = url;
    if (s.port) out[`TAKSAL_SVC_${rawKey}_PORT`] = String(s.port);
  }
  return out;
}

export interface PortCollisionEntry {
  readonly port: number;
  readonly processes: readonly { readonly id: number; readonly sessionId: number; readonly name: string; readonly status: string }[];
}

/** Detect duplicate active listening ports across all sessions/worktrees in the fleet. */
export function detectPortCollisions(
  rows: readonly { readonly id: number; readonly session_id: number; readonly name: string; readonly port: number | null; readonly status: string }[],
): PortCollisionEntry[] {
  const byPort = new Map<number, Array<{ id: number; sessionId: number; name: string; status: string }>>();
  for (const r of rows) {
    if (!r.port || !['healthy', 'running', 'starting'].includes(r.status)) continue;
    const arr = byPort.get(r.port) ?? [];
    arr.push({ id: r.id, sessionId: r.session_id, name: r.name, status: r.status });
    byPort.set(r.port, arr);
  }
  const collisions: PortCollisionEntry[] = [];
  for (const [port, list] of byPort.entries()) {
    if (list.length >= 2) collisions.push({ port, processes: list });
  }
  return collisions.sort((a, b) => a.port - b.port);
}

/** Build scoped environment variables injected into every managed service and agent shell command. */
export function buildSessionProcessEnv(
  sessionId: number,
  workspaceId: number,
  port?: number | null,
  siblingServices?: readonly SiblingServiceInfo[],
): Record<string, string> {
  const basePort = allocateWorkspacePort(workspaceId, 0);
  const assignedPort = port ?? basePort;
  const siblingEnv = siblingServices ? buildSiblingServiceEnv(siblingServices) : {};
  return buildSafeChildEnv({
    passThroughEnv: ['DOCKER_HOST', 'NVM_DIR'],
    extraEnv: {
      PORT: String(assignedPort),
      TAKSAL_PORT: String(assignedPort),
      TAKSAL_PORT_BASE: String(basePort),
      TAKSAL_SESSION_ID: String(sessionId),
      TAKSAL_WORKSPACE_ID: String(workspaceId),
      COMPOSE_PROJECT_NAME: composeProjectName(sessionId, workspaceId),
      ...siblingEnv,
    },
  });
}

/** Strict loopback-only URL validator to prevent SSRF in built-in Preview fetches. */
export function normalizeLoopbackPreviewUrl(rawUrl: string, pathSuffix = ''): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid preview URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Preview URL must use http:// or https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
    throw new Error(`Preview inspection is restricted to loopback hosts (localhost / 127.0.0.1); refused "${host}".`);
  }
  if (pathSuffix.trim()) {
    const cleanPath = pathSuffix.trim().startsWith('/') ? pathSuffix.trim() : `/${pathSuffix.trim()}`;
    return new URL(cleanPath, `${parsed.protocol}//${parsed.host}`);
  }
  return parsed;
}

/** Fast TCP connect probe to check whether a local port is accepting connections. */
export function probeLocalPort(port: number, timeoutMs = 450): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = netConnect({ host: '127.0.0.1', port });
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function isPidAlive(pid: number | null | undefined): boolean {
  if (!pid || !Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function appendRingLog(existing: string, chunk: string): string {
  const combined = existing + chunk;
  return combined.length > MAX_LOG_CHARS ? combined.slice(-MAX_LOG_CHARS) : combined;
}

/**
 * Start a session-scoped background process, test app, or Docker container inside the worktree.
 * Waits briefly (~900ms) so fast-starting HTTP apps and early crashes report accurate status immediately.
 */
export async function startManagedService(opts: {
  readonly sessionId: number;
  readonly workspaceId: number;
  readonly cwd: string;
  readonly name: string;
  readonly command: string;
  readonly port?: number | null;
  readonly slot?: number;
  readonly siblingServices?: readonly SiblingServiceInfo[];
}): Promise<ManagedProcessSnapshot> {
  const effectiveCwd = existsSync(opts.cwd) ? opts.cwd : process.cwd();
  const rawCommand =
    opts.command.trim() === 'taksal:demo-http'
      ? 'node -e "const h=require(\'http\');h.createServer((q,s)=>{s.writeHead(200,{\'content-type\':\'text/html\'});s.end(\'<!doctype html><html><head><title>Taksal Worktree Test App</title><meta name=color-scheme content=dark></head><body style=font-family:system-ui;padding:32px><h1>Taksal Isolated Test App</h1><p>Serving on deterministic worktree port \'+process.env.PORT+\' · session \'+process.env.TAKSAL_SESSION_ID+\' · compose \'+process.env.COMPOSE_PROJECT_NAME+\'.</p></body></html>\');}).listen(process.env.PORT,()=>console.log(\'Listening on http://127.0.0.1:\'+process.env.PORT));"'
      : opts.command;
  const kind = detectServiceKind(rawCommand);
  const composeProject = composeProjectName(opts.sessionId, opts.workspaceId);
  const assignedPort =
    typeof opts.port === 'number' && Number.isInteger(opts.port) && opts.port > 0
      ? opts.port
      : allocateWorkspacePort(opts.workspaceId, opts.slot ?? 0);
  const preparedCommand =
    kind === 'docker' ? injectDockerLabels(rawCommand, opts.sessionId, opts.workspaceId) : rawCommand;

  const basePort = allocateWorkspacePort(opts.workspaceId, 0);
  const siblingEnv = opts.siblingServices ? buildSiblingServiceEnv(opts.siblingServices) : {};
  const child = spawnManagedSubprocess({
    command: '/bin/sh',
    args: ['-c', preparedCommand],
    cwd: effectiveCwd,
    passThroughEnv: ['DOCKER_HOST', 'NVM_DIR'],
    extraEnv: {
      PORT: String(assignedPort),
      TAKSAL_PORT: String(assignedPort),
      TAKSAL_PORT_BASE: String(basePort),
      TAKSAL_SESSION_ID: String(opts.sessionId),
      TAKSAL_WORKSPACE_ID: String(opts.workspaceId),
      COMPOSE_PROJECT_NAME: composeProject,
      ...siblingEnv,
    },
  });

  const pid = child.pid ?? null;
  const pgid = pid;
  let handle: LiveHandle | null = null;
  if (pid) {
    handle = {
      child,
      pid,
      pgid: pid,
      sessionId: opts.sessionId,
      workspaceId: opts.workspaceId,
      name: opts.name,
      command: preparedCommand,
      kind,
      composeProject,
      port: assignedPort,
      exited: false,
      exitCode: null,
      logs: '',
    };
    liveHandlesByPid.set(pid, handle);
  }

  const onChunk = (buf: Buffer | string) => {
    if (!handle) return;
    const text = typeof buf === 'string' ? buf : buf.toString('utf8');
    handle.logs = appendRingLog(handle.logs, text);
    const detected = extractPortFromLogs(text);
    if (detected) handle.port = detected;
    emitProcessLogEvent(handle.pid, { type: 'chunk', pid: handle.pid, data: text });
  };
  child.stdout?.on('data', onChunk);
  child.stderr?.on('data', onChunk);
  child.once('exit', (code) => {
    if (!handle) return;
    handle.exited = true;
    handle.exitCode = code ?? 0;
    emitProcessLogEvent(handle.pid, { type: 'exit', pid: handle.pid, exitCode: handle.exitCode });
  });
  child.once('error', (err) => {
    if (!handle) return;
    handle.exited = true;
    handle.exitCode = 1;
    const msg = `\n[spawn error] ${err.message}\n`;
    handle.logs = appendRingLog(handle.logs, msg);
    emitProcessLogEvent(handle.pid, { type: 'chunk', pid: handle.pid, data: msg });
    emitProcessLogEvent(handle.pid, { type: 'exit', pid: handle.pid, exitCode: 1 });
  });
  child.unref();

  // Wait up to 900ms for immediate startup output, port announcement, or fast crash.
  await new Promise((r) => setTimeout(r, 900));

  const finalPort = handle?.port ?? assignedPort;
  const portReady = finalPort ? await probeLocalPort(finalPort, 300) : false;
  let status: SessionProcessStatus = 'running';
  if (handle?.exited) {
    // `docker run -d` or `docker compose up -d` exits 0 while leaving containers running!
    status = handle.exitCode === 0 ? (portReady ? 'healthy' : kind === 'docker' || kind === 'compose' ? 'running' : 'stopped') : 'failed';
  } else if (portReady) {
    status = 'healthy';
  } else {
    status = 'starting';
  }

  return {
    kind,
    pid,
    pgid,
    containerId: null,
    composeProject,
    port: finalPort,
    previewUrl: finalPort ? `http://127.0.0.1:${finalPort}` : null,
    status,
    logTail: handle?.logs.trim() || `Started \`${preparedCommand}\` (PORT=${finalPort})`,
  };
}

/** Cleanly stop a tracked process tree, Docker container, or Compose stack. */
export async function stopManagedService(target: {
  readonly pid?: number | null;
  readonly pgid?: number | null;
  readonly containerId?: string | null;
  readonly composeProject?: string | null;
  readonly kind?: string | null;
}): Promise<{ readonly stopped: boolean; readonly note: string }> {
  const notes: string[] = [];

  if (target.pid) {
    const h = liveHandlesByPid.get(target.pid);
    if (h) {
      try {
        await killProcessTree(h.child);
        notes.push(`terminated process group ${h.pgid}`);
      } catch {
        // Already exited.
      }
      h.exited = true;
      liveHandlesByPid.delete(target.pid);
    } else if (isPidAlive(target.pid)) {
      try {
        process.kill(-(target.pgid || target.pid), 'SIGTERM');
        notes.push(`signaled process group ${target.pgid || target.pid}`);
      } catch {
        try {
          process.kill(target.pid, 'SIGTERM');
          notes.push(`signaled pid ${target.pid}`);
        } catch {
          // Already exited.
        }
      }
    }
  }

  if (target.containerId) {
    try {
      await execFileAsync('docker', ['rm', '-f', target.containerId], { timeout: 8_000 });
      notes.push(`removed container ${target.containerId.slice(0, 12)}`);
    } catch {
      // Docker may not be available or container already gone.
    }
  } else if (target.kind === 'compose' && target.composeProject) {
    try {
      await execFileAsync('docker', ['compose', '-p', target.composeProject, 'down'], { timeout: 12_000 });
      notes.push(`stopped compose project ${target.composeProject}`);
    } catch {
      // Ignore if docker compose isn't active.
    }
  }

  return {
    stopped: true,
    note: notes.length > 0 ? notes.join('; ') : 'marked stopped',
  };
}

function parseDockerPublishedPort(portsRaw: string): number | null {
  // Examples: "0.0.0.0:4210->3000/tcp, :::4210->3000/tcp" or "127.0.0.1:5432->5432/tcp"
  const m = /(?:0\.0\.0\.0|127\.0\.0\.1|\[::\]):(\d{2,5})->/.exec(portsRaw);
  if (m?.[1]) {
    const p = Number(m[1]);
    if (Number.isInteger(p) && p >= 80 && p <= 65535) return p;
  }
  return null;
}

/** Query Docker daemon (if running) for containers labeled with this Taksal session or Compose project. */
export async function discoverSessionDockerContainers(
  sessionId: number,
  composeProject: string,
): Promise<DiscoveredDockerContainer[]> {
  const seen = new Map<string, DiscoveredDockerContainer>();
  const filters = [`label=taksal.session=${sessionId}`, `label=com.docker.compose.project=${composeProject}`];

  for (const filter of filters) {
    try {
      const { stdout } = await execFileAsync('docker', ['ps', '-a', '--filter', filter, '--format', '{{json .}}'], {
        timeout: 4_000,
      });
      for (const line of stdout.split('\n').map((l) => l.trim()).filter(Boolean)) {
        try {
          const item = JSON.parse(line) as {
            ID?: string;
            Names?: string;
            Image?: string;
            State?: string;
            Status?: string;
            Ports?: string;
          };
          const id = String(item.ID ?? '').trim();
          if (!id || seen.has(id)) continue;
          const port = parseDockerPublishedPort(String(item.Ports ?? ''));
          let logTail = '';
          try {
            const logRes = await execFileAsync('docker', ['logs', '--tail', '40', id], { timeout: 3_000 });
            logTail = (logRes.stdout || logRes.stderr || '').slice(-MAX_LOG_CHARS);
          } catch {
            // Ignore log read errors.
          }
          seen.set(id, {
            containerId: id,
            name: String(item.Names ?? id).replace(/^\//, ''),
            image: String(item.Image ?? 'container'),
            state: String(item.State ?? 'unknown').toLowerCase(),
            statusText: String(item.Status ?? ''),
            port,
            previewUrl: port ? `http://127.0.0.1:${port}` : null,
            composeProject,
            logTail,
          });
        } catch {
          // Ignore malformed JSON line.
        }
      }
    } catch {
      // Docker daemon unavailable or not installed — gracefully skip.
      break;
    }
  }
  return Array.from(seen.values());
}

/** Reconcile an existing `session_process` row against in-memory handles and live TCP port health. */
export async function reconcileManagedProcessRow(row: {
  readonly pid: number | null;
  readonly port: number | null;
  readonly kind: string;
  readonly status: string;
  readonly log_tail: string | null;
}): Promise<{ readonly status: SessionProcessStatus; readonly port: number | null; readonly logTail: string }> {
  const handle = row.pid ? liveHandlesByPid.get(row.pid) : undefined;
  const port = handle?.port ?? row.port;
  const logTail = handle?.logs.trim() || row.log_tail || '';
  const portReady = port ? await probeLocalPort(port, 300) : false;

  if (handle) {
    if (handle.exited) {
      return {
        status: handle.exitCode === 0 ? (portReady ? 'healthy' : 'stopped') : 'failed',
        port,
        logTail,
      };
    }
    return { status: portReady ? 'healthy' : 'running', port, logTail };
  }

  if (row.status === 'stopped') {
    return { status: 'stopped', port, logTail };
  }
  if (portReady) {
    return { status: 'healthy', port, logTail };
  }
  if (row.pid && isPidAlive(row.pid)) {
    return { status: 'running', port, logTail };
  }
  return {
    status: row.kind === 'docker' || row.kind === 'compose' ? (row.status as SessionProcessStatus) : 'stopped',
    port,
    logTail,
  };
}

/**
 * Inspect a running loopback app URL safely on the server:
 * - Fetches live HTTP status, title, and HTML (with injected `<base>` so relative assets resolve)
 * - Optionally renders via headless Playwright (if available) to capture real browser console
 *   errors, failed 4xx/5xx network calls, and a live PNG screenshot data URL that works remotely
 *   with zero CSP issues under Mistri's strict `img-src data: blob:` + `frame-src blob:` policy!
 */
export async function inspectLocalPreviewUrl(opts: {
  readonly url: string;
  readonly path?: string;
  readonly captureScreenshot?: boolean;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
}): Promise<PreviewInspectionResult> {
  const started = Date.now();
  const targetUrl = normalizeLoopbackPreviewUrl(opts.url, opts.path ?? '');
  const href = targetUrl.toString();

  let statusCode = 0;
  let contentType = 'text/html';
  let html = '';
  let title = targetUrl.host;
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  let screenshotDataUrl: string | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      const res = await fetch(href, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' },
      });
      statusCode = res.status;
      contentType = res.headers.get('content-type') ?? 'text/plain';
      const rawBody = (await res.text()).slice(0, 180_000);
      if (contentType.includes('html')) {
        const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawBody);
        if (titleMatch?.[1]) title = titleMatch[1].trim().slice(0, 120);
        // Strip <base> tags so opaque blob: iframe rendering obeys Mistri's strict `base-uri 'none'` CSP.
        html = rawBody.replace(/<base\b[^>]*>/gi, '');
      } else {
        const escaped = rawBody
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        html = `<!doctype html><html><body style="margin:0;padding:16px;font:13px/1.5 ui-monospace,monospace;background:#0f1117;color:#e6edf3;white-space:pre-wrap;">${escaped}</body></html>`;
      }
      if (statusCode >= 400) {
        failedRequests.push(`HTTP ${statusCode} ${href}`);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      url: href,
      ok: false,
      statusCode: 0,
      contentType: 'text/plain',
      title: 'Connection Refused',
      html: '',
      elapsedMs: Date.now() - started,
      consoleErrors: [],
      failedRequests: [`Failed to reach ${href}: ${msg}`],
      screenshotDataUrl: null,
      error: `Could not connect to ${href} (${msg}). Start the service in the Processes tab first.`,
    };
  }

  // Optional live headless Chromium verification + screenshot capture (when Playwright is installed).
  if (opts.captureScreenshot) {
    try {
      const pw = await loadOptionalPlaywright();
      if (pw) {
        const browser = await pw.chromium.launch({ headless: true });
        try {
          const context = await browser.newContext({
            viewport: {
              width: Math.min(1440, Math.max(360, opts.viewportWidth ?? 1120)),
              height: Math.min(960, Math.max(480, opts.viewportHeight ?? 700)),
            },
          });
          const p = await context.newPage();
          p.on('pageerror', (e: Error) => consoleErrors.push(`pageerror: ${e.message}`));
          p.on('console', (m: { type: () => string; text: () => string }) => {
            if (m.type() === 'error') consoleErrors.push(`console.error: ${m.text()}`);
          });
          p.on('response', (resp: { status: () => number; url: () => string }) => {
            if (resp.status() >= 400) failedRequests.push(`HTTP ${resp.status()} ${resp.url()}`);
          });
          await p.goto(href, { waitUntil: 'domcontentloaded', timeout: 10_000 });
          await p.waitForTimeout(600);
          const liveTitle = await p.title();
          if (liveTitle) title = liveTitle.slice(0, 120);
          const buf: Buffer = await p.screenshot({ type: 'png' });
          screenshotDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
          await context.close();
        } finally {
          await browser.close();
        }
      }
    } catch {
      // Playwright not installed or headless launch unavailable — HTML snapshot mode still works cleanly.
    }
  }

  return {
    url: href,
    ok: statusCode >= 200 && statusCode < 400 && consoleErrors.length === 0,
    statusCode,
    contentType,
    title,
    html,
    elapsedMs: Date.now() - started,
    consoleErrors: Array.from(new Set(consoleErrors)).slice(0, 20),
    failedRequests: Array.from(new Set(failedRequests)).slice(0, 20),
    screenshotDataUrl,
  };
}

export interface DiscoveredServicePreset {
  readonly name: string;
  readonly command: string;
  readonly kind: 'process' | 'docker' | 'compose';
  readonly source: 'taksal' | 'package.json' | 'docker-compose' | 'makefile';
  readonly defaultPort?: number;
}

/**
 * Auto-discover runnable local app & container presets from `.taksal/services.json`,
 * `package.json`, `docker-compose.yml` / `compose.yml`, and `Makefile`.
 */
export function discoverWorkspaceServices(worktreePath: string): DiscoveredServicePreset[] {
  if (!worktreePath || !existsSync(worktreePath)) return [];
  const presets: DiscoveredServicePreset[] = [];
  const seen = new Set<string>();
  const add = (p: DiscoveredServicePreset) => {
    const key = `${p.name.toLowerCase()}::${p.command}`;
    if (seen.has(key)) return;
    seen.add(key);
    presets.push(p);
  };

  // 1. Explicit `.taksal/services.json`
  const taksalCfg = join(worktreePath, '.taksal', 'services.json');
  if (existsSync(taksalCfg)) {
    try {
      const parsed = JSON.parse(readFileSync(taksalCfg, 'utf8')) as {
        services?: Array<{ name?: string; command?: string; kind?: string; port?: number }>;
      };
      for (const s of parsed.services ?? []) {
        if (!s.name || !s.command) continue;
        add({
          name: s.name,
          command: s.command,
          kind: s.kind === 'docker' || s.kind === 'compose' ? s.kind : 'process',
          source: 'taksal',
          ...(typeof s.port === 'number' ? { defaultPort: s.port } : {}),
        });
      }
    } catch {
      // ignore malformed services.json
    }
  }

  // 2. `package.json` scripts
  const pkgPath = join(worktreePath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      for (const key of ['dev', 'start', 'preview', 'serve', 'storybook']) {
        if (scripts[key]) {
          add({
            name: key === 'dev' ? 'dev-server' : key,
            command: `npm run ${key}`,
            kind: 'process',
            source: 'package.json',
          });
        }
      }
    } catch {
      // ignore malformed package.json
    }
  }

  // 3. `docker-compose.yml` / `compose.yml`
  for (const composeFile of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    if (existsSync(join(worktreePath, composeFile))) {
      add({
        name: 'compose-stack',
        command: `docker compose -f ${composeFile} up -d`,
        kind: 'compose',
        source: 'docker-compose',
      });
      break;
    }
  }

  // 4. `Makefile` dev/serve targets
  const makefile = join(worktreePath, 'Makefile');
  if (existsSync(makefile)) {
    try {
      const mk = readFileSync(makefile, 'utf8');
      for (const target of ['dev', 'run', 'serve']) {
        if (new RegExp(`^${target}:`, 'm').test(mk)) {
          add({
            name: `make-${target}`,
            command: `make ${target}`,
            kind: 'process',
            source: 'makefile',
          });
        }
      }
    } catch {
      // ignore
    }
  }

  return presets.slice(0, 8);
}

export interface PreviewConsoleEntry {
  readonly level: string;
  readonly text: string;
}

export interface PreviewNetworkEntry {
  readonly method: string;
  readonly url: string;
  readonly status: number;
  readonly failed: boolean;
}

export interface InteractivePreviewResult {
  readonly ok: boolean;
  readonly url: string;
  readonly title: string;
  readonly statusCode: number;
  readonly elapsedMs: number;
  readonly screenshotDataUrl: string | null;
  readonly consoleEntries: readonly PreviewConsoleEntry[];
  readonly networkEntries: readonly PreviewNetworkEntry[];
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly string[];
  readonly note: string;
}

/**
 * Interactive loopback Playwright browser action runner (`navigate`, `click`, `fill`, `scroll`, `reload`).
 * Allows interacting with real SPAs inside Taksal's Preview tab under Mistri's strict CSP
 * while streaming back fresh PNG frames + Console and Network inspector telemetry.
 */
export async function interactLocalPreviewUrl(opts: {
  readonly url: string;
  readonly path?: string;
  readonly action: 'navigate' | 'click' | 'fill' | 'scroll' | 'reload';
  readonly x?: number;
  readonly y?: number;
  readonly selector?: string;
  readonly value?: string;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
}): Promise<InteractivePreviewResult> {
  const started = Date.now();
  const targetUrl = normalizeLoopbackPreviewUrl(opts.url, opts.path ?? '');
  const href = targetUrl.toString();
  const vw = Math.min(1440, Math.max(360, opts.viewportWidth ?? 1120));
  const vh = Math.min(960, Math.max(480, opts.viewportHeight ?? 700));

  const consoleEntries: PreviewConsoleEntry[] = [];
  const networkEntries: PreviewNetworkEntry[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];

  try {
    const pw = await loadOptionalPlaywright();
    if (!pw) {
      return {
        ok: false,
        url: href,
        title: 'Playwright Optional',
        statusCode: 0,
        elapsedMs: Date.now() - started,
        screenshotDataUrl: null,
        consoleEntries,
        networkEntries,
        consoleErrors: [],
        failedRequests,
        note: 'Optional headless browser not installed. Run `npm install -D playwright && npx playwright install chromium` for live interactive clicks (HTML Preview works without it).',
      };
    }
    const browser = await pw.chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: vw, height: vh } });
      const p = await context.newPage();
      p.on('pageerror', (e: Error) => {
        consoleErrors.push(`pageerror: ${e.message}`);
        consoleEntries.push({ level: 'error', text: `pageerror: ${e.message}` });
      });
      p.on('console', (m: { type: () => string; text: () => string }) => {
        const level = m.type();
        const text = m.text().slice(0, 400);
        if (consoleEntries.length < 40) consoleEntries.push({ level, text });
        if (level === 'error') consoleErrors.push(`console.error: ${text}`);
      });
      p.on('response', (resp: { status: () => number; url: () => string; request: () => { method: () => string } }) => {
        const st = resp.status();
        const reqUrl = resp.url();
        const method = resp.request?.()?.method?.() ?? 'GET';
        if (networkEntries.length < 40) {
          networkEntries.push({ method, url: reqUrl.slice(0, 220), status: st, failed: st >= 400 });
        }
        if (st >= 400) failedRequests.push(`HTTP ${st} ${reqUrl}`);
      });

      const navRes = await p.goto(href, { waitUntil: 'domcontentloaded', timeout: 10_000 });
      const statusCode = navRes?.status?.() ?? 200;
      await p.waitForTimeout(350);

      let actionNote = `Loaded ${href}`;
      if (opts.action === 'click') {
        if (opts.selector) {
          await p.locator(opts.selector).first().click({ timeout: 4000 });
          actionNote = `Clicked "${opts.selector}"`;
        } else if (typeof opts.x === 'number' && typeof opts.y === 'number') {
          await p.mouse.click(Math.max(1, Math.min(vw - 1, opts.x)), Math.max(1, Math.min(vh - 1, opts.y)));
          actionNote = `Clicked (${Math.round(opts.x)}, ${Math.round(opts.y)})`;
        }
        await p.waitForTimeout(450);
      } else if (opts.action === 'fill' && opts.selector && opts.value !== undefined) {
        await p.locator(opts.selector).first().fill(opts.value, { timeout: 4000 });
        actionNote = `Filled "${opts.selector}"`;
        await p.waitForTimeout(300);
      } else if (opts.action === 'scroll') {
        const dy = typeof opts.y === 'number' ? opts.y : 320;
        await p.mouse.wheel(0, dy);
        actionNote = `Scrolled ${dy}px`;
        await p.waitForTimeout(250);
      }

      const finalUrl = p.url() || href;
      const title = ((await p.title()) || targetUrl.host).slice(0, 120);
      const buf: Buffer = await p.screenshot({ type: 'png' });
      const screenshotDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      await context.close();

      return {
        ok: statusCode >= 200 && statusCode < 400 && consoleErrors.length === 0,
        url: finalUrl,
        title,
        statusCode,
        elapsedMs: Date.now() - started,
        screenshotDataUrl,
        consoleEntries,
        networkEntries,
        consoleErrors: Array.from(new Set(consoleErrors)).slice(0, 20),
        failedRequests: Array.from(new Set(failedRequests)).slice(0, 20),
        note: `${actionNote} (${statusCode}, ${consoleEntries.length} console, ${networkEntries.length} network).`,
      };
    } finally {
      await browser.close();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      url: href,
      title: 'Interactive Preview Error',
      statusCode: 0,
      elapsedMs: Date.now() - started,
      screenshotDataUrl: null,
      consoleEntries,
      networkEntries,
      consoleErrors: [msg],
      failedRequests,
      note: `Interactive preview failed: ${msg.slice(0, 160)}`,
    };
  }
}

export interface DiscoveredDbHook {
  readonly name: string;
  readonly kind: 'seed' | 'reset' | 'migrate';
  readonly command: string;
  readonly source: 'taksal' | 'package.json' | 'scripts';
}

/**
 * Discover ephemeral worktree DB seed / reset / migrate hooks from:
 * 1. `.taksal/services.json` (`seed_cmd`, `reset_cmd`, `migrate_cmd`)
 * 2. `package.json` (`db:reset`, `db:seed`, `seed`, `migrate`)
 * 3. `scripts/seed*.{mjs,js,ts,sh}`
 */
export function discoverWorktreeDbHooks(worktreePath: string): DiscoveredDbHook[] {
  if (!worktreePath || !existsSync(worktreePath)) return [];
  const hooks: DiscoveredDbHook[] = [];
  const seen = new Set<string>();
  const add = (h: DiscoveredDbHook) => {
    const key = h.command.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    hooks.push(h);
  };

  const taksalCfg = join(worktreePath, '.taksal', 'services.json');
  if (existsSync(taksalCfg)) {
    try {
      const parsed = JSON.parse(readFileSync(taksalCfg, 'utf8')) as {
        seed_cmd?: string;
        reset_cmd?: string;
        migrate_cmd?: string;
      };
      if (parsed.reset_cmd) add({ name: 'Reset DB', kind: 'reset', command: parsed.reset_cmd, source: 'taksal' });
      if (parsed.seed_cmd) add({ name: 'Seed DB', kind: 'seed', command: parsed.seed_cmd, source: 'taksal' });
      if (parsed.migrate_cmd) add({ name: 'Migrate DB', kind: 'migrate', command: parsed.migrate_cmd, source: 'taksal' });
    } catch {
      // ignore malformed json
    }
  }

  const pkgPath = join(worktreePath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      const candidates: Array<{ key: string; name: string; kind: 'seed' | 'reset' | 'migrate' }> = [
        { key: 'db:reset', name: 'DB Reset', kind: 'reset' },
        { key: 'db:seed', name: 'DB Seed', kind: 'seed' },
        { key: 'seed', name: 'Seed Data', kind: 'seed' },
        { key: 'db:migrate', name: 'DB Migrate', kind: 'migrate' },
        { key: 'migrate', name: 'Migrate', kind: 'migrate' },
      ];
      for (const c of candidates) {
        if (scripts[c.key]) {
          add({ name: c.name, kind: c.kind, command: `npm run ${c.key}`, source: 'package.json' });
        }
      }
    } catch {
      // ignore
    }
  }

  const scriptsDir = join(worktreePath, 'scripts');
  if (existsSync(scriptsDir)) {
    try {
      const files = readdirSync(scriptsDir).filter((f) => /^seed.*\.(mjs|js|sh)$/i.test(f)).sort();
      for (const f of files.slice(0, 2)) {
        const cmd = f.endsWith('.sh') ? `bash scripts/${f}` : `node scripts/${f}`;
        add({ name: `Seed (${f})`, kind: 'seed', command: cmd, source: 'scripts' });
      }
    } catch {
      // ignore
    }
  }

  return hooks.slice(0, 6);
}

/** Run an ephemeral DB seed/reset hook inside a worktree with sibling service env injected. */
export async function runWorktreeDbHookCommand(opts: {
  readonly worktreePath: string;
  readonly command: string;
  readonly siblingServices?: readonly SiblingServiceInfo[];
  readonly timeoutMs?: number;
}): Promise<{ readonly ok: boolean; readonly exitCode: number; readonly output: string; readonly elapsedMs: number }> {
  const started = Date.now();
  const siblingEnv = buildSiblingServiceEnv(opts.siblingServices ?? []);
  const env = buildSafeChildEnv({
    extraEnv: {
      ...siblingEnv,
      TAKSAL_WORKTREE: opts.worktreePath,
    },
  });
  try {
    const { stdout, stderr } = await execFileAsync('bash', ['-lc', opts.command], {
      cwd: opts.worktreePath,
      env,
      timeout: opts.timeoutMs ?? 25_000,
      maxBuffer: 512 * 1024,
    });
    const out = `${stdout ?? ''}${stderr ? `\n${stderr}` : ''}`.trim().slice(-2400);
    return { ok: true, exitCode: 0, output: out || '(completed with no output)', elapsedMs: Date.now() - started };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    const out = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`.trim().slice(-2400);
    return {
      ok: false,
      exitCode: typeof e.code === 'number' ? e.code : 1,
      output: out || 'DB hook failed',
      elapsedMs: Date.now() - started,
    };
  }
}

export interface ProcessTelemetrySample {
  readonly pid: number;
  readonly cpuPct: number;
  readonly memMb: number;
}

/** Sample live CPU% and RSS memory (MB) for active managed process PIDs via `ps`. */
export async function sampleLocalProcessTelemetry(
  pids: readonly number[],
): Promise<Record<number, ProcessTelemetrySample>> {
  const valid = Array.from(new Set(pids.filter((p) => Number.isInteger(p) && p > 1)));
  if (valid.length === 0) return {};
  try {
    const { stdout } = await execFileAsync('ps', ['-o', 'pid=,pcpu=,rss=', '-p', valid.join(',')], {
      timeout: 2500,
      maxBuffer: 128 * 1024,
    });
    const map: Record<number, ProcessTelemetrySample> = {};
    for (const line of stdout.split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 3) continue;
      const pid = Number(parts[0]);
      const cpuPct = Math.round((Number(parts[1]) || 0) * 10) / 10;
      const rssKb = Number(parts[2]) || 0;
      if (Number.isInteger(pid) && pid > 0) {
        map[pid] = { pid, cpuPct, memMb: Math.round((rssKb / 1024) * 10) / 10 };
      }
    }
    return map;
  } catch {
    return {};
  }
}

export interface DiscoveredListeningPort {
  readonly port: number;
  readonly pid: number | null;
  readonly processName: string;
  readonly previewUrl: string;
}

/**
 * Best-effort scan of loopback TCP listening ports (>= 1024) so rogue/agent-spawned servers
 * can be adopted into Taksal (`kind: 'discovered'`) with 1 click.
 */
export async function discoverLoopbackListeningPorts(
  excludePorts: readonly number[] = [],
): Promise<DiscoveredListeningPort[]> {
  const excluded = new Set(excludePorts);
  try {
    const { stdout } = await execFileAsync('ss', ['-tlnp'], { timeout: 2500, maxBuffer: 256 * 1024 });
    const found = new Map<number, DiscoveredListeningPort>();
    for (const line of stdout.split('\n')) {
      if (!line.includes('LISTEN')) continue;
      const addrMatch = /(?:127\.0\.0\.1|0\.0\.0\.0|\[::1\]|\[::\]|\*):(\d+)/.exec(line);
      if (!addrMatch) continue;
      const port = Number(addrMatch[1]);
      if (!Number.isInteger(port) || port < 1024 || port > 65535 || excluded.has(port)) continue;
      const procMatch = /users:\(\("([^"]+)",pid=(\d+)/.exec(line);
      found.set(port, {
        port,
        pid: procMatch ? Number(procMatch[2]) : null,
        processName: procMatch ? procMatch[1]! : 'local-server',
        previewUrl: `http://127.0.0.1:${port}`,
      });
    }
    return Array.from(found.values())
      .sort((a, b) => a.port - b.port)
      .slice(0, 12);
  } catch {
    return [];
  }
}
