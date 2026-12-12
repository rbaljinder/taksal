/**
 * Agent Mesh Mailbox, Advisory Hotspot File Leases & Sequential Merge Queue Panel
 * (`pages/workbench/ClusterMeshPanel.tsx`).
 *
 * Wave 61: Surfaces `.taksal/locks.json`, `.taksal/mailbox.json`, and
 * `.taksal/merge-queue.json` inside Live Cluster Studio so operators and parallel
 * agents can coordinate shared hotspot files, exchange typed contract updates, and
 * run sequential conflict/test-gated branch merges.
 */
import { useState } from 'react';
import { Select, TextArea, TextField } from '@mistriwork/mistri/ui';

export interface MeshLeaseUiItem {
  readonly filePath: string;
  readonly sessionId: number;
  readonly agentLabel: string;
  readonly branch: string;
  readonly reason: string;
  readonly acquiredAt: string;
  readonly expiresAt: string;
}

export interface MeshMailboxUiItem {
  readonly id: string;
  readonly fromSessionId: number;
  readonly fromLabel: string;
  readonly toSessionId: number | 'all';
  readonly kind: 'contract_update' | 'lease_request' | 'handoff' | 'review_note' | 'info';
  readonly subject: string;
  readonly body: string;
  readonly files: readonly string[];
  readonly readBy: readonly number[];
  readonly createdAt: string;
}

export interface MeshMergeQueueUiItem {
  readonly id: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly title: string;
  readonly runTests: boolean;
  readonly status: 'queued' | 'ready' | 'conflict' | 'merged' | 'test_failed';
  readonly conflictFiles: readonly string[];
  readonly summary?: string;
}

export interface LivingSpecUiState {
  readonly title: string;
  readonly goal: string;
  readonly contracts: readonly string[];
  readonly checklist: readonly { readonly id: string; readonly text: string; readonly done: boolean; readonly owner?: string }[];
  readonly updatedAt?: string;
}

export interface ClusterMeshState {
  readonly leases: readonly MeshLeaseUiItem[];
  readonly mailbox: readonly MeshMailboxUiItem[];
  readonly mergeQueue: readonly MeshMergeQueueUiItem[];
  readonly lastMessage?: string | null;
}

export interface ClusterMeshPanelProps {
  readonly repoName: string;
  readonly activeSessions: readonly { readonly id: number; readonly title: string; readonly branch: string }[];
  readonly mesh: ClusterMeshState;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onClaimLease: (input: {
    readonly filePath: string;
    readonly sessionId: number;
    readonly agentLabel: string;
    readonly branch: string;
    readonly reason: string;
  }) => void;
  readonly onReleaseLease: (filePath: string) => void;
  readonly onSendMessage: (input: {
    readonly fromSessionId: number;
    readonly toSessionId: string;
    readonly kind: MeshMailboxUiItem['kind'];
    readonly subject: string;
    readonly body: string;
    readonly filesCsv: string;
  }) => void;
  readonly onEnqueueMerge: (input: { readonly branch: string; readonly baseBranch: string; readonly runTests: boolean }) => void;
  readonly onRemoveMerge: (mergeId: string) => void;
  readonly onRunMergeQueue: (dryRun: boolean) => void;
  readonly livingSpec?: LivingSpecUiState | null;
  readonly onSaveLivingSpec?: (input: { readonly title: string; readonly goal: string }) => void;
  readonly onAddSpecContract?: (contract: string) => void;
  readonly onAddSpecCheck?: (text: string) => void;
  readonly onToggleSpecCheck?: (itemId: string, done: boolean) => void;
}

export function ClusterMeshPanel({
  repoName,
  activeSessions,
  mesh,
  busy,
  onRefresh,
  onClaimLease,
  onReleaseLease,
  onSendMessage,
  onEnqueueMerge,
  onRemoveMerge,
  onRunMergeQueue,
  livingSpec,
  onSaveLivingSpec,
  onAddSpecContract,
  onAddSpecCheck,
  onToggleSpecCheck,
}: ClusterMeshPanelProps) {
  const [leasePath, setLeasePath] = useState('');
  const [leaseReason, setLeaseReason] = useState('');
  const [leaseSessionId, setLeaseSessionId] = useState<number>(activeSessions[0]?.id ?? 1);

  const [msgTarget, setMsgTarget] = useState<string>('all');
  const [msgKind, setMsgKind] = useState<MeshMailboxUiItem['kind']>('contract_update');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgFiles, setMsgFiles] = useState('');

  const [mergeBranch, setMergeBranch] = useState(activeSessions[0]?.branch ?? '');
  const [mergeBase, setMergeBase] = useState('main');
  const [mergeRunTests, setMergeRunTests] = useState(true);

  const [specGoalDraft, setSpecGoalDraft] = useState('');
  const [specContractDraft, setSpecContractDraft] = useState('');
  const [specCheckDraft, setSpecCheckDraft] = useState('');

  const selectedLeaseSession =
    activeSessions.find((s) => s.id === leaseSessionId) ?? activeSessions[0];
  const specDoneCount = (livingSpec?.checklist ?? []).filter((c) => c.done).length;

  const specTotalCount = livingSpec?.checklist.length ?? 0;

  return (
    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
            Agent Mesh Coordination · {repoName}
          </strong>
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
            Living Shared Spec (<code>.taksal/spec.md</code>), advisory hotspot leases (<code>.taksal/locks.json</code>), peer mailbox &amp; sequential verified merge queue
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {mesh.lastMessage && (
            <span style={{ fontSize: 11, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
              {mesh.lastMessage}
            </span>
          )}
          <button type="button" className="tk-btn-secondary" style={{ fontSize: 11.5, height: 26 }} disabled={busy} onClick={onRefresh}>
            Refresh Mesh
          </button>
        </div>
      </div>

      {/* Wave 65 + Wave 71: Living Shared Spec (.taksal/spec.md) */}
      {(livingSpec || onSaveLivingSpec) && (
        <section
          style={{
            border: '1px solid var(--line)',
            borderRadius: 10,
            background: 'var(--surface)',
            overflow: 'hidden',
          }}
        >
          <div
            className="tk-chrome-rail"
            style={{
              padding: '10px 16px',
              borderBottom: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
              <strong style={{ fontSize: 12.5 }}>{livingSpec?.title || 'Living Shared Spec'}</strong>
              <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                .taksal/spec.md
              </span>
              {livingSpec?.goal && (
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>· {livingSpec.goal}</span>
              )}
            </div>
            <span
              className="tk-badge tk-num"
              style={{
                fontSize: 10.5,
                fontFamily: 'var(--mono)',
                color: specTotalCount > 0 && specDoneCount === specTotalCount ? 'var(--status-good)' : 'var(--ink-muted)',
                background:
                  specTotalCount > 0 && specDoneCount === specTotalCount
                    ? 'color-mix(in srgb, var(--status-good) 12%, var(--surface))'
                    : 'var(--surface)',
                borderColor:
                  specTotalCount > 0 && specDoneCount === specTotalCount
                    ? 'color-mix(in srgb, var(--status-good) 35%, var(--line))'
                    : 'var(--line)',
              }}
            >
              {specDoneCount}/{specTotalCount} done
            </span>
          </div>

          <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>
                  Shared Contracts ({livingSpec?.contracts.length ?? 0})
                </div>
                {(livingSpec?.contracts ?? []).map((c, idx) => (
                  <div
                    key={`${idx}-${c.slice(0, 20)}`}
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11,
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                    }}
                  >
                    {c}
                  </div>
                ))}
                {onAddSpecContract && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div className="tk-compact-field" style={{ flex: 1 }}>
                      <TextField
                        label="Add shared contract"
                        labelHidden
                        value={specContractDraft}
                        onValueChange={setSpecContractDraft}
                        placeholder="Add API/type contract (e.g. POST /api/orders -> OrderDto)"
                      />
                    </div>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ fontSize: 11, height: 26 }}
                      disabled={busy || !specContractDraft.trim()}
                      onClick={() => {
                        onAddSpecContract(specContractDraft.trim());
                        setSpecContractDraft('');
                      }}
                    >
                      + Contract
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>
                  Acceptance Checklist ({specDoneCount}/{specTotalCount})
                </div>
                {(livingSpec?.checklist ?? []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: 11.5,
                      color: item.done ? 'var(--ink-muted)' : 'var(--ink)',
                      textDecoration: item.done ? 'line-through' : 'none',
                    }}
                    onClick={() => onToggleSpecCheck?.(item.id, !item.done)}
                  >
                    <span>
                      {item.done ? '✓' : '○'} {item.text}
                    </span>
                    {item.owner && (
                      <span style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>{item.owner}</span>
                    )}
                  </button>
                ))}
                {onAddSpecCheck && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div className="tk-compact-field" style={{ flex: 1 }}>
                      <TextField
                        label="Add checklist item"
                        labelHidden
                        value={specCheckDraft}
                        onValueChange={setSpecCheckDraft}
                        placeholder="Add acceptance check (synced to parallel agents)…"
                      />
                    </div>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ fontSize: 11, height: 26 }}
                      disabled={busy || !specCheckDraft.trim()}
                      onClick={() => {
                        onAddSpecCheck(specCheckDraft.trim());
                        setSpecCheckDraft('');
                      }}
                    >
                      + Check
                    </button>
                  </div>
                )}
              </div>
            </div>

            {onSaveLivingSpec && !livingSpec?.goal && (
              <div style={{ display: 'flex', gap: 6, paddingTop: 2 }}>
                <div className="tk-compact-field" style={{ flex: 1 }}>
                  <TextField
                    label="Shared spec goal"
                    labelHidden
                    value={specGoalDraft}
                    onValueChange={setSpecGoalDraft}
                    placeholder="Set shared sprint/feature goal for all parallel agents…"
                  />
                </div>
                <button
                  type="button"
                  className="tk-btn-secondary"
                  style={{ fontSize: 11, height: 26 }}
                  disabled={busy || !specGoalDraft.trim()}
                  onClick={() => {
                    onSaveLivingSpec({ title: `${repoName} Living Spec`, goal: specGoalDraft.trim() });
                    setSpecGoalDraft('');
                  }}
                >
                  Save Goal
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Calm 3-column hairline-divided grid (eliminates nested double-box chrome) */}
      <div className="tk-mesh-cols">
        {/* 1. Advisory Hotspot File Leases */}
        <section className="tk-mesh-col">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Hotspot File Leases</strong>
            <span
              className="tk-badge tk-num"
              style={{
                fontSize: 10,
                fontFamily: 'var(--mono)',
                color: mesh.leases.length > 0 ? 'var(--status-warning)' : 'var(--ink-muted)',
              }}
            >
              {mesh.leases.length} active
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10, borderRadius: 8, background: 'var(--raised)', border: '1px solid var(--line)' }}>
            <TextField
              label="Hotspot file path"
              value={leasePath}
              onValueChange={setLeasePath}
              placeholder="e.g. app.ts or commands.ts"
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
              <TextField
                label="Reason"
                value={leaseReason}
                onValueChange={setLeaseReason}
                placeholder="Registering route..."
              />
              <Select
                label="Holder session"
                value={String(selectedLeaseSession?.id ?? leaseSessionId)}
                onValueChange={(v) => setLeaseSessionId(Number(v))}
                options={
                  activeSessions.length > 0
                    ? activeSessions.map((s) => ({
                        value: String(s.id),
                        label: `#${s.id} · ${s.title.slice(0, 26)}`,
                      }))
                    : [{ value: '1', label: 'Session #1' }]
                }
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="tk-primary-cta"
                style={{ fontSize: 11, height: 26 }}
                disabled={busy || !leasePath.trim()}
                onClick={() => {
                  const sid = selectedLeaseSession?.id ?? leaseSessionId;
                  onClaimLease({
                    filePath: leasePath.trim(),
                    sessionId: sid,
                    agentLabel: selectedLeaseSession ? selectedLeaseSession.title.slice(0, 32) : `session-${sid}`,
                    branch: selectedLeaseSession?.branch ?? 'worktree',
                    reason: leaseReason.trim() || 'Coordinated hotspot edit',
                  });
                  setLeasePath('');
                  setLeaseReason('');
                }}
              >
                Claim Lease
              </button>
            </div>
          </div>

          {mesh.leases.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '6px 2px', lineHeight: 1.45 }}>
              No active file leases. Agents can also call <code>claim_file_lease</code> automatically before editing registries.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {mesh.leases.map((l) => (
                <div
                  key={l.filePath}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid color-mix(in srgb, var(--status-warning) 38%, var(--line))',
                    background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: 'var(--status-warning)',
                          flexShrink: 0,
                        }}
                      />
                      <code style={{ fontSize: 11.5, fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--ink)' }}>
                        {l.filePath}
                      </code>
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      #{l.sessionId} · {l.agentLabel} ({l.branch}) · {l.reason}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ fontSize: 10.5, flexShrink: 0 }}
                    disabled={busy}
                    onClick={() => onReleaseLease(l.filePath)}
                  >
                    Release
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 2. Peer-to-Peer Agent Mailbox */}
        <section className="tk-mesh-col">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Peer Agent Mailbox</strong>
            <span className="tk-badge tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
              {mesh.mailbox.length} msgs
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10, borderRadius: 8, background: 'var(--raised)', border: '1px solid var(--line)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
              <Select
                label="Recipient"
                value={msgTarget}
                onValueChange={setMsgTarget}
                options={[
                  { value: 'all', label: 'Broadcast to All Agents' },
                  ...activeSessions.map((s) => ({
                    value: String(s.id),
                    label: `Session #${s.id} · ${s.title.slice(0, 24)}`,
                  })),
                ]}
              />
              <Select
                label="Message kind"
                value={msgKind}
                onValueChange={(v) => setMsgKind(v as MeshMailboxUiItem['kind'])}
                options={[
                  { value: 'contract_update', label: 'contract_update' },
                  { value: 'lease_request', label: 'lease_request' },
                  { value: 'handoff', label: 'handoff' },
                  { value: 'review_note', label: 'review_note' },
                  { value: 'info', label: 'info' },
                ]}
              />
            </div>
            <TextField
              label="Subject"
              value={msgSubject}
              onValueChange={setMsgSubject}
              placeholder="Updated UserDTO response shape"
            />
            <TextArea
              label="Message body"
              rows={2}
              value={msgBody}
              onValueChange={setMsgBody}
              placeholder="Share updated API types, schema fields, or handoff notes…"
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <div className="tk-compact-field" style={{ flex: 1, minWidth: 0 }}>
                <TextField
                  label="Related files (optional)"
                  labelHidden
                  value={msgFiles}
                  onValueChange={setMsgFiles}
                  placeholder="Files (comma-separated)..."
                />
              </div>
              <button
                type="button"
                className="tk-primary-cta"
                style={{ fontSize: 11, height: 26 }}
                disabled={busy || !msgSubject.trim() || !msgBody.trim()}
                onClick={() => {
                  onSendMessage({
                    fromSessionId: activeSessions[0]?.id ?? 0,
                    toSessionId: msgTarget,
                    kind: msgKind,
                    subject: msgSubject.trim(),
                    body: msgBody.trim(),
                    filesCsv: msgFiles.trim(),
                  });
                  setMsgSubject('');
                  setMsgBody('');
                  setMsgFiles('');
                }}
              >
                Send
              </button>
            </div>
          </div>

          {mesh.mailbox.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '6px 2px', lineHeight: 1.45 }}>
              No peer messages yet. Unread messages are auto-injected into target sessions on their next turn.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflow: 'auto' }}>
              {mesh.mailbox.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--line)',
                    background: 'var(--surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className="tk-badge" style={{ fontSize: 9.5, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                        {m.kind}
                      </span>
                      <strong style={{ fontSize: 11.5 }}>{m.subject}</strong>
                    </div>
                    <span style={{ fontSize: 10, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                      {m.fromLabel} → {m.toSessionId === 'all' ? 'all' : `#${m.toSessionId}`}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.38 }}>{m.body}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Sequential Verified Merge Queue */}
        <section className="tk-mesh-col">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 12.5 }}>Sequential Merge Queue</strong>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontSize: 10.5 }}
                disabled={busy || mesh.mergeQueue.length === 0}
                onClick={() => onRunMergeQueue(true)}
                title="Probe every queued branch with git merge-tree without touching HEAD"
              >
                Dry-Run Probe
              </button>
              <button
                type="button"
                className="tk-primary-cta"
                style={{ fontSize: 11, height: 24, padding: '0 8px' }}
                disabled={busy || mesh.mergeQueue.length === 0}
                onClick={() => onRunMergeQueue(false)}
                title="Sequentially merge clean branches into base and roll back if tests fail"
              >
                Run Queue ▶
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10, borderRadius: 8, background: 'var(--raised)', border: '1px solid var(--line)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 0.7fr)', gap: 6 }}>
              <TextField
                label="Feature branch"
                value={mergeBranch}
                onValueChange={setMergeBranch}
                placeholder="feat/my-branch"
              />
              <TextField
                label="Base branch"
                value={mergeBase}
                onValueChange={setMergeBase}
                placeholder="main"
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={mergeRunTests ? 'true' : undefined}
                onClick={() => setMergeRunTests((v) => !v)}
              >
                <span
                  className="tk-dot"
                  style={{ background: mergeRunTests ? 'var(--status-good)' : 'var(--line-strong)' }}
                />
                Test Gate: {mergeRunTests ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11, height: 26 }}
                disabled={busy || !mergeBranch.trim()}
                onClick={() => {
                  onEnqueueMerge({
                    branch: mergeBranch.trim(),
                    baseBranch: mergeBase.trim() || 'main',
                    runTests: mergeRunTests,
                  });
                  setMergeBranch('');
                }}
              >
                + Enqueue Branch
              </button>
            </div>
          </div>

          {mesh.mergeQueue.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '6px 2px', lineHeight: 1.45 }}>
              Queue completed worktree branches to verify conflict-free sequential merges with automatic test rollback.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {mesh.mergeQueue.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--line)',
                    background: 'var(--surface)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className="tk-badge"
                        style={{
                          fontSize: 9.5,
                          fontFamily: 'var(--mono)',
                          color:
                            item.status === 'merged' || item.status === 'ready'
                              ? 'var(--status-good)'
                              : item.status === 'conflict' || item.status === 'test_failed'
                                ? 'var(--status-critical)'
                                : 'var(--ink-muted)',
                        }}
                      >
                        {item.status}
                      </span>
                      <code style={{ fontSize: 11, fontFamily: 'var(--mono)' }}>
                        {item.branch} → {item.baseBranch}
                      </code>
                    </div>
                    {item.summary && (
                      <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 3 }}>{item.summary}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ fontSize: 10.5, flexShrink: 0 }}
                    disabled={busy}
                    onClick={() => onRemoveMerge(item.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
