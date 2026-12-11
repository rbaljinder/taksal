/**
 * Verification & Pixel-Diff Visual Baseline Bottom Drawer Panel (`pages/workbench/VerifyDrawerPanel.tsx`).
 *
 * Wave 32 modular extraction out of `pages/workbench.page.tsx`:
 * - Displays latest pixel-diff visual baseline result strip (`.taksal/baselines/*.png`).
 * - Displays SPEC.md verification run summary and clickable check cards that jump straight to affected files.
 */

import { useState } from 'react';
import { VisualDiffSlider } from './VisualDiffSlider.tsx';

export interface VisualDiffStatusView {
  readonly matched: boolean;
  readonly baselineSaved: boolean;
  readonly diffPct: number;
  readonly baselinePath: string;
  readonly summary: string;
  readonly baselineDataUrl?: string;
  readonly currentDataUrl?: string;
  readonly diffOverlayDataUrl?: string;
}

export interface VerificationRunView {
  readonly spec_path: string;
  readonly status: string;
  readonly summary: string | null;
  readonly checks_json: string | null;
  readonly passed_checks: number | null;
  readonly total_checks: number | null;
  readonly console_errors: number | null;
  readonly viewports_captured: number | null;
}

export interface VerifyDrawerPanelProps {
  readonly visualDiffStatus: VisualDiffStatusView | null;
  readonly latestVerification: VerificationRunView | null;
  readonly hasFocusedWorkspace: boolean;
  readonly onOpenFile: (path: string) => void;
}

interface ParsedVerificationCheck {
  readonly kind: string;
  readonly name: string;
  readonly status: string;
  readonly detail: string;
  readonly durationMs: number;
  readonly files?: readonly string[];
}

export function VerifyDrawerPanel({
  visualDiffStatus,
  latestVerification,
  hasFocusedWorkspace,
  onOpenFile,
}: VerifyDrawerPanelProps) {
  const [diffViewMode, setDiffViewMode] = useState<'overlay' | 'current' | 'baseline'>('overlay');
  const [showVisualPreview, setShowVisualPreview] = useState(true);

  let parsedChecks: ParsedVerificationCheck[] = [];
  if (latestVerification?.checks_json) {
    try {
      const parsed = JSON.parse(latestVerification.checks_json) as unknown;
      if (Array.isArray(parsed)) parsedChecks = parsed as ParsedVerificationCheck[];
    } catch {
      parsedChecks = [];
    }
  }

  const hasCurtainPair = Boolean(visualDiffStatus?.baselineDataUrl && visualDiffStatus?.currentDataUrl);
  const activePreviewUrl =
    diffViewMode === 'overlay'
      ? (visualDiffStatus?.diffOverlayDataUrl || visualDiffStatus?.currentDataUrl)
      : diffViewMode === 'baseline'
        ? visualDiffStatus?.baselineDataUrl
        : visualDiffStatus?.currentDataUrl;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
      {visualDiffStatus && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '7px 10px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                className="tk-dot"
                style={{ background: visualDiffStatus.matched ? 'var(--status-good)' : 'var(--status-critical)' }}
              />
              <strong>{visualDiffStatus.diffPct.toFixed(2)}% pixel diff</strong>
              <span style={{ color: 'var(--ink-muted)' }}>{visualDiffStatus.summary}</span>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <code style={{ fontSize: 10.5 }}>{visualDiffStatus.baselinePath}</code>
              {(hasCurtainPair || activePreviewUrl) && (
                <>
                  {!hasCurtainPair && (
                    <div className="tk-seg-track">
                      {visualDiffStatus.diffOverlayDataUrl && (
                        <button
                          type="button"
                          className="tk-seg"
                          data-active={diffViewMode === 'overlay' ? 'true' : undefined}
                          onClick={() => {
                            setDiffViewMode('overlay');
                            setShowVisualPreview(true);
                          }}
                        >
                          Diff Overlay
                        </button>
                      )}
                      {visualDiffStatus.currentDataUrl && (
                        <button
                          type="button"
                          className="tk-seg"
                          data-active={diffViewMode === 'current' ? 'true' : undefined}
                          onClick={() => {
                            setDiffViewMode('current');
                            setShowVisualPreview(true);
                          }}
                        >
                          Current
                        </button>
                      )}
                      {visualDiffStatus.baselineDataUrl && (
                        <button
                          type="button"
                          className="tk-seg"
                          data-active={diffViewMode === 'baseline' ? 'true' : undefined}
                          onClick={() => {
                            setDiffViewMode('baseline');
                            setShowVisualPreview(true);
                          }}
                        >
                          Baseline
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => setShowVisualPreview((v) => !v)}
                  >
                    {showVisualPreview ? 'Hide Diff' : 'Show Diff'}
                  </button>
                </>
              )}
            </div>
          </div>
          {showVisualPreview && hasCurtainPair && visualDiffStatus.baselineDataUrl && visualDiffStatus.currentDataUrl ? (
            <VisualDiffSlider
              beforeSrc={visualDiffStatus.baselineDataUrl}
              afterSrc={visualDiffStatus.currentDataUrl}
              overlaySrc={visualDiffStatus.diffOverlayDataUrl}
              label={visualDiffStatus.baselinePath}
              diffPct={visualDiffStatus.diffPct}
            />
          ) : showVisualPreview && activePreviewUrl ? (
            <div
              style={{
                borderRadius: 6,
                overflow: 'hidden',
                border: '1px solid var(--line)',
                background: 'var(--surface)',
                maxHeight: 200,
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <img
                src={activePreviewUrl}
                alt={`Visual QA ${diffViewMode} preview`}
                style={{ maxWidth: '100%', maxHeight: 200, objectFit: 'contain', display: 'block' }}
              />
            </div>
          ) : null}
        </div>
      )}

      {!latestVerification ? (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 2px' }}>
          No verification run yet. Click <strong>Run Verify (SPEC.md)</strong> to verify modified code diffs, secret hygiene, shell checks, and multi-viewport screenshots.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                className="tk-dot"
                style={{
                  background:
                    latestVerification.status === 'passed'
                      ? 'var(--status-good)'
                      : latestVerification.status === 'failed'
                        ? 'var(--status-critical)'
                        : 'var(--status-warning)',
                }}
              />
              <strong>{latestVerification.spec_path}</strong>
              <span style={{ color: 'var(--ink-muted)' }}>{latestVerification.summary}</span>
            </div>
            {hasFocusedWorkspace && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                onClick={() => onOpenFile(latestVerification.spec_path)}
              >
                Open {latestVerification.spec_path}
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 8 }}>
            {parsedChecks.map((chk, idx) => (
              <div
                key={`${chk.name}-${idx}`}
                style={{
                  border: '1px solid var(--line)',
                  borderLeft: `2px solid ${
                    chk.status === 'passed'
                      ? 'var(--status-good)'
                      : chk.status === 'failed'
                        ? 'var(--status-critical)'
                        : 'var(--status-warning)'
                  }`,
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  padding: '7px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="tk-badge">{chk.kind}</span>
                    <strong>{chk.name}</strong>
                  </div>
                  <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {chk.durationMs}ms
                  </span>
                </div>
                <div style={{ color: 'var(--ink-muted)' }}>{chk.detail}</div>
                {chk.files && chk.files.length > 0 && hasFocusedWorkspace && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                    {chk.files.slice(0, 6).map((fp) => (
                      <button
                        key={fp}
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        style={{ fontFamily: 'var(--mono)', fontSize: 10.5, padding: '1px 6px' }}
                        onClick={() => onOpenFile(fp)}
                        title={`Inspect ${fp} in Code view`}
                      >
                        {fp}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
