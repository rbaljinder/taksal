/**
 * Extracted Unified Notification Inbox hook (`pages/workbench/useWorkbenchInboxAlerts.ts`).
 *
 * Wave 52: Isolates memoized inbox feed derivation from `pages/workbench.page.tsx`.
 */
import { useMemo } from 'react';
import { extractPrNumber } from '../workbenchHelpers.ts';
import type {
  InboxApprovalEntry,
  InboxCiAlert,
  InboxCommentAlert,
  InboxExternalAlert,
  InboxProviderAlert,
  InboxSessionAlert,
} from './NotificationInbox.tsx';
import type { AttachedWorkspaceItem } from './uiPrimitives.tsx';

export interface UseWorkbenchInboxAlertsInput {
  readonly sessionList: readonly {
    readonly id: number;
    readonly title: string;
    readonly status: string;
    readonly agent_role: string;
    readonly archived?: boolean | number | null;
  }[];
  readonly pendingApprovalList: readonly {
    readonly id: number;
    readonly session_id: number;
    readonly tool_name: string;
    readonly command_preview: string;
    readonly risk_level: string;
  }[];
  readonly activeAttached: readonly AttachedWorkspaceItem[];
  readonly prByWorkspace: Record<
    number,
    { readonly prNumber?: number | null; readonly ciFailed: number; readonly ciPassed: number } | undefined
  >;
  readonly diffCommentList: readonly {
    readonly id: number;
    readonly workspace_id: number;
    readonly session_id?: number | null;
    readonly file_path: string;
    readonly line_number?: number | null;
    readonly body: string;
    readonly status: string;
  }[];
  readonly providerList: readonly {
    readonly id: number;
    readonly name: string;
    readonly model_id: string;
    readonly status: string;
  }[];
  readonly externalItemList: readonly {
    readonly id: number;
    readonly provider: string;
    readonly external_key: string;
    readonly title: string;
    readonly subtitle?: string | null;
    readonly priority: string;
    readonly status: string;
  }[];
}

export function useWorkbenchInboxAlerts({
  sessionList,
  pendingApprovalList,
  activeAttached,
  prByWorkspace,
  diffCommentList,
  providerList,
  externalItemList,
}: UseWorkbenchInboxAlertsInput) {
  const inboxApprovals = useMemo<InboxApprovalEntry[]>(() => {
    const titleById = new Map(sessionList.map((s) => [s.id, s.title]));
    return pendingApprovalList.map((ap) => ({
      id: ap.id,
      sessionId: ap.session_id,
      sessionTitle: titleById.get(ap.session_id) ?? `Session #${ap.session_id}`,
      toolName: ap.tool_name,
      commandPreview: ap.command_preview,
      riskLevel: ap.risk_level,
    }));
  }, [pendingApprovalList, sessionList]);

  const inboxSessionAlerts = useMemo<InboxSessionAlert[]>(() => {
    const sessionsWithApproval = new Set(pendingApprovalList.map((a) => a.session_id));
    return sessionList
      .filter(
        (s) =>
          !s.archived &&
          (s.status === 'failed' || (s.status === 'awaiting_approval' && !sessionsWithApproval.has(s.id))),
      )
      .map((s) => ({
        sessionId: s.id,
        sessionTitle: s.title,
        status: s.status,
        role: s.agent_role,
      }));
  }, [sessionList, pendingApprovalList]);

  const inboxCiAlerts = useMemo<InboxCiAlert[]>(() => {
    const out: InboxCiAlert[] = [];
    for (const att of activeAttached) {
      const pr = prByWorkspace[att.workspaceId];
      if (pr && pr.ciFailed > 0) {
        out.push({
          workspaceId: att.workspaceId,
          repoLabel: att.shortLabel,
          prNumber: pr.prNumber ?? extractPrNumber(att.prUrl) ?? undefined,
          ciFailed: pr.ciFailed,
          ciPassed: pr.ciPassed,
        });
      }
    }
    return out;
  }, [activeAttached, prByWorkspace]);

  const inboxOpenComments = useMemo<InboxCommentAlert[]>(
    () =>
      diffCommentList
        .filter((c) => c.status === 'open')
        .map((c) => ({
          id: c.id,
          workspaceId: c.workspace_id,
          sessionId: c.session_id ?? 0,
          filePath: c.file_path,
          lineNumber: c.line_number ?? 1,
          body: c.body,
        })),
    [diffCommentList],
  );

  const inboxCoolingProviders = useMemo<InboxProviderAlert[]>(
    () =>
      providerList
        .filter((p) => p.status === 'rate_limited')
        .map((p) => ({
          id: p.id,
          name: p.name,
          modelId: p.model_id,
        })),
    [providerList],
  );

  const inboxExternalAlerts = useMemo<InboxExternalAlert[]>(
    () =>
      externalItemList
        .filter(
          (item) =>
            item.status === 'unread' ||
            (item.status === 'open' && (item.priority === 'urgent' || item.priority === 'high')),
        )
        .slice(0, 8)
        .map((item) => ({
          id: item.id,
          provider: item.provider,
          externalKey: item.external_key,
          title: item.title,
          subtitle: item.subtitle ?? '',
          priority: item.priority,
        })),
    [externalItemList],
  );

  return {
    inboxApprovals,
    inboxSessionAlerts,
    inboxCiAlerts,
    inboxOpenComments,
    inboxCoolingProviders,
    inboxExternalAlerts,
  };
}
