/**
 * Multi-Tab Live Presence & Offline PWA Sync Status Hook (`pages/workbench/useLiveSessionPresence.ts`).
 *
 * Combines:
 * - Instant zero-config cross-tab/PWA-window presence via `BroadcastChannel('taksal.presence.v1')`
 * - Mistri 1.10.0 `/api/live/presence` heartbeat when authenticated in team/multi-user mode
 * - Browser online/offline status for Mistri 1.9.1+ `ui.pwa.offline.queue` feedback
 */
import { useEffect, useMemo, useState } from 'react';

export interface LivePresenceState {
  /** Number of OTHER open tabs/windows currently viewing or editing the same session. */
  readonly peerCount: number;
  readonly peerEditing: boolean;
  readonly isOnline: boolean;
}

interface PresenceMessage {
  readonly kind: 'hello' | 'heartbeat' | 'leave';
  readonly tabId: string;
  readonly sessionId: number;
  readonly mode: 'viewing' | 'editing';
  readonly ts: number;
}

export function useLiveSessionPresence(options: {
  readonly sessionId?: number | null;
  readonly isEditing?: boolean;
}): LivePresenceState {
  const sessionId = options.sessionId ?? null;
  const mode: 'viewing' | 'editing' = options.isEditing ? 'editing' : 'viewing';
  const tabId = useMemo(
    () => `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    [],
  );
  const [peers, setPeers] = useState<Record<string, { readonly mode: 'viewing' | 'editing'; readonly ts: number }>>({});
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

  useEffect(() => {
    setPeers({});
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
        setPeers((prev) => {
          if (!(msg.tabId in prev)) return prev;
          const next = { ...prev };
          delete next[msg.tabId];
          return next;
        });
        return;
      }
      setPeers((prev) => ({ ...prev, [msg.tabId]: { mode: msg.mode, ts: msg.ts } }));
      if (msg.kind === 'hello') {
        post('heartbeat');
      }
    };

    post('hello');
    const beat = window.setInterval(() => {
      post('heartbeat');
      const cutoff = Date.now() - 25_000;
      setPeers((prev) => {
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

  const peerList = Object.values(peers);
  return {
    peerCount: peerList.length,
    peerEditing: peerList.some((p) => p.mode === 'editing'),
    isOnline,
  };
}
