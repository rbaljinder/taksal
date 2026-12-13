/**
 * Real Interactive Xterm.js PTY Canvas (`pages/workbench/PtyTerminalCanvas.tsx`).
 *
 * Wave 58: Connects to `GET /taksal/pty-stream` (SSE) and `POST /taksal/pty-input`
 * to render a persistent, interactive, ANSI/256-color `node-pty` shell inside the
 * active Git worktree with automatic `FitAddon` + `ResizeObserver` `SIGWINCH` sync
 * and Light/Dark theme parity.
 */
import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

export interface PtyTerminalCanvasProps {
  readonly workspaceId: number;
  readonly tabId: string;
  readonly label?: string;
  readonly resolvedTheme?: 'light' | 'dark';
  readonly onStatusChange?: (status: {
    readonly connected: boolean;
    readonly pid: number | null;
    readonly vtEngine?: 'libghostty-vt' | 'raw';
    readonly exitCode: number | null;
    readonly error: string | null;
  }) => void;
}

function getXtermTheme(theme: 'light' | 'dark') {
  if (theme === 'light') {
    return {
      background: '#fafbfc',
      foreground: '#1f2328',
      cursor: '#0969da',
      cursorAccent: '#ffffff',
      selectionBackground: 'rgba(9, 105, 218, 0.22)',
      black: '#24292f',
      red: '#cf222e',
      green: '#1a7f37',
      yellow: '#9a6700',
      blue: '#0969da',
      magenta: '#8250df',
      cyan: '#1b7c83',
      white: '#6e7781',
      brightBlack: '#57606a',
      brightRed: '#a40e26',
      brightGreen: '#116329',
      brightYellow: '#7d4e00',
      brightBlue: '#0550ae',
      brightMagenta: '#6639ba',
      brightCyan: '#136061',
      brightWhite: '#1f2328',
    };
  }
  return {
    background: '#0d1117',
    foreground: '#e6edf3',
    cursor: '#58a6ff',
    cursorAccent: '#0d1117',
    selectionBackground: 'rgba(88, 166, 255, 0.28)',
    black: '#484f58',
    red: '#ff7b72',
    green: '#3fb950',
    yellow: '#d29922',
    blue: '#58a6ff',
    magenta: '#bc8cff',
    cyan: '#39c5cf',
    white: '#b1bac4',
    brightBlack: '#6e7681',
    brightRed: '#ffa198',
    brightGreen: '#56d364',
    brightYellow: '#e3b341',
    brightBlue: '#79c0ff',
    brightMagenta: '#d2a8ff',
    brightCyan: '#56d4dd',
    brightWhite: '#f0f6fc',
  };
}

function resolveAppRoute(path: string): string {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/taksal/')) {
    return `/taksal${path}`;
  }
  return path;
}

export async function postPtyInput(payload: {
  readonly action: 'input' | 'resize' | 'close' | 'list' | 'snapshot';
  readonly workspaceId: number;
  readonly tabId: string;
  readonly data?: string;
  readonly cols?: number;
  readonly rows?: number;
}): Promise<Record<string, unknown>> {
  const res = await fetch(resolveAppRoute('/pty-input'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json().catch(() => ({ ok: false }))) as Record<string, unknown>;
}

export function PtyTerminalCanvas({
  workspaceId,
  tabId,
  label,
  resolvedTheme = 'dark',
  onStatusChange,
}: PtyTerminalCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = getXtermTheme(resolvedTheme);
    }
  }, [resolvedTheme]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || typeof window === 'undefined') return;

    const term = new XTerm({
      cursorBlink: true,
      fontSize: 12,
      lineHeight: 1.32,
      fontFamily:
        "ui-monospace, 'SFMono-Regular', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
      scrollback: 5000,
      theme: getXtermTheme(resolvedTheme),
      allowProposedApi: false,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    try {
      fitAddon.fit();
    } catch {
      // ignore initial fit if container is hidden
    }
    termRef.current = term;
    fitRef.current = fitAddon;

    let disposed = false;
    let activePid: number | null = null;
    let activeExitCode: number | null = null;

    // Batch keystrokes over a tiny microtask window to keep typing crisp under rapid paste.
    let pendingInput = '';
    let flushTimer: number | null = null;
    const flushInput = () => {
      flushTimer = null;
      if (!pendingInput || disposed) return;
      const chunk = pendingInput;
      pendingInput = '';
      void postPtyInput({
        action: 'input',
        workspaceId,
        tabId,
        data: chunk,
      });
    };

    let connected = false;
    let failures = 0;
    const dataDisposable = term.onData((chunk) => {
      if (!connected) return;
      pendingInput += chunk;
      if (flushTimer === null) {
        flushTimer = window.setTimeout(flushInput, 8);
      }
    });

    const cols = Math.max(40, term.cols || 100);
    const rows = Math.max(8, term.rows || 20);
    const params = new URLSearchParams({
      workspaceId: String(workspaceId),
      tabId,
      label: label ?? tabId,
      cols: String(cols),
      rows: String(rows),
    });

    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let firstConnect = true;

    const unavailable = (error: string) => {
      if (disposed) return;
      setStatusError(error);
      onStatusChange?.({ connected: false, pid: null, exitCode: null, error });
    };
    const connectStream = () => {
      if (disposed || typeof EventSource === 'undefined') return;
      es = new EventSource(`${resolveAppRoute('/pty-stream')}?${params.toString()}`);

      es.addEventListener('ready', (ev) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as {
            pid?: number;
            vtEngine?: 'libghostty-vt' | 'raw';
          };
          activePid = typeof parsed.pid === 'number' ? parsed.pid : activePid;
          activeExitCode = null;
          connected = true;
          failures = 0;
          setStatusError(null);
          onStatusChange?.({
            connected: true,
            pid: activePid,
            vtEngine: parsed.vtEngine,
            exitCode: null,
            error: null,
          });
          if (!firstConnect) {
            // Reconnect replays canonical libghostty-vt screen state; reset canvas first to avoid duplication.
            term.reset();
          }
          firstConnect = false;
        } catch {
          // ignore malformed ready payload
        }
      });

      es.addEventListener('data', (ev) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as { data?: string };
          if (typeof parsed.data === 'string' && parsed.data.length > 0) {
            term.write(parsed.data);
          }
        } catch {
          // ignore malformed chunk
        }
      });

      es.addEventListener('exit', (ev) => {
        connected = false;
        pendingInput = '';
        if (disposed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as { exitCode?: number };
          activeExitCode = typeof parsed.exitCode === 'number' ? parsed.exitCode : 0;
          term.writeln(`\r\n\x1b[90m[shell exited with code ${activeExitCode}]\x1b[0m`);
          onStatusChange?.({ connected: false, pid: activePid, exitCode: activeExitCode, error: null });
        } catch {
          // ignore
        }
      });

      es.onerror = () => {
        if (disposed) return;
        es?.close();
        es = null;
        connected = false;
        pendingInput = '';
        if (activeExitCode !== null) return;
        if (++failures > 3) return unavailable('Shell disconnected. Retry or use Command Log.');
        onStatusChange?.({
          connected: false,
          pid: activePid,
          exitCode: activeExitCode,
          error: 'Reconnecting interactive PTY…',
        });
        // Route SSE timeout (30s) or transient drop: reconnect smoothly; server keeps PTY alive.
        reconnectTimer = window.setTimeout(() => {
          if (!disposed) connectStream();
        }, 650 * 2 ** (failures - 1));
      };
    };

    onStatusChange?.({ connected: false, pid: null, exitCode: null, error: null });
    void fetch(`${resolveAppRoute('/pty-stream')}?capability=1`, { signal: AbortSignal.timeout(5000) })
      .then(response => response.json())
      .then(({ available }) => available && typeof EventSource !== 'undefined'
        ? connectStream() : unavailable('Interactive shell unavailable. Use Command Log.'))
      .catch(() => unavailable('Cannot reach the shell. Retry or use Command Log.'));

    let resizeDebounce: number | null = null;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed) return;
            if (resizeDebounce !== null) window.clearTimeout(resizeDebounce);
            resizeDebounce = window.setTimeout(() => {
              resizeDebounce = null;
              if (disposed) return;
              try {
                fitAddon.fit();
                void postPtyInput({
                  action: 'resize',
                  workspaceId,
                  tabId,
                  cols: term.cols,
                  rows: term.rows,
                });
              } catch {
                // ignore fit errors while collapsed
              }
            }, 90);
          })
        : null;
    ro?.observe(container);

    return () => {
      disposed = true;
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (resizeDebounce !== null) window.clearTimeout(resizeDebounce);
      ro?.disconnect();
      es?.close();
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [workspaceId, tabId]);

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 96,
        borderRadius: 'var(--radius)',
        border: '1px solid var(--line)',
        background: 'var(--surface)',
        overflow: 'hidden',
        padding: '4px 6px',
      }}
      onClick={() => termRef.current?.focus()}
    >
      <div
        ref={hostRef}
        data-taksal-pty-canvas="true"
        style={{ width: '100%', height: '100%', minHeight: 90 }}
      />
      {statusError && (
        <div
          style={{
            position: 'absolute',
            top: 6,
            right: 8,
            fontSize: 10.5,
            fontFamily: 'var(--mono)',
            padding: '2px 7px',
            borderRadius: 99,
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            color: 'var(--ink-muted)',
          }}
        >
          {statusError}
        </div>
      )}
    </div>
  );
}
