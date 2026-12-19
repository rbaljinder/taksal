/**
 * Wave 90: Remote & Mobile Companion Settings Section (`pages/workbench/RemoteCompanionSection.tsx`).
 *
 * Renders LAN & Tailscale pairing URLs, an offline scannable SVG QR code, mobile PWA / OS
 * push notification controls for Needs You approvals, Mistri `$mcp` remote steering JSON,
 * and native Tauri v2 desktop deep-link helpers.
 */
import { useEffect, useState } from 'react';
import { isTauriDesktop, sendDesktopOrWebNotification } from './desktopBridge.ts';

export interface RemoteCompanionInfoUi {
  readonly port: number;
  readonly preferredUrl: string;
  readonly pairingUrl: string;
  readonly pairingToken: string;
  readonly endpoints: readonly {
    readonly kind: 'public' | 'tailscale' | 'lan' | 'loopback';
    readonly label: string;
    readonly interfaceName: string;
    readonly address: string;
    readonly url: string;
  }[];
  readonly mcpEndpointUrl: string;
  readonly mcpConfigJson: string;
  readonly qrMatrix: readonly string[];
  readonly pwaChecklist: readonly string[];
}

export interface RemoteCompanionSectionProps {
  readonly info: RemoteCompanionInfoUi | null;
  readonly loading: boolean;
  readonly onRefresh: () => void;
}

export function RemoteCompanionSection({ info, loading, onRefresh }: RemoteCompanionSectionProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [testNote, setTestNote] = useState<string | null>(null);
  const desktopNative = isTauriDesktop();

  useEffect(() => {
    if (!info && !loading) {
      onRefresh();
    }
  }, [info, loading, onRefresh]);

  const copy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    });
  };

  const requestNotifications = async () => {
    if (desktopNative) {
      const ok = await sendDesktopOrWebNotification('Taksal · Needs You', 'Native desktop notifications are active.');
      setTestNote(ok ? 'Sent native desktop test alert.' : 'Desktop notification blocked by OS settings.');
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setTestNote('Browser notifications are unavailable in this context.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      await sendDesktopOrWebNotification('Taksal · Needs You', 'Mobile/PWA approval alerts are enabled.');
      setTestNote('Approval alerts enabled — test notification sent.');
    } else {
      setTestNote(`Notification permission: ${perm}`);
    }
  };

  const matrix = info?.qrMatrix ?? [];
  const qrSize = matrix.length || 29;
  const pad = 2;
  const viewSize = qrSize + pad * 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 13.5, color: 'var(--ink)' }}>Remote &amp; Mobile Companion</strong>
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            Approve or steer live agents from your phone over LAN / Tailscale, or via Mistri MCP.
          </div>
        </div>
        <button
          type="button"
          className="tk-btn-secondary"
          disabled={loading}
          onClick={onRefresh}
          style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
        >
          {loading ? 'Scanning…' : 'Refresh Pairing'}
        </button>
      </div>

      {/* Pairing QR + Endpoints Card */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(124px, 134px) 1fr',
          gap: 12,
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: 'var(--raised)',
          alignItems: 'center',
        }}
      >
        <div className="tk-qr-paper">
          {matrix.length > 0 ? (
            <svg
              role="img"
              aria-label="Mobile pairing QR code"
              width="112"
              height="112"
              viewBox={`0 0 ${viewSize} ${viewSize}`}
              shapeRendering="crispEdges"
            >
              {matrix.map((row, r) =>
                row.split('').map((cell, c) =>
                  cell === '1' ? (
                    <rect key={`${r}-${c}`} x={c + pad} y={r + pad} width="1" height="1" fill="currentColor" />
                  ) : null,
                ),
              )}
            </svg>
          ) : (
            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Generating QR…</span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}>
            Mobile PWA Pairing Link
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {(info?.endpoints ?? []).map((ep) => (
              <div
                key={ep.url}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 6,
                  border: '1px solid var(--line)',
                  background: 'var(--surface)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{ep.label}</div>
                  <code
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ink)',
                      display: 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {ep.url}
                  </code>
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  onClick={() => copy(ep.url, ep.url)}
                >
                  {copiedKey === ep.url ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            CLI tip: <code>npx taksal remote --json</code> · LAN bind: <code>--host 0.0.0.0</code>
          </div>
        </div>
      </div>

      {/* Needs You Push / Desktop Notifications */}
      <div
        style={{
          padding: 12,
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: 'var(--raised)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>
            {desktopNative ? 'Native Desktop Alerts (Tauri v2)' : 'Mobile PWA & Browser Push Alerts'}
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {desktopNative
              ? 'Tray daemon polls Needs You approvals and supports ⌘⇧T summon + taksal:// deep links.'
              : `Get pinged immediately when an autonomous agent needs approval · Status: ${notifPerm}`}
          </span>
          {testNote && <span style={{ fontSize: 11, color: 'var(--status-good)' }}>{testNote}</span>}
        </div>
        <button
          type="button"
          className="tk-primary-cta"
          onClick={() => void requestNotifications()}
          style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
        >
          {desktopNative || notifPerm === 'granted' ? 'Send Test Alert' : 'Enable Push Alerts'}
        </button>
      </div>

      {/* Mistri $mcp Remote Control Plane Config */}
      <div
        style={{
          padding: 12,
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: 'var(--raised)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>Mistri $mcp Control Plane</strong>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={!info?.mcpConfigJson}
            onClick={() => info?.mcpConfigJson && copy('mcp', info.mcpConfigJson)}
          >
            {copiedKey === 'mcp' ? 'Copied JSON' : 'Copy MCP JSON'}
          </button>
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
          Drop into Claude Desktop, Cursor, or Windsurf to inspect sessions, approve requests, and trigger routines remotely.
        </span>
        <pre
          style={{
            margin: 0,
            padding: 8,
            borderRadius: 6,
            border: '1px solid var(--line)',
            background: 'var(--surface)',
            fontSize: 11,
            fontFamily: 'var(--mono)',
            overflow: 'auto',
          }}
        >
          {info?.mcpConfigJson ?? 'Loading MCP endpoint…'}
        </pre>
      </div>
    </div>
  );
}
