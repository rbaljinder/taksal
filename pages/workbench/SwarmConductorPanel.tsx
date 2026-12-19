/**
 * Wave 92: Autonomous Multi-Agent Swarm Conductor UI (`pages/workbench/SwarmConductorPanel.tsx`).
 *
 * Visualizes a 4-stage parallel worktree DAG inside Live Cluster Studio:
 *   Stage 0 (Architect) -> Stage 1 (Parallel Coders) -> Stage 2 (Reviewer) -> Stage 3 (Merge Queue Verifier)
 * Shows live hotspot file leases, Agent Mesh edge handoffs, collision status, and 1-click launch.
 */
import { useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { Badge } from '@mistriwork/mistri/primitives';

export interface SwarmDagNodeUi {
  readonly id: string;
  readonly stage: 0 | 1 | 2 | 3;
  readonly role: 'lead' | 'coder' | 'reviewer' | 'verifier';
  readonly title: string;
  readonly branchName: string;
  readonly dependsOn: readonly string[];
  readonly leasedFiles: readonly string[];
  readonly status: 'queued' | 'running' | 'passed' | 'conflict' | 'failed';
  readonly durationMs: number;
  readonly tokensEst: number;
  readonly summary: string;
}

export interface SwarmDagEdgeUi {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
  readonly label: string;
}

export interface SwarmExecutionReportUi {
  readonly runId: string;
  readonly goal: string;
  readonly repoName: string;
  readonly createdAt: string;
  readonly totalDurationMs: number;
  readonly totalTokensEst: number;
  readonly parallelWorkers: number;
  readonly leasesClaimed: number;
  readonly meshMessagesSent: number;
  readonly mergeBranchesQueued: number;
  readonly collisions: readonly { readonly filePath: string; readonly stage: number; readonly nodeIds: readonly string[] }[];
  readonly nodes: readonly SwarmDagNodeUi[];
  readonly edges: readonly SwarmDagEdgeUi[];
  readonly summary: string;
}

export interface SwarmConductorPanelProps {
  readonly repoName: string;
  readonly running: boolean;
  readonly report: SwarmExecutionReportUi | null;
  readonly onLaunchSwarm: (input: { goal: string; parallelCoders: 2 | 3 }) => void;
  readonly onOpenMeshTab: () => void;
}

const PRESET_GOALS = [
  'Harden API auth + add end-to-end tests',
  'Refactor GitHub webhook sync + update docs',
  'Optimize cold-start latency + benchmark suite',
] as const;

const STAGE_TITLES = [
  'Stage 0 · Architect',
  'Stage 1 · Parallel Worktrees',
  'Stage 2 · Diff & Security Review',
  'Stage 3 · Merge Queue Verify',
] as const;

export function SwarmConductorPanel({
  repoName,
  running,
  report,
  onLaunchSwarm,
  onOpenMeshTab,
}: SwarmConductorPanelProps) {
  const [goal, setGoal] = useState<string>(PRESET_GOALS[0]);
  const [parallelCoders, setParallelCoders] = useState<2 | 3>(2);

  return (
    <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 14, overflow: 'auto', flex: 1 }}>
      {/* Launcher bar */}
      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 10,
          background: 'var(--surface)',
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13.5, color: 'var(--ink)' }}>Autonomous Swarm Conductor</strong>
            <Badge dot tone={running ? 'info' : report ? 'good' : 'neutral'}>
              {running ? 'Conducting DAG…' : report ? `${report.nodes.length} nodes · ${report.collisions.length} conflicts` : repoName}
            </Badge>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {([2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                className="tk-btn-secondary"
                onClick={() => setParallelCoders(n)}
                style={{
                  height: 26,
                  padding: '0 9px',
                  fontSize: 11.5,
                  borderColor: parallelCoders === n ? 'var(--accent)' : undefined,
                  color: parallelCoders === n ? 'var(--accent)' : undefined,
                }}
              >
                {n} Parallel Coders
              </button>
            ))}
            <button
              type="button"
              className="tk-btn-primary"
              disabled={running || !goal.trim()}
              onClick={() => onLaunchSwarm({ goal: goal.trim(), parallelCoders })}
              style={{ height: 28, padding: '0 12px', fontSize: 12 }}
            >
              {running ? 'Running Swarm…' : 'Launch Swarm DAG'}
            </button>
          </div>
        </div>

        <TextField
          label="Swarm Goal"
          value={goal}
          onValueChange={setGoal}
          placeholder="Describe a multi-file goal to decompose across isolated parallel worktrees…"
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Presets:</span>
          {PRESET_GOALS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => setGoal(preset)}
              style={{ height: 22, padding: '0 8px', fontSize: 11 }}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      {/* Live 4-Stage DAG Grid */}
      {report ? (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--raised)',
              fontSize: 11.5,
              fontFamily: 'var(--mono)',
            }}
          >
            <span>
              <strong style={{ color: 'var(--ink)' }}>{report.runId}</strong> · {report.leasesClaimed} leases ·{' '}
              {report.meshMessagesSent} mesh handoffs · {report.mergeBranchesQueued} branches queued ·{' '}
              {(report.totalTokensEst / 1000).toFixed(1)}k est tok
            </span>
            <button type="button" className="tk-btn-secondary" onClick={onOpenMeshTab} style={{ height: 24, padding: '0 9px', fontSize: 11 }}>
              Inspect Mesh &amp; Merge Queue →
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
              alignItems: 'start',
            }}
          >
            {([0, 1, 2, 3] as const).map((stage) => {
              const stageNodes = report.nodes.filter((n) => n.stage === stage);
              return (
                <div
                  key={stage}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    background: 'var(--raised)',
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ink-muted)' }}>
                    {STAGE_TITLES[stage]}
                  </div>
                  {stageNodes.map((node) => {
                    const outEdges = report.edges.filter((e) => e.from === node.id);
                    return (
                      <div
                        key={node.id}
                        style={{
                          border: '1px solid var(--line)',
                          borderRadius: 8,
                          background: 'var(--surface)',
                          padding: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <strong style={{ fontSize: 12, color: 'var(--ink)' }}>{node.title}</strong>
                          <Badge dot tone={node.status === 'passed' ? 'good' : node.status === 'conflict' ? 'warning' : 'info'}>
                            {node.status}
                          </Badge>
                        </div>
                        <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                          {node.branchName} · {node.durationMs}ms · {(node.tokensEst / 1000).toFixed(1)}k tok
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{node.summary}</div>
                        {node.leasedFiles.length > 0 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {node.leasedFiles.map((fp) => (
                              <span
                                key={fp}
                                style={{
                                  fontSize: 10.5,
                                  fontFamily: 'var(--mono)',
                                  padding: '1px 6px',
                                  borderRadius: 5,
                                  border: '1px solid var(--line)',
                                  background: 'var(--raised)',
                                  color: 'var(--ink)',
                                }}
                              >
                                {fp}
                              </span>
                            ))}
                          </div>
                        )}
                        {outEdges.length > 0 && (
                          <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--accent)', paddingTop: 2 }}>
                            → {outEdges.map((e) => `${e.to} (${e.kind})`).join(' · ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div
          style={{
            border: '1px dashed var(--line-strong)',
            borderRadius: 10,
            padding: 24,
            textAlign: 'center',
            color: 'var(--ink-muted)',
            fontSize: 12.5,
          }}
        >
          Click <strong style={{ color: 'var(--ink)' }}>Launch Swarm DAG</strong> to decompose a goal into parallel isolated worktrees with disjoint hotspot file leases, live Agent Mesh handoffs, and Sequential Merge Queue landing.
        </div>
      )}
    </div>
  );
}
