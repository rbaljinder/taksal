import { useState } from 'react';
import { DialogLayer } from './DialogLayer.tsx';
/**
 * Environment & Provider Doctor Modal (`pages/workbench/EnvironmentDoctorModal.tsx`).
 *
 * Gives first-time and daily-driver users a clear, zero-secret view of:
 * - LLM API key presence (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`)
 * - External ACP CLI workers (`claude-agent-acp`, `codex-acp`, `gemini`)
 * - Local IDE toolchain (`git`, `gh` auth, `rg`, `docker`, optional `playwright`)
 * with 1-click Copy buttons for setup commands and instant live Re-check.
 */
import { CopyField } from '@mistriwork/mistri/primitives';
import { formatBytesCompact } from './dailyWorkflowHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export interface WorktreeHygieneItemView {
  readonly workspaceId: number;
  readonly name: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly classification: 'safe_merged' | 'stale_clean' | 'dirty_keep' | 'active_keep' | 'missing_disk';
  readonly reason: string;
  readonly sizeBytes: number;
  readonly dirtyFiles: number;
  readonly mergedIntoBase: boolean;
  readonly canSweep: boolean;
}

export interface WorktreeHygieneReportView {
  readonly scannedAt: string;
  readonly totalWorktrees: number;
  readonly totalBytes: number;
  readonly reclaimableCount: number;
  readonly reclaimableBytes: number;
  readonly items: readonly WorktreeHygieneItemView[];
}

export interface DoctorCheckViewItem {
  readonly id: string;
  readonly name: string;
  readonly category: 'ai_providers' | 'acp_workers' | 'toolchain';
  readonly status: 'ready' | 'missing' | 'warning';
  readonly detail: string;
  readonly connection?: 'unverified' | 'verified' | 'sign-in' | 'timeout' | 'failed';
  readonly setupCommand?: string;
}

export interface DeployReadinessCheckView {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
  readonly hint: string;
}

export interface EnvironmentDoctorViewReport {
  readonly checkedAt: string;
  readonly nodeVersion: string;
  readonly platform: string;
  readonly readyCount: number;
  readonly totalCount: number;
  readonly canRunLiveAi: boolean;
  readonly items: readonly DoctorCheckViewItem[];
  readonly summary: string;
  readonly deployReadiness?: {
    readonly readyCount: number;
    readonly totalCount: number;
    readonly checks: readonly DeployReadinessCheckView[];
  };
}

export type DoctorSignInTarget = 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'tool_gh';

export interface EnvironmentDoctorModalProps {
  readonly report: EnvironmentDoctorViewReport | null;
  readonly readyAgents: readonly { id: number; name: string }[];
  readonly onUseAgent?: (accountId: number) => Promise<void>;
  readonly loading: boolean;
  readonly signingInTarget?: string | null;
  readonly onClose: () => void;
  readonly onTestCodex: () => void;
  readonly onRefresh: () => void;
  readonly onSignIn?: (target: DoctorSignInTarget) => void;
  readonly onCopyNotice?: (text: string) => void;
  readonly worktreeHygiene?: WorktreeHygieneReportView | null;
  readonly hygieneLoading?: boolean;
  readonly hygieneSweeping?: boolean;
  readonly onScanWorktrees?: () => void;
  readonly onSweepSafeWorktrees?: () => void;
}

const SIGN_IN_ELIGIBLE = new Set<string>(['acp_claude', 'acp_codex', 'acp_gemini', 'tool_gh']);

const SECTION_META: readonly {
  readonly id: 'ai_providers' | 'acp_workers' | 'toolchain';
  readonly title: string;
  readonly subtitle: string;
}[] = [
  {
    id: 'ai_providers',
    title: 'Use an API key',
    subtitle: 'Set one key in the terminal that starts Taksal, then restart Taksal from that terminal. Keep the key out of chat.',
  },
  {
    id: 'acp_workers',
    title: 'Sign in with one coding agent',
    subtitle: 'Select Sign in to open a terminal, or copy the command and run it yourself. After signing in, select Re-check.',
  },
  {
    id: 'toolchain',
    title: 'Developer tools',
    subtitle: 'Git worktrees, GitHub CLI cockpit, ripgrep search, Docker stacks, and Playwright Visual QA.',
  },
];

export function EnvironmentDoctorModal({
  report,
  readyAgents,
  onUseAgent,
  loading,
  signingInTarget = null,
  onClose,
  onTestCodex,
  onRefresh,
  onSignIn,
  onCopyNotice,
  worktreeHygiene = null,
  hygieneLoading = false,
  hygieneSweeping = false,
  onScanWorktrees,
  onSweepSafeWorktrees,
}: EnvironmentDoctorModalProps) {
  const [section, setSection] = useState<DoctorCheckViewItem['category']>('acp_workers');
  const statusColor = (status: 'ready' | 'missing' | 'warning') =>
    status === 'ready'
      ? 'var(--status-good)'
      : status === 'warning'
        ? 'var(--status-warning)'
        : 'var(--ink-muted)';

  const statusLabel = (status: 'ready' | 'missing' | 'warning') =>
    status === 'ready' ? 'Ready' : status === 'warning' ? 'Needs setup' : 'Missing';

  return (
    <DialogLayer title="Environment and keys" onDismiss={onClose}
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
        aria-label="Agent setup and tools"
        className="tk-modal-card"
        style={{
          width: 'min(740px, 95vw)',
          maxHeight: '86vh',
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Agent setup and tools</h3>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--mono)', marginTop: 2 }}>
              {section === 'toolchain' && report ? `Node ${report.nodeVersion} · ${report.platform}`
                : 'Connect one agent to start working. The other tools are optional.'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {report && (
              <button
                type="button"
                className="tk-btn-secondary"
                disabled={loading}
                title="Download a redacted diagnostic JSON bundle (zero secret values)"
                onClick={() => {
                  const bundle = {
                    schemaVersion: '1.0',
                    redacted: true,
                    exportedAt: new Date().toISOString(),
                    doctor: report,
                    worktreeHygiene: worktreeHygiene ?? null,
                  };
                  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `taksal-doctor-bundle-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  onCopyNotice?.('Exported redacted diagnostic bundle (zero secrets).');
                }}
              >
                <UiIcon name="copy" size={11} />
                <span>Export Bundle</span>
              </button>
            )}
            <button
              type="button"
              className="tk-btn-secondary"
              disabled={loading}
              onClick={onRefresh}
            >
              <UiIcon name="refresh" size={11} />
              <span>{loading ? 'Checking…' : 'Re-check'}</span>
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" aria-label="Close" onClick={onClose}>
              <UiIcon name="close" size={14} />
            </button>
          </div>
        </div>

        {report && section !== 'toolchain' && (
          <div className="tk-agent-status" data-ready={readyAgents.length > 0}>
            <strong>{readyAgents.length ? 'Available for this session' : 'No ready agent detected'}</strong>
            {readyAgents.length ? <div className="tk-agent-choices">
              {readyAgents.map(agent => <button type="button" className="tk-btn-secondary" key={agent.id}
                disabled={!onUseAgent || loading} onClick={() => void onUseAgent?.(agent.id)}>
                Use {agent.name}
              </button>)}
            </div> : <p>{report.canRunLiveAi
              ? 'Credentials were detected. Check the selected model and its account status.'
              : 'You can still explore files, review changes and draft a task. A local demo can run tools in your workspace.'}</p>}
          </div>
        )}
        <div role="group" aria-label="Setup options" className="tk-seg-track tk-destination">
          {(['acp_workers', 'ai_providers', 'toolchain'] as const).map(id => (
            <button type="button" key={id} className="tk-seg" aria-pressed={section === id}
              data-active={section === id} onClick={() => setSection(id)}>
              {id === 'acp_workers' ? 'CLI sign-in' : id === 'ai_providers' ? 'API keys' : 'Tool checks'}
            </button>
          ))}
        </div>
        <div key={section} className="tk-agent-content">
          {!report ? (
            <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: 'var(--ink-muted)' }}>
              {loading ? 'Checking local tools…' : 'Unable to check your setup. Select Re-check to try again.'}
            </div>
          ) : (
            SECTION_META.filter(sec => sec.id === section).map((sec) => {
              const rows = report.items.filter((i) => i.category === sec.id);
              if (rows.length === 0) return null;
              return (
                <div key={sec.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>{sec.title}</div>
                    <div style={{ fontSize: 13, lineHeight: 1.55, marginTop: 4, color: 'var(--ink-muted)' }}>
                      {sec.subtitle.split(/(`[^`]+`)/g).map((seg, i) =>
                        seg.startsWith('`') && seg.endsWith('`') ? (
                          <code key={i} style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink)' }}>
                            {seg.slice(1, -1)}
                          </code>
                        ) : (
                          seg
                        ),
                      )}
                    </div>
                  </div>
                  <div
                    style={{
                      border: '1px solid var(--line)',
                      borderRadius: 9,
                      background: 'var(--raised)',
                      overflow: 'hidden',
                    }}
                  >
                    {rows.map((item, idx) => (
                      <div
                        key={item.id}
                        style={{
                          padding: '12px',
                          borderBottom: idx < rows.length - 1 ? '1px solid var(--line)' : undefined,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                            <span className="tk-dot" style={{ background: statusColor(item.status) }} />
                            <strong style={{ fontSize: 12 }}>
                              {item.name.replace(/`/g, '').replace(/ ACP Harness$/, '')}
                            </strong>
                            <span
                              style={{
                                fontSize: 10,
                                fontFamily: 'var(--mono)',
                                color: statusColor(item.status),
                              }}
                            >
                              {item.connection === 'unverified' ? 'Unverified' : statusLabel(item.status)}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2, paddingLeft: 13 }}>
                            {item.detail.split(/(`[^`]+`)/g).map((seg, i) =>
                              seg.startsWith('`') && seg.endsWith('`') ? (
                                <code key={i} style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink)' }}>
                                  {seg.slice(1, -1)}
                                </code>
                              ) : (
                                seg
                              ),
                            )}
                          </div>
                          {item.connection && (
                            <div style={{ margin: '8px 0 0 13px', fontSize: 11, color: 'var(--ink-muted)' }}>
                              <button type="button" disabled={loading} className="tk-btn-secondary"
                                style={{ marginRight: 8 }} onClick={onTestCodex}>Test Codex</button>
                              Sends a short prompt in an empty temporary folder. Provider charges may apply.
                            </div>
                          )}
                        </div>

                        {item.setupCommand && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, maxWidth: '100%' }}>
                            {onSignIn && item.status === 'warning' && SIGN_IN_ELIGIBLE.has(item.id) && (
                              <button
                                type="button"
                                className="tk-primary-cta"
                                style={{ padding: '4px 10px', fontSize: 11 }}
                                disabled={signingInTarget === item.id}
                                onClick={() => onSignIn(item.id as DoctorSignInTarget)}
                                title={`Launch ${item.setupCommand} in Terminal`}
                              >
                                {signingInTarget === item.id ? 'Opening…' : 'Sign in'}
                              </button>
                            )}
                            <div style={{ width: 'min(290px, 100%)' }}>
                              <CopyField
                                value={item.setupCommand}
                                ariaLabel={`Setup command for ${item.name.replace(/`/g, '')}`}
                                onCopy={(val) => onCopyNotice?.(`Copied: ${val}`)}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}

          {/* Wave 45.4: Mistri 1.10.0 Team Self-Host Deploy Readiness */}
          {section === 'toolchain' && report?.deployReadiness && report.deployReadiness.checks.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>
                    Deploy Readiness (Mistri 1.10.0)
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    Prebuilt bundle, production overlays, Docker/Cloud Run/ECS, and Cloudflare targets.
                  </div>
                </div>
                <span
                  className="tk-badge tk-num"
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: 10.5,
                    color:
                      report.deployReadiness.readyCount === report.deployReadiness.totalCount
                        ? 'var(--status-good)'
                        : 'var(--status-warning)',
                  }}
                >
                  {report.deployReadiness.readyCount}/{report.deployReadiness.totalCount} ready
                </span>
              </div>
              <div
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 9,
                  background: 'var(--raised)',
                  overflow: 'hidden',
                }}
              >
                {report.deployReadiness.checks.map((chk, idx) => (
                  <div
                    key={chk.id}
                    style={{
                      padding: '8px 11px',
                      borderBottom:
                        idx < report.deployReadiness!.checks.length - 1 ? '1px solid var(--line)' : undefined,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <span
                          className="tk-dot"
                          style={{ background: chk.ok ? 'var(--status-good)' : 'var(--status-warning)' }}
                        />
                        <strong style={{ fontSize: 12 }}>{chk.label}</strong>
                        <span
                          style={{
                            fontSize: 10,
                            fontFamily: 'var(--mono)',
                            color: chk.ok ? 'var(--status-good)' : 'var(--status-warning)',
                          }}
                        >
                          {chk.ok ? 'Ready' : 'Setup'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2, paddingLeft: 13 }}>
                        {chk.detail} {!chk.ok ? `· ${chk.hint.replace(/`/g, '')}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Wave 4a: Stale Worktree & Disk Hygiene Sweeper */}
          {section === 'toolchain' && onScanWorktrees && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>Worktree Disk Hygiene</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    Detects merged or inactive clean worktrees on disk without touching active, pinned, or uncommitted branches.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={hygieneLoading || hygieneSweeping}
                    onClick={onScanWorktrees}
                  >
                    {hygieneLoading ? 'Scanning…' : 'Scan Worktrees'}
                  </button>
                  {worktreeHygiene && worktreeHygiene.reclaimableCount > 0 && onSweepSafeWorktrees && (
                    <button
                      type="button"
                      className="tk-primary-cta"
                      style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
                      disabled={hygieneSweeping || hygieneLoading}
                      onClick={onSweepSafeWorktrees}
                    >
                      {hygieneSweeping
                        ? 'Sweeping…'
                        : `Sweep ${worktreeHygiene.reclaimableCount} (${formatBytesCompact(worktreeHygiene.reclaimableBytes)})`}
                    </button>
                  )}
                </div>
              </div>

              {worktreeHygiene && (
                <div
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 8,
                    background: 'var(--ground)',
                    padding: '9px 11px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span className="tk-num" style={{ color: 'var(--ink-muted)' }}>
                      {worktreeHygiene.totalWorktrees} worktree(s) · Total{' '}
                      <strong style={{ color: 'var(--ink)' }}>{formatBytesCompact(worktreeHygiene.totalBytes)}</strong>
                    </span>
                    <span
                      className="tk-num"
                      style={{
                        color: worktreeHygiene.reclaimableCount > 0 ? 'var(--status-warning)' : 'var(--status-good)',
                        fontWeight: 600,
                      }}
                    >
                      {worktreeHygiene.reclaimableCount > 0
                        ? `${worktreeHygiene.reclaimableCount} safe to sweep · reclaim ${formatBytesCompact(worktreeHygiene.reclaimableBytes)}`
                        : 'Disk clean — 0 stale worktrees'}
                    </span>
                  </div>
                  {worktreeHygiene.items.slice(0, 6).map((wt) => (
                    <div
                      key={wt.workspaceId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingTop: 5,
                        borderTop: '1px solid var(--line)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink)' }}>{wt.branch}</code>
                          <span
                            className="tk-badge"
                            style={{
                              fontSize: 9.5,
                              color: wt.canSweep ? 'var(--status-warning)' : 'var(--ink-muted)',
                            }}
                          >
                            {wt.classification.replace('_', ' ')}
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 1 }}>{wt.reason}</div>
                      </div>
                      <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)', flexShrink: 0 }}>
                        {formatBytesCompact(wt.sizeBytes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </DialogLayer>
  );
}
