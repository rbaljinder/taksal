/**
 * Taksal Unified Connectors Hub (Jira, Confluence, Slack, Microsoft Teams, GitHub).
 *
 * Security-first design:
 * - Zero raw tokens or webhook URLs stored in SQLite or rendered in the browser.
 * - Connectors store ONLY `credential_env` environment-variable references (e.g. `JIRA_API_TOKEN`,
 *   `SLACK_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`, `CONFLUENCE_API_TOKEN`).
 * - 1-click `Start Worktree Session` turns any Jira ticket, Confluence RFC, or Slack/Teams
 *   incident thread into an isolated `feat/<key>-<slug>` worktree with pinned Markdown context
 *   and seeded plan steps.
 */
import { useMemo, useState } from 'react';
import { Checkbox, Select, TextField } from '@mistriwork/mistri/page';
import { RichPreviewSurface } from './RichPreviewSurface.tsx';
import { UiIcon } from './uiPrimitives.tsx';

export interface ConnectorRow {
  readonly id: number;
  readonly provider: string;
  readonly name: string;
  readonly base_url: string | null;
  readonly credential_env: string;
  readonly channel_or_project: string | null;
  readonly status: string;
  readonly notify_approvals: boolean | number | null;
  readonly notify_routines: boolean | number | null;
  readonly notify_prs: boolean | number | null;
  readonly enabled: boolean | number | null;
  readonly last_sync_at: string | null;
}

export interface ExternalItemRow {
  readonly id: number;
  readonly connector_id: number;
  readonly provider: string;
  readonly kind: string;
  readonly external_key: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly url: string | null;
  readonly status: string;
  readonly priority: string;
  readonly body_markdown: string | null;
  readonly repo_slug: string | null;
  readonly session_id: number | null;
  readonly updated_at: string;
}

export interface ConnectorRepoOption {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
}

export interface ConnectorsViewProps {
  readonly connectors: readonly ConnectorRow[];
  readonly externalItems: readonly ExternalItemRow[];
  readonly repositories: readonly ConnectorRepoOption[];
  readonly activeSessionId: number | null;
  readonly themeMode: 'dark' | 'light';
  readonly busy: boolean;
  readonly onSyncConnector: (connectorId: number) => void;
  readonly onSendTestAlert: (connectorId: number, provider: string) => void;
  readonly onUpsertConnector: (input: {
    provider: 'github' | 'jira' | 'confluence' | 'slack' | 'teams';
    name: string;
    baseUrl?: string;
    credentialEnv: string;
    channelOrProject?: string;
    notifyApprovals: boolean;
    notifyRoutines: boolean;
    notifyPrs: boolean;
  }) => void;
  readonly onStartSessionFromItem: (itemId: number, repositoryId: number) => void;
  readonly onPinItemToSession: (itemId: number, sessionId: number) => void;
  readonly onJumpToSession: (sessionId: number) => void;
}

type ProviderFilter = 'all' | 'jira' | 'confluence' | 'slack' | 'teams';

function providerLabel(provider: string): string {
  if (provider === 'jira') return 'Jira';
  if (provider === 'confluence') return 'Confluence';
  if (provider === 'slack') return 'Slack';
  if (provider === 'teams') return 'Teams';
  return 'GitHub';
}

function statusTone(status: string): string {
  if (status === 'connected') return 'var(--status-good)';
  if (status === 'configured') return 'var(--status-info)';
  if (status === 'error') return 'var(--status-critical)';
  return 'var(--status-warning)';
}

function priorityTone(priority: string): string {
  if (priority === 'urgent') return 'var(--status-critical)';
  if (priority === 'high') return 'var(--status-warning)';
  if (priority === 'low') return 'var(--ink-muted)';
  return 'var(--accent)';
}

export function ConnectorsView({
  connectors,
  externalItems,
  repositories,
  activeSessionId,
  themeMode,
  busy,
  onSyncConnector,
  onSendTestAlert,
  onUpsertConnector,
  onStartSessionFromItem,
  onPinItemToSession,
  onJumpToSession,
}: ConnectorsViewProps) {
  const [selectedConnector, setSelectedConnector] = useState<number>();
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  const [expandedItemId, setExpandedItemId] = useState<number | null>(null);
  const [targetRepoId, setTargetRepoId] = useState<string>(String(repositories[0]?.id ?? 1));

  // Add / Configure Connector Form
  const [showForm, setShowForm] = useState(false);
  const [provider, setProvider] = useState<'jira' | 'confluence' | 'slack' | 'teams' | 'github'>('jira');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [credentialEnv, setCredentialEnv] = useState('JIRA_API_TOKEN');
  const [channelOrProject, setChannelOrProject] = useState('');
  const [notifyApprovals, setNotifyApprovals] = useState(true);
  const [notifyRoutines, setNotifyRoutines] = useState(true);
  const [notifyPrs, setNotifyPrs] = useState(true);

  const nonGithubItems = useMemo(
    () => externalItems.filter((i) => i.provider !== 'github'),
    [externalItems],
  );
  const filteredItems = useMemo(
    () => nonGithubItems.filter(item => selectedConnector !== undefined
      ? item.connector_id === selectedConnector : providerFilter === 'all' || item.provider === providerFilter),
    [nonGithubItems, providerFilter, selectedConnector],
  );

  const connectedCount = connectors.filter((c) => Boolean(c.enabled) && c.status === 'connected').length;
  const configured = connectors.filter(c => c.enabled && c.status === 'configured').length;
  const docCount = nonGithubItems.filter((i) => i.kind === 'doc').length;
  const alertRouteCount = connectors.filter((c) => Boolean(c.enabled) && (c.provider === 'slack' || c.provider === 'teams')).length;

  function applyProviderPreset(next: 'jira' | 'confluence' | 'slack' | 'teams' | 'github') {
    setProvider(next);
    if (next === 'jira') {
      setCredentialEnv('JIRA_API_TOKEN');
      if (!baseUrl) setBaseUrl('https://your-org.atlassian.net');
    } else if (next === 'confluence') {
      setCredentialEnv('CONFLUENCE_API_TOKEN');
      if (!baseUrl) setBaseUrl('https://your-org.atlassian.net/wiki');
    } else if (next === 'slack') {
      setCredentialEnv('SLACK_WEBHOOK_URL');
    } else if (next === 'teams') {
      setCredentialEnv('TEAMS_WEBHOOK_URL');
    } else {
      setCredentialEnv('GITHUB_TOKEN');
    }
  }

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 20px' }}>
      <div className="tk-page-frame">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <strong style={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
            Connectors
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            Jira, Confluence, Slack &amp; Teams — env-var auth, 1-click worktrees
          </span>
        </div>
        <button
          type="button"
          className="tk-primary-cta"
          onClick={() => setShowForm((v) => !v)}
        >
          {showForm ? 'Close Form' : '+ Configure Connector'}
        </button>
      </div>

      {/* Compact Architectural Metrics Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
        {[
          { label: 'Connected', value: `${connectedCount} / ${connectors.length}`, sub: `${configured} configured`, subTone: 'var(--status-good)' },
          { label: 'Tickets & Threads', value: String(nonGithubItems.length - docCount), sub: 'synced', subTone: 'var(--ink-muted)' },
          { label: 'Confluence RFCs', value: String(docCount), sub: 'specs', subTone: 'var(--ink-muted)' },
          { label: 'Slack / Teams Routes', value: String(alertRouteCount), sub: 'active', subTone: 'var(--ink-muted)' },
        ].map((stat) => (
          <div key={stat.label} className="tk-kpi-card">
            <span className="tk-kpi-label">{stat.label}</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}>
              <strong className="tk-kpi-value" style={{ color: 'var(--ink)' }}>
                {stat.value}
              </strong>
              <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: stat.subTone }}>
                {stat.sub}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Inline Configure Connector Form */}
      {showForm && (
        <form
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !credentialEnv.trim()) return;
            onUpsertConnector({
              provider,
              name: name.trim(),
              baseUrl: baseUrl.trim() || undefined,
              credentialEnv: credentialEnv.trim(),
              channelOrProject: channelOrProject.trim() || undefined,
              notifyApprovals,
              notifyRoutines,
              notifyPrs,
            });
            setShowForm(false);
            setName('');
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Taksal only stores the <strong>environment variable name</strong> (never raw secrets or webhook URLs) in SQLite.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <Select
              label="Provider"
              value={provider}
              onValueChange={(v) => applyProviderPreset(v as 'jira' | 'confluence' | 'slack' | 'teams' | 'github')}
              options={[
                { value: 'jira', label: 'Jira Cloud / Server' },
                { value: 'confluence', label: 'Confluence Docs & RFCs' },
                { value: 'slack', label: 'Slack Incoming Webhook' },
                { value: 'teams', label: 'Microsoft Teams Webhook' },
                { value: 'github', label: 'GitHub CLI / API' },
              ]}
            />
            <TextField label="Connector name" value={name} onValueChange={setName} placeholder="Jira Engineering (TAKS)" />
            <TextField label="Credential env var" value={credentialEnv} onValueChange={setCredentialEnv} placeholder="JIRA_API_TOKEN" />
            <TextField label="Project / Space / Channel" value={channelOrProject} onValueChange={setChannelOrProject} placeholder="TAKS or #taksal-agents" />
            <TextField label="Base URL (optional)" value={baseUrl} onValueChange={setBaseUrl} placeholder="https://org.atlassian.net" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <Checkbox label="Route Approvals" checked={notifyApprovals} onCheckedChange={setNotifyApprovals} />
              <Checkbox label="Route Routine Alerts" checked={notifyRoutines} onCheckedChange={setNotifyRoutines} />
              <Checkbox label="Route PR / CI Alerts" checked={notifyPrs} onCheckedChange={setNotifyPrs} />
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="tk-ghost tk-ghost-sm" onClick={() => setShowForm(false)}>
                Cancel
              </button>
              <button type="submit" className="tk-primary-cta" disabled={busy || !name.trim() || !credentialEnv.trim()}>
                Save Connector
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="tk-work-pair">
      {/* Connectors Card Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 9, alignItems: 'stretch' }}>
        {connectors.map((conn) => {
          const isAlertProvider = conn.provider === 'slack' || conn.provider === 'teams';
          const renderProviderGlyph = (provider: string) => {
            const p = provider.toLowerCase();
            if (p === 'github') {
              return (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 12.7c-2.8.9-2.8-1.4-4-1.7m8 2.8v-2.2c0-.7-.2-1.2-.6-1.5 2-.2 4.1-1 4.1-4.4 0-1-.3-1.8-.9-2.4.1-.2.4-1.2-.1-2.4 0 0-.7-.2-2.4.9a8.3 8.3 0 0 0-4.4 0C4 2 3.3 2.2 3.3 2.2c-.5 1.2-.2 2.2-.1 2.4-.6.6-.9 1.4-.9 2.4 0 3.4 2.1 4.2 4.1 4.4-.4.3-.6.8-.6 1.5v2.2" />
                </svg>
              );
            }
            if (p === 'jira') {
              return (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8.4 2.2 13.8 7.6a.6.6 0 0 1 0 .8L8.4 13.8 5.8 11.2 9 8 5.8 4.8 8.4 2.2Z" />
                  <path d="M5.2 5.4 2.6 8l2.6 2.6" />
                </svg>
              );
            }
            if (p === 'confluence') {
              return (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 11.2c1.8 1.5 4.2 1.8 6.4.6l4.6-2.4M13.5 4.8c-1.8-1.5-4.2-1.8-6.4-.6L2.5 6.6" />
                </svg>
              );
            }
            if (p === 'slack') {
              return (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 2.5v11M10 2.5v11M2.5 6h11M2.5 10h11" />
                </svg>
              );
            }
            return (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2.2" y="3.2" width="11.6" height="9.6" rx="2" />
                <path d="M5.5 6.5h5M8 6.5v4.2" />
              </svg>
            );
          };
          return (
            <div key={conn.id} className="tk-conn-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 10,
                    fontWeight: 600,
                    fontFamily: 'var(--mono)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: 'var(--ink-muted)',
                  }}
                >
                  <span style={{ color: 'var(--ink)', display: 'inline-flex' }}>{renderProviderGlyph(conn.provider)}</span>
                  {providerLabel(conn.provider)}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 10.5,
                    fontFamily: 'var(--mono)',
                    color: conn.enabled ? statusTone(conn.status) : 'var(--ink-muted)',
                    flexShrink: 0,
                  }}
                >
                  <span className="tk-dot" style={{ background: statusTone(conn.status) }} />
                  {conn.enabled ? conn.status : 'disabled'}
                </span>
              </div>

              <strong style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.3, color: 'var(--ink)' }}>
                {conn.name}
              </strong>

              <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span
                  style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  title={conn.last_sync_at ? `Last successful sync: ${new Date(conn.last_sync_at).toLocaleString()}` : undefined}
                >
                  {conn.last_sync_at
                    ? `Synced ${new Date(conn.last_sync_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
                    : 'No sync recorded'}
                </span>
                <details style={{ cursor: 'pointer' }}><summary>Setup</summary>{conn.credential_env}</details>
                {conn.channel_or_project && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>target: {conn.channel_or_project}</span>}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                {Boolean(conn.notify_approvals) && (
                  <span className="tk-badge" style={{ fontSize: 10, padding: '0 5px' }}>
                    Approvals
                  </span>
                )}
                {Boolean(conn.notify_routines) && (
                  <span className="tk-badge" style={{ fontSize: 10, padding: '0 5px' }}>
                    Routines
                  </span>
                )}
                {Boolean(conn.notify_prs) && (
                  <span className="tk-badge" style={{ fontSize: 10, padding: '0 5px' }}>
                    PRs &amp; CI
                  </span>
                )}
              </div>

              <div className="tk-conn-footer">
                <button
                  type="button"
                  className="tk-btn-secondary"
                  style={{ fontSize: 11, height: 24, padding: '0 9px' }}
                  disabled={busy}
                  onClick={() => onSyncConnector(conn.id)}
                >
                  <UiIcon name="refresh" size={11} />
                  <span>{conn.status === 'error' ? 'Retry sync' : 'Sync'}</span>
                </button>
                {conn.provider !== 'github' && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    aria-pressed={selectedConnector === conn.id}
                    onClick={() => {
                      setSelectedConnector(conn.id);
                      setProviderFilter(conn.provider as ProviderFilter);
                    }}
                  >
                    View {providerLabel(conn.provider)} feed
                  </button>
                )}
                {isAlertProvider && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Send a test alert to ${conn.name} (${conn.channel_or_project || conn.provider})?`)) {
                        onSendTestAlert(conn.id, conn.provider);
                      }
                    }}
                  >
                    Send Test Alert
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="tk-work-history">
      {/* Unified External Feed (Jira / Confluence / Slack / Teams) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginTop: 4,
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div className="tk-underline-tabs">
          {(
            [
              ['all', `All Feed (${nonGithubItems.length})`],
              ['jira', `Jira (${nonGithubItems.filter((i) => i.provider === 'jira').length})`],
              ['confluence', `Confluence (${nonGithubItems.filter((i) => i.provider === 'confluence').length})`],
              ['slack', `Slack (${nonGithubItems.filter((i) => i.provider === 'slack').length})`],
              ['teams', `Teams (${nonGithubItems.filter((i) => i.provider === 'teams').length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="tk-underline-tab tk-num"
              data-active={providerFilter === id ? 'true' : undefined}
              onClick={() => { setSelectedConnector(undefined); setProviderFilter(id); }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 6 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Target repo:</span>
          <div className="tk-toolbar-select" style={{ width: 180 }}>
            <Select
              label="Target repo for new sessions"
              labelHidden
              value={targetRepoId}
              onValueChange={(v) => setTargetRepoId(String(v))}
              options={repositories.map((r) => ({ value: String(r.id), label: r.name }))}
            />
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filteredItems.length === 0 ? (
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              padding: '22px 16px',
              color: 'var(--ink-muted)',
              fontSize: 12.5,
            }}
          >
            No synced items for this connector filter yet. Click <strong>Sync</strong> on any connector card above.
          </div>
        ) : (
          filteredItems.map((item) => {
            const isExpanded = expandedItemId === item.id;
            const repoNum = Number(targetRepoId) || repositories[0]?.id || 1;
            return (
              <div
                key={item.id}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 9,
                  background: 'var(--surface)',
                  boxShadow: 'var(--tk-shadow-sm)',
                  padding: '11px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span
                        className="tk-dot"
                        style={{ background: priorityTone(item.priority) }}
                        title={item.priority ? `Priority: ${item.priority}` : undefined}
                      />
                      <span className="tk-conn-source-pill" data-provider={item.provider}>
                        {item.external_key}
                      </span>
                      <span
                        style={{
                          fontSize: 10,
                          fontFamily: 'var(--mono)',
                          textTransform: 'uppercase',
                          padding: '1px 5px',
                          borderRadius: 4,
                          background: 'var(--raised)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        {providerLabel(item.provider)} · {item.kind}
                      </span>
                      <strong style={{ fontSize: 13.25, fontWeight: 620, letterSpacing: '-0.012em', color: 'var(--ink)' }}>
                        {item.title}
                      </strong>
                    </div>
                    {item.subtitle && (
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4 }}>{item.subtitle}</div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                    >
                      {isExpanded ? 'Hide Spec' : 'Preview Spec'}
                    </button>

                    {activeSessionId && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => onPinItemToSession(item.id, activeSessionId)}
                      >
                        Pin to Session
                      </button>
                    )}

                    {item.session_id ? (
                      <button
                        type="button"
                        className="tk-subtle-accent-btn"
                        style={{ height: 24, fontSize: 11 }}
                        onClick={() => onJumpToSession(item.session_id!)}
                      >
                        Open Linked Session
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tk-subtle-accent-btn"
                        style={{ height: 24, fontSize: 11 }}
                        disabled={busy}
                        onClick={() => onStartSessionFromItem(item.id, repoNum)}
                      >
                        Start Worktree Session
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && item.body_markdown && (
                  <div
                    style={{
                      borderTop: '1px solid var(--line)',
                      paddingTop: 10,
                      maxHeight: 280,
                      overflow: 'auto',
                    }}
                  >
                    <RichPreviewSurface
                      kind="markdown"
                      path={`${item.external_key}.md`}
                      content={item.body_markdown}
                      themeMode={themeMode}
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      </div>
      </div>
      </div>
    </div>
  );
}
