/**
 * Parallel Race Comparison Arena View (`pages/workbench/RaceArenaView.tsx`).
 */
import { RaceCompare, type RaceCandidate } from '@mistriwork/agent-ui';

export interface RaceScorecardItem {
  readonly sessionId: number;
  readonly title: string;
  readonly insertions: number;
  readonly deletions: number;
  readonly filesChanged: number;
  readonly estimatedCostUsd: number;
  readonly cacheHitPct: number;
  readonly verification?: {
    readonly status: string;
    readonly passedChecks: number;
    readonly totalChecks: number;
    readonly consoleErrors: number;
    readonly viewportsCaptured: number;
    readonly summary: string | null;
  };
}

export interface RaceArenaViewProps {
  readonly raceGroupName: string | null;
  readonly raceWinnerId?: string;
  readonly candidates: readonly RaceCandidate[];
  readonly scorecards: readonly RaceScorecardItem[];
  readonly busy: boolean;
  readonly onMergeWinner: () => void;
  readonly onLaunchRace: () => void;
  readonly onInspectSessionDiff: (sessionId: number) => void;
  readonly onReverifySession: (sessionId: number) => void;
  readonly onPickWinner: (workspaceId: string) => void;
  readonly onInspectCandidateWorkspace: (workspaceId: string) => void;
}

export function RaceArenaView({
  raceGroupName,
  raceWinnerId,
  candidates,
  scorecards,
  busy,
  onMergeWinner,
  onLaunchRace,
  onInspectSessionDiff,
  onReverifySession,
  onPickWinner,
  onInspectCandidateWorkspace,
}: RaceArenaViewProps) {
  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>Parallel Race Comparison</strong>
          {raceGroupName && <span style={{ fontSize: 11.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>{raceGroupName}</span>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {raceWinnerId && (
            <button
              type="button"
              className="tk-primary-cta"
              disabled={busy}
              onClick={onMergeWinner}
            >
              Merge Winner
            </button>
          )}
          <button type="button" className="tk-ghost" onClick={onLaunchRace}>
            + Launch Race
          </button>
        </div>
      </div>

      {scorecards.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10, marginBottom: 14 }}>
          {scorecards.map((card) => {
            const vr = card.verification;
            const toneColor =
              vr?.status === 'passed'
                ? 'var(--status-good)'
                : vr?.status === 'failed'
                  ? 'var(--status-critical)'
                  : 'var(--status-warning)';
            return (
              <div
                key={card.sessionId}
                style={{
                  border: '1px solid var(--line)',
                  borderLeft: `2px solid ${vr ? toneColor : 'var(--line)'}`,
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {card.title}
                  </strong>
                  <span
                    className="tk-num"
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11,
                      fontWeight: 600,
                      color: vr ? toneColor : 'var(--ink-muted)',
                      flexShrink: 0,
                    }}
                  >
                    {vr ? `${vr.passedChecks}/${vr.totalChecks} checks` : 'Not verified'}
                  </span>
                </div>
                <div className="tk-num" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                  <span>+{card.insertions}/-{card.deletions} ({card.filesChanged} files)</span>
                  <span>{vr?.consoleErrors ?? 0} console err</span>
                  <span>{vr?.viewportsCaptured ?? 0} viewports</span>
                  <span>
                    ${card.estimatedCostUsd.toFixed(4)} · {card.cacheHitPct}% cache
                  </span>
                </div>
                {vr?.summary && (
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{vr.summary}</div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() => onInspectSessionDiff(card.sessionId)}
                  >
                    Inspect Diff
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    onClick={() => onReverifySession(card.sessionId)}
                  >
                    Re-verify
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RaceCompare
        candidates={candidates}
        winnerId={raceWinnerId}
        onPickWinner={onPickWinner}
        onInspect={onInspectCandidateWorkspace}
      />
    </div>
  );
}
