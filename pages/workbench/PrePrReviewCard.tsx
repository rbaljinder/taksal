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
    </div>
  );
}
