/**
 * Visual Kanban Command Board & Autonomous Task Worklist (`pages/workbench/WorklistModal.tsx`).
 *
 * Wave 48.3 + Wave 60.1:
 * - Persists repo tasks in `.taksal/worklist.json` with autonomous queue runner (`Run Queue ▶`).
 * - Visual 4-lane **Kanban Command Board** (`Queued`, `Running`, `Done / PR Ready`, `Blocked / Failed`)
 *   with drag-and-drop lane transitions, 1-click lane actions, PR link badges, retry counters,
 *   and instant toggle to compact `List` view.
 */
import { useState } from 'react';
import { TextArea, TextField } from '@mistriwork/mistri/ui';
import { UiIcon } from './uiPrimitives.tsx';

export interface WorklistTaskUiItem {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly source: 'manual' | 'github_issue' | 'connector';
  readonly status: 'queued' | 'running' | 'completed' | 'failed' | 'paused_budget';
  readonly branch?: string;
  readonly summary?: string;
  readonly prUrl?: string;
  readonly attempts?: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorklistModalProps {
  readonly open: boolean;
  readonly repoName: string;
  readonly tasks: readonly WorklistTaskUiItem[];
  readonly digestMarkdown: string;
  readonly busy: boolean;
  readonly spendBlocked?: boolean;
  readonly onAddTask: (input: { readonly title: string; readonly prompt: string; readonly branch?: string }) => void;
  readonly onRemoveTask: (taskId: string) => void;
  readonly onMarkStatus: (taskId: string, status: WorklistTaskUiItem['status']) => void;
  readonly onRunTaskNow: (task: WorklistTaskUiItem) => void;
  readonly onRunQueue?: (opts: {
    readonly autoRunTests: boolean;
    readonly maxTasks: number;
    readonly sandboxMode?: 'host' | 'docker' | 'ssh';
  }) => void;
  readonly onCopyDigest: () => void;
  readonly onClose: () => void;
}

interface KanbanColumnSpec {
  readonly id: 'queued' | 'running' | 'completed' | 'attention';
  readonly title: string;
  readonly targetStatus: WorklistTaskUiItem['status'];
  readonly tone: string;
  readonly matches: (s: WorklistTaskUiItem['status']) => boolean;
}

const KANBAN_COLUMNS: readonly KanbanColumnSpec[] = [
  {
    id: 'queued',
    title: 'Queued',
    targetStatus: 'queued',
    tone: 'var(--ink-muted)',
    matches: (s) => s === 'queued',
  },
  {
    id: 'running',
    title: 'Running',
    targetStatus: 'running',
    tone: 'var(--accent)',
    matches: (s) => s === 'running',
  },
  {
    id: 'completed',
    title: 'Done / PR Ready',
    targetStatus: 'completed',
    tone: 'var(--status-good)',
    matches: (s) => s === 'completed',
  },
  {
    id: 'attention',
    title: 'Blocked / Failed',
    targetStatus: 'failed',
    tone: 'var(--status-critical)',
    matches: (s) => s === 'failed' || s === 'paused_budget',
  },
];

export function WorklistModal({
  open,
  repoName,
  tasks,
  digestMarkdown,
  busy,
  spendBlocked = false,
  onAddTask,
  onRemoveTask,
  onMarkStatus,
  onRunTaskNow,
  onRunQueue,
  onCopyDigest,
  onClose,
}: WorklistModalProps) {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [branch, setBranch] = useState('');
  const [autoRunTests, setAutoRunTests] = useState(true);
  const [sandboxMode, setSandboxMode] = useState<'host' | 'docker' | 'ssh'>('host');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [composerOpen, setComposerOpen] = useState(tasks.length === 0);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const queuedCount = tasks.filter((t) => t.status === 'queued').length;

  if (!open) return null;

  return (
    <div
      className="tk-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 83,
        background: 'color-mix(in srgb, var(--ink) 44%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <section
        aria-label="Autonomous Task Worklist"
        className="tk-modal-card"
        style={{
          width: viewMode === 'kanban' ? 'min(1040px, 96vw)' : 'min(760px, 95vw)',
          maxHeight: '88vh',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          className="tk-chrome-rail"
          style={{
            padding: '11px 16px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <strong style={{ fontSize: 13.5, fontWeight: 600 }}>Agent Command Board · {repoName}</strong>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 1 }}>
                <code>.taksal/worklist.json</code> · Drag cards between lanes or launch autonomous batches
              </div>
            </div>
            <div className="tk-seg-track">
              <button
                type="button"
                className="tk-seg"
                data-active={viewMode === 'kanban' ? 'true' : undefined}
                onClick={() => setViewMode('kanban')}
              >
                Kanban
              </button>
              <button
                type="button"
                className="tk-seg"
                data-active={viewMode === 'list' ? 'true' : undefined}
                onClick={() => setViewMode('list')}
              >
                List ({tasks.length})
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={composerOpen ? 'true' : undefined}
              onClick={() => setComposerOpen((v) => !v)}
            >
              {composerOpen ? 'Hide Form' : '+ New Task'}
            </button>
            {onRunQueue && (
              <>
                <div className="tk-seg-track" title="Execution sandbox target for unattended queue test runs">
                  {(['host', 'docker', 'ssh'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className="tk-seg"
                      data-active={sandboxMode === mode ? 'true' : undefined}
                      onClick={() => setSandboxMode(mode)}
                    >
                      {mode === 'host' ? 'Host' : mode === 'docker' ? 'Docker' : 'SSH'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  data-active={autoRunTests ? 'true' : undefined}
                  onClick={() => setAutoRunTests((v) => !v)}
                  title="Automatically run the workspace test suite and retry fixes after each queued task"
                >
                  Auto-Test: {autoRunTests ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ fontSize: 11.5, height: 26, padding: '0 10px' }}
                  disabled={busy || spendBlocked || queuedCount === 0}
                  onClick={() => onRunQueue({ autoRunTests, maxTasks: Math.max(1, queuedCount), sandboxMode })}
                >
                  Run Queue ({queuedCount}) ▶
                </button>
              </>
            )}
            {digestMarkdown && (
              <button type="button" className="tk-btn-secondary" style={{ fontSize: 11.5, height: 26 }} onClick={onCopyDigest}>
                Copy Digest
              </button>
            )}
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close worklist">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        <div style={{ padding: '14px 16px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {spendBlocked && (
            <div
              style={{
                padding: '7px 10px',
                borderRadius: 'var(--radius)',
                border: '1px solid color-mix(in srgb, var(--status-warning) 45%, var(--line))',
                background: 'color-mix(in srgb, var(--status-warning) 10%, transparent)',
                fontSize: 11.5,
                color: 'var(--status-warning)',
              }}
            >
              Daily spend hard cap is reached — new autonomous dispatches are paused until raised in Settings.
            </div>
          )}

          {composerOpen && (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                background: 'var(--raised)',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 0.7fr)', gap: 8 }}>
                <TextField
                  label="Task title"
                  value={title}
                  onValueChange={setTitle}
                  placeholder="Add retry backoff to webhook client"
                />
                <TextField
                  label="Target branch (optional)"
                  value={branch}
                  onValueChange={setBranch}
                  placeholder="feat/webhook-retry"
                />
              </div>
              <TextArea
                label="Prompt instructions"
                rows={2}
                value={prompt}
                onValueChange={setPrompt}
                placeholder="Describe the change, acceptance criteria, and tests to run…"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ height: 28, fontSize: 11.5 }}
                  disabled={busy || !prompt.trim()}
                  onClick={() => {
                    if (!prompt.trim()) return;
                    onAddTask({
                      title: title.trim() || prompt.trim().slice(0, 64),
                      prompt: prompt.trim(),
                      branch: branch.trim() || undefined,
                    });
                    setTitle('');
                    setPrompt('');
                    setBranch('');
                  }}
                >
                  + Enqueue Task
                </button>
              </div>
            </div>
          )}

          {viewMode === 'kanban' ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(210px, 1fr))',
                gap: 10,
                alignItems: 'start',
                overflowX: 'auto',
              }}
            >
              {KANBAN_COLUMNS.map((col) => {
                const colTasks = tasks.filter((t) => col.matches(t.status));
                const isDropTarget = dragOverCol === col.id;
                return (
                  <div
                    key={col.id}
                    onDragOver={(ev) => {
                      ev.preventDefault();
                      if (dragOverCol !== col.id) setDragOverCol(col.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverCol === col.id) setDragOverCol(null);
                    }}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      const droppedId = ev.dataTransfer.getData('text/plain') || draggingTaskId;
                      setDraggingTaskId(null);
                      setDragOverCol(null);
                      if (droppedId) {
                        onMarkStatus(droppedId, col.targetStatus);
                      }
                    }}
                    style={{
                      minHeight: 260,
                      borderRadius: 'var(--radius)',
                      border: `1px solid ${isDropTarget ? 'var(--accent)' : 'var(--line)'}`,
                      background: isDropTarget ? 'var(--accent-soft)' : 'var(--raised)',
                      padding: 9,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        paddingBottom: 5,
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: '0.03em',
                          textTransform: 'uppercase',
                          color: col.tone,
                        }}
                      >
                        {col.title}
                      </span>
                      <span className="tk-badge tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                        {colTasks.length}
                      </span>
                    </div>

                    {colTasks.length === 0 ? (
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)', padding: '18px 4px', textAlign: 'center' }}>
                        Drop cards here
                      </div>
                    ) : (
                      colTasks.map((t) => (
                        <article
                          key={t.id}
                          draggable
                          onDragStart={(ev) => {
                            setDraggingTaskId(t.id);
                            ev.dataTransfer.setData('text/plain', t.id);
                            ev.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => {
                            setDraggingTaskId(null);
                            setDragOverCol(null);
                          }}
                          style={{
                            borderRadius: 'var(--radius)',
                            border: '1px solid var(--line)',
                            background: 'var(--surface)',
                            padding: '8px 9px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 5,
                            cursor: 'grab',
                            opacity: draggingTaskId === t.id ? 0.55 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                            <strong style={{ fontSize: 12, lineHeight: 1.3 }}>{t.title}</strong>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-sm"
                              style={{ padding: '0 4px', fontSize: 10 }}
                              onClick={() => onRemoveTask(t.id)}
                              title="Remove task"
                            >
                              ×
                            </button>
                          </div>
                          {t.branch && (
                            <code style={{ fontSize: 10, color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
                              {t.branch}
                            </code>
                          )}
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.35 }}>
                            {t.prompt.slice(0, 110)}
                            {t.prompt.length > 110 ? '…' : ''}
                          </div>
                          {t.summary && (
                            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', lineHeight: 1.3 }}>
                              {t.summary.slice(0, 120)}
                            </div>
                          )}
                          {(t.prUrl || (t.attempts && t.attempts > 1)) && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                              {t.prUrl && (
                                <a
                                  href={t.prUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="tk-badge"
                                  style={{ fontSize: 10, color: 'var(--accent)', textDecoration: 'none' }}
                                >
                                  Draft PR ↗
                                </a>
                              )}
                              {t.attempts && t.attempts > 1 && (
                                <span className="tk-badge tk-num" style={{ fontSize: 9.5, fontFamily: 'var(--mono)' }}>
                                  {t.attempts} attempts
                                </span>
                              )}
                            </div>
                          )}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', paddingTop: 2 }}>
                            {t.status !== 'running' && (
                              <button
                                type="button"
                                className="tk-btn-secondary"
                                style={{ fontSize: 10.5, height: 22, padding: '0 7px' }}
                                disabled={busy || spendBlocked}
                                onClick={() => onRunTaskNow(t)}
                              >
                                Run ▶
                              </button>
                            )}
                            {t.status !== 'completed' && (
                              <button
                                type="button"
                                className="tk-ghost tk-ghost-sm"
                                style={{ fontSize: 10.5, padding: '1px 5px' }}
                                disabled={busy}
                                onClick={() => onMarkStatus(t.id, 'completed')}
                              >
                                ✓ Done
                              </button>
                            )}
                            {t.status !== 'queued' && (
                              <button
                                type="button"
                                className="tk-ghost tk-ghost-sm"
                                style={{ fontSize: 10.5, padding: '1px 5px' }}
                                disabled={busy}
                                onClick={() => onMarkStatus(t.id, 'queued')}
                              >
                                ↺ Queue
                              </button>
                            )}
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          ) : tasks.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center', padding: '18px 8px' }}>
              No queued tasks yet. Click &ldquo;+ New Task&rdquo; above to build a repo worklist.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {tasks.map((t) => (
                <div
                  key={t.id}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--raised)',
                    padding: '9px 11px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 280px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span
                        className="tk-badge"
                        style={{
                          fontSize: 10,
                          color:
                            t.status === 'completed'
                              ? 'var(--status-good)'
                              : t.status === 'failed' || t.status === 'paused_budget'
                                ? 'var(--status-critical)'
                                : t.status === 'running'
                                  ? 'var(--accent)'
                                  : 'var(--ink-muted)',
                        }}
                      >
                        {t.status}
                      </span>
                      <strong style={{ fontSize: 12.5 }}>{t.title}</strong>
                      {t.branch && <code style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{t.branch}</code>}
                      {t.prUrl && (
                        <a
                          href={t.prUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tk-badge"
                          style={{ fontSize: 10, color: 'var(--accent)', textDecoration: 'none' }}
                        >
                          PR ↗
                        </a>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3 }}>
                      {t.prompt.slice(0, 160)}
                      {t.prompt.length > 160 ? '…' : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ fontSize: 11, height: 24 }}
                      disabled={busy || spendBlocked}
                      onClick={() => onRunTaskNow(t)}
                    >
                      Run Now
                    </button>
                    {t.status !== 'completed' && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => onMarkStatus(t.id, 'completed')}
                      >
                        Mark Done
                      </button>
                    )}
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() => onRemoveTask(t.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
