/**
 * Interactive Worktree Terminal Panel (`pages/workbench/TerminalPanel.tsx`).
 *
 * Upgrades the bottom Terminal drawer with:
 * - Persistent worktree-contained `cwd` (`cd subdir`, `cd ..`, `cd /`)
 * - Up/Down arrow (`↑` / `↓`) command history navigation
 * - Clickable `file:line` stack-trace jump chips parsed from command output
 * - 1-click "Send Failure to Agent" when the latest command exited non-zero
 */
import { useState } from 'react';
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
  readonly title: string;
  readonly branchLabel: string;
  readonly cwdRel: string;
  readonly logs: readonly TerminalLogRow[];
  readonly parsedLocations: readonly ParsedTerminalLocation[];
  readonly commandText: string;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onCommandTextChange: (val: string) => void;
  readonly onRunCommand: (cmd: string) => void;
  readonly onJumpToFileLine: (file: string, line: number) => void;
  readonly onSendFailureToAgent: (summaryPrompt: string) => void;
}

export function TerminalPanel({
  title,
  branchLabel,
  cwdRel,
  logs,
  parsedLocations,
  commandText,
  busy,
  disabled,
  onCommandTextChange,
  onRunCommand,
  onJumpToFileLine,
  onSendFailureToAgent,
}: TerminalPanelProps) {
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState<string>('');

  const commandHistory = logs
    .map((l) => l.command.replace(/^\[\/[^\]]+\]\s+/, '').trim())
    .filter(Boolean);

  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;
  const latestFailed = Boolean(latestLog && (latestLog.exit_code ?? 0) !== 0);

  const handleKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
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

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {(parsedLocations.length > 0 || latestFailed) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '5px 8px',
            borderRadius: 'var(--radius)',
            border: `1px solid ${latestFailed ? 'color-mix(in srgb, var(--status-critical) 40%, var(--line))' : 'var(--line)'}`,
            background: 'var(--raised)',
            fontSize: 11,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
            {latestFailed && (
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
          {latestFailed && latestLog && (
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11, padding: '2px 8px' }}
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
      )}

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <TerminalOutput
          title={cwdRel ? `${title} · /${cwdRel}` : title}
          text={
            logs.length > 0
              ? logs.map((l) => `$ ${l.command}\n${l.output}\n[exit ${l.exit_code ?? 0}]`).join('\n\n')
              : 'Run a command inside the isolated Git worktree (supports cd, ↑/↓ history, clickable file:line traces)…'
          }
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
        <button type="submit" className="tk-primary-cta" disabled={busy || disabled || !commandText.trim()}>
          Run
        </button>
      </form>
    </div>
  );
}
