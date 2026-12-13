/**
 * Inline AI Pre-PR Diff Review Card (`pages/workbench/PrePrReviewCard.tsx`).
 *
 * Wave 36 modular extraction out of `pages/workbench.page.tsx`.
 */
import { useMemo, useState } from 'react';
import { buildClientPrWalkthrough } from './prAutopilotClient.ts';
import { UiIcon } from './uiPrimitives.tsx';

export interface PrePrReviewFindingView {
  readonly file: string;
  readonly line: number;
  readonly severity: 'high' | 'medium' | 'low';
  readonly title: string;
  readonly detail: string;
  readonly suggestedFix: string;
}

export interface PrePrReviewReportView {
  readonly summary: string;
  readonly highCount: number;
  readonly findings: readonly PrePrReviewFindingView[];
}

export interface PrePrChangedFileInput {
  readonly path: string;
  readonly insertions: number;
  readonly deletions: number;
}

export function PrePrReviewCard({
  branch,
  report,
  changedFiles = [],
  onFixAll,
  onOpenFinding,
  onCopyWalkthrough,
  onDismiss,
}: {
  readonly branch: string;
  readonly report: PrePrReviewReportView;
  readonly changedFiles?: readonly PrePrChangedFileInput[];
  readonly onFixAll: (prompt: string) => void;
  readonly onOpenFinding: (finding: PrePrReviewFindingView) => void;
  readonly onCopyWalkthrough?: (markdown: string) => void;
  readonly onDismiss: () => void;
}) {
  const [showWalkthrough, setShowWalkthrough] = useState(false);
  const walkthrough = useMemo(
    () => (changedFiles.length > 0 ? buildClientPrWalkthrough(branch, changedFiles) : null),
    [branch, changedFiles],
  );

  return (
    <div
      style={{
        marginBottom: 12,
        padding: '9px 12px',
        borderRadius: 9,
        border: '1px solid var(--line-strong)',
        background: 'var(--raised)',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, minWidth: 0, flexWrap: 'wrap' }}>
          <span
            className="tk-dot"
            style={{
              background:
                report.highCount > 0
                  ? 'var(--status-critical)'
                  : report.findings.length > 0
                    ? 'var(--status-warning)'
                    : 'var(--status-good)',
            }}
          />
          <strong style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>Pre-PR Diff Review</strong>
          <span style={{ color: 'var(--ink-muted)' }}>{report.summary}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {walkthrough && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ fontSize: 11, height: 24, padding: '0 8px' }}
              onClick={() => setShowWalkthrough((v) => !v)}
              title="Toggle structured architectural PR walkthrough grouped by layer"
            >
              {showWalkthrough ? 'Hide Walkthrough' : `Walkthrough (${walkthrough.groups.length})`}
            </button>
          )}
          {walkthrough && onCopyWalkthrough && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ fontSize: 11, height: 24, padding: '0 8px' }}
              onClick={() => onCopyWalkthrough(walkthrough.markdown)}
              title="Copy structured Markdown PR walkthrough to clipboard"
            >
              Copy PR Summary
            </button>
          )}
          {report.findings.length > 0 && (
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11, height: 24, padding: '0 9px' }}
              onClick={() => {
                const lines = report.findings.map(
                  (f, idx) => `${idx + 1}. [${f.severity.toUpperCase()}] ${f.file}:${f.line} — ${f.title}: ${f.suggestedFix}`,
                );
                onFixAll(`Fix these Pre-PR Review findings in \`${branch}\`:\n\n${lines.join('\n')}`);
              }}
            >
              Fix All Findings
            </button>
          )}
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={onDismiss}
            aria-label="Dismiss review summary"
          >
            <UiIcon name="close" size={11} />
          </button>
        </div>
      </div>

      {report.findings.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {report.findings.slice(0, 6).map((f, idx) => (
            <button
              key={`${f.file}:${f.line}:${idx}`}
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                maxWidth: '100%',
                justifyContent: 'flex-start',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                borderColor:
                  f.severity === 'high'
                    ? 'var(--status-critical)'
                    : f.severity === 'medium'
                      ? 'var(--status-warning)'
                      : 'var(--line)',
              }}
              onClick={() => onOpenFinding(f)}
              title={`${f.detail} ${f.suggestedFix}`}
            >
              [{f.severity}] {f.file}:{f.line} · {f.title}
            </button>
          ))}
        </div>
      )}

      {showWalkthrough && walkthrough && (
        <div
          style={{
            borderTop: '1px solid var(--line)',
            paddingTop: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 6 }}>
            {walkthrough.groups.map((g) => (
              <div
                key={g.layer}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 7,
                  background: 'var(--surface)',
                  padding: '6px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                  <strong style={{ fontWeight: 600 }}>{g.layer}</strong>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-muted)' }}>
                    +{g.totalInsertions} -{g.totalDeletions}
                  </span>
                </div>
                {g.files.slice(0, 4).map((f) => (
                  <div
                    key={f.path}
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 10,
                      color: 'var(--ink-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={f.path}
                  >
                    {f.path}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {walkthrough.riskCallouts.length > 0 && (
            <div style={{ fontSize: 11, color: 'var(--status-warning)' }}>
              {walkthrough.riskCallouts.join(' · ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
