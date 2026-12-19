/**
 * Agent Turn & Tool Latency Waterfall / Flamegraph Panel (`pages/workbench/TraceWaterfallPanel.tsx`).
 *
 * Wave 79:
 * - Visual span waterfall modeled after Mistri 1.13+ Observer showing proportional latency
 *   across LLM turns, read/write tools, shell runs, and subagents.
 * - Uses Mistri 1.14 native `<Badge dot />` status pills, highlights the slowest span,
 *   and flags consecutive-tool thrashing loops.
 */
import { useMemo, useState } from 'react';
import { Badge } from '@mistriwork/mistri/primitives';
import {
  buildGenAiOtelExport,
  buildTurnTraceWaterfall,
  formatSpanDuration,
  genAiOperationName,
  type TraceSpanInput,
  type TraceSpanKind,
} from './traceWaterfallHelpers.ts';

export interface TraceWaterfallPanelProps {
  readonly title?: string;
  readonly spans: readonly TraceSpanInput[];
  readonly maxVisible?: number;
  readonly sessionId?: number;
  readonly model?: string | null;
  readonly costUsd?: number | null;
}

function spanBarColor(kind: TraceSpanKind, status: 'ok' | 'running' | 'error'): string {
  if (status === 'error') return 'var(--status-critical)';
  switch (kind) {
    case 'llm_turn':
      return 'var(--accent)';
    case 'read_tool':
      return 'var(--status-good)';
    case 'write_tool':
      return 'var(--status-info)';
    case 'shell_tool':
      return 'var(--status-warning)';
    case 'subagent':
      return 'var(--accent)';
  }
}

export function TraceWaterfallPanel({
  title = 'Turn & Tool Latency Waterfall',
  spans,
  maxVisible = 16,
  sessionId,
  model,
  costUsd,
}: TraceWaterfallPanelProps) {
  const [copiedOtel, setCopiedOtel] = useState(false);
  const summary = useMemo(() => buildTurnTraceWaterfall(spans.slice(-maxVisible)), [spans, maxVisible]);
  const chatSpanCount = useMemo(
    () => summary.spans.filter((sp) => genAiOperationName(sp.kind) === 'gen_ai.chat').length,
    [summary.spans],
  );
  const toolSpanCount = summary.spanCount - chatSpanCount;

  function handleCopyOtel() {
    const payload = JSON.stringify(buildGenAiOtelExport(summary, { sessionId, model, costUsd }), null, 2);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload).catch(() => {});
    }
    setCopiedOtel(true);
    window.setTimeout(() => setCopiedOtel(false), 1800);
  }

  return (
    <div
      style={{
        marginBottom: 12,
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '8px 12px',
          borderBottom: summary.spanCount > 0 ? '1px solid var(--line)' : undefined,
          background: 'var(--raised)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12, fontWeight: 600 }}>{title}</strong>
          <Badge dot tone={summary.errorCount > 0 ? 'critical' : summary.spanCount > 0 ? 'good' : 'neutral'}>
            {summary.spanCount > 0
              ? `${summary.spanCount} spans · ${formatSpanDuration(summary.totalDurationMs)}`
              : 'Idle · 0 spans'}
          </Badge>
          {summary.spanCount > 0 && (
            <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
              OTel: {chatSpanCount} gen_ai.chat · {toolSpanCount} gen_ai.tool
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {summary.slowestSpan ? (
            <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
              Bottleneck: <strong style={{ color: 'var(--ink)' }}>{summary.slowestSpan.label}</strong> (
              {formatSpanDuration(summary.slowestSpan.durationMs)})
            </span>
          ) : (
            <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
              Run a turn or tool call to record proportional span latencies
            </span>
          )}
          {summary.spanCount > 0 && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={handleCopyOtel}
              style={{ height: 22, padding: '0 7px', fontSize: 10.5, fontFamily: 'var(--mono)' }}
            >
              {copiedOtel ? 'Copied OTel ✓' : 'Copy OTel JSON'}
            </button>
          )}
        </div>
      </div>

      {summary.thrashingAlert && (
        <div
          style={{
            padding: '6px 12px',
            borderBottom: '1px solid var(--line)',
            background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
            fontSize: 11.5,
            color: 'var(--status-warning)',
            fontFamily: 'var(--mono)',
          }}
        >
          {summary.thrashingAlert}
        </div>
      )}

      {summary.spanCount > 0 && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {summary.spans.map((sp, idx) => (
              <div
                key={`${sp.id}-${idx}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '150px minmax(0, 1fr) 64px',
                  alignItems: 'center',
                  gap: 10,
                  padding: '5px 12px',
                  borderTop: idx > 0 ? '1px solid var(--line)' : undefined,
                  background: sp.isSlowest ? 'color-mix(in srgb, var(--accent) 5%, var(--surface))' : undefined,
                  fontSize: 11,
                  fontFamily: 'var(--mono)',
                }}
              >
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: sp.status === 'error' ? 'var(--status-critical)' : 'var(--ink)',
                    fontWeight: sp.isSlowest ? 600 : 500,
                  }}
                  title={`${sp.label} (${sp.kind})`}
                >
                  {sp.label}
                </span>
                <div
                  style={{
                    position: 'relative',
                    height: 10,
                    borderRadius: 999,
                    background: 'var(--raised)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${sp.startPct}%`,
                      width: `${Math.min(100 - sp.startPct, sp.widthPct)}%`,
                      minWidth: 4,
                      borderRadius: 999,
                      background: spanBarColor(sp.kind, sp.status),
                    }}
                  />
                </div>
                <span style={{ textAlign: 'right', color: 'var(--ink-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatSpanDuration(sp.durationMs)}
                </span>
              </div>
            ))}
          </div>

          <div
            style={{
              padding: '6px 12px',
              borderTop: '1px solid var(--line)',
              background: 'var(--raised)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 10.5,
              fontFamily: 'var(--mono)',
              color: 'var(--ink-muted)',
            }}
          >
            {(
              [
                ['LLM Turn', 'var(--accent)'],
                ['Read', 'var(--status-good)'],
                ['Write', 'var(--status-info)'],
                ['Shell', 'var(--status-warning)'],
                ['Error', 'var(--status-critical)'],
              ] as const
            ).map(([label, color]) => (
              <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: color, display: 'inline-block' }} />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
