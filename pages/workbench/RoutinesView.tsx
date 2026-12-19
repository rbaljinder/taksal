/**
 * Taksal Worktree Routines View (Scheduled & Event-Driven Coding Jobs).
 *
 * Keeps autonomous routines safe and code-grounded:
 * - Every routine runs with explicit permission mode (`plan` or `ask`/sandbox) and hard token budget.
 * - Never pushes blindly to `main`; every run logs cost/tokens/findings and links straight back to the worktree diff.
 */
import { useState } from 'react';
import { Select, TextField } from '@mistriwork/mistri/page';
import { formatTokens } from '../workbenchHelpers.ts';
import {
  AutonomyControlRoom,
  type AutonomyControlRoomProps,
} from './AutonomyControlRoom.tsx';
import { WorkflowDagPanel, type DagRunSnapshotView } from './WorkflowDagPanel.tsx';

export interface RoutineRow {
  readonly id: number;
  readonly repository_id: number;
  readonly name: string;
  readonly description: string | null;
  readonly kind: string;
  readonly trigger_kind: string;
  readonly cron_expr: string | null;
  readonly prompt: string;
  readonly permission_mode: string;
  readonly token_budget: number | null;
  readonly enabled: boolean | number | null;
  readonly last_status: string;
  readonly last_run_at: string | null;
}

export interface RoutineRunRow {
  readonly id: number;
  readonly routine_id: number;
  readonly session_id: number | null;
  readonly workspace_id: number | null;
  readonly status: string;
  readonly trigger_source: string;
  readonly tokens_used: number | null;
  readonly estimated_cost_usd: number | null;
  readonly duration_ms: number | null;
  readonly findings_count: number | null;
  readonly summary: string | null;
  readonly created_at: string;
}

export interface RoutineRepoOption {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
}

export interface RoutinesViewProps {
  readonly routines: readonly RoutineRow[];
  readonly runs: readonly RoutineRunRow[];
  readonly repositories: readonly RoutineRepoOption[];
  readonly busy: boolean;
  readonly onBackToWorkspace: () => void;
  readonly onRunRoutineNow: (routineId: number) => void;
  readonly onToggleRoutine: (routineId: number) => void;
  readonly onCreateRoutine: (input: {
    repositoryId: number;
    name: string;
    kind: 'visual_qa' | 'ci_triage' | 'security_audit' | 'cleanup' | 'custom';
    triggerKind: 'schedule' | 'on_ci_fail' | 'on_pr_comment' | 'manual';
    cronExpr: string;
    prompt: string;
    permissionMode: 'plan' | 'ask';
    tokenBudget: number;
  }) => void;
  readonly onInspectSessionDiff: (sessionId: number) => void;
  readonly workflowTemplates?: readonly {
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly source: 'builtin' | 'repo';
    readonly nodes: readonly { readonly id: string; readonly title: string; readonly role: string }[];
  }[];
  readonly onRunWorkflowTemplate?: (slug: string) => void;
  readonly latestDagRun?: DagRunSnapshotView | null;
  readonly activeSessionId?: number;
  readonly dagRunning?: boolean;
  readonly onCloseDagRun?: () => void;
  readonly onSendDagSummaryToThread?: (summaryText: string) => void;
  readonly onSaveWorkflowTemplate?: (input: {
    name: string;
    description: string;
    nodes: readonly { id: string; title: string; role: 'researcher' | 'coder' | 'reviewer'; prompt: string; dependsOn?: string[] }[];
  }) => void;
  readonly autonomyControl?: Omit<AutonomyControlRoomProps, 'busy'>;
}

export function RoutinesView({
  routines,
  runs,
  repositories,
  busy,
  onRunRoutineNow,
  onToggleRoutine,
  onCreateRoutine,
  onInspectSessionDiff,
  workflowTemplates = [],
  onRunWorkflowTemplate,
  latestDagRun = null,
  activeSessionId,
  dagRunning = false,
  onCloseDagRun,
  onSendDagSummaryToThread,
  onSaveWorkflowTemplate,
  autonomyControl,
}: RoutinesViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [showWorkflowBuilder, setShowWorkflowBuilder] = useState(false);
  const [repoId, setRepoId] = useState(String(repositories[0]?.id ?? 1));
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'visual_qa' | 'ci_triage' | 'security_audit' | 'cleanup' | 'custom'>('visual_qa');
  const [triggerKind, setTriggerKind] = useState<'schedule' | 'on_ci_fail' | 'on_pr_comment' | 'manual'>('schedule');
  const [cronExpr, setCronExpr] = useState('0 2 * * *');
  const [permissionMode, setPermissionMode] = useState<'plan' | 'ask'>('plan');
  const [tokenBudget, setTokenBudget] = useState('80000');
  const [prompt, setPrompt] = useState(
    'Run verify_spec and capture_preview across desktop, tablet, and mobile viewports; surface any console or diff hygiene regressions.',
  );

  const enabledCount = routines.filter((r) => Boolean(r.enabled)).length;
  const totalCost = runs.reduce((sum, r) => sum + (r.estimated_cost_usd ?? 0), 0);
  const totalTokens = runs.reduce((sum, r) => sum + (r.tokens_used ?? 0), 0);
  const [filter, setFilter] = useState<'all' | 'flagged' | number>('all');
  const visibleRuns = runs.filter(r => filter === 'all' || (filter === 'flagged'
    ? r.status === 'failed' || r.status === 'warning' : r.routine_id === filter));
  function showRuns(next: typeof filter) {
    setFilter(next);
    document.getElementById('tk-recent-runs')?.focus();
  }
  const flaggedRuns = runs.filter((r) => r.status === 'failed' || r.status === 'warning').length;
  const routineById = new Map(routines.map((r) => [r.id, r]));
  const repoById = new Map(repositories.map((r) => [r.id, r]));

  const statusTone = (st: string) =>
    st === 'passed'
      ? 'var(--status-good)'
      : st === 'failed'
        ? 'var(--status-critical)'
        : st === 'warning'
          ? 'var(--status-warning)'
          : 'var(--ink-muted)';

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px' }}>
      <div className="tk-page-frame">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', minWidth: 0, flex: '1 1 320px' }}>
          <strong style={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
            Routines &amp; Workflows
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            Scheduled checks &amp; Task DAGs
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, flexWrap: 'wrap' }}>
          <a
            href="/api/export?resource=routine_run&format=xlsx"
            download="taksal-routine-runs.xlsx"
            className="tk-ghost tk-ghost-sm"
            style={{ textDecoration: 'none' }}
            title="Export routine execution history as native Excel (.xlsx) via Mistri"
          >
            Export .xlsx
          </a>
          <a
            href="/api/export?resource=routine_run&format=csv"
            download="taksal-routine-runs.csv"
            className="tk-ghost tk-ghost-sm"
            style={{ textDecoration: 'none' }}
            title="Export routine execution history as CSV"
          >
            .csv
          </a>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            title="Copy opt-in background scheduler command"
            onClick={() => {
              void navigator.clipboard?.writeText('npx taksal daemon start --scheduler --sync-github');
            }}
          >
            Copy Daemon CLI
          </button>
          <span className="tk-sep" />
          {onSaveWorkflowTemplate && (
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
              onClick={() => setShowWorkflowBuilder((v) => !v)}
            >
              {showWorkflowBuilder ? 'Close DAG Builder' : '+ New Workflow DAG'}
            </button>
          )}
          <button
            type="button"
            className="tk-primary-cta"
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? 'Close Form' : '+ New Routine'}
          </button>
        </div>
      </div>

      {/* Compact Architectural Metrics Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
        {[
          { label: 'Active Routines', value: `${enabledCount} / ${routines.length}`, sub: enabledCount === routines.length ? 'all enabled' : undefined, subTone: 'var(--status-good)' },
          { label: 'Flagged Runs', value: String(flaggedRuns), sub: flaggedRuns > 0 ? 'needs review' : 'all passing', subTone: flaggedRuns > 0 ? 'var(--status-warning)' : 'var(--ink-muted)' },
          { label: 'Routine Tokens', value: formatTokens(totalTokens), sub: undefined, subTone: 'var(--ink-muted)' },
          { label: 'Routine Spend', value: `$${totalCost.toFixed(4)}`, sub: '24h budget safe', subTone: 'var(--ink-muted)' },
        ].map((stat) => (
          <div key={stat.label} className="tk-kpi-card">
            <span className="tk-kpi-label">{stat.label}</span>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <strong className="tk-kpi-value" style={{ color: 'var(--ink)' }}>
                  {stat.value}
                </strong>
                {stat.label !== 'Flagged Runs' && stat.sub && (
                  <span style={{ fontSize: 11, color: stat.subTone, fontFamily: 'var(--mono)' }}>
                    {stat.sub}
                  </span>
                )}
              </div>
              {stat.label === 'Flagged Runs' && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ height: 22, padding: '0 7px', fontSize: 11, color: flaggedRuns > 0 ? 'var(--status-warning)' : 'var(--ink-muted)' }}
                  disabled={!flaggedRuns}
                  onClick={() => showRuns('flagged')}
                >
                  Review {flaggedRuns} flagged
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {autonomyControl && (
        <AutonomyControlRoom
          {...autonomyControl}
          busy={busy}
        />
      )}

      {/* Create Routine Inline Form */}
      {showCreate && (
        <form
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--raised)',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !prompt.trim()) return;
            onCreateRoutine({
              repositoryId: Number(repoId) || repositories[0]?.id || 1,
              name: name.trim(),
              kind,
              triggerKind,
              cronExpr: cronExpr.trim() || '0 2 * * *',
              prompt: prompt.trim(),
              permissionMode,
              tokenBudget: Math.max(5_000, Number(tokenBudget) || 80_000),
            });
            setName('');
            setShowCreate(false);
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <TextField label="Routine name" value={name} onValueChange={setName} placeholder="e.g. Morning Mobile Visual QA" />
            <Select
              label="Repository"
              value={repoId}
              onValueChange={setRepoId}
              options={repositories.map((r) => ({ value: String(r.id), label: r.name }))}
            />
            <Select
              label="Kind"
              value={kind}
              onValueChange={(v) => setKind(v as typeof kind)}
              options={[
                { value: 'visual_qa', label: 'Visual QA & SPEC' },
                { value: 'ci_triage', label: 'CI Failure Triage' },
                { value: 'security_audit', label: 'Diff & Secret Audit' },
                { value: 'cleanup', label: 'Process / Docker Cleanup' },
                { value: 'custom', label: 'Custom Routine' },
              ]}
            />
            <Select
              label="Trigger"
              value={triggerKind}
              onValueChange={(v) => setTriggerKind(v as typeof triggerKind)}
              options={[
                { value: 'schedule', label: 'Schedule (cron)' },
                { value: 'on_ci_fail', label: 'On CI Failure' },
                { value: 'on_pr_comment', label: 'On PR Review Comment' },
                { value: 'manual', label: 'Manual only' },
              ]}
            />
            <TextField label="Schedule / event" value={cronExpr} onValueChange={setCronExpr} placeholder="0 2 * * *" />
            <Select
              label="Safety Mode"
              value={permissionMode}
              onValueChange={(v) => setPermissionMode(v as 'plan' | 'ask')}
              options={[
                { value: 'plan', label: 'Plan (read-only audit)' },
                { value: 'ask', label: 'Sandbox (pause external)' },
              ]}
            />
            <TextField label="Token budget cap" value={tokenBudget} onValueChange={setTokenBudget} placeholder="80000" />
          </div>
          <TextField label="Routine instructions" value={prompt} onValueChange={setPrompt} placeholder="What should this routine verify?" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="tk-ghost" onClick={() => setShowCreate(false)}>
              Cancel
            </button>
            <button type="submit" className="tk-primary-cta" disabled={busy || !name.trim() || !prompt.trim()}>
              Save Routine
            </button>
          </div>
        </form>
      )}

      <div className="tk-work-pair">
      {/* Scheduled & Event Routines */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="tk-section-kicker">Scheduled &amp; Event Routines ({routines.length})</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 10 }}>
          {routines.map((rt) => {
            const isEnabled = Boolean(rt.enabled);
            const repo = repoById.get(rt.repository_id);
            return (
              <div
                key={rt.id}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 9,
                  background: 'var(--surface)',
                  boxShadow: 'var(--tk-shadow-sm)',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 8,
                  opacity: isEnabled ? 1 : 0.68,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <span className="tk-dot" style={{ background: isEnabled ? statusTone(rt.last_status) : 'var(--ink-muted)' }} />
                      <strong style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="tk-ghost"
                          aria-pressed={filter === rt.id}
                          style={{
                            padding: '1px 4px',
                            marginLeft: -4,
                            height: 'auto',
                            fontSize: 13.25,
                            fontWeight: 620,
                            letterSpacing: '-0.014em',
                            color: 'var(--ink)',
                          }}
                          onClick={() => showRuns(rt.id)}
                        >
                          {rt.name}
                        </button>
                      </strong>
                    </div>
                    <span className="tk-badge" style={{ flexShrink: 0, fontFamily: 'var(--mono)', fontSize: 10 }}>{rt.kind}</span>
                  </div>

                  <div style={{ fontSize: 11.75, color: 'var(--ink-muted)', lineHeight: 1.48 }}>
                    {rt.description || rt.prompt}
                  </div>

                  <div className="tk-num" style={{ display: 'flex', flexWrap: 'wrap', gap: 5, fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', marginTop: 1 }}>
                    <span>{repo?.slug ?? `repo #${rt.repository_id}`}</span>
                    <span>·</span>
                    <span>{rt.cron_expr || rt.trigger_kind}</span>
                    <span>·</span>
                    <span>{rt.permission_mode === 'plan' ? 'plan' : 'sandbox'}</span>
                    <span>·</span>
                    <span>cap {formatTokens(rt.token_budget)}</span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    marginTop: 'auto',
                    paddingTop: 8,
                    borderTop: '1px solid color-mix(in srgb, var(--line) 75%, transparent)',
                  }}
                >
                  <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: statusTone(rt.last_status), fontWeight: 600 }}>
                    Last: {rt.last_status}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() => onToggleRoutine(rt.id)}
                    >
                      {isEnabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 24, padding: '0 9px', fontSize: 11 }}
                      disabled={busy}
                      onClick={() => onRunRoutineNow(rt.id)}
                    >
                      Run Now
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Routine Runs (Wave 74: unified hairline-divided editorial list) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="tk-section-kicker" tabIndex={-1} id="tk-recent-runs" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>{filter === 'all' ? 'Recent Routine Runs' : filter === 'flagged' ? 'Flagged runs' : routineById.get(filter)?.name} ({visibleRuns.length})</span>
          {filter !== 'all' && <button className="tk-ghost tk-ghost-xs" type="button" onClick={() => showRuns('all')}>All runs</button>}
        </div>
        {!visibleRuns.length && <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>No runs in this view.</span>}
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 9,
            background: 'var(--surface)',
            boxShadow: 'var(--tk-shadow-sm)',
            overflow: 'hidden',
          }}
        >
          {visibleRuns.map((run, idx) => {
            const parent = routineById.get(run.routine_id);
            return (
              <div
                key={run.id}
                style={{
                  borderTop: idx > 0 ? '1px solid var(--line)' : 'none',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  fontSize: 12,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <span className="tk-dot" style={{ background: statusTone(run.status) }} />
                    <strong style={{ fontWeight: 620, fontSize: 12.5, letterSpacing: '-0.01em', color: 'var(--ink)' }}>
                      {parent?.name ?? `Routine #${run.routine_id}`}
                    </strong>
                    <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>{run.trigger_source}</span>
                    <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: statusTone(run.status), fontWeight: 600 }}>
                      {run.status}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                    <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                      {parent && repoById.get(parent.repository_id)?.slug} · {new Date(run.created_at).toLocaleString()}
                    </span>
                    {parent && (run.status === 'warning' || run.status === 'failed') && (
                      <button
                        className="tk-ghost tk-ghost-xs"
                        type="button"
                        style={{ color: 'var(--accent)', fontWeight: 600 }}
                        disabled={busy}
                        onClick={() => { if (window.confirm(`Start a new run of ${parent.name}?`)) onRunRoutineNow(parent.id); }}
                      >
                        Run again…
                      </button>
                    )}
                  </div>
                  {run.summary && (
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3, lineHeight: 1.45 }}>{run.summary}</div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    {formatTokens(run.tokens_used)} · ${(run.estimated_cost_usd ?? 0).toFixed(4)} · {run.duration_ms ?? 0}ms
                  </span>
                  {run.session_id != null && (
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ height: 24, padding: '0 9px', fontSize: 11 }}
                      onClick={() => onInspectSessionDiff(run.session_id!)}
                    >
                      Inspect Diff
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      </div>
      {/* Multi-Agent Task DAG Workflow Templates */}
      {workflowTemplates.length > 0 && onRunWorkflowTemplate && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="tk-section-kicker">Multi-Agent Workflow Templates ({workflowTemplates.length})</span>
            <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
              .taksal/workflows/*.json
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
            {workflowTemplates.map((wf) => (
              <div
                key={wf.slug}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  padding: '11px 13px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
                      {wf.name.replace(/\s*->\s*/g, ' → ')}
                    </strong>
                    <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10, flexShrink: 0 }}>
                      {wf.nodes.length} steps · {wf.source}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.45 }}>{wf.description}</div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px solid color-mix(in srgb, var(--line) 65%, transparent)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
                    {wf.nodes.map((n, idx) => (
                      <span
                        key={`${wf.slug}-${n.id}-${idx}`}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}
                      >
                        <span
                          style={{
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: 'var(--raised)',
                            border: '1px solid var(--line)',
                            color: 'var(--ink)',
                          }}
                        >
                          {n.role}
                        </span>
                        {idx < wf.nodes.length - 1 && <span aria-hidden="true">→</span>}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ height: 24, padding: '0 9px', fontSize: 11, flexShrink: 0 }}
                    disabled={busy}
                    onClick={() => onRunWorkflowTemplate(wf.slug)}
                  >
                    Run DAG
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Multi-Agent DAG Mission Control & Visual Workflow Builder */}
      <WorkflowDagPanel
        sessionId={activeSessionId}
        dagRunning={dagRunning}
        latestRun={latestDagRun}
        builderOpen={showWorkflowBuilder}
        busy={busy}
        onCloseRun={onCloseDagRun}
        onSendSummaryToThread={onSendDagSummaryToThread}
        onCloseBuilder={() => setShowWorkflowBuilder(false)}
        onSaveTemplate={onSaveWorkflowTemplate}
      />

      {/* Sleek Opt-in Background Daemon & Scheduler CLI Strip */}
      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 'var(--radius)',
          background: 'var(--raised)',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          fontSize: 11.5,
        }}
      >
        <div style={{ color: 'var(--ink-muted)' }}>
          <strong style={{ color: 'var(--ink)', fontWeight: 600 }}>Background Daemon &amp; OS Alerts:</strong>{' '}
          Run <code>npx taksal daemon start --scheduler --sync-github</code> to evaluate cron, <code>on_ci_fail</code>, and{' '}
          <code>on_pr_comment</code> triggers unattended (500K tok/24h cap) with desktop + inbox notifications.
        </div>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
          taksal daemon status | logs | stop
        </span>
      </div>
      </div>
    </div>
  );
}
