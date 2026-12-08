/**
 * Live-streaming observer card for watching concurrent sessions/sub-agents.
 * Fed directly by Mistri 1.5.1's multiplexed `page.useAgentStreams(ids)` hook
 * over a single SSE connection with frame-coalesced rAF batching.
 */
import { useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { formatTokens, summarizeApprovalPreview } from '../workbenchHelpers.ts';
import { statusDotColor, UiIcon, type LiveStreamSnapshot } from './uiPrimitives.tsx';

export interface ObservedSessionCardProps {
  readonly session: {
    readonly id: number;
    readonly parent_session_id: number | null;
    readonly title: string;
    readonly agent_role: string;
    readonly runtime_kind: string;
    readonly permission_mode: string;
    readonly status: string;
    readonly turns_count: number | null;
    readonly tokens_used: number | null;
    readonly model_override: string | null;
  };
  readonly stream: LiveStreamSnapshot;
  readonly attachedRepos: readonly string[];
  readonly workspaceBranch: string;
  readonly diffStats: { readonly files: number; readonly insertions: number; readonly deletions: number };
  readonly recentMessages: readonly {
    readonly id: number;
    readonly role: string;
    readonly content: string;
    readonly tool_name: string | null;
  }[];
  readonly latestTool?: {
    readonly tool_name: string;
    readonly label: string | null;
    readonly status: string;
    readonly duration_ms: number | null;
  };
  readonly pendingApprovals: readonly {
    readonly id: number;
    readonly tool_name: string;
    readonly command_preview: string;
    readonly risk_level: string;
  }[];
  readonly busy: boolean;
  readonly onFocus: () => void;
  readonly onUnwatch: () => void;
  readonly onRename: () => void;
  readonly onStop: () => void;
  readonly onApprove: (approvalId: number) => void;
  readonly onDeny: (approvalId: number) => void;
  readonly onSteer: (directive: string) => Promise<void>;
}

export function ObservedSessionCard({
  session,
  stream,
  attachedRepos,
  workspaceBranch,
  diffStats,
  recentMessages,
  latestTool,
  pendingApprovals,
  busy,
  onFocus,
  onUnwatch,
  onRename,
  onStop,
  onApprove,
  onDeny,
  onSteer,
}: ObservedSessionCardProps) {
  const [steerInput, setSteerInput] = useState('');

  const liveStreaming =
    stream.status === 'streaming' &&
    (Boolean(stream.text) || Boolean(stream.reasoning) || stream.toolCalls.length > 0);
  const latestMsgs = recentMessages.slice(-4);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        minHeight: 280,
        maxHeight: 430,
        overflow: 'hidden',
      }}
    >
      {/* Card header */}
      <div
        className="tk-chrome-rail"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 'var(--radius)',
              background: liveStreaming ? 'var(--status-info)' : statusDotColor(session.status),
              flexShrink: 0,
            }}
          />
          <strong
            style={{
              fontSize: 12.5,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={session.title}
          >
            {session.title}
          </strong>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)', flexShrink: 0 }}>
            {session.parent_session_id ? `sub · ${session.agent_role}` : session.agent_role}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={onRename} title="Rename session or sub-agent">
            Rename
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" style={{ color: 'var(--ink)', fontWeight: 500 }} onClick={onFocus}>
            Open
          </button>
          {session.status !== 'stopped' && (
            <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={onStop}>
              Stop
            </button>
          )}
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            style={{ padding: '3px 4px' }}
            onClick={onUnwatch}
            title="Unwatch"
            aria-label="Unwatch session"
          >
            <UiIcon name="close" size={12} />
          </button>
        </div>
      </div>

      {/* Telemetry & repo metadata row */}
      <div
        className="tk-num"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '4px 10px',
          borderBottom: '1px solid var(--line)',
          fontSize: 11,
          color: 'var(--ink-muted)',
          flexWrap: 'wrap',
        }}
      >
        <span>
          {attachedRepos.join(' + ')} · <code style={{ fontFamily: 'var(--mono)' }}>{workspaceBranch}</code>
        </span>
        <span>
          {liveStreaming ? 'LIVE STREAMING' : session.status} · +{diffStats.insertions}/-{diffStats.deletions} ({diffStats.files}f) ·{' '}
          {formatTokens(session.tokens_used)}
        </span>
      </div>

      {/* Pending approvals inside observer card */}
      {pendingApprovals.length > 0 && (
        <div
          className="tk-approval-banner"
          style={{
            padding: '6px 10px',
            borderBottom: '1px solid var(--line)',
            borderLeft: '2px solid var(--status-warning)',
            background: 'var(--raised)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {pendingApprovals.slice(0, 2).map((ap) => {
            const parsed = summarizeApprovalPreview(ap.tool_name, ap.command_preview);
            return (
              <div key={ap.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>Needs You:</strong> {parsed.summary}
                </span>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    disabled={busy}
                    onClick={() => onApprove(ap.id)}
                  >
                    Approve
                  </button>
                  <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={() => onDeny(ap.id)}>
                    Deny
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Live stream & recent transcript */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
        {liveStreaming && stream.text && (
          <div
            style={{
              padding: '6px 8px',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--accent)',
              background: 'color-mix(in srgb, var(--accent) 8%, var(--surface))',
              whiteSpace: 'pre-wrap',
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--accent)', marginBottom: 3 }}>LIVE OUTPUT</div>
            {stream.text.slice(-500)}
          </div>
        )}
        {latestTool && (
          <div className="tk-num" style={{ fontSize: 11, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
            Latest tool: {latestTool.tool_name} — {latestTool.label || latestTool.status} ({latestTool.duration_ms ?? 0}ms)
          </div>
        )}
        {latestMsgs.length === 0 ? (
          <div style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>No messages yet — watching for activity…</div>
        ) : (
          latestMsgs.slice(-4).map((m) => (
            <div
              key={m.id}
              style={{
                padding: '5px 8px',
                borderRadius: 'var(--radius)',
                background: m.role === 'user' ? 'var(--surface)' : 'transparent',
                border: '1px solid var(--line)',
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                {m.role}
                {m.tool_name ? ` · ${m.tool_name}` : ''}
              </div>
              <div style={{ marginTop: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.content.slice(0, 260)}
                {m.content.length > 260 ? '…' : ''}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Inline mid-flight steer bar */}
      {session.status !== 'stopped' && (
        <form
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 8px',
            borderTop: '1px solid var(--line)',
            background: 'var(--surface)',
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const val = steerInput.trim();
            if (val.length < 3) return;
            void onSteer(val).then(() => setSteerInput(''));
          }}
        >
          <div className="tk-compact-field" style={{ flex: 1 }}>
            <TextField
              label={`Steer ${session.title}`}
              labelHidden
              value={steerInput}
              onValueChange={setSteerInput}
              placeholder={`Steer "${session.title}" mid-flight…`}
            />
          </div>
          <button
            type="submit"
            className="tk-ghost tk-ghost-sm"
            style={{ fontWeight: 600 }}
            disabled={busy || steerInput.trim().length < 3}
          >
            Steer
          </button>
        </form>
      )}
    </div>
  );
}
