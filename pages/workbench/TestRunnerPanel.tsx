/**
 * Interactive Test Runner Bottom Drawer Panel (`pages/workbench/TestRunnerPanel.tsx`).
 *
 * Wave 49.2: Displays auto-detected test suite results (`passed` / `failed` / `skipped`),
 * lets operators run the full suite or a single target test file, and offers a 1-click
 * "Fix failing test" handoff directly into the chat composer.
 */
import { useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/ui';

export interface TestCaseResultView {
  readonly name: string;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly durationMs?: number;
  readonly file?: string;
}

export interface TestRunReportView {
  readonly ok: boolean;
  readonly framework: string;
  readonly command: string;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly skippedCount: number;
  readonly durationMs: number;
  readonly cases: readonly TestCaseResultView[];
  readonly failureExcerpt: string;
  readonly fixPrompt: string;
  readonly summary: string;
}

export interface TestRunnerPanelProps {
  readonly workspaceId?: number;
  readonly report: TestRunReportView | null;
  readonly targetFile: string;
  readonly running: boolean;
  readonly disabled: boolean;
  readonly onTargetFileChange: (val: string) => void;
  readonly onRunTests: (targetFile?: string) => void;
  readonly onStopTests?: () => void;
  readonly onSendFailureToAgent: (prompt: string) => void;
}

export function TestRunnerPanel({
  workspaceId,
  report,
  targetFile,
  running,
  disabled,
  onTargetFileChange,
  onRunTests,
  onStopTests,
  onSendFailureToAgent,
}: TestRunnerPanelProps) {
  const [liveOutput, setLiveOutput] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    setLiveOutput('');
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - started) / 100) / 10);
    }, 200);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!running || !workspaceId || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const basePrefix = window.location.pathname.startsWith('/taksal/') ? '/taksal' : '';
    const es = new EventSource(`${basePrefix}/terminal-stream?workspaceId=${workspaceId}`);
    es.addEventListener('chunk', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { data?: string };
        if (parsed.data) {
          setLiveOutput((prev) => (prev.length < 32_000 ? prev + parsed.data : prev.slice(-24_000) + parsed.data));
        }
      } catch {
        // ignore malformed chunk
      }
    });
    return () => es.close();
  }, [running, workspaceId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <TextField
            label="Test file filter"
            labelHidden
            value={targetFile}
            onValueChange={onTargetFileChange}
            placeholder="Optional single test file (e.g. tests/wave44-46-handoff-sync-frecency.test.ts)…"
          />
        </div>
        <button
          type="button"
          className="tk-primary-cta"
          style={{ height: 28, fontSize: 11.5, padding: '0 11px' }}
          disabled={disabled || running}
          onClick={() => onRunTests(targetFile.trim() || undefined)}
        >
          {running ? `Running… ${elapsedSec.toFixed(1)}s` : targetFile.trim() ? 'Run Target File' : 'Run Test Suite'}
        </button>
        {running && onStopTests && (
          <button
            type="button"
            className="tk-btn-secondary"
            style={{ height: 28, fontSize: 11.5, padding: '0 10px', color: 'var(--status-critical)' }}
            onClick={onStopTests}
          >
            Stop
          </button>
        )}
        {report && !report.ok && report.fixPrompt && !running && (
          <button
            type="button"
            className="tk-btn-secondary"
            style={{ height: 28, fontSize: 11.5, padding: '0 10px', color: 'var(--status-critical)' }}
            onClick={() => onSendFailureToAgent(report.fixPrompt)}
          >
            Fix Failing Test →
          </button>
        )}
      </div>

      {running && (
        <pre
          style={{
            margin: 0,
            padding: '8px 10px',
            borderRadius: 'var(--radius)',
            border: '1px solid color-mix(in srgb, var(--accent) 35%, var(--line))',
            background: 'var(--ground)',
            fontFamily: 'var(--mono)',
            fontSize: 11,
            lineHeight: 1.45,
            maxHeight: 170,
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            color: 'var(--ink)',
          }}
        >
          {liveOutput || 'Streaming live test output via SSE…'}
        </pre>
      )}

      {!report && !running ? (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 2px' }}>
          Auto-detects <code>node --test</code>, <code>vitest</code>, <code>jest</code>, <code>pytest</code>,{' '}
          <code>go test</code>, and <code>cargo test</code>. Click <strong>Run Test Suite</strong> or enter a single test file above.
        </div>
      ) : report ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 10px',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--line)',
              background: 'var(--raised)',
              fontSize: 11.5,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span
                className="tk-dot"
                style={{ background: report.ok ? 'var(--status-good)' : 'var(--status-critical)' }}
              />
              <strong>{report.summary}</strong>
              <code style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{report.command}</code>
            </div>
            <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
              {report.passedCount} passed · {report.failedCount} failed · {(report.durationMs / 1000).toFixed(1)}s
            </span>
          </div>

          {report.cases.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {report.cases.slice(0, 40).map((c, idx) => (
                <div
                  key={`${c.name}-${idx}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--line)',
                    background:
                      c.status === 'failed'
                        ? 'color-mix(in srgb, var(--status-critical) 8%, var(--surface))'
                        : 'var(--surface)',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span
                      className="tk-dot"
                      style={{
                        background:
                          c.status === 'passed'
                            ? 'var(--status-good)'
                            : c.status === 'failed'
                              ? 'var(--status-critical)'
                              : 'var(--status-warning)',
                      }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                  </div>
                  {c.durationMs != null && (
                    <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)', flexShrink: 0 }}>
                      {c.durationMs}ms
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {!report.ok && report.failureExcerpt && (
            <pre
              style={{
                margin: 0,
                padding: '8px 10px',
                borderRadius: 'var(--radius)',
                border: '1px solid color-mix(in srgb, var(--status-critical) 35%, var(--line))',
                background: 'var(--ground)',
                fontFamily: 'var(--mono)',
                fontSize: 11,
                lineHeight: 1.45,
                maxHeight: 150,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {report.failureExcerpt}
            </pre>
          )}
        </div>
      ) : null}
    </div>
  );
}
