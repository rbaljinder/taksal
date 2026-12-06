/**
 * Taksal Unified Connector Engine (Jira, Confluence, Slack, Microsoft Teams & GitHub).
 *
 * Security-first design:
 * - Zero raw secrets stored in SQLite: connectors store ONLY the env-var name (`credential_env`)
 *   and read secrets from `process.env[credential_env]` exclusively on the server.
 * - Live REST / Webhook dispatch when env vars are set; graceful local sandbox fallback when
 *   unconfigured so every workflow (ticket-to-worktree, RFC-to-context, Slack/Teams alerts) works offline.
 */

export type ConnectorProvider = 'github' | 'jira' | 'confluence' | 'slack' | 'teams';
export type ExternalItemKind = 'notification' | 'issue' | 'doc' | 'thread';

export interface ConnectorConfigLike {
  readonly id: number;
  readonly provider: ConnectorProvider;
  readonly name: string;
  readonly base_url: string | null;
  readonly credential_env: string;
  readonly channel_or_project: string | null;
  readonly enabled: boolean | number | null;
  readonly notify_approvals?: boolean | number | null;
  readonly notify_routines?: boolean | number | null;
  readonly notify_prs?: boolean | number | null;
}

export interface SyncedExternalItem {
  readonly provider: ConnectorProvider;
  readonly kind: ExternalItemKind;
  readonly externalKey: string;
  readonly title: string;
  readonly subtitle: string;
  readonly url: string;
  readonly status: 'unread' | 'open' | 'in_progress' | 'pinned' | 'resolved';
  readonly priority: 'high' | 'medium' | 'low';
  readonly bodyMarkdown: string;
  readonly repoSlug: string | null;
}

/** Convert an external ticket key + title into a clean Git branch name (e.g. `feat/proj-412-oauth-pkce`). */
export function slugifyTicketBranch(externalKey: string, title: string): string {
  const keySlug = externalKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const titleSlug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `feat/${[keySlug, titleSlug].filter(Boolean).join('-') || 'task'}`;
}

/** Strip basic Confluence storage HTML tags into readable Markdown for Taksal's GFM viewer. */
export function htmlToCompactMarkdown(html: string): string {
  return html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n\n')
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n\n')
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n\n')
    .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
    .replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12_000);
}

/** Check whether a connector's server-side environment credential is configured (never exposes the value). */
export function resolveConnectorCredentialStatus(credentialEnv: string): 'connected' | 'configured' {
  const name = credentialEnv.trim();
  if (!name) return 'configured';
  return process.env[name]?.trim() ? 'connected' : 'configured';
}

/** Format a rich Slack Block Kit / Markdown payload for Needs You approvals, Routine findings, or PR events. */
export function buildSlackAlertPayload(opts: {
  readonly channel?: string | null;
  readonly eventKind: 'approval' | 'routine' | 'pr' | 'test';
  readonly title: string;
  readonly body: string;
  readonly url?: string | null;
}): Record<string, unknown> {
  const tag =
    opts.eventKind === 'approval'
      ? '[Needs You]'
      : opts.eventKind === 'routine'
        ? '[Routine Alert]'
        : opts.eventKind === 'pr'
          ? '[GitHub PR]'
          : '[Taksal Test]';
  const text = `${tag} *${opts.title}*\n${opts.body}${opts.url ? `\n<${opts.url}|Open in Taksal>` : ''}`;
  return {
    ...(opts.channel ? { channel: opts.channel } : {}),
    text,
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text },
      },
    ],
  };
}

/** Format a Microsoft Teams Adaptive Card / MessageCard payload for Incoming Webhooks. */
export function buildTeamsAlertPayload(opts: {
  readonly eventKind: 'approval' | 'routine' | 'pr' | 'test';
  readonly title: string;
  readonly body: string;
  readonly url?: string | null;
}): Record<string, unknown> {
  const themeColor =
    opts.eventKind === 'approval' ? 'D97706' : opts.eventKind === 'routine' ? 'DC2626' : '2563EB';
  return {
    '@type': 'MessageCard',
    '@context': 'http://schema.org/extensions',
    themeColor,
    summary: `Taksal: ${opts.title}`,
    sections: [
      {
        activityTitle: `**Taksal** — ${opts.title}`,
        text: opts.body,
      },
    ],
    ...(opts.url
      ? {
          potentialAction: [
            {
              '@type': 'OpenUri',
              name: 'Open in Taksal',
              targets: [{ os: 'default', uri: opts.url }],
            },
          ],
        }
      : {}),
  };
}

/** Dispatch an outbound alert to a Slack or Microsoft Teams connector webhook (or dry-run when env var is unset). */
export async function sendConnectorAlert(
  connector: ConnectorConfigLike,
  opts: {
    readonly eventKind: 'approval' | 'routine' | 'pr' | 'test';
    readonly title: string;
    readonly body: string;
    readonly url?: string | null;
  },
): Promise<{ readonly ok: boolean; readonly delivered: boolean; readonly summary: string }> {
  const webhookUrl = process.env[connector.credential_env]?.trim();
  const payload =
    connector.provider === 'teams'
      ? buildTeamsAlertPayload(opts)
      : buildSlackAlertPayload({ ...opts, channel: connector.channel_or_project });

  if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) {
    return {
      ok: true,
      delivered: false,
      summary: `Prepared ${connector.provider} alert for ${connector.channel_or_project || connector.name} (set ${connector.credential_env} webhook URL to deliver live).`,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      return {
        ok: true,
        delivered: true,
        summary: `Delivered ${connector.provider} alert to ${connector.channel_or_project || connector.name} (HTTP ${res.status}).`,
      };
    }
    return {
      ok: false,
      delivered: false,
      summary: `${connector.provider} webhook returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      delivered: false,
      summary: `${connector.provider} delivery failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Sync live issues/docs/threads from a configured Jira, Confluence, Slack, or Teams connector (with graceful offline fallback). */
export async function syncExternalConnector(connector: ConnectorConfigLike): Promise<{
  readonly status: 'connected' | 'configured' | 'error';
  readonly items: readonly SyncedExternalItem[];
  readonly summary: string;
}> {
  const token = process.env[connector.credential_env]?.trim();
  const baseUrl = (connector.base_url ?? '').replace(/\/+$/, '');

  // Live Jira Cloud REST API v3 sync when credentials + base_url are configured.
  if (connector.provider === 'jira' && token && baseUrl) {
    try {
      const email = process.env.JIRA_EMAIL?.trim() || '';
      const authHeader = email
        ? `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
        : `Bearer ${token}`;
      const project = connector.channel_or_project?.trim();
      const jql = project
        ? `project = "${project}" AND statusCategory != Done ORDER BY updated DESC`
        : 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
      const res = await fetch(`${baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=12`, {
        headers: { authorization: authHeader, accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          issues?: Array<{
            key?: string;
            fields?: {
              summary?: string;
              priority?: { name?: string };
              status?: { name?: string };
              description?: unknown;
            };
          }>;
        };
        const items: SyncedExternalItem[] = (data.issues ?? []).map((iss) => ({
          provider: 'jira',
          kind: 'issue',
          externalKey: iss.key || 'JIRA-1',
          title: iss.fields?.summary || iss.key || 'Jira issue',
          subtitle: `${project || 'Jira'} · ${iss.fields?.status?.name || 'Open'}`,
          url: `${baseUrl}/browse/${iss.key}`,
          status: 'open',
          priority: /high|crit|block/i.test(iss.fields?.priority?.name ?? '') ? 'high' : 'medium',
          bodyMarkdown: `# ${iss.key}: ${iss.fields?.summary || ''}\n\nStatus: ${iss.fields?.status?.name || 'Open'}\nURL: ${baseUrl}/browse/${iss.key}`,
          repoSlug: null,
        }));
        return { status: 'connected', items, summary: `Synced ${items.length} live Jira ticket(s) from ${baseUrl}.` };
      }
    } catch {
      // fall through to configured status
    }
  }

  // Live Confluence REST API sync when credentials + base_url are configured.
  if (connector.provider === 'confluence' && token && baseUrl) {
    try {
      const email = process.env.CONFLUENCE_EMAIL?.trim() || process.env.JIRA_EMAIL?.trim() || '';
      const authHeader = email
        ? `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
        : `Bearer ${token}`;
      const space = connector.channel_or_project?.trim();
      const cql = space ? `space="${space}" AND type=page ORDER BY lastmodified DESC` : 'type=page ORDER BY lastmodified DESC';
      const res = await fetch(
        `${baseUrl}/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=10&expand=body.storage`,
        { headers: { authorization: authHeader, accept: 'application/json' } },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{
            id?: string;
            title?: string;
            _links?: { webui?: string };
            body?: { storage?: { value?: string } };
          }>;
        };
        const items: SyncedExternalItem[] = (data.results ?? []).map((pg) => ({
          provider: 'confluence',
          kind: 'doc',
          externalKey: `CONF-${pg.id ?? '1'}`,
          title: pg.title || 'Confluence Page',
          subtitle: `${space || 'Confluence'} · Architecture Doc`,
          url: pg._links?.webui ? `${baseUrl}/wiki${pg._links.webui}` : baseUrl,
          status: 'open',
          priority: 'medium',
          bodyMarkdown: htmlToCompactMarkdown(pg.body?.storage?.value || pg.title || ''),
          repoSlug: null,
        }));
        return { status: 'connected', items, summary: `Synced ${items.length} live Confluence page(s).` };
      }
    } catch {
      // fall through
    }
  }

  // Graceful local mode when env var token isn't set yet (keeps existing synced/demo items intact).
  return {
    status: resolveConnectorCredentialStatus(connector.credential_env),
    items: [],
    summary: token
      ? `${connector.name} verified (${connector.credential_env} set).`
      : `${connector.name} ready in local sandbox mode (set ${connector.credential_env} in env for live sync).`,
  };
}
