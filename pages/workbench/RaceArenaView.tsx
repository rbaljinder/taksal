/**
 * Parallel Race Comparison Arena & Multi-Agent Diff Matrix View (`pages/workbench/RaceArenaView.tsx`).
 */
import { RaceCompare, type RaceCandidate } from '@mistriwork/agent-ui';
import { compareSessionPatches } from '../../shared/prSuggestions.ts';
import { buildMultiAgentOverlapMatrix } from './dailyWorkflowHelpers.ts';
import {
  ModelShootoutPanel,
  type ModelShootoutPanelProps,
} from './ModelShootoutPanel.tsx';

export interface RaceScorecardItem {
  readonly sessionId: number;
  readonly workspaceId?: number;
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
  readonly filesBySession?: Readonly<Record<number, readonly string[]>>;
  readonly busy: boolean;
  readonly onMergeWinner: () => void;
  readonly onLaunchRace: () => void;
  readonly onInspectSessionDiff: (sessionId: number) => void;
  readonly onReverifySession: (sessionId: number) => void;
  readonly onPickWinner: (workspaceId: string) => void;
  readonly onInspectCandidateWorkspace: (workspaceId: string) => void;
  readonly shootout?: Omit<ModelShootoutPanelProps, 'busy'>;
}

export function RaceArenaView({
  raceGroupName,
  raceWinnerId,
  candidates,
  scorecards,
  filesBySession = {},
  busy,
  onMergeWinner,
  onLaunchRace,
  onInspectSessionDiff,
  onReverifySession,
  onPickWinner,
  onInspectCandidateWorkspace,
  shootout,
}: RaceArenaViewProps) {
  const overlapMatrix = buildMultiAgentOverlapMatrix(filesBySession);
  const contestedCount = overlapMatrix.filter((r) => r.contested).length;

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px' }}>
      <div className="tk-page-frame">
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

      {shootout && <ModelShootoutPanel {...shootout} busy={busy} />}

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
            const isWinner = card.workspaceId != null && String(card.workspaceId) === String(raceWinnerId ?? '');
            return (
              <div
                key={card.sessionId}
                style={{
                  border: `1px solid ${isWinner ? 'var(--status-good)' : 'var(--line)'}`,
                  borderLeft: `3px solid ${vr ? toneColor : 'var(--line)'}`,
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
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
                  {card.workspaceId != null && (
                    <button
                      type="button"
                      className={isWinner ? 'tk-hunk-accept-btn' : 'tk-btn-secondary'}
                      style={{ fontSize: 11, height: 22, padding: '0 8px', marginLeft: 'auto' }}
                      disabled={busy}
                      onClick={() => onPickWinner(String(card.workspaceId))}
                    >
                      {isWinner ? '✓ Winner' : 'Cherry-Pick Winner'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-Agent Diff & File-Overlap Matrix (Wave 41.2) */}
      {scorecards.length >= 2 && overlapMatrix.length > 0 && (
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            marginBottom: 14,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '8px 12px',
              borderBottom: '1px solid var(--line)',
              background: 'var(--tk-diff-bar-bg, var(--raised))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 12 }}>Multi-Agent Diff Overlap Matrix</strong>
              <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                {overlapMatrix.length} touched file{overlapMatrix.length === 1 ? '' : 's'}
              </span>
              {contestedCount > 0 && (
                <span className="tk-overlap-pill">
                  ⚡ {contestedCount} overlap{contestedCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              Compare candidate file footprints before cherry-picking a winner
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--raised)' }}>
                  <th style={{ textAlign: 'left', padding: '6px 12px', fontWeight: 600, color: 'var(--ink-muted)' }}>File Path</th>
                  {scorecards.map((sc) => (
                    <th
                      key={sc.sessionId}
                      style={{
                        textAlign: 'center',
                        padding: '6px 10px',
                        fontWeight: 600,
                        color: 'var(--ink)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      #{sc.sessionId} {sc.title.slice(0, 18)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {overlapMatrix.slice(0, 24).map((row) => (
                  <tr
                    key={row.file}
                    style={{
                      borderBottom: '1px solid color-mix(in srgb, var(--line) 65%, transparent)',
                      background: row.contested
                        ? 'color-mix(in srgb, var(--status-warning) 6%, transparent)'
                        : 'transparent',
                    }}
                  >
                    <td style={{ padding: '5px 12px', fontFamily: 'var(--mono)', color: 'var(--ink)' }}>
                      {row.file}
                      {row.contested && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 10,
                            color: 'var(--status-warning)',
                            fontWeight: 600,
                          }}
                        >
                          contested
                        </span>
                      )}
                    </td>
                    {scorecards.map((sc) => {
                      const touched = row.sessionIds.includes(sc.sessionId);
                      return (
                        <td key={sc.sessionId} style={{ textAlign: 'center', padding: '5px 10px' }}>
                          {touched ? (
                            <span
                              style={{
                                display: 'inline-block',
                                width: 10,
                                height: 10,
                                borderRadius: 3,
                                background: row.contested ? 'var(--status-warning)' : 'var(--status-good)',
                              }}
                              title={`Touched by #${sc.sessionId}`}
                            />
                          ) : (
                            <span style={{ color: 'var(--line-strong)' }}>·</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {candidates.length >= 2 && (candidates[0]?.diff || candidates[1]?.diff) && (() => {
        const cmp = compareSessionPatches(
          candidates[0]!.diff || '',
          candidates[1]!.diff || '',
          candidates[0]!.label,
          candidates[1]!.label,
        );
        if (cmp.files.length === 0) return null;
        return (
          <div
            style={{
              marginBottom: 14,
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '7px 12px',
                borderBottom: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 11.5,
                flexWrap: 'wrap',
              }}
            >
              <strong style={{ color: 'var(--ink)' }}>
                Side-by-Side Patch Delta ({cmp.labelA} vs {cmp.labelB})
              </strong>
              <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
                {cmp.sharedFiles} shared ({cmp.differingSharedFiles} differing) · {cmp.onlyInA} only A · {cmp.onlyInB} only B
              </span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5, fontFamily: 'var(--mono)' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--ink-muted)' }}>
                    <th style={{ textAlign: 'left', padding: '5px 12px', fontWeight: 500 }}>File</th>
                    <th style={{ textAlign: 'left', padding: '5px 10px', fontWeight: 500 }}>Parity</th>
                    <th style={{ textAlign: 'right', padding: '5px 10px', fontWeight: 500 }}>{cmp.labelA}</th>
                    <th style={{ textAlign: 'right', padding: '5px 12px', fontWeight: 500 }}>{cmp.labelB}</th>
                  </tr>
                </thead>
                <tbody>
                  {cmp.files.slice(0, 14).map((f) => (
                    <tr key={f.path} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td style={{ padding: '5px 12px', color: 'var(--ink)' }}>{f.path}</td>
                      <td
                        style={{
                          padding: '5px 10px',
                          color:
                            f.status === 'both-different'
                              ? 'var(--status-warning)'
                              : f.status === 'both-same'
                                ? 'var(--status-good)'
                                : 'var(--ink-muted)',
                        }}
                      >
                        {f.status}
                      </td>
                      <td style={{ textAlign: 'right', padding: '5px 10px', color: 'var(--ink)' }}>
                        +{f.aAdd} / -{f.aDel}
                      </td>
                      <td style={{ textAlign: 'right', padding: '5px 12px', color: 'var(--ink)' }}>
                        +{f.bAdd} / -{f.bDel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      <RaceCompare
        candidates={candidates}
        winnerId={raceWinnerId}
        onPickWinner={onPickWinner}
        onInspect={onInspectCandidateWorkspace}
      />
      </div>
    </div>
  );
}
