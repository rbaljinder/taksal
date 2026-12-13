import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSessionTraceSpans,
  buildTurnTraceWaterfall,
  classifyToolSpanKind,
  formatSpanDuration,
} from '../pages/workbench/traceWaterfallHelpers.ts';

test('Wave 79.1: buildTurnTraceWaterfall computes proportional spans, bottleneck, and loop detection', () => {
  const wf = buildTurnTraceWaterfall([
    { id: '1', name: 'search_codebase_semantic', durationMs: 120, status: 'done' },
    { id: '2', name: 'read_file', durationMs: 80, status: 'done' },
    { id: '3', name: 'edit_file', durationMs: 200, status: 'done' },
    { id: '4', name: 'run_shell', durationMs: 1600, status: 'error' },
    { id: '5', name: 'run_shell', durationMs: 400, status: 'done' },
    { id: '6', name: 'run_shell', durationMs: 300, status: 'done' },
  ]);

  assert.equal(wf.spanCount, 6);
  assert.equal(wf.totalDurationMs, 2700);
  assert.equal(wf.errorCount, 1);
  assert.equal(wf.slowestSpan?.id, '4');
  assert.equal(wf.slowestSpan?.isSlowest, true);
  assert.match(wf.thrashingAlert ?? '', /run_shell.*3×/);
  assert.equal(classifyToolSpanKind('spawn_subagent'), 'subagent');
  assert.equal(classifyToolSpanKind('run_shell'), 'shell_tool');
  assert.equal(classifyToolSpanKind('edit_file'), 'write_tool');
  assert.equal(formatSpanDuration(1600), '1.60s');
  assert.equal(formatSpanDuration(85), '85ms');
});

test('Wave 79.2: buildSessionTraceSpans combines LLM turns with tool spans and supports turn-only sessions', () => {
  const combined = buildSessionTraceSpans(
    [{ id: 't1', name: 'read_file', durationMs: 90, status: 'done' }],
    [
      { id: 1, role: 'user', contentLength: 40 },
      { id: 2, role: 'assistant', model: 'claude-sonnet-4-6', contentLength: 320 },
    ],
  );
  assert.equal(combined.length, 2);
  assert.equal(combined[0]?.kind, 'llm_turn');
  assert.equal(combined[1]?.name, 'read_file');

  const turnsOnly = buildSessionTraceSpans([], [
    { id: 10, role: 'user', contentLength: 20 },
    { id: 11, role: 'assistant', model: 'gpt-5', contentLength: 200 },
  ]);
  assert.equal(turnsOnly.length, 1);
  assert.equal(turnsOnly[0]?.kind, 'llm_turn');
  assert.match(turnsOnly[0]?.name ?? '', /gpt-5/);
});
