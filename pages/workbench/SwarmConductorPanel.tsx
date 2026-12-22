/**
 * Wave 92 + 95: Autonomous Multi-Agent Swarm Conductor & Mistri 1.16.0 Durable Workflow Inspector
 * (`pages/workbench/SwarmConductorPanel.tsx`).
 *
 * Visualizes a 4-stage parallel worktree DAG inside Live Cluster Studio:
 *   Stage 0 (Architect) -> Stage 1 (Parallel Coders) -> Stage 2 (Reviewer) -> Stage 3 (Merge Queue Verifier)
 * Supports both Dry-Run Plan & Mesh mode and Live Worktrees mode (provisions real isolated git
 * worktrees + child sessions with clickable Open Session -> drilldowns) plus a live Mistri 1.16.0
 * Durable Workflows & Scheduled Jobs inspector.
 */
import { useMemo, useState } from 'react';
import { AgentDagView, type AgentDagNode } from '@mistriwork/agent-ui/agent-dag';
import { TextField } from '@mistriwork/mistri/page';
import { Badge } from '@mistriwork/mistri/primitives';

export interface SwarmReviewFindingUi {
  readonly file: string;
  readonly line: number;
  readonly severity: 'high' | 'medium' | 'low';
  readonly category: 'security' | 'bug' | 'hygiene' | 'test';
  readonly title: string;
  readonly detail: string;
  readonly suggestedFix: string;
}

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
  readonly worktreePath?: string;
  readonly worktreeMode?: 'git-worktree' | 'isolated-sandbox';
  readonly sessionId?: number;
  readonly workspaceId?: number;
  readonly diffStat?: {
    readonly filesChanged: number;
    readonly insertions: number;
    readonly deletions: number;
  };
  readonly reviewFindings?: readonly SwarmReviewFindingUi[];
}

export interface SwarmDagEdgeUi {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
  readonly label: string;
}

export interface SwarmExecutionReportUi {
  readonly runId: string;
  readonly mode?: 'plan' | 'live_worktree';
  readonly goal: string;
  readonly repoName: string;
  readonly createdAt: string;
  readonly totalDurationMs: number;
  readonly totalTokensEst: number;
  readonly parallelWorkers: number;
  readonly worktreesProvisioned?: number;
  readonly leasesClaimed: number;
  readonly meshMessagesSent: number;
  readonly mergeBranchesQueued: number;
  readonly collisions: readonly { readonly filePath: string; readonly stage: number; readonly nodeIds: readonly string[] }[];
  readonly nodes: readonly SwarmDagNodeUi[];
  readonly edges: readonly SwarmDagEdgeUi[];
  readonly reviewFindings?: readonly SwarmReviewFindingUi[];
  readonly summary: string;
}

export interface DurableWorkflowSnapshotUi {
  readonly storeReady: boolean;
  readonly inspectedAt: string;
  readonly registeredWorkflows: readonly {
    readonly name: string;
    readonly version: number;
    readonly triggerEvent: string;
    readonly approvalGate: string;
    readonly runAs: string;
    readonly description: string;
  }[];
  readonly registeredJobs: readonly {
    readonly name: string;
    readonly schedule: string;
    readonly command: string;
    readonly runAs: string;
  }[];
  readonly instances: readonly {
    readonly id: string;
    readonly workflow: string;
    readonly key: string;
    readonly state: string;
    readonly currentStep: string | null;
    readonly waitEvent: string | null;
    readonly updatedAt: string;
  }[];
  readonly recentJobs: readonly {
    readonly id: string;
    readonly job: string;
    readonly state: string;
    readonly attempts: number;
    readonly maxAttempts: number;
    readonly lastCode: string | null;
    readonly updatedAt: string;
  }[];
  readonly counts: {
    readonly running: number;
    readonly waitingApproval: number;
    readonly completed: number;
    readonly failed: number;
    readonly recentJobRuns: number;
  };
}

export interface SwarmConductorPanelProps {
  readonly repoName: string;
  readonly running: boolean;
  readonly report: SwarmExecutionReportUi | null;
  readonly workflowsSnapshot?: DurableWorkflowSnapshotUi | null;
  readonly workflowsLoading?: boolean;
  readonly onLaunchSwarm: (input: { goal: string; parallelCoders: 2 | 3; mode: 'plan' | 'live_worktree'; dispatchTurns?: boolean }) => void;
  readonly onOpenMeshTab: () => void;
  readonly onOpenSession?: (sessionId: number) => void;
  readonly onRunMergeQueue?: (dryRun: boolean) => void;
  readonly onRefreshWorkflows?: () => void;
  readonly onWorkflowMaintenance?: (input: {
    readonly action: 'prune' | 'cancel' | 'retry' | 'redrive_job';
    readonly targetId?: string;
    readonly olderThanDays?: number;
  }) => void;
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
  workflowsSnapshot,
  workflowsLoading,
  onLaunchSwarm,
  onOpenMeshTab,
  onOpenSession,
  onRunMergeQueue,
  onRefreshWorkflows,
  onWorkflowMaintenance,
}: SwarmConductorPanelProps) {
  const [goal, setGoal] = useState<string>(PRESET_GOALS[0]);
  const [parallelCoders, setParallelCoders] = useState<2 | 3>(2);
  const [mode, setMode] = useState<'plan' | 'live_worktree'>('live_worktree');
  const [dispatchTurns, setDispatchTurns] = useState<boolean>(false);
  const [dagViewMode, setDagViewMode] = useState<'dag' | 'stages'>('dag');
  const [selectedDagId, setSelectedDagId] = useState<string | undefined>(undefined);

  const swarmDagNodes = useMemo<readonly AgentDagNode[]>(() => {
    if (!report) return [];
    return report.nodes.map((n) => ({
      id: n.id,
      title: n.title,
      role: n.role,
      status:
        n.status === 'passed'
          ? 'completed'
          : n.status === 'running'
            ? 'running'
            : n.status === 'failed'
              ? 'failed'
              : n.status === 'conflict'
                ? 'waiting_approval'
                : 'idle',
      ...(n.dependsOn.length > 0 ? { dependsOn: n.dependsOn } : {}),
      tokensOut: n.tokensEst,
      durationMs: n.durationMs,
      summary: n.summary,
    }));
  }, [report]);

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
              {running
                ? mode === 'live_worktree'
                  ? dispatchTurns
                    ? 'Running Parallel Turns…'
                    : 'Provisioning Worktrees…'
                  : 'Conducting DAG…'
                : report
                  ? `${report.nodes.length} nodes · ${report.collisions.length} conflicts${
                      (report.worktreesProvisioned ?? 0) > 0 ? ` · ${report.worktreesProvisioned} worktrees` : ''
                    }`
                  : repoName}
            </Badge>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <div className="tk-seg-track">
              <button
                type="button"
                className="tk-seg"
                data-active={mode === 'plan' ? 'true' : undefined}
                onClick={() => setMode('plan')}
                title="Dry-run DAG planning + Agent Mesh leases without spawning disk worktrees"
              >
                Plan &amp; Mesh
              </button>
              <button
                type="button"
                className="tk-seg"
                data-active={mode === 'live_worktree' ? 'true' : undefined}
                onClick={() => setMode('live_worktree')}
                title="Provision real isolated git worktrees and child sessions for each parallel coder"
              >
                Live Worktrees
              </button>
            </div>
            {mode === 'live_worktree' && (
              <button
                type="button"
                className="tk-btn-secondary"
                onClick={() => setDispatchTurns((v) => !v)}
                title="Execute bounded parallel agent turns ($0.25 cap per worker) inside each provisioned worktree and feed patches into Stage 2 Diff Review"
                style={{
                  height: 26,
                  padding: '0 9px',
                  fontSize: 11.5,
                  borderColor: dispatchTurns ? 'var(--status-good)' : undefined,
                  color: dispatchTurns ? 'var(--status-good)' : undefined,
                }}
              >
                {dispatchTurns ? 'Live Turns: ON' : 'Dispatch Live Turns'}
              </button>
            )}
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
              onClick={() => onLaunchSwarm({ goal: goal.trim(), parallelCoders, mode, dispatchTurns: mode === 'live_worktree' && dispatchTurns })}
              style={{ height: 28, padding: '0 12px', fontSize: 12 }}
            >
              {running
                ? 'Running Swarm…'
                : mode === 'live_worktree'
                  ? dispatchTurns
                    ? 'Launch & Dispatch Swarm'
                    : 'Launch Live Swarm'
                  : 'Launch Swarm DAG'}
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
              <strong style={{ color: 'var(--ink)' }}>{report.runId}</strong> ·{' '}
              {report.mode === 'live_worktree'
                ? `${report.worktreesProvisioned ?? 0} worktrees · `
                : 'plan mode · '}
              {report.leasesClaimed} leases · {report.meshMessagesSent} mesh handoffs ·{' '}
              {report.mergeBranchesQueued} branches queued · {(report.totalTokensEst / 1000).toFixed(1)}k est tok
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {onRunMergeQueue && report.mergeBranchesQueued > 0 && (
                <>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    onClick={() => onRunMergeQueue(true)}
                    style={{ height: 24, padding: '0 9px', fontSize: 11 }}
                    title="Dry-run Sequential Merge Queue conflict check across queued branches"
                  >
                    Verify Merge Queue
                  </button>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    onClick={() => onRunMergeQueue(false)}
                    style={{ height: 24, padding: '0 9px', fontSize: 11, color: 'var(--status-good)' }}
                    title="Execute Sequential Merge Queue to land all conflict-free branches"
                  >
                    Land All Clean
                  </button>
                </>
              )}
              <div className="tk-seg-track">
                <button
                  type="button"
                  className="tk-seg"
                  data-active={dagViewMode === 'dag' ? 'true' : undefined}
                  onClick={() => setDagViewMode('dag')}
                  title="Mistri 1.20.3 native topological AgentDagView"
                >
                  Topology DAG
                </button>
                <button
                  type="button"
                  className="tk-seg"
                  data-active={dagViewMode === 'stages' ? 'true' : undefined}
                  onClick={() => setDagViewMode('stages')}
                  title="4-stage column card breakdown"
                >
                  Stage Cards
                </button>
              </div>
              <button
                type="button"
                className="tk-btn-secondary"
                onClick={onOpenMeshTab}
                style={{ height: 24, padding: '0 9px', fontSize: 11 }}
              >
                Inspect Mesh &amp; Merge Queue →
              </button>
            </div>
          </div>

          {dagViewMode === 'dag' ? (
            <AgentDagView
              nodes={swarmDagNodes}
              selectedId={selectedDagId ?? report.nodes[0]?.id}
              onSelect={setSelectedDagId}
              labels={{
                title: `Swarm Topology · ${report.repoName}`,
                layerPrefix: 'Stage',
              }}
              renderNodeFooter={(dagNode) => {
                const node = report.nodes.find((n) => n.id === dagNode.id);
                if (!node) return null;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                      {node.branchName} · {node.durationMs}ms
                      {node.diffStat
                        ? ` · ${node.diffStat.filesChanged}f +${node.diffStat.insertions}/-${node.diffStat.deletions}`
                        : ''}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {node.worktreeMode && (
                          <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--status-good)' }}>
                            {node.worktreeMode}
                          </span>
                        )}
                        {node.leasedFiles.slice(0, 3).map((fp) => (
                          <span key={fp} className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 9.5 }}>
                            {fp}
                          </span>
                        ))}
                      </div>
                      {node.reviewFindings && node.reviewFindings.length > 0 && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', paddingTop: 2 }}>
                          {node.reviewFindings.slice(0, 3).map((f, idx) => (
                            <span
                              key={`${f.file}:${f.line}:${idx}`}
                              className="tk-badge"
                              style={{
                                fontFamily: 'var(--mono)',
                                fontSize: 9.5,
                                color:
                                  f.severity === 'high'
                                    ? 'var(--status-bad)'
                                    : f.severity === 'medium'
                                      ? 'var(--status-warning)'
                                      : 'var(--ink-muted)',
                              }}
                              title={`${f.title}: ${f.detail}`}
                            >
                              {f.severity} · {f.file}:{f.line}
                            </span>
                          ))}
                        </div>
                      )}
                      {node.sessionId && onOpenSession && (
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          style={{ height: 21, padding: '0 7px', fontSize: 10.5, fontFamily: 'var(--mono)' }}
                          onClick={() => onOpenSession(node.sessionId!)}
                        >
                          Open Session →
                        </button>
                      )}
                    </div>
                  </div>
                );
              }}
            />
          ) : (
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
                        {(node.worktreeMode || node.diffStat || node.sessionId) && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                              {node.worktreeMode && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontFamily: 'var(--mono)',
                                    padding: '1px 6px',
                                    borderRadius: 5,
                                    border: '1px solid var(--line)',
                                    background: 'color-mix(in srgb, var(--status-good) 10%, var(--raised))',
                                    color: 'var(--status-good)',
                                  }}
                                >
                                  {node.worktreeMode}
                                </span>
                              )}
                              {node.diffStat && (
                                <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                                  {node.diffStat.filesChanged}f +{node.diffStat.insertions}/-{node.diffStat.deletions}
                                </span>
                              )}
                            </div>
                            {node.sessionId && onOpenSession && (
                              <button
                                type="button"
                                className="tk-ghost tk-ghost-sm"
                                style={{ height: 21, padding: '0 7px', fontSize: 10.5, fontFamily: 'var(--mono)' }}
                                onClick={() => onOpenSession(node.sessionId!)}
                              >
                                Open Session →
                              </button>
                            )}
                          </div>
                        )}
                        {node.reviewFindings && node.reviewFindings.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 2 }}>
                            {node.reviewFindings.slice(0, 4).map((f, idx) => (
                              <div
                                key={`${f.file}:${f.line}:${idx}`}
                                style={{
                                  fontSize: 10.5,
                                  padding: '4px 7px',
                                  borderRadius: 5,
                                  border: '1px solid var(--line)',
                                  background: 'var(--raised)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 2,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--mono)' }}>
                                  <span
                                    style={{
                                      fontWeight: 700,
                                      textTransform: 'uppercase',
                                      color:
                                        f.severity === 'high'
                                          ? 'var(--status-bad)'
                                          : f.severity === 'medium'
                                            ? 'var(--status-warning)'
                                            : 'var(--ink-muted)',
                                    }}
                                  >
                                    {f.severity}
                                  </span>
                                  <span style={{ color: 'var(--ink)' }}>{f.file}:{f.line}</span>
                                </div>
                                <div style={{ color: 'var(--ink-muted)' }}>{f.title}</div>
                              </div>
                            ))}
                          </div>
                        )}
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
          )}

          {report.reviewFindings && report.reviewFindings.length > 0 && (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 10,
                background: 'var(--surface)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12, color: 'var(--ink)' }}>Stage 2 Automated Diff Review Findings</strong>
                <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                  {report.reviewFindings.length} finding{report.reviewFindings.length === 1 ? '' : 's'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 6 }}>
                {report.reviewFindings.slice(0, 6).map((f, idx) => (
                  <div
                    key={`summary-${f.file}:${f.line}:${idx}`}
                    style={{
                      padding: '6px 9px',
                      borderRadius: 7,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      fontSize: 11,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                      <span
                        style={{
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color:
                            f.severity === 'high'
                              ? 'var(--status-bad)'
                              : f.severity === 'medium'
                                ? 'var(--status-warning)'
                                : 'var(--ink-muted)',
                        }}
                      >
                        {f.severity}
                      </span>
                      <span style={{ color: 'var(--ink-muted)' }}>{f.category}</span>
                      <span style={{ color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {f.file}:{f.line}
                      </span>
                    </div>
                    <strong style={{ color: 'var(--ink)', fontSize: 11.5 }}>{f.title}</strong>
                    <span style={{ color: 'var(--ink-muted)' }}>{f.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div
          style={{
            border: '1px dashed var(--line-strong)',
            borderRadius: 10,
            padding: 20,
            textAlign: 'center',
            color: 'var(--ink-muted)',
            fontSize: 12.5,
          }}
        >
          Click <strong style={{ color: 'var(--ink)' }}>{mode === 'live_worktree' ? 'Launch Live Swarm' : 'Launch Swarm DAG'}</strong> to decompose a goal into parallel isolated worktrees with disjoint hotspot file leases, live Agent Mesh handoffs, and Sequential Merge Queue landing.
        </div>
      )}

      {/* Wave 95 + 99 + 110: Mistri 1.20.3 Durable Workflows & Scheduled Jobs Inspector */}
      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 10,
          background: 'var(--surface)',
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>Mistri 1.26.0 Durable Workflows &amp; Jobs</strong>
            <Badge dot tone={workflowsSnapshot?.storeReady ? 'good' : 'neutral'}>
              {workflowsSnapshot
                ? workflowsSnapshot.storeReady
                  ? `${workflowsSnapshot.counts.waitingApproval} waiting · ${workflowsSnapshot.counts.running} running · ${workflowsSnapshot.counts.recentJobRuns} jobs`
                  : 'Store initializing'
                : 'pr_ci_healing_workflow@1'}
            </Badge>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onWorkflowMaintenance && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={workflowsLoading}
                onClick={() => onWorkflowMaintenance({ action: 'prune', olderThanDays: 7 })}
                style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                title="Prune completed Mistri 1.17.0 workflows & succeeded jobs older than 7 days"
              >
                Prune 7d
              </button>
            )}
            {onRefreshWorkflows && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={workflowsLoading}
                onClick={onRefreshWorkflows}
                style={{ height: 22, padding: '0 8px', fontSize: 11 }}
              >
                {workflowsLoading ? 'Refreshing…' : 'Refresh Store'}
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 }}>
          {(workflowsSnapshot?.registeredWorkflows ?? [
            {
              name: 'pr_ci_healing_workflow',
              version: 1,
              triggerEvent: 'taksal.pr_ci_attention@1',
              approvalGate: 'approve_pr_ci_fix',
              runAs: 'taksal-scheduler',
              description: 'Suspends durably at w.waitForApproval() until operator approval, then dispatches CI triage.',
            },
          ]).map((wf) => (
            <div
              key={wf.name}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 8,
                background: 'var(--raised)',
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <code style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>
                  {wf.name}@{wf.version}
                </code>
                <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                  gate: {wf.approvalGate}
                </span>
              </div>
              <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                trigger: {wf.triggerEvent} · principal: {wf.runAs}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{wf.description}</div>
            </div>
          ))}

          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 8,
              background: 'var(--raised)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ink-muted)' }}>
              Active Runs &amp; Scheduled Jobs
            </div>
            {workflowsSnapshot && workflowsSnapshot.instances.length > 0 ? (
              workflowsSnapshot.instances.slice(0, 4).map((inst) => (
                <div
                  key={inst.id}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11, fontFamily: 'var(--mono)' }}
                >
                  <span style={{ color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {inst.workflow} · {inst.key}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <Badge dot tone={inst.state === 'waiting' ? 'warning' : inst.state === 'completed' ? 'good' : 'info'}>
                      {inst.state}
                    </Badge>
                    {onWorkflowMaintenance && (inst.state === 'failed' || inst.state === 'diverged') && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-xs"
                        onClick={() => onWorkflowMaintenance({ action: 'retry', targetId: inst.id })}
                      >
                        Retry
                      </button>
                    )}
                    {onWorkflowMaintenance && (inst.state === 'running' || inst.state === 'waiting') && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-xs"
                        onClick={() => onWorkflowMaintenance({ action: 'cancel', targetId: inst.id })}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(workflowsSnapshot?.registeredJobs ?? [
                  { name: 'routine_sweep', schedule: '*/5 * * * *', command: 'runBackgroundRoutineSweep', runAs: 'taksal-scheduler' },
                  { name: 'pr_autopilot_sweep', schedule: '*/15 * * * *', command: 'runPrAutopilotSweep', runAs: 'taksal-scheduler' },
                  { name: 'connector_sync_sweep', schedule: '*/30 * * * *', command: 'runConnectorSyncSweep', runAs: 'taksal-scheduler' },
                ]).map((job) => (
                  <span
                    key={job.name}
                    style={{
                      fontSize: 10.5,
                      fontFamily: 'var(--mono)',
                      padding: '2px 7px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                      color: 'var(--ink)',
                    }}
                  >
                    {job.name} ({job.schedule})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
