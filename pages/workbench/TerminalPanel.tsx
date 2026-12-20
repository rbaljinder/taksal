/**
 * Interactive Worktree Terminal Panel (`pages/workbench/TerminalPanel.tsx`).
 *
 * Features:
 * - Persistent worktree-contained `cwd` (`cd subdir`, `cd ..`, `cd /`)
 * - Up/Down arrow (`↑` / `↓`) command history navigation
 * - Cancellable long-running command execution with Stop (`Ctrl+C`) & live elapsed timer
 * - Clickable `file:line` stack-trace jump chips parsed from command output
 * - 1-click "Send Failure to Agent" when the latest command exited non-zero
 * - Clear View toggle (hides old logs locally without deleting SQLite audit history)
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { TerminalOutput } from '@mistriwork/agent-ui';
import { TextField } from '@mistriwork/mistri/page';
import { postPtyInput } from './ptyClient.ts';

const LazyPtyTerminalCanvas = lazy(() =>
  import('./PtyTerminalCanvas.tsx').then((m) => ({ default: m.PtyTerminalCanvas })),
);

export interface TerminalLogRow {
  readonly id: number;
  readonly command: string;
  readonly output: string;
  readonly exit_code: number | null;
  readonly created_at: string;
}

export interface ParsedTerminalLocation {
  readonly file: string;
  readonly line: number;
  readonly message?: string;
}

export interface TerminalPanelProps {
  readonly workspaceId?: number;
  readonly attachedWorkspaces?: readonly {
    readonly workspaceId: number;
    readonly shortLabel: string;
    readonly branch: string;
  }[];
  readonly onSwitchWorkspace?: (workspaceId: number) => void;
  readonly title: string;
  readonly branchLabel: string;
  readonly cwdRel: string;
  readonly resolvedTheme?: 'light' | 'dark';
  readonly logs: readonly TerminalLogRow[];
  readonly parsedLocations: readonly ParsedTerminalLocation[];
  readonly commandText: string;
  readonly busy: boolean;
  readonly running?: boolean;
  readonly disabled: boolean;
  readonly onCommandTextChange: (val: string) => void;
  readonly onRunCommand: (cmd: string) => void;
  readonly onStopCommand?: () => void;
  readonly onJumpToFileLine: (file: string, line: number) => void;
  readonly onSendFailureToAgent: (summaryPrompt: string) => void;
}

export function TerminalPanel({
  workspaceId,
  attachedWorkspaces = [],
  onSwitchWorkspace,
  title,
  branchLabel,
  cwdRel,
  resolvedTheme = 'dark',
  logs,
  parsedLocations,
  commandText,
  busy,
  running = false,
  disabled,
  onCommandTextChange,
  onRunCommand,
  onStopCommand,
  onJumpToFileLine,
  onSendFailureToAgent,
}: TerminalPanelProps) {
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState<string>('');
  const [clearedAfterId, setClearedAfterId] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [liveStreamCommand, setLiveStreamCommand] = useState<string>('');
  const [liveStreamOutput, setLiveStreamOutput] = useState<string>('');
  const [streamConnected, setStreamConnected] = useState<boolean>(false);
  const [terminalMode, setTerminalMode] = useState<'pty' | 'log'>('pty');
  const [ptyTabs, setPtyTabs] = useState<readonly { readonly id: string; readonly label: string }[]>([
    { id: 'shell-1', label: 'Shell 1' },
  ]);
  const [activePtyTabId, setActivePtyTabId] = useState<string>('shell-1');
  const [splitPtyTabId, setSplitPtyTabId] = useState<string | null>(null);
  const [ptyReconnectNonce, setPtyReconnectNonce] = useState<number>(0);
  const [ptyStatus, setPtyStatus] = useState<{
    readonly connected: boolean;
    readonly pid: number | null;
    readonly vtEngine?: 'libghostty-vt' | 'raw';
    readonly exitCode: number | null;
    readonly error: string | null;
  }>({ connected: false, pid: null, exitCode: null, error: null });

  const canUsePty = typeof workspaceId === 'number' && workspaceId > 0;

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      setLiveStreamCommand('');
      setLiveStreamOutput('');
      setStreamConnected(false);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - started) / 100) / 10);
    }, 200);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || !workspaceId || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }
    const basePrefix = window.location.pathname.startsWith('/taksal/') ? '/taksal' : '';
    const es = new EventSource(`${basePrefix}/terminal-stream?workspaceId=${workspaceId}`);
    es.onopen = () => setStreamConnected(true);
    es.addEventListener('start', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { command?: string };
        setLiveStreamCommand(parsed.command ?? '');
        setLiveStreamOutput('');
      } catch {
        // ignore malformed event
      }
    });
    es.addEventListener('chunk', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { data?: string };
        if (parsed.data) {
          setLiveStreamOutput((prev) => (prev.length < 64_000 ? prev + parsed.data : prev));
        }
      } catch {
        // ignore malformed chunk
      }
    });
    es.addEventListener('done', () => {
      setStreamConnected(false);
    });
    es.onerror = () => {
      setStreamConnected(false);
    };
    return () => {
      setStreamConnected(false);
      es.close();
    };
  }, [running, workspaceId]);

  const visibleLogs = clearedAfterId > 0 ? logs.filter((l) => l.id > clearedAfterId) : logs;
  const commandHistory = logs
    .map((l) => l.command.replace(/^\[\/[^\]]+\]\s+/, '').trim())
    .filter(Boolean);

  const latestLog = visibleLogs.length > 0 ? visibleLogs[visibleLogs.length - 1] : null;
  const latestFailed = Boolean(latestLog && (latestLog.exit_code ?? 0) !== 0);

  const handleKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    if (running && ev.ctrlKey && ev.key.toLowerCase() === 'c' && onStopCommand) {
      ev.preventDefault();
      onStopCommand();
      return;
    }
    if (commandHistory.length === 0) return;
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (historyCursor === -1) {
        setDraftBeforeHistory(commandText);
        const nextIdx = commandHistory.length - 1;
        setHistoryCursor(nextIdx);
        onCommandTextChange(commandHistory[nextIdx] ?? '');
      } else if (historyCursor > 0) {
        const nextIdx = historyCursor - 1;
        setHistoryCursor(nextIdx);
        onCommandTextChange(commandHistory[nextIdx] ?? '');
      }
    } else if (ev.key === 'ArrowDown' && historyCursor !== -1) {
      ev.preventDefault();
      if (historyCursor < commandHistory.length - 1) {
        const nextIdx = historyCursor + 1;
        setHistoryCursor(nextIdx);
        onCommandTextChange(commandHistory[nextIdx] ?? '');
      } else {
        setHistoryCursor(-1);
        onCommandTextChange(draftBeforeHistory);
      }
    }
  };

  const renderedHistory = visibleLogs
    .map((l) => `$ ${l.command}\n${l.output}\n[exit ${l.exit_code ?? 0}]`)
    .join('\n\n');
  const liveChunkBlock = running
    ? `$ ${liveStreamCommand || commandText || 'running…'}\n${liveStreamOutput || '… streaming output …'}`
    : '';
  const terminalText =
    [renderedHistory, liveChunkBlock].filter(Boolean).join('\n\n') ||
    'Run a command inside the isolated Git worktree (supports live SSE streaming, cd, ↑/↓ history, Stop Ctrl+C, clickable file:line traces)…';

  const activePtyTab = ptyTabs.find((t) => t.id === activePtyTabId) ?? ptyTabs[0]!;
  const splitPtyTab =
    splitPtyTabId && splitPtyTabId !== activePtyTab.id
      ? (ptyTabs.find((t) => t.id === splitPtyTabId) ?? null)
      : null;
  const showInteractivePty = terminalMode === 'pty' && canUsePty;

  const handleAddPtyTab = () => {
    if (ptyTabs.length >= 6) return;
    const nextNum = ptyTabs.length + 1;
    const id = `shell-${Date.now().toString(36).slice(-4)}`;
    const nextTabs = [...ptyTabs, { id, label: `Shell ${nextNum}` }];
    setPtyTabs(nextTabs);
    setActivePtyTabId(id);
  };

  const handleToggleSplitPty = () => {
    if (splitPtyTab) {
      setSplitPtyTabId(null);
      return;
    }
    const other = ptyTabs.find((t) => t.id !== activePtyTab.id);
    if (other) {
      setSplitPtyTabId(other.id);
      return;
    }
    if (ptyTabs.length >= 6) return;
    const nextNum = ptyTabs.length + 1;
    const id = `shell-${Date.now().toString(36).slice(-4)}`;
    setPtyTabs([...ptyTabs, { id, label: `Shell ${nextNum}` }]);
    setSplitPtyTabId(id);
  };

  const handleClosePtyTab = (tabId: string) => {
    if (workspaceId) {
      void postPtyInput({ action: 'close', workspaceId, tabId });
    }
    if (splitPtyTabId === tabId) {
      setSplitPtyTabId(null);
    }
    const remaining = ptyTabs.filter((t) => t.id !== tabId);
    if (remaining.length === 0) {
      const freshId = `shell-${Date.now().toString(36).slice(-4)}`;
      setPtyTabs([{ id: freshId, label: 'Shell 1' }]);
      setActivePtyTabId(freshId);
      setSplitPtyTabId(null);
    } else {
      setPtyTabs(remaining);
      if (activePtyTabId === tabId) {
        const nextActive = remaining.find((t) => t.id !== splitPtyTabId) ?? remaining[remaining.length - 1]!;
        setActivePtyTabId(nextActive.id);
        if (nextActive.id === splitPtyTabId) setSplitPtyTabId(null);
      }
    }
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div className="tk-seg-track">
            <button
              type="button"
              className="tk-seg"
              data-active={showInteractivePty ? 'true' : undefined}
              disabled={!canUsePty}
              onClick={() => setTerminalMode('pty')}
              title="Real persistent interactive PTY shell (node-pty + xterm.js)"
            >
              Interactive PTY
            </button>
            <button
              type="button"
              className="tk-seg"
              data-active={!showInteractivePty ? 'true' : undefined}
              onClick={() => setTerminalMode('log')}
              title="Saved SQLite command audit log with clickable file:line traces"
            >
              Command Log ({visibleLogs.length})
            </button>
          </div>
          {showInteractivePty && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {ptyTabs.map((tab) => (
                <div
                  key={tab.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    borderRadius: 'var(--radius)',
                    border: `1px solid ${tab.id === activePtyTab.id ? 'var(--accent)' : tab.id === splitPtyTab?.id ? 'color-mix(in srgb, var(--accent) 55%, var(--line))' : 'var(--line)'}`,
                    background: tab.id === activePtyTab.id ? 'var(--accent-soft)' : 'var(--raised)',
                    padding: '1px 6px',
                  }}
                >
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{
                      padding: '1px 3px',
                      fontSize: 10.5,
                      fontFamily: 'var(--mono)',
                      border: 'none',
                      background: 'transparent',
                    }}
                    onClick={() => {
                      if (tab.id === splitPtyTabId) setSplitPtyTabId(activePtyTab.id);
                      setActivePtyTabId(tab.id);
                    }}
                  >
                    {tab.label}
                  </button>
                  {ptyTabs.length > 1 && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{ padding: '0 2px', fontSize: 10, border: 'none', background: 'transparent' }}
                      aria-label={`Close ${tab.label}`}
                      onClick={() => handleClosePtyTab(tab.id)}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {ptyTabs.length < 6 && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ fontSize: 10.5, fontFamily: 'var(--mono)', padding: '1px 6px' }}
                  onClick={handleAddPtyTab}
                  title="Open another persistent interactive shell tab in this worktree"
                >
                  + Tab
                </button>
              )}
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={splitPtyTab ? 'true' : undefined}
                style={{ fontSize: 10.5, fontFamily: 'var(--mono)', padding: '1px 6px' }}
                onClick={handleToggleSplitPty}
                title={splitPtyTab ? 'Close side-by-side split terminal pane' : 'Split interactive terminal side-by-side (e.g., dev server + tests)'}
              >
                {splitPtyTab ? 'Unsplit' : 'Split'}
              </button>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {showInteractivePty && workspaceId && (
            <>
              <span
                className="tk-badge tk-num"
                style={{
                  fontSize: 10,
                  fontFamily: 'var(--mono)',
                  color: ptyStatus.connected ? 'var(--status-good)' : 'var(--ink-muted)',
                }}
              >
                {ptyStatus.connected
                  ? `${ptyStatus.vtEngine === 'libghostty-vt' ? 'libghostty-vt' : 'PTY live'}${ptyStatus.pid ? ` · pid ${ptyStatus.pid}` : ''}`
                  : ptyStatus.exitCode !== null
                    ? `exited ${ptyStatus.exitCode}`
                    : ptyStatus.error ?? 'connecting…'}
              </span>
              {ptyStatus.error && <button type="button" className="tk-btn-secondary"
                onClick={() => setPtyReconnectNonce(n => n + 1)}>Retry</button>}
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 10.5 }}
                onClick={() => {
                  void postPtyInput({
                    action: 'snapshot',
                    workspaceId,
                    tabId: activePtyTab.id,
                  }).then((snap) => {
                    const text = typeof snap.text === 'string' ? snap.text.trim() : '';
                    if (!text) return;
                    const snippet = [
                      `Inspect this live terminal screen from \`${activePtyTab.label}\` on branch \`${branchLabel}\` (parsed via ${String(snap.vtEngine ?? 'PTY')}):`,
                      '',
                      '```',
                      text.slice(-3200),
                      '```',
                    ].join('\n');
                    onSendFailureToAgent(snippet);
                  });
                }}
                title="Capture clean ANSI-free libghostty-vt screen snapshot and load into chat composer"
              >
                Send Screen → Agent
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 10.5, fontFamily: 'var(--mono)' }}
                onClick={() => {
                  void postPtyInput({
                    action: 'input',
                    workspaceId,
                    tabId: activePtyTab.id,
                    data: '\x03',
                  });
                }}
                title="Send SIGINT (Ctrl+C) to active interactive shell"
              >
                Ctrl+C
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 10.5 }}
                onClick={() => {
                  void postPtyInput({ action: 'close', workspaceId, tabId: activePtyTab.id }).finally(() => {
                    setPtyReconnectNonce((n) => n + 1);
                  });
                }}
                title="Restart this interactive shell cleanly"
              >
                Restart
              </button>
            </>
          )}
          {attachedWorkspaces.length > 1 && onSwitchWorkspace && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', fontWeight: 600 }}>Worktree:</span>
              {attachedWorkspaces.map((aw) => (
                <button
                  key={aw.workspaceId}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  data-active={aw.workspaceId === workspaceId ? 'true' : undefined}
                  style={{ fontFamily: 'var(--mono)', fontSize: 10.5, padding: '1px 7px' }}
                  onClick={() => onSwitchWorkspace(aw.workspaceId)}
                  title={`Switch terminal target to ${aw.shortLabel} (${aw.branch})`}
                >
                  {aw.shortLabel}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!showInteractivePty && (parsedLocations.length > 0 || latestFailed || running) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '4px 8px',
            borderRadius: 'var(--radius)',
            border: `1px solid ${latestFailed ? 'color-mix(in srgb, var(--status-critical) 40%, var(--line))' : running ? 'color-mix(in srgb, var(--accent) 40%, var(--line))' : 'var(--line)'}`,
            background: 'var(--raised)',
            fontSize: 11,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
            {running && (
              <span
                className="tk-badge tk-num"
                style={{
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                  fontFamily: 'var(--mono)',
                }}
              >
                {streamConnected ? 'LIVE · ' : ''}running · {elapsedSec.toFixed(1)}s
              </span>
            )}
            {!running && latestFailed && (
              <span
                className="tk-badge"
                style={{
                  borderColor: 'var(--status-critical)',
                  color: 'var(--status-critical)',
                  fontFamily: 'var(--mono)',
                }}
              >
                exit {latestLog?.exit_code}
              </span>
            )}
            {parsedLocations.slice(0, 6).map((loc) => (
              <button
                key={`${loc.file}:${loc.line}`}
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}
                title={loc.message || `Open ${loc.file}:${loc.line}`}
                onClick={() => onJumpToFileLine(loc.file, loc.line)}
              >
                {loc.file}:{loc.line}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {running && onStopCommand && (
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ borderColor: 'var(--status-critical)', color: 'var(--status-critical)' }}
                onClick={onStopCommand}
                title="Terminate running command process group (Ctrl+C)"
              >
                Stop (Ctrl+C)
              </button>
            )}
            {!running && latestFailed && latestLog && (
              <button
                type="button"
                className="tk-btn-secondary"
                onClick={() => {
                  const snippet = [
                    `Fix this terminal failure in branch \`${branchLabel}\`:`,
                    '',
                    `Command: \`${latestLog.command}\` (exit ${latestLog.exit_code})`,
                    '```',
                    latestLog.output.slice(0, 2800),
                    '```',
                  ].join('\n');
                  onSendFailureToAgent(snippet);
                }}
              >
                Send Failure to Agent
              </button>
            )}
          </div>
        </div>
      )}

      {showInteractivePty && workspaceId ? (
        <Suspense
          fallback={
            <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--ink-muted)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}>
              Loading interactive terminal…
            </div>
          }
        >
          {splitPtyTab ? (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: 6,
              }}
            >
              <div style={{ minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', padding: '0 4px' }}>
                  <span>{activePtyTab.label} (Primary)</span>
                </div>
                <LazyPtyTerminalCanvas
                  key={`${workspaceId}:${activePtyTab.id}:${ptyReconnectNonce}`}
                  workspaceId={workspaceId}
                  tabId={activePtyTab.id}
                  label={activePtyTab.label}
                  resolvedTheme={resolvedTheme}
                  onStatusChange={setPtyStatus}
                />
              </div>
              <div style={{ minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', padding: '0 4px' }}>
                  <span>{splitPtyTab.label} (Split)</span>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    style={{ fontSize: 10, padding: '0 4px', height: 18 }}
                    onClick={() => setSplitPtyTabId(null)}
                    title="Close split terminal pane"
                  >
                    Unsplit ×
                  </button>
                </div>
                <LazyPtyTerminalCanvas
                  key={`${workspaceId}:${splitPtyTab.id}:${ptyReconnectNonce}`}
                  workspaceId={workspaceId}
                  tabId={splitPtyTab.id}
                  label={splitPtyTab.label}
                  resolvedTheme={resolvedTheme}
                />
              </div>
            </div>
          ) : (
            <LazyPtyTerminalCanvas
              key={`${workspaceId}:${activePtyTab.id}:${ptyReconnectNonce}`}
              workspaceId={workspaceId}
              tabId={activePtyTab.id}
              label={activePtyTab.label}
              resolvedTheme={resolvedTheme}
              onStatusChange={setPtyStatus}
            />
          )}
        </Suspense>
      ) : (
        <div className="tk-terminal-wrap" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <TerminalOutput
            title={cwdRel ? `${title} · /${cwdRel}` : title}
            text={terminalText}
            searchable
            autoFollow
            virtualizeThreshold={200}
          />
        </div>
      )}

      <form
        style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = commandText.trim();
          if (!trimmed || (showInteractivePty && !ptyStatus.connected)) return;
          setHistoryCursor(-1);
          setDraftBeforeHistory('');
          if (showInteractivePty && workspaceId) {
            void postPtyInput({
              action: 'input',
              workspaceId,
              tabId: activePtyTab.id,
              data: `${trimmed}\r`,
            });
            onCommandTextChange('');
            return;
          }
          onRunCommand(trimmed);
        }}
      >
        <span
          className="tk-badge"
          style={{
            fontFamily: 'var(--mono)',
            fontSize: 10.5,
            maxWidth: 160,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title={cwdRel ? `Working directory: /${cwdRel}` : 'Working directory: worktree root'}
        >
          /{cwdRel || ''}
        </span>
        <div className="tk-compact-field" style={{ flex: 1, minWidth: 0 }} onKeyDown={handleKeyDown}>
          <TextField
            label="Worktree command"
            disabled={showInteractivePty && !ptyStatus.connected}
            labelHidden
            value={commandText}
            onValueChange={(val) => {
              setHistoryCursor(-1);
              onCommandTextChange(val);
            }}
            placeholder={
              showInteractivePty
                ? `Click canvas to type live, or send a command to ${activePtyTab.label}…`
                : `Run in ${branchLabel} (↑/↓ history, cd <dir>)…`
            }
          />
        </div>
        {!showInteractivePty && running && onStopCommand ? (
          <button
            type="button"
            className="tk-btn-secondary"
            style={{ borderColor: 'var(--status-critical)', color: 'var(--status-critical)' }}
            onClick={onStopCommand}
          >
            Stop
          </button>
        ) : (
          <button type="submit" className="tk-primary-cta" disabled={busy || disabled || !commandText.trim() || (showInteractivePty && !ptyStatus.connected)}>
            {showInteractivePty ? 'Send' : 'Run'}
          </button>
        )}
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          disabled={!showInteractivePty && visibleLogs.length === 0 && clearedAfterId === 0}
          onClick={() => {
            if (showInteractivePty && workspaceId) {
              void postPtyInput({
                action: 'input',
                workspaceId,
                tabId: activePtyTab.id,
                data: '\x0c',
              });
              return;
            }
            if (visibleLogs.length > 0) {
              setClearedAfterId(visibleLogs[visibleLogs.length - 1]!.id);
            } else {
              setClearedAfterId(0);
            }
          }}
          title={
            showInteractivePty
              ? 'Send Ctrl+L clear screen to active PTY'
              : visibleLogs.length > 0
                ? 'Clear terminal view (history stays saved)'
                : 'Restore cleared terminal history'
          }
        >
          {showInteractivePty ? 'Clear' : visibleLogs.length > 0 ? 'Clear' : 'Restore'}
        </button>
      </form>
    </div>
  );
}
