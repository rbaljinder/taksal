import { TextField } from '@mistriwork/mistri/page';
import { useEffect, useRef, useState } from 'react';
import { DialogLayer } from './DialogLayer.tsx';
import { PaneIcon, type DeepSessionSearchHit } from './uiPrimitives.tsx';

type Results = { total: number; hits: readonly DeepSessionSearchHit[] };
export function TaskFinder({ initial, search, open, close }: {
  initial: string;
  search: (query: string, offset: number) => Promise<Results>;
  open: (id: number) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState(initial.slice(0, 200));
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Results>();
  const [error, setError] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const run = useRef(search);
  run.current = search;
  const offset = page * 40;
  useEffect(() => {
    let current = true;
    setError(false);
    setData(undefined);
    setHighlight(0);
    const timer = setTimeout(() => {
      void run.current(query.trim(), offset).then(result => {
        if (current) setData(result);
      }, () => { if (current) setError(true); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [query, offset]);
  useEffect(() => {
    list.current?.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [highlight, data]);
  const hits = data?.hits ?? [];
  return (
    <DialogLayer title="Search all tasks" onDismiss={close}
      style={{ position:'fixed', inset:0, display:'grid', placeItems:'start center', paddingTop:'9vh', gridTemplateRows:'minmax(0, 1fr)',
        background:'color-mix(in srgb, var(--ink) 32%, transparent)' }}>
      <section className="tk-modal-card tk-task-finder">
        <header>
          <PaneIcon kind="search"/>
          <div style={{ flex: 1 }} onKeyDown={e => {
              if (e.nativeEvent.isComposing || !hits.length) return;
              if (e.key === 'Enter' && hits[highlight]?.available) { e.preventDefault(); open(hits[highlight]!.session_id); }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlight(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length);
              }
          }}>
            <TextField label="Search all tasks" labelHidden placeholder="Find a task, folder or message…" value={query}
              onValueChange={text => { if (text.length <= 200) { setPage(0); setQuery(text); setData(undefined); } }}/>
          </div>
          <button type="button" className="tk-ghost" onClick={close} aria-label="Close search">Esc</button>
        </header>
        <div className="tk-task-hits" ref={list}>
          {!hits.length && <p role="status">{error ? 'Search failed. Change the query to retry.' : data ? 'No matching tasks. Try a folder name or phrase from chat.' : 'Searching all tasks…'}</p>}
          {hits.map((hit, index) => (
            <button type="button" key={hit.session_id} disabled={!hit.available} data-selected={index === highlight}
              onFocus={() => setHighlight(index)} onClick={() => open(hit.session_id)}>
              <strong>{hit.title}</strong>
              <span>{!hit.available ? 'Folder unavailable' : hit.archived ? 'Archived' : hit.parent_session_id ? 'Subagent' : hit.branch || 'Local folder'}</span>
              <small title={hit.folder}><bdi dir="ltr">{hit.folder || hit.repos}</bdi></small>
              {hit.match_source === 'message' && <em>{hit.snippet}</em>}
            </button>
          ))}
        </div>
        <footer>
          <span role="status">{data && (data.total === 1 ? '1 task' : hits.length ? `${offset + 1}–${offset + hits.length} of ${data.total} tasks` : '0 tasks')}</span>
          <span>↑ ↓ Select · Enter Open</span>
          <button type="button" className="tk-ghost" disabled={!page} onClick={() => { setData(undefined); setPage(page - 1); }}>Previous</button>
          <button type="button" className="tk-ghost" disabled={!data || offset + hits.length >= data.total} onClick={() => { setData(undefined); setPage(page + 1); }}>Next</button>
        </footer>
      </section>
    </DialogLayer>
  );
}
