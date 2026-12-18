import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DialogLayer } from './DialogLayer.tsx';
import { DRAFT_STORAGE_KEY, parseDraftMap } from './dailyWorkflowHelpers.ts';
import { migrateDrafts, readDrafts, saveDraft, type Drafts, type Revision } from './draftStore.ts';

function load(prefix: string): Drafts {
  try {
    return readDrafts(window.localStorage, prefix);
  } catch {
    return {};
  }
}

export function useTaskDrafts(scope: string, sid: number) {
  const prefix = scope + 'draft.';
  const [drafts, setDrafts] = useState(() => load(prefix));
  const current = useRef(drafts);
  const [comparing, setComparing] = useState<number>();
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const unsaved = useRef(new Map<number, Revision[]>());

  const publish = useCallback((next: Drafts) => {
    current.current = next;
    setDrafts(next);
  }, []);

  useEffect(() => {
    function refresh() {
      try {
        const storage = window.localStorage;
        const next = readDrafts(storage, prefix, current.current);
        for (const [id, parents] of unsaved.current) {
          const localHead = current.current[id]?.[0];
          const other = (next[id] ?? []).filter(r => !parents.some(p => p.key === r.key));
          if (localHead) next[id] = [localHead, ...other];
          else if (other.length) next[id] = other;
        }
        publish(next);
      } catch { /* Keep in-memory edits while the storage area is inaccessible. */ }
    }
    function changed(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix)) refresh();
    }
    window.addEventListener('storage', changed);
    try {
      migrateDrafts(window.localStorage, prefix);
      refresh();
    } catch {
      // A full store can still be readable. Expose legacy drafts for recovery.
      try {
        const legacy = parseDraftMap(window.localStorage.getItem(DRAFT_STORAGE_KEY));
        const next = { ...current.current };
        for (const [id, text] of Object.entries(legacy)) {
          next[Number(id)] ??= [{ key: prefix + id + '.legacy', text }];
        }
        publish(next);
      } catch { /* The first edit reports a failed save. */ }
    }
    return () => window.removeEventListener('storage', changed);
  }, [prefix, publish]);

  const copies = drafts[sid] ?? [];
  const composerText = copies[0]?.text ?? '';
  const conflict = copies.length > 1;

  const persist = useCallback((text: string, resolve = false) => {
    if (!sid) return;
    const versions = current.current[sid] ?? [];
    const parents = [...(unsaved.current.get(sid) ?? versions.slice(0, 1)), ...(resolve ? versions.slice(1) : [])];
    try {
      const storage = window.localStorage;
      migrateDrafts(storage, prefix);
      const stale = parents.some(parent => storage.getItem(parent.key) === null);
      const revision = saveDraft(storage, prefix, sid, text, parents);
      const latest = { ...current.current, [sid]: [revision, ...(resolve ? [] : versions.slice(1))] };
      // A background tab can receive a keystroke before its storage events.
      if (stale) latest[sid] = readDrafts(storage, prefix, latest)[sid] ?? [revision];
      publish(latest);
      if (unsaved.current.delete(sid)) setFailed(prev => ({ ...prev, [sid]: false }));
      setComparing(undefined);
    } catch {
      if (!unsaved.current.has(sid)) unsaved.current.set(sid, versions.slice(0, 1));
      publish({ ...current.current, [sid]: [{ key: '', text }, ...versions.slice(1)] });
      setFailed(prev => ({ ...prev, [sid]: true }));
    }
  }, [prefix, publish, sid]);

  const setComposerText = useCallback((next: string | ((prev: string) => string)) => {
    const previous = current.current[sid]?.[0]?.text ?? '';
    const text = typeof next === 'function' ? next(previous) : next;
    if (text !== previous) persist(text);
  }, [persist, sid]);

  const draftNotice = (failed[sid] || conflict) && <div className="tk-draft-notice" role="status">
    {failed[sid] && <>
      <span>Draft not saved. Keep this tab open.</span>
      <button type="button" className="tk-btn-secondary" onClick={() => persist(composerText)}>Retry save</button>
      <a className="tk-ghost" download={'task-' + sid + '.txt'}
        href={'data:text/plain;charset=utf-8,' + encodeURIComponent(composerText)}>Download draft</a>
    </>}
    {conflict && <>
      <span>Another tab edited this draft. Choose what to keep before sending.</span>
      <button type="button" className="tk-btn-secondary" onClick={() => setComparing(sid)}>Compare drafts</button>
    </>}
    {conflict && comparing === sid && <DialogLayer title="Compare drafts" onDismiss={() => setComparing(undefined)}
      style={{ display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--ink) 40%, transparent)' }}>
      <div className="tk-modal-card tk-draft-card">
        <h2>Compare drafts</h2>
        <p>Choose what to keep in the composer. Nothing will be sent.</p>
        <div className="tk-draft-versions">
          {copies.map(({ key, text }, index) => <section key={key}>
            <strong>{index ? 'Other version' + (copies.length > 2 ? ' ' + index : '') : 'In the composer'}</strong>
            <pre>{text || '(Cleared)'}</pre>
            <button type="button" className="tk-btn-secondary" onClick={() => persist(text, true)}>Keep only this version</button>
          </section>)}
        </div>
        <footer>
          <button type="button" className="tk-ghost" onClick={() => setComparing(undefined)}>Cancel</button>
          <button type="button" className="tk-primary-cta" onClick={() => persist(copies.map(c => c.text).filter(Boolean).join('\n\n'), true)}>Combine drafts</button>
        </footer>
      </div>
    </DialogLayer>}
  </div>;

  const draftsBySession = useMemo(
    () => Object.fromEntries(Object.entries(drafts).map(([id, values]) => [id, values[0]?.text ?? ''])),
    [drafts],
  );
  return { draftsBySession, composerText, setComposerText, draftNotice, conflict };
}
