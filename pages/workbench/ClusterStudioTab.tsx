/**
 * Live Cluster Studio Tab (`pages/workbench/ClusterStudioTab.tsx`).
 *
 * Extracted from `pages/workbench.page.tsx` in Wave 36 to keep the main
 * workbench page modular while preserving Isometric Forge, Execution Stream,
 * and multiplexed ObservedSessionCard views.
 */
import { extractPatchFromDiffSummary, splitUnifiedPatchByFile } from '../workbenchHelpers.ts';
import {
  ClusterMeshPanel,
  type ClusterMeshState,
  type LivingSpecUiState,
  type MeshMailboxUiItem,
} from './ClusterMeshPanel.tsx';
import {
  detectFleetFileOverlaps,
  FleetClusterView,
  type FleetClusterMode,
  type FleetSessionNode,
} from './FleetClusterView.tsx';
import { ObservedSessionCard } from './ObservedSessionCard.tsx';
import {
  SwarmConductorPanel,
  type DurableWorkflowSnapshotUi,
  type SwarmExecutionReportUi,
} from './SwarmConductorPanel.tsx';
import {
  EMPTY_LIVE_STREAM_SNAPSHOT,
  UiIcon,
  type LiveStreamSnapshot,
} from './uiPrimitives.tsx';

export type ObserveViewMode = 'split' | 'forge' | 'stream' | 'cards' | 'mesh' | 'swarm';

export interface ClusterStudioSessionItem {
  readonly id: number;
  readonly parent_session_id: number | null;
  readonly title: string;
  readonly agent_role: string;
  readonly runtime_kind: string;
  readonly permission_mode: string;
  readonly model_override: string | null;
  readonly status: string;
  readonly turns_count: number | null;
  readonly tokens_used: number | null;
  readonly estimated_cost_usd: number | null;
  readonly archived: boolean;
}

export interface ClusterStudioAttachedWorkspace {
  readonly repositoryId: number;
  readonly workspaceId: number;
  readonly shortLabel: string;
  readonly branch: string;
  readonly diffSummary: string | null;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
}

export interface ClusterStudioMessageItem {
  readonly id: number;
  readonly role: string;
  readonly content: string;
  readonly tool_name: string | null;
}

export interface ClusterStudioToolItem {
  readonly id: number;
  readonly session_id: number;
  readonly tool_name: string;
  readonly label: string | null;
  readonly status: string;
  readonly duration_ms: number | null;
  readonly created_at: string | number | Date;
}

export interface ClusterStudioApprovalItem {
  readonly id: number;
  readonly session_id: number;
  readonly tool_name: string;
  readonly command_preview: string;
  readonly risk_level: string;
}

export interface ClusterStudioProcessItem {
  readonly id: number;
  readonly session_id: number;
  readonly kind: string;
  readonly name: string;
  readonly port: number | null;
  readonly status: string;
}

export function ClusterStudioTab<TSession extends ClusterStudioSessionItem>({
  observeViewMode,
  onChangeViewMode,
  themeMode,
  busy,
  sessionList,
  observedSessions,
  observedStreamsStatus,
  observedStreamsMap,
  attachedBySession,
  messagesBySession,
  toolsBySession,
  latestToolBySession,
  pendingApprovalList,
  processesBySession,
  onToggleWatchSession,
  onApprove,
  onDeny,
  onSteer,
  onOpenDiff,
  onOpenChat,
  onFocusSession,
  onRenameSession,
  onStopSession,
  repoName = 'Repository',
  mesh,
  onRefreshMesh,
  onClaimLease,
  onReleaseLease,
  onSendMeshMessage,
  onEnqueueMerge,
  onRemoveMerge,
  onRunMergeQueue,
  livingSpec,
  onSaveLivingSpec,
  onAddSpecContract,
  onAddSpecCheck,
  onToggleSpecCheck,
  swarmReport,
  swarmRunning = false,
  workflowsSnapshot,
  workflowsLoading = false,
  onLaunchSwarm,
  onRefreshWorkflows,
  onWorkflowMaintenance,
}: {
  readonly observeViewMode: ObserveViewMode;
  readonly onChangeViewMode: (mode: ObserveViewMode) => void;
  readonly themeMode: 'dark' | 'light';
  readonly busy: boolean;
  readonly sessionList: readonly TSession[];
  readonly observedSessions: readonly TSession[];
  readonly observedStreamsStatus: string;
  readonly observedStreamsMap: Readonly<Record<string, LiveStreamSnapshot | undefined>>;
  readonly attachedBySession: ReadonlyMap<number, readonly ClusterStudioAttachedWorkspace[]>;
  readonly messagesBySession: ReadonlyMap<number, readonly ClusterStudioMessageItem[]>;
  readonly toolsBySession: ReadonlyMap<number, readonly ClusterStudioToolItem[]>;
  readonly latestToolBySession: ReadonlyMap<number, ClusterStudioToolItem>;
  readonly pendingApprovalList: readonly ClusterStudioApprovalItem[];
  readonly processesBySession: ReadonlyMap<number, readonly ClusterStudioProcessItem[]>;
  readonly onToggleWatchSession: (sessionId: number) => void;
  readonly onApprove: (approvalId: number, note: string) => void;
  readonly onDeny: (approvalId: number, note: string) => void;
  readonly onSteer: (sessionId: number, directive: string) => Promise<void> | void;
  readonly onOpenDiff: (sessionId: number) => void;
  readonly onOpenChat: (sessionId: number) => void;
  readonly onFocusSession: (sessionId: number) => void;
  readonly onRenameSession: (session: TSession) => void;
  readonly onStopSession: (sessionId: number) => void;
  readonly repoName?: string;
  readonly mesh?: ClusterMeshState;
  readonly onRefreshMesh?: () => void;
  readonly onClaimLease?: (input: {
    readonly filePath: string;
    readonly sessionId: number;
    readonly agentLabel: string;
    readonly branch: string;
    readonly reason: string;
  }) => void;
  readonly onReleaseLease?: (filePath: string) => void;
  readonly onSendMeshMessage?: (input: {
    readonly fromSessionId: number;
    readonly toSessionId: string;
    readonly kind: MeshMailboxUiItem['kind'];
    readonly subject: string;
    readonly body: string;
    readonly filesCsv: string;
  }) => void;
  readonly onEnqueueMerge?: (input: { readonly branch: string; readonly baseBranch: string; readonly runTests: boolean }) => void;
  readonly onRemoveMerge?: (mergeId: string) => void;
  readonly onRunMergeQueue?: (dryRun: boolean) => void;
  readonly livingSpec?: LivingSpecUiState | null;
  readonly onSaveLivingSpec?: (input: { readonly title: string; readonly goal: string }) => void;
  readonly onAddSpecContract?: (contract: string) => void;
  readonly onAddSpecCheck?: (text: string) => void;
  readonly onToggleSpecCheck?: (itemId: string, done: boolean) => void;
  readonly swarmReport?: SwarmExecutionReportUi | null;
  readonly swarmRunning?: boolean;
  readonly workflowsSnapshot?: DurableWorkflowSnapshotUi | null;
  readonly workflowsLoading?: boolean;
  readonly onLaunchSwarm?: (input: { goal: string; parallelCoders: 2 | 3; mode: 'plan' | 'live_worktree'; dispatchTurns?: boolean }) => void;
  readonly onRefreshWorkflows?: () => void;
  readonly onWorkflowMaintenance?: (input: {
    readonly action: 'prune' | 'cancel' | 'retry' | 'redrive_job';
    readonly targetId?: string;
    readonly olderThanDays?: number;
  }) => void;
}) {
  const activeSessions = sessionList.filter((s) => !s.archived);
  const count = (status: string) => activeSessions.filter(s => s.status === status).length;
  const waiting = activeSessions.filter(s => pendingApprovalList.some(a => a.session_id === s.id) || s.status === 'waiting' || s.status === 'awaiting_approval');
  const fleet = activeSessions.map((s): FleetSessionNode => {
    const att = attachedBySession.get(s.id) ?? [];
    const primary = att[0];
    const msgs = messagesBySession.get(s.id) ?? [];
    const lastMsg = msgs[msgs.length - 1];
    const modifiedFiles = att.flatMap((a) => {
      const raw = extractPatchFromDiffSummary(a.diffSummary);
      const sliced = splitUnifiedPatchByFile(raw);
      return sliced.map((fp) => ({
        repoId: a.repositoryId,
        repoLabel: a.shortLabel,
        workspaceId: a.workspaceId,
        path: fp.path,
      }));
    });
    return {
      id: s.id,
      parent_session_id: s.parent_session_id,
      title: s.title,
      agent_role: s.agent_role,
      model_override: s.model_override,
      status: s.status,
      tokens_used: s.tokens_used,
      estimated_cost_usd: s.estimated_cost_usd,
      branch: primary?.branch ?? 'main',
      repos: att.map((a) => a.shortLabel),
      filesChanged: att.reduce((acc, a) => acc + a.filesChanged, 0),
      insertions: att.reduce((acc, a) => acc + a.insertions, 0),
      deletions: att.reduce((acc, a) => acc + a.deletions, 0),
      modifiedFiles,
      stream: observedStreamsMap[String(s.id)] ?? EMPTY_LIVE_STREAM_SNAPSHOT,
      tools: (toolsBySession.get(s.id) ?? []).map((t) => ({
        id: t.id,
        session_id: t.session_id,
        tool_name: t.tool_name,
        label: t.label,
        status: t.status,
        duration_ms: t.duration_ms,
        created_at: String(t.created_at),
      })),
      pendingApprovals: pendingApprovalList
        .filter((a) => a.session_id === s.id)
        .map((a) => ({
          id: a.id,
          session_id: a.session_id,
          tool_name: a.tool_name,
          command_preview: a.command_preview,
          risk_level: a.risk_level,
        })),
      processes: (processesBySession.get(s.id) ?? []).map((p) => ({
        id: p.id,
        session_id: p.session_id,
        kind: p.kind,
        name: p.name,
        port: p.port,
        status: p.status,
      })),
      lastMessagePreview: lastMsg
        ? `${lastMsg.role}: ${lastMsg.content.replace(/\s+/g, ' ').slice(0, 120)}`
        : null,
    };
  });
  const overlaps = detectFleetFileOverlaps(fleet);
  const failedCount = activeSessions.filter((s) => s.status === 'failed').length;
  const totalTokens = activeSessions.reduce((acc, s) => acc + (s.tokens_used ?? 0), 0);
  const totalCostUsd = activeSessions.reduce((acc, s) => acc + (s.estimated_cost_usd ?? 0), 0);
  const formattedTok =
    totalTokens >= 1000 ? `${(totalTokens / 1000).toFixed(1)}k tok` : `${totalTokens} tok`;

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '0 0 14px', display: 'flex', flexDirection: 'column', gap: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          flexShrink: 0,
          padding: '0 18px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--surface)',
          minHeight: 42,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.015em', color: 'var(--ink)' }}>
            Live Cluster Studio
          </strong>
          <div className="tk-underline-tabs">
            {(
              [
                ['split', 'Forge + Stream'],
                ['forge', 'Isometric Forge'],
                ['stream', 'Execution Stream'],
                ['cards', `Cards (${observedSessions.length})`],
                [
                  'mesh',
                  `Mesh & Locks${mesh && (mesh.leases.length + mesh.mailbox.length + mesh.mergeQueue.length) > 0 ? ` (${mesh.leases.length + mesh.mailbox.length})` : ''}`,
                ],
                ['swarm', 'Swarm Conductor'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="tk-underline-tab"
                data-active={observeViewMode === id ? 'true' : undefined}
                onClick={() => onChangeViewMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="tk-num" style={{ fontSize: 11.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
            {count('running') + count('busy')} running · {waiting.length} waiting · {failedCount} failed · {count('completed')} completed · {observedStreamsStatus}
          </span>
          <span
            className="tk-num"
            style={{
              fontSize: 11.5,
              fontFamily: 'var(--mono)',
              color: 'var(--ink)',
              padding: '3px 9px',
              borderRadius: 6,
              border: '1px solid var(--line)',
              background: 'var(--raised)',
            }}
          >
            {formattedTok} · ${totalCostUsd.toFixed(2)}
          </span>
          {observeViewMode === 'cards' && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {activeSessions
                .filter((s) => !observedSessions.some((o) => o.id === s.id))
                .slice(0, 4)
                .map((s) => (
                  <button key={s.id} type="button" className="tk-ghost tk-ghost-sm" onClick={() => onToggleWatchSession(s.id)}>
                    <UiIcon name="plus" size={11} />
                    <span>Watch {s.title.slice(0, 22)}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {observeViewMode === 'swarm' ? (
        <SwarmConductorPanel
          repoName={repoName}
          running={swarmRunning}
          report={swarmReport ?? null}
          workflowsSnapshot={workflowsSnapshot ?? null}
          workflowsLoading={workflowsLoading}
          onLaunchSwarm={(input) => onLaunchSwarm?.(input)}
          onOpenSession={(sid) => onFocusSession(sid)}
          onRunMergeQueue={(dryRun) => onRunMergeQueue?.(dryRun)}
          onRefreshWorkflows={() => onRefreshWorkflows?.()}
          onWorkflowMaintenance={(input) => onWorkflowMaintenance?.(input)}
          onOpenMeshTab={() => {
            onRefreshMesh?.();
            onChangeViewMode('mesh');
          }}
        />
      ) : observeViewMode === 'mesh' ? (
        <ClusterMeshPanel
          repoName={repoName}
          activeSessions={activeSessions.map((s) => {
            const primary = (attachedBySession.get(s.id) ?? [])[0];
            return { id: s.id, title: s.title, branch: primary?.branch ?? 'main' };
          })}
          mesh={mesh ?? { leases: [], mailbox: [], mergeQueue: [] }}
          busy={busy}
          onRefresh={() => onRefreshMesh?.()}
          onClaimLease={(input) => onClaimLease?.(input)}
          onReleaseLease={(fp) => onReleaseLease?.(fp)}
          onSendMessage={(input) => onSendMeshMessage?.(input)}
          onEnqueueMerge={(input) => onEnqueueMerge?.(input)}
          onRemoveMerge={(id) => onRemoveMerge?.(id)}
          onRunMergeQueue={(dryRun) => onRunMergeQueue?.(dryRun)}
          livingSpec={livingSpec}
          onSaveLivingSpec={onSaveLivingSpec}
          onAddSpecContract={onAddSpecContract}
          onAddSpecCheck={onAddSpecCheck}
          onToggleSpecCheck={onToggleSpecCheck}
        />
      ) : observeViewMode !== 'cards' ? (
        <div className="tk-cluster-stage">
        <FleetClusterView
          mode={observeViewMode as FleetClusterMode}
          themeMode={themeMode}
          busy={busy}
          sessions={fleet}
          onApprove={(id) => onApprove(id, 'Approved in Cluster Studio')}
          onDeny={(id) => onDeny(id, 'Denied in Cluster Studio')}
          onSteer={(sessionId, directive) => void onSteer(sessionId, directive)}
          onOpenDiff={onOpenDiff}
          onOpenChat={onOpenChat}
        />
        <aside className="tk-attention" aria-label="Needs you">
          <strong>Needs you</strong>
          {waiting.map(session => <button key={session.id} className="tk-ghost" type="button"
            onClick={() => onOpenChat(session.id)}>Review request · {session.title}</button>)}
          {activeSessions.filter(s => s.status === 'failed').map(session => <button type="button" key={session.id}
            className="tk-ghost" onClick={() => onOpenChat(session.id)}>Failed · {session.title}</button>)}
          {overlaps.map(overlap => <div key={overlap.key}>
            <strong>Conflict · {overlap.files.join(', ')}</strong>
            {activeSessions.filter(s => s.id === overlap.sessionAId || s.id === overlap.sessionBId).map(session =>
              <button type="button" className="tk-ghost" key={session.id} onClick={() => onOpenDiff(session.id)}>
                Review #{session.id} · {session.title}
              </button>)}
          </div>)}
          {!waiting.length && !failedCount && !overlaps.length && <span>No requests or conflicts</span>}
        </aside>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              observedSessions.length <= 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
            gap: 14,
          }}
        >
          {observedSessions.map((obs) => {
            const att = attachedBySession.get(obs.id) ?? [];
            const primary = att[0];
            return (
              <ObservedSessionCard
                key={obs.id}
                session={obs}
                stream={observedStreamsMap[String(obs.id)] ?? EMPTY_LIVE_STREAM_SNAPSHOT}
                attachedRepos={att.map((a) => a.shortLabel)}
                workspaceBranch={primary?.branch ?? 'main'}
                diffStats={{
                  files: att.reduce((acc, a) => acc + a.filesChanged, 0),
                  insertions: att.reduce((acc, a) => acc + a.insertions, 0),
                  deletions: att.reduce((acc, a) => acc + a.deletions, 0),
                }}
                recentMessages={messagesBySession.get(obs.id) ?? []}
                latestTool={latestToolBySession.get(obs.id)}
                pendingApprovals={pendingApprovalList.filter((a) => a.session_id === obs.id)}
                busy={busy}
                onFocus={() => onFocusSession(obs.id)}
                onUnwatch={() => onToggleWatchSession(obs.id)}
                onRename={() => onRenameSession(obs)}
                onStop={() => onStopSession(obs.id)}
                onApprove={(id) => onApprove(id, 'Approved in Live Fleet')}
                onDeny={(id) => onDeny(id, 'Denied in Live Fleet')}
                onSteer={async (directive) => {
                  await onSteer(obs.id, directive);
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
