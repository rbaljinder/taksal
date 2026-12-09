/**
 * Inline AI Pre-PR Diff Review Card (`pages/workbench/PrePrReviewCard.tsx`).
 *
 * Wave 36 modular extraction out of `pages/workbench.page.tsx`.
 */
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

export function PrePrReviewCard({
  branch,
  report,
  onFixAll,
  onOpenFinding,
  onDismiss,
}: {
  readonly branch: string;
  readonly report: PrePrReviewReportView;
  readonly onFixAll: (prompt: string) => void;
  readonly onOpenFinding: (finding: PrePrReviewFindingView) => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div
      style={{
        marginBottom: 12,
        padding: '9px 12px',
        borderRadius: 'var(--radius)',
        border: '1px solid var(--line)',
        borderLeft: `3px solid ${
          report.highCount > 0
            ? 'var(--status-critical)'
            : report.findings.length > 0
              ? 'var(--status-warning)'
              : 'var(--status-good)'
        }`,
        background: 'var(--raised)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <strong>Pre-PR Diff Review</strong>
          <span style={{ color: 'var(--ink-muted)' }}>{report.summary}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {report.findings.length > 0 && (
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11, padding: '2px 8px' }}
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
    </div>
  );
}
