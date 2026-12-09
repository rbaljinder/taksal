/**
 * Live Worktree Code Diagnostics Strip (`pages/workbench/DiagnosticsStrip.tsx`).
 *
 * Wave 35:
 * - Renders structured typecheck/lint errors & warnings above Diff/Code with clickable `file:line` jumps
 *   and 1-click "Fix All with Agent".
 */

export interface DiagnosticItemView {
  readonly file: string;
  readonly line: number;
  readonly col?: number;
  readonly severity: 'error' | 'warning';
  readonly code?: string;
  readonly message: string;
}

export interface DiagnosticsReportView {
  readonly ok: boolean;
  readonly command: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly items: readonly DiagnosticItemView[];
  readonly summary: string;
}

export function DiagnosticsStrip({
  report,
  busy,
  onRerun,
  onOpenFileLine,
  onFixAllWithAgent,
  onDismiss,
}: {
  readonly report: DiagnosticsReportView;
  readonly busy: boolean;
  readonly onRerun: () => void;
  readonly onOpenFileLine: (file: string, line: number) => void;
  readonly onFixAllWithAgent: (prompt: string) => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div
      style={{
        border: `1px solid ${report.ok ? 'color-mix(in srgb, var(--status-good) 35%, var(--line))' : 'color-mix(in srgb, var(--status-critical) 40%, var(--line))'}`,
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        padding: '9px 11px',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span
            className="tk-dot"
            style={{ background: report.ok ? 'var(--status-good)' : 'var(--status-critical)' }}
          />
          <strong style={{ fontSize: 12 }}>Diagnostics</strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{report.summary}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {!report.ok && report.items.length > 0 && (
            <button
              type="button"
              className="tk-primary-cta"
              style={{ height: 24, padding: '0 9px', fontSize: 11 }}
              disabled={busy}
              onClick={() => {
                const lines = report.items
                  .slice(0, 15)
                  .map((d) => `- [${d.severity}${d.code ? ` ${d.code}` : ''}] \`${d.file}:${d.line}\` — ${d.message}`);
                onFixAllWithAgent(
                  `Fix these diagnostics from \`${report.command}\`:\n\n${lines.join('\n')}\n\nRe-run \`${report.command}\` to verify zero errors remain.`,
                );
              }}
            >
              Fix All with Agent ({report.items.length})
            </button>
          )}
          <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={onRerun}>
            Re-check
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={onDismiss}>
            ×
          </button>
        </div>
      </div>

      {report.items.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflow: 'auto' }}>
          {report.items.slice(0, 20).map((d, idx) => (
            <div
              key={`${d.file}:${d.line}:${idx}`}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 7,
                padding: '4px 7px',
                borderRadius: 6,
                background: 'var(--raised)',
                fontSize: 11.5,
              }}
            >
              <span
                className="tk-dot"
                style={{
                  background: d.severity === 'error' ? 'var(--status-critical)' : 'var(--status-warning)',
                  flexShrink: 0,
                }}
              />
              <button
                type="button"
                className="tk-ghost tk-ghost-xs"
                style={{ fontFamily: 'var(--mono)', color: 'var(--accent)', flexShrink: 0, padding: '0 4px' }}
                onClick={() => onOpenFileLine(d.file, d.line)}
              >
                {d.file}:{d.line}
              </button>
              {d.code && (
                <code style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)', flexShrink: 0 }}>
                  {d.code}
                </code>
              )}
              <span style={{ color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {d.message}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
