import { DialogLayer } from './DialogLayer.tsx';
/**
 * Cost, Efficiency & Provider Intelligence Dashboard + Smart Routing Modal (`pages/workbench/AnalyticsModal.tsx`).
 *
 * Wave 31:
 * - Surfaces real workspace spend, prompt-cache hit rate, token savings, inline SVG daily burn sparkline,
 *   model/provider distribution bars, and repo-native Smart Routing presets (`.taksal/routing.json`).
 */
import { useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { KpiStrip, StatCard } from '@mistriwork/mistri/primitives';
import { BudgetMeter } from '@mistriwork/agent-ui';
import { formatTokens } from '../workbenchHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export type RoutingPresetView = 'balanced' | 'max_quality' | 'low_cost';

export interface SmartRoutingPolicyView {
  readonly preset: RoutingPresetView;
  readonly roleTiers: {
    readonly lead: string;
    readonly coder: string;
    readonly researcher: string;
    readonly reviewer: string;
  };
  readonly budgetStepDownPct: number;
  readonly dailyUsdCap: number;
  readonly updatedAt: string;
}

export interface WorkspaceAnalyticsView {
  readonly days: number;
  readonly generatedAt: string;
  readonly totals: {
    readonly sessions: number;
    readonly activeSessions: number;
    readonly turns: number;
    readonly tokensUsed: number;
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
    readonly tokensSaved: number;
    readonly cacheHitPct: number;
    readonly estimatedUsd: number;
    readonly routineRuns: number;
    readonly toolCalls: number;
    readonly pendingApprovals: number;
  };
  readonly daily: readonly {
    readonly date: string;
    readonly tokens: number;
    readonly sessions: number;
    readonly estimatedUsd: number;
  }[];
  readonly models: readonly {
    readonly model: string;
    readonly messages: number;
    readonly tokens: number;
    readonly cachedTokens: number;
    readonly estimatedUsd: number;
  }[];
  readonly providers: readonly {
    readonly name: string;
    readonly provider: string;
    readonly modelId: string;
    readonly tier: string;
    readonly status: string;
    readonly requestsUsed: number;
    readonly tokensUsed: number;
  }[];
}

import type { TurnFeedbackSummary } from '../../shared/agentCitations.ts';

export interface AnalyticsModalProps {
  readonly report: WorkspaceAnalyticsView | null;
  readonly policy: SmartRoutingPolicyView | null;
  readonly days: number;
  readonly loading: boolean;
  readonly savingPolicy: boolean;
  readonly feedbackSummary?: TurnFeedbackSummary | null;
  readonly onClose: () => void;
  readonly onChangeDays: (days: number) => void;
  readonly onRefresh: () => void;
  readonly onSavePolicy: (patch: {
    preset: RoutingPresetView;
    dailyUsdCap: number;
    budgetStepDownPct: number;
  }) => void;
  readonly onDownloadDigest?: (days: number) => void;
}

const PRESET_OPTIONS: readonly {
  readonly id: RoutingPresetView;
  readonly label: string;
  readonly detail: string;
}[] = [
  { id: 'balanced', label: 'Balanced', detail: 'Flagship lead · Balanced coder · Fast triage' },
  { id: 'max_quality', label: 'Max Quality', detail: 'Flagship lead & coder · Balanced research' },
  { id: 'low_cost', label: 'Low Cost', detail: 'Fast coder & review · 60% budget step-down' },
];

export function AnalyticsModal({
  report,
  policy,
  days,
  loading,
  savingPolicy,
  feedbackSummary,
  onClose,
  onChangeDays,
  onRefresh,
  onSavePolicy,
  onDownloadDigest,
}: AnalyticsModalProps) {
  const [selectedPreset, setSelectedPreset] = useState<RoutingPresetView>(policy?.preset ?? 'balanced');
  const [dailyCapInput, setDailyCapInput] = useState(String(policy?.dailyUsdCap ?? 25));
  const [stepDownInput, setStepDownInput] = useState(String(policy?.budgetStepDownPct ?? 80));

  useEffect(() => {
    if (!policy) return;
    setSelectedPreset(policy.preset);
    setDailyCapInput(String(policy.dailyUsdCap));
    setStepDownInput(String(policy.budgetStepDownPct));
  }, [policy?.preset, policy?.dailyUsdCap, policy?.budgetStepDownPct]);

  const dailyPoints = report?.daily ?? [];
  const maxDailyTokens = Math.max(1, ...dailyPoints.map((d) => d.tokens));
  const maxModelTokens = Math.max(1, ...(report?.models.map((m) => m.tokens) ?? [1]));

  return (
    <DialogLayer title="Analytics and routing" onDismiss={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'color-mix(in srgb, var(--ink) 40%, transparent)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <section
        aria-label="Cost, Efficiency & Smart Routing"
        className="tk-modal-card"
        style={{
          width: 'min(820px, 95vw)',
          maxHeight: '88vh',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: 12,
          padding: 18,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: '0 20px 52px color-mix(in srgb, var(--ink) 26%, transparent)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Cost, Efficiency &amp; Smart Routing</h3>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)', marginTop: 2 }}>
              Workspace token telemetry, prompt-cache savings, and repo-native <code>.taksal/routing.json</code> policy
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <a
              href="/api/export?resource=session&format=xlsx"
              download="taksal-sessions-analytics.xlsx"
              className="tk-ghost tk-ghost-sm"
              style={{ textDecoration: 'none' }}
              title="Export session cost & token telemetry as native Excel (.xlsx)"
            >
              Export .xlsx
            </a>
            <a
              href="/api/export?resource=session&format=csv"
              download="taksal-sessions-analytics.csv"
              className="tk-ghost tk-ghost-sm"
              style={{ textDecoration: 'none' }}
              title="Export session telemetry as CSV"
            >
              .csv
            </a>
            <a
              href="/api/export?resource=session&format=ndjson"
              download="taksal-sessions-analytics.ndjson"
              className="tk-ghost tk-ghost-sm"
              style={{ textDecoration: 'none' }}
              title="Export session telemetry as NDJSON"
            >
              .ndjson
            </a>
            {onDownloadDigest && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={loading}
                onClick={() => onDownloadDigest(days)}
                title="Generate & download structured Engineering Digest (.md) for this period"
              >
                Digest .md
              </button>
            )}
            <div className="tk-seg-track">
              {[7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="tk-seg"
                  data-active={days === d ? 'true' : undefined}
                  onClick={() => onChangeDays(d)}
                >
                  {d}d
                </button>
              ))}
            </div>
            <button type="button" className="tk-btn-secondary" disabled={loading} onClick={onRefresh}>
              <UiIcon name="refresh" size={11} />
              <span>{loading ? 'Loading…' : 'Refresh'}</span>
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" aria-label="Close" onClick={onClose}>
              <UiIcon name="close" size={14} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 2 }}>
          {report && (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--raised)',
                padding: '9px 12px',
              }}
            >
              <BudgetMeter
                usage={{
                  inputTokens: report.totals.inputTokens,
                  outputTokens: report.totals.outputTokens,
                  cachedInputTokens: report.totals.cachedTokens,
                  costUsd: report.totals.estimatedUsd,
                }}
                budget={{
                  maxCostUsd: policy?.dailyUsdCap ?? 25,
                  warningThreshold: Math.min(0.95, Math.max(0.5, (policy?.budgetStepDownPct ?? 80) / 100)),
                }}
              />
            </div>
          )}

          {feedbackSummary && feedbackSummary.total > 0 && (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--raised)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12, color: 'var(--ink)' }}>Turn Quality Feedback</strong>
                <span className="tk-num" style={{ fontSize: 11.5, fontFamily: 'var(--mono)', color: 'var(--status-good)' }}>
                  {feedbackSummary.approvalRatePct}% positive · ↑{feedbackSummary.up} / ↓{feedbackSummary.down} ({feedbackSummary.total} rated)
                </span>
              </div>
              {feedbackSummary.byModel.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {feedbackSummary.byModel.slice(0, 5).map((m) => (
                    <span
                      key={m.model}
                      className="tk-badge tk-num"
                      style={{ fontSize: 10.5, fontFamily: 'var(--mono)' }}
                    >
                      {m.model}: {m.approvalRatePct}% (↑{m.up} ↓{m.down})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* KPI Row (Mistri 1.14 native KpiStrip + StatCard) */}
          <KpiStrip columns={4} ariaLabel="Workspace cost and token efficiency">
            <StatCard
              label="Estimated Spend"
              value={`$${(report?.totals.estimatedUsd ?? 0).toFixed(4)}`}
            />
            <StatCard
              label="Prompt Cache Hit"
              value={`${report?.totals.cacheHitPct ?? 0}%`}
            />
            <StatCard
              label={`Total Tokens (${report?.totals.sessions ?? 0} sess)`}
              value={formatTokens(report?.totals.tokensUsed ?? 0)}
            />
            <StatCard
              label="Tokens Saved / Pruned"
              value={formatTokens((report?.totals.tokensSaved ?? 0) + (report?.totals.cachedTokens ?? 0))}
            />
          </KpiStrip>

          {/* Daily Burn Sparkline */}
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--raised)',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="tk-section-kicker">Daily Token Burn ({days}d)</span>
              <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                {report?.totals.turns ?? 0} turns · {report?.totals.toolCalls ?? 0} tools · {report?.totals.routineRuns ?? 0} routines
              </span>
            </div>
            <svg
              viewBox={`0 0 ${Math.max(280, dailyPoints.length * 42)} 76`}
              style={{ width: '100%', height: 76, display: 'block' }}
              role="img"
              aria-label="Daily token usage sparkline"
            >
              {dailyPoints.map((pt, idx) => {
                const slotW = Math.max(280, dailyPoints.length * 42) / Math.max(1, dailyPoints.length);
                const barW = Math.max(8, Math.min(24, slotW - 10));
                const barH = Math.max(3, Math.round((pt.tokens / maxDailyTokens) * 52));
                const x = idx * slotW + (slotW - barW) / 2;
                const y = 58 - barH;
                return (
                  <g key={pt.date}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={3}
                      fill="var(--accent)"
                      fillOpacity={pt.tokens > 0 ? 0.85 : 0.2}
                    >
                      <title>{`${pt.date}: ${pt.tokens.toLocaleString()} tok · $${pt.estimatedUsd.toFixed(4)} (${pt.sessions} sessions)`}</title>
                    </rect>
                    {(dailyPoints.length <= 10 || idx % Math.ceil(dailyPoints.length / 7) === 0) && (
                      <text
                        x={x + barW / 2}
                        y={72}
                        textAnchor="middle"
                        fontSize="9"
                        fill="var(--ink-muted)"
                        fontFamily="var(--mono)"
                      >
                        {pt.date.slice(5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Model Breakdown */}
          {report && report.models.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="tk-section-kicker">Model Spend &amp; Token Share</span>
              <div
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  padding: '8px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {report.models.map((m) => {
                  const pct = Math.max(4, Math.round((m.tokens / maxModelTokens) * 100));
                  return (
                    <div key={m.model} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}>
                        <code style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{m.model}</code>
                        <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
                          {formatTokens(m.tokens)} · {m.messages} calls · ${m.estimatedUsd.toFixed(4)}
                        </span>
                      </div>
                      <div style={{ height: 5, borderRadius: 99, background: 'var(--raised)', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)', borderRadius: 99 }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Smart Routing Policy */}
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
              onSavePolicy({
                preset: selectedPreset,
                dailyUsdCap: Math.max(0.5, Number(dailyCapInput) || 25),
                budgetStepDownPct: Math.min(100, Math.max(20, Number(stepDownInput) || 80)),
              });
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span className="tk-section-kicker">Smart Routing Policy (.taksal/routing.json)</span>
              {policy && (
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  lead:{policy.roleTiers.lead} · coder:{policy.roleTiers.coder} · research:{policy.roleTiers.researcher} · review:{policy.roleTiers.reviewer}
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
              {PRESET_OPTIONS.map((opt) => {
                const active = selectedPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSelectedPreset(opt.id);
                      if (opt.id === 'balanced') {
                        setDailyCapInput('25');
                        setStepDownInput('80');
                      } else if (opt.id === 'max_quality') {
                        setDailyCapInput('75');
                        setStepDownInput('95');
                      } else {
                        setDailyCapInput('8');
                        setStepDownInput('60');
                      }
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                      background: active ? 'color-mix(in srgb, var(--accent) 10%, var(--surface))' : 'var(--surface)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                      color: 'var(--ink)',
                    }}
                  >
                    <strong style={{ fontSize: 12 }}>{opt.label}</strong>
                    <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{opt.detail}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, alignItems: 'end' }}>
              <TextField
                label="Daily USD budget cap ($)"
                value={dailyCapInput}
                onValueChange={setDailyCapInput}
                placeholder="25"
              />
              <TextField
                label="Budget step-down threshold (%)"
                value={stepDownInput}
                onValueChange={setStepDownInput}
                placeholder="80"
              />
              <button type="submit" className="tk-primary-cta" style={{ height: 34 }} disabled={savingPolicy}>
                {savingPolicy ? 'Saving…' : 'Save Routing Policy'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </DialogLayer>
  );
}
