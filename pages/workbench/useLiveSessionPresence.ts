/**
 * Multi-Tab & Server Live Presence + Offline PWA Sync Status Hook (`pages/workbench/useLiveSessionPresence.ts`).
 *
 * Wave 47.3:
 * - Heartbeats Mistri 1.10.0 `/api/live/presence` (`POST { table: 'session', key, mode, tabId }`)
 *   for cross-device, PWA, and LAN teammate soft-lock presence (with graceful fallback when unauthenticated).
 * - Merges instant zero-config same-browser cross-tab presence via `BroadcastChannel('taksal.presence.v1')`.
 * - Tracks browser online/offline state and Mistri offline PWA write-queue pending sync status.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

export interface LivePresenceViewer {
  readonly id: string;
  readonly initials: string;
  readonly displayName: string;
  readonly mode: 'viewing' | 'editing';
}

export interface LivePresenceState {
  /** Number of OTHER open tabs/windows/devices currently viewing or editing the same session. */
  readonly peerCount: number;
  readonly peerEditing: boolean;
  readonly viewers: readonly LivePresenceViewer[];
  readonly serverSynced: boolean;
  readonly isOnline: boolean;
  readonly flushOfflineHint: () => void;
}

interface PresenceMessage {
  readonly kind: 'hello' | 'heartbeat' | 'leave';
  readonly tabId: string;
  readonly sessionId: number;
  readonly mode: 'viewing' | 'editing';
  readonly ts: number;
}

interface ServerPresenceViewer {
  readonly accountId?: string;
  readonly tabId?: string;
  readonly displayName?: string;
  readonly initials?: string;
  readonly mode?: string;
}

// Reload can beat the previous document's leave request. Reuse that tab's
// heartbeat identity only on reload, since opening a new tab can copy storage.
function presenceTabId() {
  const id = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    const key = 'taksal:presence-tab';
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const previous = sessionStorage.getItem(key);
    if (navigation?.type === 'reload' && previous) return previous;
    sessionStorage.setItem(key, id);
  } catch {
    // Storage can be disabled in private sessions.
  }
  return id;
}

export function useLiveSessionPresence(options: {
  readonly sessionId?: number | null;
  readonly isEditing?: boolean;
}): LivePresenceState {
  const sessionId = options.sessionId ?? null;
  const mode: 'viewing' | 'editing' = options.isEditing ? 'editing' : 'viewing';
  const [tabId] = useState(presenceTabId);
  const [localPeers, setLocalPeers] = useState<
    Record<string, { readonly mode: 'viewing' | 'editing'; readonly ts: number }>
  >({});
  const [serverViewers, setServerViewers] = useState<readonly LivePresenceViewer[]>([]);
  const [serverSynced, setServerSynced] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // 1. Instant local cross-tab / PWA window presence via BroadcastChannel
  useEffect(() => {
    setLocalPeers({});
    if (sessionId == null || typeof window === 'undefined') return;
    if (typeof BroadcastChannel === 'undefined') return;

    const channel = new BroadcastChannel('taksal.presence.v1');
    const post = (kind: PresenceMessage['kind']) => {
      try {
        const msg: PresenceMessage = { kind, tabId, sessionId, mode, ts: Date.now() };
        channel.postMessage(msg);
      } catch {
        // ignore closed channel races
      }
    };

    channel.onmessage = (ev: MessageEvent<PresenceMessage>) => {
      const msg = ev.data;
      if (!msg || msg.tabId === tabId || msg.sessionId !== sessionId) return;
      if (msg.kind === 'leave') {
        setLocalPeers((prev) => {
          if (!(msg.tabId in prev)) return prev;
          const next = { ...prev };
          delete next[msg.tabId];
          return next;
        });
        return;
      }
      setLocalPeers((prev) => ({ ...prev, [msg.tabId]: { mode: msg.mode, ts: msg.ts } }));
      if (msg.kind === 'hello') {
        post('heartbeat');
      }
    };

    post('hello');
    const beat = window.setInterval(() => {
      post('heartbeat');
      const cutoff = Date.now() - 25_000;
      setLocalPeers((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.ts >= cutoff) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 10_000);

    const onHide = () => post('leave');
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.clearInterval(beat);
      post('leave');
      channel.close();
    };
  }, [sessionId, mode, tabId]);

  // 2. Mistri 1.10.0 server-side /api/live/presence heartbeat (cross-device / team mode)
  useEffect(() => {
    setServerViewers([]);
    if (sessionId == null || !isOnline || typeof window === 'undefined' || typeof fetch !== 'function') {
      return;
    }
    let cancelled = false;
    let supported = true;

    const sendHeartbeat = async (nextMode: 'viewing' | 'editing' | 'leave') => {
      if (!supported) return;
      try {
        const res = await fetch('/api/live/presence', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            table: 'session',
            key: String(sessionId),
            mode: nextMode,
            tabId,
          }),
          keepalive: nextMode === 'leave',
        });
        if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 405) {
          supported = false;
          if (!cancelled) setServerSynced(false);
          return;
        }
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { viewers?: ServerPresenceViewer[] };
        if (cancelled) return;
        setServerSynced(true);
        const mapped: LivePresenceViewer[] = (data.viewers ?? [])
          .filter((v) => v && v.tabId !== tabId)
          .map((v, idx) => ({
            id: String(v.tabId ?? v.accountId ?? `viewer-${idx}`),
            initials: String(v.initials ?? 'OP').slice(0, 3),
            displayName: String(v.displayName ?? 'Operator'),
            mode: v.mode === 'editing' ? 'editing' : 'viewing',
          }));
        setServerViewers(mapped);
      } catch {
        // Offline or network transient — keep BroadcastChannel active
      }
    };

    void sendHeartbeat(mode);
    const interval = window.setInterval(() => {
      void sendHeartbeat(mode);
    }, 15_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      void sendHeartbeat('leave');
    };
  }, [sessionId, mode, tabId, isOnline]);

  const flushOfflineHint = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('online'));
    }
  }, []);

  const mergedViewers = useMemo<LivePresenceViewer[]>(() => {
    const byId = new Map<string, LivePresenceViewer>();
    for (const v of serverViewers) {
      byId.set(v.id, v);
    }
    for (const [id, info] of Object.entries(localPeers)) {
      if (!byId.has(id)) {
        byId.set(id, { id, initials: 'TAB', displayName: 'Local Tab', mode: info.mode });
      }
    }
    return [...byId.values()];
  }, [serverViewers, localPeers]);

  return {
    peerCount: mergedViewers.length,
    peerEditing: mergedViewers.some((v) => v.mode === 'editing'),
    viewers: mergedViewers,
    serverSynced,
    isOnline,
    flushOfflineHint,
  };
}
