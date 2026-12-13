export interface TaskActivity {
  readonly id: number;
  readonly status: 'Running' | 'Ready' | 'Review' | 'Check draft';
  readonly title: string;
  readonly folder: string;
  readonly path?: string;
}

export function SessionActivity({ items, onOpen }: {
  readonly items: readonly TaskActivity[];
  readonly onOpen: (id: number) => void;
}) {
  if (!items.length) return null;
  return (
    <section className="tk-task-activity" aria-label="Task activity">
      {items.map(item => (
        <button type="button" key={item.id} onClick={() => onOpen(item.id)}
          aria-label={`${item.status} · ${item.title} · ${item.path || item.folder}`}
          title={`${item.title}\n${item.path || item.folder}`}>
          <span data-state={item.status}>{item.status}</span>
          <small>{item.folder}</small>
          <strong>{item.title}</strong>
        </button>
      ))}
    </section>
  );
}
