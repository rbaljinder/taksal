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
import { useEffect, useState } from 'react';
import { TerminalOutput } from '@mistriwork/agent-ui';
import { TextField } from '@mistriwork/mistri/page';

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
    const es = new EventSource(`/taksal/terminal-stream?workspaceId=${workspaceId}`);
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

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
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
      {(parsedLocations.length > 0 || latestFailed || running) && (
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

      <div className="tk-terminal-wrap" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <TerminalOutput
          title={cwdRel ? `${title} · /${cwdRel}` : title}
          text={terminalText}
          searchable
          autoFollow
          virtualizeThreshold={200}
        />
      </div>

      <form
        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = commandText.trim();
          if (!trimmed) return;
          setHistoryCursor(-1);
          setDraftBeforeHistory('');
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
            labelHidden
            value={commandText}
            onValueChange={(val) => {
              setHistoryCursor(-1);
              onCommandTextChange(val);
            }}
            placeholder={`Run in ${branchLabel} (↑/↓ history, cd <dir>)…`}
          />
        </div>
        {running && onStopCommand ? (
          <button
            type="button"
            className="tk-btn-secondary"
            style={{ borderColor: 'var(--status-critical)', color: 'var(--status-critical)' }}
            onClick={onStopCommand}
          >
            Stop
          </button>
        ) : (
          <button type="submit" className="tk-primary-cta" disabled={busy || disabled || !commandText.trim()}>
            Run
          </button>
        )}
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          disabled={visibleLogs.length === 0 && clearedAfterId === 0}
          onClick={() => {
            if (visibleLogs.length > 0) {
              setClearedAfterId(visibleLogs[visibleLogs.length - 1]!.id);
            } else {
              setClearedAfterId(0);
            }
          }}
          title={visibleLogs.length > 0 ? 'Clear terminal view (history stays saved)' : 'Restore cleared terminal history'}
        >
          {visibleLogs.length > 0 ? 'Clear' : 'Restore'}
        </button>
      </form>
    </div>
  );
}
