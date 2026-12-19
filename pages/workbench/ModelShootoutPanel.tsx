/**
 * Wave 88: Replay & Model Shootout Lab (`pages/workbench/ModelShootoutPanel.tsx`).
 *
 * Embedded inside Race & Compare (`RaceArenaView`) so developers can replay any real
 * session prompt across 2–3 models in isolated parallel worktrees, inspect composite
 * scores (pass rate, diff cleanliness, latency, cost), and download a standalone HTML report.
 */
import { useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';

export interface ShootoutModelOption {
  readonly id: number;
  readonly name: string;
  readonly provider: string;
  readonly modelId: string;
}

export interface ShootoutCandidateUi {
  readonly providerAccountId: number;
  readonly label: string;
  readonly provider: string;
  readonly modelId: string;
  readonly passed: boolean;
  readonly score: number;
  readonly rank: number;
  readonly isWinner: boolean;
  readonly durationMs: number;
  readonly totalTokens: number;
  readonly estimatedCostUsd: number;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly answerPreview: string;
  readonly diffPreview: string;
  readonly failures: readonly string[];
}

export interface ModelShootoutReportUi {
  readonly sessionId?: number;
  readonly sessionTitle: string;
  readonly prompt: string;
  readonly ranAt: string;
  readonly candidates: readonly ShootoutCandidateUi[];
  readonly winner: ShootoutCandidateUi | null;
  readonly summary: string;
}

export interface ModelShootoutPanelProps {
  readonly activeSessionId?: number;
  readonly activeSessionTitle?: string;
  readonly defaultPrompt?: string;
  readonly models: readonly ShootoutModelOption[];
  readonly busy: boolean;
  readonly report: ModelShootoutReportUi | null;
  readonly htmlReport: string | null;
  readonly running: boolean;
  readonly onRunShootout: (input: { readonly promptOverride: string; readonly providerIds: readonly number[] }) => void;
}

export function ModelShootoutPanel({
  activeSessionId,
  activeSessionTitle,
  defaultPrompt = '',
  models,
  busy,
  report,
  htmlReport,
  running,
  onRunShootout,
}: ModelShootoutPanelProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>(() => models.slice(0, 3).map((m) => m.id));
  const [promptText, setPromptText] = useState(defaultPrompt);
  const [expandedDiffId, setExpandedDiffId] = useState<number | null>(null);

  const effectiveSelected =
    selectedIds.length > 0 ? selectedIds : models.slice(0, 3).map((m) => m.id);

  const toggleModel = (id: number) => {
    setSelectedIds((prev) => {
      const base = prev.length > 0 ? prev : models.slice(0, 3).map((m) => m.id);
      if (base.includes(id)) {
        return base.length > 1 ? base.filter((x) => x !== id) : base;
      }
      return [...base, id].slice(-3);
    });
  };

  const handleDownloadHtml = () => {
    if (!htmlReport) return;
    const blob = new Blob([htmlReport], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taksal-shootout-${activeSessionId ?? 'replay'}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      aria-label="Replay & Model Shootout Lab"
      style={{
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        padding: '12px 14px',
        marginBottom: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13, fontWeight: 650, letterSpacing: '-0.015em', color: 'var(--ink)' }}>
            Replay &amp; Model Shootout Lab
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {activeSessionTitle ? `Replay "${activeSessionTitle}" across up to 3 models in parallel worktrees` : 'Compare 2–3 models side-by-side on pass rate, diff cleanliness, speed, and cost'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {htmlReport && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={handleDownloadHtml}
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
            >
              Export HTML Report
            </button>
          )}
          <button
            type="button"
            className="tk-primary-cta"
            disabled={busy || running || activeSessionId == null || effectiveSelected.length === 0}
            onClick={() =>
              onRunShootout({
                promptOverride: promptText.trim(),
                providerIds: effectiveSelected,
              })
            }
            style={{ height: 26, padding: '0 11px', fontSize: 11.5 }}
          >
            {running ? 'Running Shootout…' : `Run Shootout (${effectiveSelected.length})`}
          </button>
        </div>
      </div>

      {/* Model selection pills + optional prompt override */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {models.slice(0, 6).map((m) => {
          const active = effectiveSelected.includes(m.id);
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={active}
              onClick={() => toggleModel(m.id)}
              style={{
                height: 24,
                padding: '0 9px',
                borderRadius: 6,
                fontSize: 11,
                fontFamily: 'var(--mono)',
                cursor: 'pointer',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                background: active
                  ? 'color-mix(in srgb, var(--accent) 12%, var(--raised))'
                  : 'var(--raised)',
                color: active ? 'var(--ink)' : 'var(--ink-muted)',
              }}
            >
              {active ? '✓ ' : ''}
              {m.name}
            </button>
          );
        })}
      </div>

      <TextField
        label="Shootout replay prompt"
        labelHidden
        value={promptText}
        onValueChange={setPromptText}
        placeholder="Optional prompt override (leave blank to replay this session's original task prompt)"
      />

      {/* Shootout Results Scorecard */}
      {report && report.candidates.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
            {report.summary}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 8,
            }}
          >
            {report.candidates.map((cand) => {
              const showDiff = expandedDiffId === cand.providerAccountId;
              return (
                <div
                  key={cand.providerAccountId}
                  style={{
                    border: `1px solid ${cand.isWinner ? 'var(--status-good)' : 'var(--line)'}`,
                    borderLeft: `3px solid ${cand.isWinner ? 'var(--status-good)' : cand.passed ? 'var(--accent)' : 'var(--status-critical)'}`,
                    borderRadius: 7,
                    background: 'var(--raised)',
                    padding: '9px 11px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>
                      {cand.isWinner ? '★ ' : `#${cand.rank} `}
                      {cand.label}
                    </strong>
                    <span
                      className="tk-num"
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 12,
                        fontWeight: 700,
                        color: cand.isWinner ? 'var(--status-good)' : 'var(--ink)',
                      }}
                    >
                      {cand.score}/100
                    </span>
                  </div>
                  <div
                    className="tk-num"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 8,
                      fontSize: 11,
                      fontFamily: 'var(--mono)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    <span style={{ color: cand.passed ? 'var(--status-good)' : 'var(--status-critical)' }}>
                      {cand.passed ? 'PASS' : 'FAIL'}
                    </span>
                    <span>
                      +{cand.insertions}/-{cand.deletions} ({cand.filesChanged}f)
                    </span>
                    <span>{cand.durationMs}ms</span>
                    <span>${cand.estimatedCostUsd.toFixed(4)}</span>
                  </div>
                  {cand.answerPreview && (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--ink-muted)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {cand.answerPreview}
                    </div>
                  )}
                  {cand.diffPreview && (
                    <div>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        style={{ height: 20, padding: '0 6px', fontSize: 10.5 }}
                        onClick={() => setExpandedDiffId(showDiff ? null : cand.providerAccountId)}
                      >
                        {showDiff ? 'Hide diff' : 'Inspect diff'}
                      </button>
                      {showDiff && (
                        <pre
                          style={{
                            margin: '6px 0 0',
                            padding: 8,
                            borderRadius: 5,
                            border: '1px solid var(--line)',
                            background: 'var(--surface)',
                            fontSize: 10.5,
                            fontFamily: 'var(--mono)',
                            maxHeight: 180,
                            overflow: 'auto',
                          }}
                        >
                          {cand.diffPreview}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
