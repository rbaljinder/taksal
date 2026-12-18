import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueuedFollowupItem } from './ComposerDock.tsx';

// Keep local reading state separate from drafts. It contains only IDs and offsets.
export interface ReadingPoint { id: string; offset: number }
export function readLocal(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
export function saveLocal(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* Browsers can disable storage. In-memory navigation still works. */ }
}
export function readPoint(key: string): ReadingPoint | undefined {
  try {
    const point = JSON.parse(readLocal(key) || 'null');
    if (typeof point?.id === 'string' && /^\d+$/.test(point.id) && Number.isFinite(point.offset)) return point;
  } catch { /* Ignore incomplete state left by an interrupted browser write. */ }
}
export function mergeById<T extends { id: number }>(recent: readonly T[] = [], extra: readonly T[] = []): T[] {
  const rows = new Map(recent.map(row => [row.id, row]));
  for (const row of extra) rows.set(row.id, row);
  return [...rows.values()];
}

type Status = 'Ready' | 'Check draft';
function storedTasks(prefix: string) {
  try {
    return Object.keys(window.localStorage).filter(key => key.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length)))
      .map(key => Number(key.slice(prefix.length)));
  } catch { return []; }
}

export function useTaskUpdates(scope: string) {
  const prefix = scope + 'update.';
  const [updates, setUpdates] = useState<Record<number, Status>>(() => {
    const map: Record<number, Status> = {};
    for (const id of storedTasks(prefix)) {
      const status = readLocal(prefix + id);
      if (status === 'Ready' || status === 'Check draft') map[id] = status;
    }
    return map;
  });
  const applyUpdate = useCallback((id: number, status?: Status) => {
    setUpdates(previous => {
      if (previous[id] === status) return previous;
      const next = { ...previous };
      if (status) next[id] = status;
      else delete next[id];
      return next;
    });
  }, []);
  const update = useCallback((id: number, status?: Status) => {
    saveLocal(prefix + id, status ?? null);
    applyUpdate(id, status);
  }, [prefix, applyUpdate]);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === null) {
        setUpdates({});
        return;
      }
      if (!e.key.startsWith(prefix)) return;
      const status = readLocal(e.key);
      applyUpdate(Number(e.key.slice(prefix.length)), status === 'Ready' || status === 'Check draft' ? status : undefined);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [prefix, applyUpdate]);
  return [updates, update] as const;
}

// Restore text only. Never store file contents or automatically execute recovered prompts.
export function useSavedQueues(scope: string) {
  const prefix = scope + 'queue.';
  const [queues, setQueues] = useState<Record<number, QueuedFollowupItem[]>>(() => {
    const result: Record<number, QueuedFollowupItem[]> = {};
    for (const id of storedTasks(prefix)) {
      try {
        const items = JSON.parse(readLocal(prefix + id) ?? '[]');
        if (!Array.isArray(items)) continue;
        result[id] = items.filter(item => typeof item?.text === 'string' && typeof item.id === 'string')
          .slice(0, 8).map(item => ({ id: item.id, text: item.text, review: true, reattach: Boolean(item.reattach) }));
      } catch { /* Ignore malformed browser state. */ }
    }
    return result;
  });
  const previous = useRef(queues);
  useEffect(() => {
    for (const [id, items] of Object.entries(queues)) {
      if (previous.current[Number(id)] === items) continue;
      saveLocal(prefix + id, items.length ? JSON.stringify(items.map(item => ({
        id: item.id, text: item.draft ?? item.text, reattach: item.reattach,
      }))) : null);
    }
    previous.current = queues;
  }, [queues, prefix]);
  return [queues, setQueues] as const;
}

export function useInterruptedPrompts(scope: string) {
  const prefix = scope + 'pending.';
  const [pending, setPending] = useState(() => {
    const result: Record<number, { draft: string; reattach: boolean }> = {};
    for (const id of storedTasks(prefix)) {
      try {
        const item = JSON.parse(readLocal(prefix + id) || 'null');
        if (typeof item?.draft === 'string') result[id] = item;
      } catch { /* Leave unrelated drafts intact. */ }
    }
    return result;
  });
  const applyDismiss = useCallback((id: number) => {
    setPending(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);
  const dismiss = useCallback((id: number) => {
    saveLocal(prefix + id, null);
    applyDismiss(id);
  }, [prefix, applyDismiss]);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === null) {
        setPending({});
        return;
      }
      if (e.key.startsWith(prefix) && !readLocal(e.key)) applyDismiss(Number(e.key.slice(prefix.length)));
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [prefix, applyDismiss]);
  return [pending, dismiss] as const;
}
