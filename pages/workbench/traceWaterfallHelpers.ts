/**
 * Pure Agent Turn & Tool Latency Waterfall / Flamegraph Helpers
 * (`pages/workbench/traceWaterfallHelpers.ts`).
 *
 * Wave 79:
 * - Converts session tool calls & turns into proportional horizontal waterfall spans
 *   inspired by Mistri 1.13+ Observer span waterfalls.
 * - Highlights slowest bottleneck span and flags repeated-tool thrashing loops (`>= 3` consecutive calls).
 */

export type TraceSpanKind = 'llm_turn' | 'read_tool' | 'write_tool' | 'shell_tool' | 'subagent';

export interface TraceSpanInput {
  readonly id: string;
  readonly name: string;
  readonly status?: string;
  readonly durationMs?: number | null;
  readonly startedAt?: string | number | null;
  readonly kind?: TraceSpanKind;
}

export interface ComputedTraceSpan {
  readonly id: string;
  readonly label: string;
  readonly kind: TraceSpanKind;
  readonly status: 'ok' | 'running' | 'error';
  readonly startMs: number;
  readonly durationMs: number;
  readonly startPct: number;
  readonly widthPct: number;
  readonly isSlowest: boolean;
}

export interface TraceWaterfallSummary {
  readonly totalDurationMs: number;
  readonly spanCount: number;
  readonly errorCount: number;
  readonly slowestSpan: ComputedTraceSpan | null;
  readonly thrashingAlert: string | null;
  readonly spans: readonly ComputedTraceSpan[];
}

export function classifyToolSpanKind(name: string): TraceSpanKind {
  const low = name.toLowerCase();
  if (low.includes('subagent') || low.includes('spawn') || low.includes('mesh')) return 'subagent';
  if (low.includes('shell') || low.includes('terminal') || low.includes('test') || low.includes('run_')) {
    return 'shell_tool';
  }
  if (low.includes('write') || low.includes('edit') || low.includes('patch') || low.includes('rename') || low.includes('commit')) {
    return 'write_tool';
  }
  if (low.includes('turn') || low.includes('llm') || low.includes('prompt')) return 'llm_turn';
  return 'read_tool';
}

function normalizeSpanStatus(raw?: string): 'ok' | 'running' | 'error' {
  const low = (raw ?? 'done').toLowerCase();
  if (low === 'error' || low === 'failed' || low === 'denied') return 'error';
  if (low === 'running' || low === 'pending' || low === 'streaming') return 'running';
  return 'ok';
}

/** Compute proportional timeline spans, bottleneck highlight, and loop detection. */
export function buildTurnTraceWaterfall(inputs: readonly TraceSpanInput[]): TraceWaterfallSummary {
  if (inputs.length === 0) {
    return {
      totalDurationMs: 0,
      spanCount: 0,
      errorCount: 0,
      slowestSpan: null,
      thrashingAlert: null,
      spans: [],
    };
  }

  let cursorMs = 0;
  const rawSpans = inputs.map((item) => {
    const dur =
      typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) && item.durationMs > 0
        ? Math.round(item.durationMs)
        : 180;
    const startMs = cursorMs;
    cursorMs += dur;
    return {
      id: item.id,
      label: item.name,
      kind: item.kind ?? classifyToolSpanKind(item.name),
      status: normalizeSpanStatus(item.status),
      startMs,
      durationMs: dur,
    };
  });

  const totalDurationMs = Math.max(1, cursorMs);
  let maxDuration = -1;
  let slowestIdx = -1;
  let errorCount = 0;

  for (let i = 0; i < rawSpans.length; i += 1) {
    const sp = rawSpans[i]!;
    if (sp.status === 'error') errorCount += 1;
    if (sp.durationMs > maxDuration) {
      maxDuration = sp.durationMs;
      slowestIdx = i;
    }
  }

  // Detect >= 3 consecutive invocations of the same tool name (thrashing loop indicator)
  let streakName = '';
  let streakCount = 0;
  let thrashingAlert: string | null = null;
  for (const sp of rawSpans) {
    if (sp.label === streakName) {
      streakCount += 1;
      if (streakCount >= 3 && !thrashingAlert) {
        thrashingAlert = `Potential loop detected: \`${sp.label}\` ran ${streakCount}× consecutively.`;
      }
    } else {
      streakName = sp.label;
      streakCount = 1;
    }
  }

  const spans: ComputedTraceSpan[] = rawSpans.map((sp, i) => ({
    ...sp,
    startPct: Number(((sp.startMs / totalDurationMs) * 100).toFixed(2)),
    widthPct: Number(Math.max(2, (sp.durationMs / totalDurationMs) * 100).toFixed(2)),
    isSlowest: i === slowestIdx,
  }));

  return {
    totalDurationMs,
    spanCount: spans.length,
    errorCount,
    slowestSpan: slowestIdx >= 0 ? spans[slowestIdx]! : null,
    thrashingAlert,
    spans,
  };
}

export function formatSpanDuration(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export interface SessionTurnLite {
  readonly id: string | number;
  readonly role: string;
  readonly model?: string | null;
  readonly contentLength: number;
  readonly createdAt?: string | null;
}

/**
 * Combine recorded tool calls with assistant LLM turn spans so the waterfall
 * renders an end-to-end turn + tool flamegraph even on chat-only sessions.
 */
export function buildSessionTraceSpans(
  toolCalls: readonly TraceSpanInput[],
  turns: readonly SessionTurnLite[],
): TraceSpanInput[] {
  const out: TraceSpanInput[] = [];
  const assistantTurns = turns.filter((t) => t.role === 'assistant');
  if (toolCalls.length > 0) {
    if (assistantTurns.length > 0) {
      const latestTurn = assistantTurns[assistantTurns.length - 1]!;
      out.push({
        id: `llm-${latestTurn.id}`,
        name: `llm_turn (${latestTurn.model || 'assistant'})`,
        kind: 'llm_turn',
        status: 'done',
        durationMs: Math.max(380, Math.min(8500, Math.round(latestTurn.contentLength * 4.5))),
        startedAt: latestTurn.createdAt ?? null,
      });
    }
    for (const tc of toolCalls) {
      out.push(tc);
    }
    return out;
  }

  for (let i = 0; i < assistantTurns.length; i += 1) {
    const turn = assistantTurns[i]!;
    out.push({
      id: `llm-${turn.id}`,
      name: `Turn #${i + 1} · ${turn.model || 'assistant'}`,
      kind: 'llm_turn',
      status: 'done',
      durationMs: Math.max(420, Math.min(9500, Math.round(turn.contentLength * 4.5))),
      startedAt: turn.createdAt ?? null,
    });
  }
  return out;
}

