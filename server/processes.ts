/**
 * Session-scoped process, Docker container, port allocation, and built-in Browser Preview
 * verification manager (`server/processes.ts`).
 *
 * Uses `@mistriwork/acp`'s `spawnManagedSubprocess`, `buildSafeChildEnv`, and `killProcessTree`
 * so every test app, dev server, or Docker container started from a session is deterministically
 * port-isolated, tagged, observable, and torn down cleanly without orphan leaks.
 */
import { execFile, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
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

/** Build scoped environment variables injected into every managed service and agent shell command. */
export function buildSessionProcessEnv(
  sessionId: number,
  workspaceId: number,
  port?: number | null,
): Record<string, string> {
  const basePort = allocateWorkspacePort(workspaceId, 0);
  const assignedPort = port ?? basePort;
  return buildSafeChildEnv({
    passThroughEnv: ['DOCKER_HOST', 'NVM_DIR'],
    extraEnv: {
      PORT: String(assignedPort),
      TAKSAL_PORT: String(assignedPort),
      TAKSAL_PORT_BASE: String(basePort),
      TAKSAL_SESSION_ID: String(sessionId),
      TAKSAL_WORKSPACE_ID: String(workspaceId),
      COMPOSE_PROJECT_NAME: composeProjectName(sessionId, workspaceId),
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
  };
  child.stdout?.on('data', onChunk);
  child.stderr?.on('data', onChunk);
  child.once('exit', (code) => {
    if (!handle) return;
    handle.exited = true;
    handle.exitCode = code ?? 0;
  });
  child.once('error', (err) => {
    if (!handle) return;
    handle.exited = true;
    handle.exitCode = 1;
    handle.logs = appendRingLog(handle.logs, `\n[spawn error] ${err.message}\n`);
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
      const pw = (await import('playwright')) as {
        chromium: { launch: (o: { headless: boolean }) => Promise<any> };
      };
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
