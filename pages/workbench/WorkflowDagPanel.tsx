/**
 * Live Multi-Agent DAG Mission Control & Visual Workflow Builder (`pages/workbench/WorkflowDagPanel.tsx`).
 *
 * Wave 29:
 * - Visualizes Task DAG executions left-to-right by topological wave (Wave 1 → Parallel Wave 2 → Wave 3)
 *   with clickable node artifact inspection, status indicators, and token telemetry.
 * - Includes an inline Visual Workflow Template Builder to author and save `.taksal/workflows/<slug>.json`
 *   without hand-editing JSON.
 */
import { useEffect, useState } from 'react';
import { Select, TextField } from '@mistriwork/mistri/page';
import { formatTokens } from '../workbenchHelpers.ts';

export interface DagNodeOutcomeView {
  readonly id: string;
  readonly title: string;
  readonly role: string;
  readonly waveIndex: number;
  readonly status: 'completed' | 'failed' | 'skipped' | 'running' | 'queued';
  readonly summary: string;
  readonly tokensUsed: number;
  readonly durationMs: number;
}

export interface DagRunSnapshotView {
  readonly label: string;
  readonly ok: boolean;
  readonly summary: string;
  readonly wavesCount: number;
  readonly outcomes: readonly DagNodeOutcomeView[];
  readonly ranAt: string;
}

export interface DraftWorkflowStep {
  readonly id: string;
  readonly title: string;
  readonly role: 'researcher' | 'coder' | 'reviewer';
  readonly prompt: string;
  readonly dependsOn: string;
}

function nodeStatusColor(status: string): string {
  if (status === 'completed') return 'var(--status-good)';
  if (status === 'failed') return 'var(--status-critical)';
  if (status === 'running') return 'var(--accent)';
  return 'var(--status-warning)';
}

export function WorkflowDagPanel({
  sessionId,
  dagRunning = false,
  latestRun,
  builderOpen,
  busy,
  onCloseRun,
  onCloseBuilder,
  onSendSummaryToThread,
  onSaveTemplate,
}: {
  readonly sessionId?: number;
  readonly dagRunning?: boolean;
  readonly latestRun: DagRunSnapshotView | null;
  readonly builderOpen: boolean;
  readonly busy: boolean;
  readonly onCloseRun?: () => void;
  readonly onCloseBuilder?: () => void;
  readonly onSendSummaryToThread?: (summaryText: string) => void;
  readonly onSaveTemplate?: (input: {
    name: string;
    description: string;
    nodes: readonly { id: string; title: string; role: 'researcher' | 'coder' | 'reviewer'; prompt: string; dependsOn?: string[] }[];
  }) => void;
}) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [liveNodes, setLiveNodes] = useState<Record<string, DagNodeOutcomeView>>({});
  const [liveLabel, setLiveLabel] = useState<string>('');
  const [liveWavesCount, setLiveWavesCount] = useState<number>(1);
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [steps, setSteps] = useState<readonly DraftWorkflowStep[]>([
    { id: 'plan', title: 'Map scope & files', role: 'researcher', prompt: 'Inspect affected files and propose minimal plan.', dependsOn: '' },
    { id: 'impl', title: 'Implement changes & tests', role: 'coder', prompt: 'Implement the plan with unit tests.', dependsOn: 'plan' },
    { id: 'review', title: 'Grounded diff review', role: 'reviewer', prompt: 'Verify correctness, security, and test coverage.', dependsOn: 'impl' },
  ]);

  useEffect(() => {
    if (!dagRunning || !sessionId || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      if (!dagRunning) setLiveNodes({});
      return;
    }
    const basePrefix = window.location.pathname.startsWith('/taksal/') ? '/taksal' : '';
    const es = new EventSource(`${basePrefix}/workflow-stream?sessionId=${sessionId}`);
    const handleNode = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          label?: string;
          wavesCount?: number;
          node?: {
            id: string;
            title: string;
            role: string;
            waveIndex: number;
            status: DagNodeOutcomeView['status'];
            summary?: string;
            tokensUsed?: number;
            durationMs?: number;
          };
        };
        if (parsed.label) setLiveLabel(parsed.label);
        if (parsed.wavesCount) setLiveWavesCount(parsed.wavesCount);
        if (parsed.node) {
          const n = parsed.node;
          setLiveNodes((prev) => ({
            ...prev,
            [n.id]: {
              id: n.id,
              title: n.title,
              role: n.role,
              waveIndex: n.waveIndex,
              status: n.status,
              summary: n.summary ?? 'Running in worktree…',
              tokensUsed: n.tokensUsed ?? 0,
              durationMs: n.durationMs ?? 0,
            },
          }));
        }
      } catch {
        // ignore malformed SSE event
      }
    };
    es.addEventListener('dag_start', handleNode);
    es.addEventListener('node_start', handleNode);
    es.addEventListener('node_done', handleNode);
    return () => es.close();
  }, [dagRunning, sessionId]);

  const liveNodeList = Object.values(liveNodes);
  const displayRun: DagRunSnapshotView | null =
    dagRunning && liveNodeList.length > 0
      ? {
          label: liveLabel || 'Running DAG…',
          ok: true,
          summary: `Streaming live wave execution (${liveNodeList.filter((n) => n.status === 'completed').length}/${liveNodeList.length} completed)…`,
          wavesCount: liveWavesCount,
          outcomes: liveNodeList,
          ranAt: new Date().toISOString(),
        }
      : latestRun;

  if (!displayRun && !builderOpen) return null;

  // Group outcomes by waveIndex for left-to-right Mission Control view
  const waves = new Map<number, DagNodeOutcomeView[]>();
  if (displayRun) {
    for (const o of displayRun.outcomes) {
      const list = waves.get(o.waveIndex) ?? [];
      list.push(o);
      waves.set(o.waveIndex, list);
    }
  }
  const sortedWaveKeys = [...waves.keys()].sort((a, b) => a - b);
  const selectedOutcome = displayRun?.outcomes.find((o) => o.id === selectedNodeId) ?? displayRun?.outcomes[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {displayRun && (
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <span
                className="tk-dot"
                style={{
                  background: dagRunning
                    ? 'var(--accent)'
                    : displayRun.ok
                      ? 'var(--status-good)'
                      : 'var(--status-critical)',
                }}
              />
              <strong style={{ fontSize: 12.5, fontWeight: 600 }}>
                DAG Mission Control · {displayRun.label}
              </strong>
              <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                {displayRun.wavesCount} wave{displayRun.wavesCount === 1 ? '' : 's'} · {displayRun.outcomes.length} tasks
                {dagRunning ? ' · LIVE' : ''}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {!dagRunning && onSendSummaryToThread && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  onClick={() => {
                    const summaryLines = [
                      `DAG Run "${displayRun.label}" (${displayRun.wavesCount} waves): ${displayRun.summary}`,
                      ...displayRun.outcomes.map((o) => `- [${o.status}] (${o.role}) ${o.title}: ${o.summary}`),
                    ].join('\n');
                    onSendSummaryToThread(summaryLines);
                  }}
                >
                  Send to Thread
                </button>
              )}
              {onCloseRun && (
                <button type="button" className="tk-ghost tk-ghost-sm" onClick={onCloseRun}>
                  Hide Graph
                </button>
              )}
            </div>
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{displayRun.summary}</div>

          {/* Left-to-Right Topological Wave Columns */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.max(1, sortedWaveKeys.length)}, minmax(190px, 1fr))`,
              gap: 10,
              overflowX: 'auto',
            }}
          >
            {sortedWaveKeys.map((wIdx) => {
              const nodes = waves.get(wIdx) ?? [];
              return (
                <div
                  key={wIdx}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--raised)',
                    padding: '8px 9px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="tk-section-kicker">
                      Wave {wIdx + 1} {nodes.length > 1 ? '· Parallel' : ''}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-muted)' }}>
                      {nodes.length} node{nodes.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {nodes.map((node) => {
                    const active = selectedOutcome?.id === node.id;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setSelectedNodeId(node.id)}
                        style={{
                          textAlign: 'left',
                          border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                          borderRadius: 7,
                          background: 'var(--surface)',
                          padding: '7px 9px',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                          color: 'var(--ink)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                            <span className="tk-dot" style={{ background: nodeStatusColor(node.status) }} />
                            <strong style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {node.title}
                            </strong>
                          </span>
                          <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 9.5, flexShrink: 0 }}>
                            {node.role}
                          </span>
                        </div>
                        <div className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                          {node.status} · {formatTokens(node.tokensUsed)} · {node.durationMs}ms
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {selectedOutcome && (
            <div
              style={{
                borderTop: '1px solid var(--line)',
                paddingTop: 8,
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
                fontSize: 11.5,
              }}
            >
              <div style={{ color: 'var(--ink-muted)' }}>
                <strong style={{ color: 'var(--ink)' }}>{selectedOutcome.title}</strong> ({selectedOutcome.role}):{' '}
                {selectedOutcome.summary}
              </div>
              <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {formatTokens(selectedOutcome.tokensUsed)} · {selectedOutcome.durationMs}ms
              </span>
            </div>
          )}
        </div>
      )}

      {/* Visual Workflow Template Builder */}
      {builderOpen && onSaveTemplate && (
        <form
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--raised)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!wfName.trim() || steps.length === 0) return;
            onSaveTemplate({
              name: wfName.trim(),
              description: wfDesc.trim() || `Custom ${steps.length}-step multi-agent DAG workflow.`,
              nodes: steps.map((s) => ({
                id: s.id.trim() || 'step',
                title: s.title.trim() || s.id,
                role: s.role,
                prompt: s.prompt.trim() || s.title,
                ...(s.dependsOn.trim()
                  ? { dependsOn: s.dependsOn.split(',').map((d) => d.trim()).filter(Boolean) }
                  : {}),
              })),
            });
            setWfName('');
            setWfDesc('');
            onCloseBuilder?.();
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="tk-section-kicker">Visual Workflow DAG Builder (.taksal/workflows/*.json)</span>
            {onCloseBuilder && (
              <button type="button" className="tk-ghost tk-ghost-sm" onClick={onCloseBuilder}>
                Close
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
            <TextField
              label="Workflow name"
              value={wfName}
              onValueChange={setWfName}
              placeholder="e.g. API Schema → Parallel Client & Tests"
            />
            <TextField
              label="Description"
              value={wfDesc}
              onValueChange={setWfDesc}
              placeholder="What this multi-agent DAG accomplishes…"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {steps.map((st, idx) => (
              <div
                key={`step-${idx}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '95px 120px 1fr 110px auto',
                  gap: 6,
                  alignItems: 'center',
                }}
              >
                <div className="tk-compact-field">
                  <TextField
                    label={`Step ${idx + 1} ID`}
                    labelHidden
                    value={st.id}
                    onValueChange={(v) =>
                      setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, id: v } : x)))
                    }
                    placeholder="id"
                  />
                </div>
                <div className="tk-toolbar-select">
                  <Select
                    label={`Step ${idx + 1} role`}
                    labelHidden
                    value={st.role}
                    onValueChange={(v) =>
                      setSteps((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, role: v as DraftWorkflowStep['role'] } : x)),
                      )
                    }
                    options={[
                      { value: 'researcher', label: 'researcher' },
                      { value: 'coder', label: 'coder' },
                      { value: 'reviewer', label: 'reviewer' },
                    ]}
                  />
                </div>
                <div className="tk-compact-field">
                  <TextField
                    label={`Step ${idx + 1} title`}
                    labelHidden
                    value={st.title}
                    onValueChange={(v) =>
                      setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, title: v } : x)))
                    }
                    placeholder="Step goal / title"
                  />
                </div>
                <div className="tk-compact-field">
                  <TextField
                    label={`Step ${idx + 1} depends on`}
                    labelHidden
                    value={st.dependsOn}
                    onValueChange={(v) =>
                      setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, dependsOn: v } : x)))
                    }
                    placeholder="dependsOn"
                  />
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={steps.length <= 1}
                  onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              className="tk-btn-secondary"
              onClick={() =>
                setSteps((prev) => [
                  ...prev,
                  {
                    id: `step${prev.length + 1}`,
                    title: 'New parallel step',
                    role: 'coder',
                    prompt: 'Execute task cleanly.',
                    dependsOn: prev[prev.length - 1]?.id ?? '',
                  },
                ])
              }
            >
              + Add Node
            </button>
            <button type="submit" className="tk-primary-cta" disabled={busy || !wfName.trim()}>
              Save Workflow Template
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
