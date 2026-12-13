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
