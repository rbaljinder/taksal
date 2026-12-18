import { DRAFT_STORAGE_KEY, parseDraftMap } from './dailyWorkflowHelpers.ts';

export type Revision = { key: string; text: string };
export type Drafts = Record<number, Revision[]>;

// Migrate the old single map without deleting the only copy if storage fills up.
// Deterministic keys make migration idempotent across tabs and interrupted writes.
export function migrateDrafts(storage: Storage, prefix: string) {
  const raw = storage.getItem(DRAFT_STORAGE_KEY);
  if (!raw) return;
  for (const [id, text] of Object.entries(parseDraftMap(raw))) {
    if (!/^[1-9]\d*$/.test(id)) continue;
    const key = prefix + id + '.legacy';
    if (storage.getItem(key) === null) storage.setItem(key, text);
  }
  if (storage.getItem(DRAFT_STORAGE_KEY) === raw) storage.removeItem(DRAFT_STORAGE_KEY);
}

export function readDrafts(storage: Storage, prefix: string, previous: Drafts = {}): Drafts {
  const next: Drafts = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const id = Number(key.slice(prefix.length).split('.')[0]);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const text = storage.getItem(key);
    if (text === null) continue;
    const copies = next[id] ??= [];
    if (previous[id]?.[0].key === key) copies.unshift({ key, text });
    else copies.push({ key, text });
  }
  return next;
}

// Only retire versions this editor actually saw. Two writers starting from A
// produce distinct B and C even if their storage events arrive out of order.
// An empty value records a clear, which can itself conflict with another edit.
export function saveDraft(storage: Storage, prefix: string, id: number, text: string, parents: Revision[]) {
  const revision = { key: prefix + id + '.' + crypto.randomUUID(), text };
  storage.setItem(revision.key, text);
  for (const parent of parents) storage.removeItem(parent.key);
  return revision;
}
