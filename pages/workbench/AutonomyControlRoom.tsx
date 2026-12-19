/**
 * Wave 87: Autonomy Control Room (`pages/workbench/AutonomyControlRoom.tsx`).
 *
 * Compact, high-signal scheduler cockpit embedded at the top of Routines & Workflows:
 * - Global Pause / Resume Autonomy kill-switch
 * - Hard rolling-24h USD spend ceiling with live progress bar
 * - Opt-in toggles for worktree routine execution & PR CI auto-remediation approvals
 * - Live countdown pills for the 3 native `jobs.ts` sweeps + 1-click manual trigger + collapsible run trace
 */
import { useEffect, useState } from 'react';
import { Select } from '@mistriwork/mistri/page';

export interface AutonomyJobEventUi {
  readonly id: string;
  readonly jobName: 'routine_sweep' | 'pr_autopilot_sweep' | 'connector_sync_sweep';
  readonly ranAt: string;
  readonly durationMs: number;
  readonly status: 'ok' | 'paused' | 'budget_blocked' | 'error';
  readonly triggered: number;
  readonly spendUsd: number;
  readonly summary: string;
  readonly error?: string | null;
}

export interface AutonomyControlSnapshotUi {
  readonly policy: {
    readonly paused: boolean;
    readonly dailySpendCapUsd: number;
    readonly autoExecuteRoutines: boolean;
    readonly autoFixFailingPrs: boolean;
    readonly maxConcurrentAutonomous: number;
    readonly updatedAt: string;
  };
  readonly todaySpendUsd: number;
  readonly remainingUsd: number;
  readonly activeAutonomousCount: number;
  readonly guardrail: {
    readonly allowed: boolean;
    readonly reason: string;
    readonly remainingUsd: number;
    readonly message: string;
  };
  readonly jobs: readonly {
    readonly jobName: 'routine_sweep' | 'pr_autopilot_sweep' | 'connector_sync_sweep';
    readonly label: string;
    readonly every: string;
    readonly description: string;
    readonly nextRunAt: string | null;
    readonly lastEvent: AutonomyJobEventUi | null;
  }[];
  readonly recentEvents: readonly AutonomyJobEventUi[];
}

export interface AutonomyControlRoomProps {
  readonly snapshot: AutonomyControlSnapshotUi | null;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onTogglePause: () => void;
  readonly onUpdatePolicy: (patch: {
    readonly dailySpendCapUsd?: number;
    readonly autoExecuteRoutines?: boolean;
    readonly autoFixFailingPrs?: boolean;
  }) => void;
  readonly onTriggerSweep: (jobName: 'routine_sweep' | 'pr_autopilot_sweep' | 'connector_sync_sweep') => void;
}

function formatCountdown(iso: string | null, nowMs: number): string {
  if (!iso) return 'Paused';
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return 'Scheduled';
  const diffSec = Math.max(0, Math.round((targetMs - nowMs) / 1000));
  if (diffSec < 60) return `in ${diffSec}s`;
  const mins = Math.ceil(diffSec / 60);
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `in ${hrs}h ${mins % 60}m`;
}

function formatAgo(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return 'never';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const diffSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export function AutonomyControlRoom({
  snapshot,
  busy,
  onRefresh,
  onTogglePause,
  onUpdatePolicy,
  onTriggerSweep,
}: AutonomyControlRoomProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showLog, setShowLog] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const paused = Boolean(snapshot?.policy.paused);
  const cap = snapshot?.policy.dailySpendCapUsd ?? 10;
  const spent = snapshot?.todaySpendUsd ?? 0;
  const pct = Math.min(100, Math.round((spent / Math.max(0.25, cap)) * 100));
  const autoExec = snapshot?.policy.autoExecuteRoutines !== false;
  const autoFixPr = snapshot?.policy.autoFixFailingPrs !== false;
  const jobs = snapshot?.jobs ?? [
    { jobName: 'routine_sweep' as const, label: 'Routine Sweep', every: '*/5 * * * *', description: 'Worktree cron checks', nextRunAt: null, lastEvent: null },
    { jobName: 'pr_autopilot_sweep' as const, label: 'PR Autopilot', every: '*/15 * * * *', description: 'CI failure triage', nextRunAt: null, lastEvent: null },
    { jobName: 'connector_sync_sweep' as const, label: 'Connector Sync', every: '*/30 * * * *', description: 'External hub sync', nextRunAt: null, lastEvent: null },
  ];
  const recentEvents = snapshot?.recentEvents ?? [];

  return (
    <section
      aria-label="Autonomy Control Room"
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
      {/* Top Bar: Kill-switch, Spend Cap, Execution Toggles */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 650,
              color: paused ? 'var(--status-warning)' : 'var(--ink)',
              letterSpacing: '-0.01em',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: paused ? 'var(--status-warning)' : 'var(--status-good)',
                boxShadow: paused ? 'none' : '0 0 0 3px color-mix(in srgb, var(--status-good) 18%, transparent)',
              }}
            />
            {paused ? 'Autonomy Paused' : 'Autonomy Active'}
          </span>
          <span
            style={{
              fontSize: 11,
              fontFamily: 'var(--mono)',
              color: 'var(--ink-muted)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            24h spend ${spent.toFixed(2)} / ${cap.toFixed(2)}
          </span>
          <div
            aria-label="24-hour spend budget usage"
            style={{
              width: 76,
              height: 5,
              borderRadius: 99,
              background: 'var(--line)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: '100%',
                borderRadius: 99,
                background:
                  pct >= 90 ? 'var(--status-critical)' : pct >= 70 ? 'var(--status-warning)' : 'var(--accent)',
              }}
            />
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 108 }}>
            <Select
              label="Daily USD spend cap"
              labelHidden
              value={String(cap)}
              disabled={busy}
              onValueChange={(v) => onUpdatePolicy({ dailySpendCapUsd: Number(v) })}
              options={[2, 5, 10, 25, 50, 100].map((v) => ({
                value: String(v),
                label: `$${v}/day cap`,
              }))}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={busy}
            aria-pressed={autoExec}
            title="Run due cron routines directly inside isolated worktrees"
            onClick={() => onUpdatePolicy({ autoExecuteRoutines: !autoExec })}
            style={{
              height: 24,
              padding: '0 8px',
              fontSize: 11,
              border: '1px solid var(--line)',
              borderRadius: 6,
              color: autoExec ? 'var(--ink)' : 'var(--ink-muted)',
              background: autoExec ? 'var(--raised)' : 'transparent',
            }}
          >
            {autoExec ? '✓ ' : ''}Worktree Exec
          </button>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={busy}
            aria-pressed={autoFixPr}
            title="Queue medium-risk Needs You fix approvals for open PRs with failing CI"
            onClick={() => onUpdatePolicy({ autoFixFailingPrs: !autoFixPr })}
            style={{
              height: 24,
              padding: '0 8px',
              fontSize: 11,
              border: '1px solid var(--line)',
              borderRadius: 6,
              color: autoFixPr ? 'var(--ink)' : 'var(--ink-muted)',
              background: autoFixPr ? 'var(--raised)' : 'transparent',
            }}
          >
            {autoFixPr ? '✓ ' : ''}CI Fix Queue
          </button>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={busy}
            onClick={onRefresh}
            title="Refresh scheduler status"
            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onTogglePause}
            className={paused ? 'tk-primary-cta' : 'tk-btn-secondary'}
            style={{
              height: 24,
              padding: '0 10px',
              fontSize: 11,
              fontWeight: 600,
              color: paused ? undefined : 'var(--status-warning)',
            }}
          >
            {paused ? 'Resume Autonomy' : 'Pause Autonomy'}
          </button>
        </div>
      </div>

      {/* Scheduled Jobs Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 8,
        }}
      >
        {jobs.map((job) => {
          const last = job.lastEvent;
          const badgeColor =
            last?.status === 'error'
              ? 'var(--status-critical)'
              : last?.status === 'paused' || last?.status === 'budget_blocked'
                ? 'var(--status-warning)'
                : last?.status === 'ok'
                  ? 'var(--status-good)'
                  : 'var(--ink-muted)';
          return (
            <div
              key={job.jobName}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 7,
                background: 'var(--raised)',
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                  <strong style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}>{job.label}</strong>
                  <code style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{job.every}</code>
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() => onTriggerSweep(job.jobName)}
                  style={{ height: 20, padding: '0 6px', fontSize: 10.5 }}
                >
                  Run now
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 11,
                  color: 'var(--ink-muted)',
                  fontFamily: 'var(--mono)',
                }}
              >
                <span>Next {formatCountdown(job.nextRunAt, nowMs)}</span>
                <span style={{ color: badgeColor }}>
                  {last ? `${last.status} · ${formatAgo(last.ranAt, nowMs)}` : 'ready'}
                </span>
              </div>
              {last?.summary && (
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--ink-muted)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={last.summary}
                >
                  {last.summary}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Collapsible Job Event Ledger */}
      {recentEvents.length > 0 && (
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={() => setShowLog((v) => !v)}
            style={{ height: 20, padding: '0 4px', fontSize: 11, color: 'var(--ink-muted)' }}
          >
            {showLog ? '▾' : '▸'} Recent scheduler trace ({recentEvents.length})
          </button>
          {showLog && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
              {recentEvents.slice(0, 6).map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 11,
                    padding: '4px 8px',
                    borderRadius: 5,
                    background: 'var(--raised)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <span style={{ fontFamily: 'var(--mono)', color: 'var(--ink)', flexShrink: 0 }}>
                    {ev.jobName}
                  </span>
                  <span
                    style={{
                      color: 'var(--ink-muted)',
                      flex: 1,
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    title={ev.summary}
                  >
                    {ev.summary}
                  </span>
                  <span style={{ fontFamily: 'var(--mono)', color: 'var(--ink-muted)', flexShrink: 0 }}>
                    {ev.durationMs}ms · {formatAgo(ev.ranAt, nowMs)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
