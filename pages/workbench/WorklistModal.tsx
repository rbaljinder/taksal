import { DialogLayer } from './DialogLayer.tsx';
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
import type { KanbanImportCandidate, KanbanTaskLiveTelemetry } from './kanbanPipelineHelpers.ts';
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
  readonly importCandidates?: readonly KanbanImportCandidate[];
  readonly telemetryByTaskId?: Record<string, KanbanTaskLiveTelemetry>;
  readonly onAddTask: (input: { readonly title: string; readonly prompt: string; readonly branch?: string }) => void;
  readonly onRemoveTask: (taskId: string) => void;
  readonly onMarkStatus: (taskId: string, status: WorklistTaskUiItem['status']) => void;
  readonly onRunTaskNow: (task: WorklistTaskUiItem) => void;
  readonly onRunQueue?: (opts: {
    readonly autoRunTests: boolean;
    readonly maxTasks: number;
    readonly sandboxMode?: 'host' | 'os' | 'docker' | 'ssh';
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
  importCandidates = [],
  telemetryByTaskId = {},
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
  const [sandboxMode, setSandboxMode] = useState<'host' | 'os' | 'docker' | 'ssh'>('host');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [fullCanvas, setFullCanvas] = useState(false);
  const [composerOpen, setComposerOpen] = useState(tasks.length === 0);
  const [importOpen, setImportOpen] = useState(false);
  const [importFilter, setImportFilter] = useState<'all' | 'github_issue' | 'connector'>('all');
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const queuedCount = tasks.filter((t) => t.status === 'queued').length;
  const runningCount = tasks.filter((t) => t.status === 'running').length;
  const doneCount = tasks.filter((t) => t.status === 'completed').length;
  const unqueuedCandidates = importCandidates.filter((c) => !c.alreadyQueued);
  const filteredCandidates = importCandidates.filter((c) => importFilter === 'all' || c.source === importFilter);

  const sandboxLabel =
    sandboxMode === 'host' ? 'Host' : sandboxMode === 'os' ? 'OS Sandbox' : sandboxMode === 'docker' ? 'Docker' : 'SSH';
  const sandboxChipStyle =
    sandboxMode === 'os'
      ? {
          color: 'var(--status-good)',
          background: 'color-mix(in srgb, var(--status-good) 10%, var(--surface))',
          borderColor: 'color-mix(in srgb, var(--status-good) 35%, var(--line))',
        }
      : sandboxMode === 'docker'
        ? {
            color: 'var(--accent)',
            background: 'color-mix(in srgb, var(--accent) 10%, var(--surface))',
            borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--line))',
          }
        : sandboxMode === 'ssh'
          ? {
              color: 'var(--status-warning)',
              background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
              borderColor: 'color-mix(in srgb, var(--status-warning) 35%, var(--line))',
            }
          : {
              color: 'var(--ink-muted)',
              background: 'var(--raised)',
              borderColor: 'var(--line)',
            };

  if (!open) return null;

  return (
    <DialogLayer title="Worklist" onDismiss={onClose} dismissOutside={!fullCanvas}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 83,
        background: fullCanvas ? 'var(--surface)' : 'color-mix(in srgb, var(--ink) 44%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: fullCanvas ? 0 : 16,
      }}
    >
      <section
        aria-label="Autonomous Task Worklist"
        className={fullCanvas ? undefined : 'tk-modal-card'}
        style={{
          width: fullCanvas ? '100vw' : viewMode === 'kanban' ? 'min(1060px, 96vw)' : 'min(780px, 95vw)',
          height: fullCanvas ? '100vh' : undefined,
          maxHeight: fullCanvas ? '100vh' : '88vh',
          borderRadius: fullCanvas ? 0 : 'var(--radius)',
          border: fullCanvas ? 'none' : '1px solid var(--line)',
          background: 'var(--surface)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Row 1: Title + View Switch + Close */}
        <div
          className="tk-chrome-rail"
          style={{
            padding: '11px 16px 9px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
              Agent Command Board · {repoName}
            </strong>
            <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 1 }}>
              <code>.taksal/worklist.json</code> · Drag cards between lanes or launch autonomous batches
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11, height: 26 }}
              data-active={fullCanvas ? 'true' : undefined}
              onClick={() => setFullCanvas((v) => !v)}
              title={fullCanvas ? 'Restore modal view' : 'Expand Agent Command Board to full canvas'}
            >
              {fullCanvas ? '⤡ Modal' : '⤢ Full Board'}
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close worklist">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        {/* Row 2: Action & Sandbox Toolbar Strip */}
        <div
          style={{
            padding: '8px 16px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11.5 }}
              data-active={composerOpen ? 'true' : undefined}
              onClick={() => setComposerOpen((v) => !v)}
            >
              {composerOpen ? 'Hide Form' : '+ New Task'}
            </button>
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ fontSize: 11.5 }}
              data-active={importOpen ? 'true' : undefined}
              onClick={() => setImportOpen((v) => !v)}
              title="Queue synced GitHub Issues and Connector tickets straight into the Kanban board"
            >
              Import Issues ({unqueuedCandidates.length})
            </button>
            {onRunQueue && (
              <>
                <div className="tk-seg-track" title="Execution sandbox target for unattended queue test runs">
                  {(['host', 'os', 'docker', 'ssh'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className="tk-seg"
                      data-active={sandboxMode === mode ? 'true' : undefined}
                      onClick={() => setSandboxMode(mode)}
                      title={
                        mode === 'os'
                          ? 'Zero-Docker native OS sandbox (macOS Seatbelt sandbox-exec / Linux Bubblewrap bwrap)'
                          : undefined
                      }
                    >
                      {mode === 'host' ? 'Host' : mode === 'os' ? 'OS' : mode === 'docker' ? 'Docker' : 'SSH'}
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
                  <span
                    className="tk-dot"
                    style={{ background: autoRunTests ? 'var(--status-good)' : 'var(--line-strong)' }}
                  />
                  Auto-Test: {autoRunTests ? 'On' : 'Off'}
                </button>
              </>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {digestMarkdown && (
              <button type="button" className="tk-btn-secondary" style={{ fontSize: 11.5, height: 26 }} onClick={onCopyDigest}>
                Copy Digest
              </button>
            )}
            {onRunQueue && (
              <button
                type="button"
                className="tk-primary-cta"
                style={{ fontSize: 11.5, height: 26, padding: '0 11px' }}
                disabled={busy || spendBlocked || queuedCount === 0}
                onClick={() => onRunQueue({ autoRunTests, maxTasks: Math.max(1, queuedCount), sandboxMode })}
              >
                Run Queue ({queuedCount}) ▶
              </button>
            )}
          </div>
        </div>

        <div style={{ padding: '14px 16px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14, flex: '1 1 0%', minHeight: 0 }}>
          {importOpen && (
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 9,
                background: 'var(--raised)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 12 }}>Import from GitHub Issues &amp; Connectors</strong>
                  <div className="tk-seg-track">
                    {(
                      [
                        ['all', 'All'],
                        ['github_issue', 'GitHub'],
                        ['connector', 'Connectors'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className="tk-seg"
                        data-active={importFilter === id ? 'true' : undefined}
                        onClick={() => setImportFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {unqueuedCandidates.length > 0 && (
                    <button
                      type="button"
                      className="tk-primary-cta"
                      style={{ fontSize: 11, height: 24, padding: '0 9px' }}
                      disabled={busy}
                      onClick={() => {
                        for (const c of unqueuedCandidates.slice(0, 3)) {
                          onAddTask({
                            title: `[${c.key}] ${c.title}`,
                            prompt: c.prompt,
                            branch: c.suggestedBranch,
                          });
                        }
                      }}
                    >
                      + Queue Top {Math.min(3, unqueuedCandidates.length)}
                    </button>
                  )}
                  <button type="button" className="tk-ghost tk-ghost-xs" onClick={() => setImportOpen(false)}>
                    Close
                  </button>
                </div>
              </div>
              {filteredCandidates.length === 0 ? (
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '6px 2px' }}>
                  No synced issues or connector tickets yet. Sync GitHub Issues or Connectors (Jira, Slack, Confluence) to queue them here in 1 click.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
                  {filteredCandidates.slice(0, 8).map((c) => (
                    <div
                      key={c.id}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 8,
                        background: 'var(--surface)',
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <span className="tk-badge" style={{ fontSize: 9.5, fontFamily: 'var(--mono)', color: c.source === 'github_issue' ? 'var(--accent)' : 'var(--status-warning)' }}>
                          {c.provider.toUpperCase()} · {c.key}
                        </span>
                        <button
                          type="button"
                          className={c.alreadyQueued ? 'tk-ghost tk-ghost-xs' : 'tk-btn-secondary'}
                          style={{ fontSize: 10.5, height: 22, padding: '0 7px' }}
                          disabled={busy || c.alreadyQueued}
                          onClick={() =>
                            onAddTask({
                              title: `[${c.key}] ${c.title}`,
                              prompt: c.prompt,
                              branch: c.suggestedBranch,
                            })
                          }
                        >
                          {c.alreadyQueued ? 'Queued ✓' : '+ Queue'}
                        </button>
                      </div>
                      <strong style={{ fontSize: 11.5, lineHeight: 1.3 }}>{c.title}</strong>
                      <code style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>{c.suggestedBranch}</code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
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
                borderRadius: 9,
                background: 'var(--raised)',
                padding: '11px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 0.65fr)', gap: 8 }}>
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
            <div className="tk-kanban-board">
              {KANBAN_COLUMNS.map((col) => {
                const colTasks = tasks.filter((t) => col.matches(t.status));
                const isDropTarget = dragOverCol === col.id;
                return (
                  <div
                    key={col.id}
                    className="tk-kanban-col"
                    data-drop-target={isDropTarget ? 'true' : undefined}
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
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '2px 3px 6px',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: col.tone,
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 600,
                            letterSpacing: '0.05em',
                            textTransform: 'uppercase',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          {col.title}
                        </span>
                      </span>
                      <span className="tk-badge tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                        {colTasks.length}
                      </span>
                    </div>

                    {colTasks.length === 0 ? (
                      <div className="tk-kanban-dropzone">
                        <span>Drop cards here</span>
                      </div>
                    ) : (
                      colTasks.map((t) => {
                        const tele = telemetryByTaskId[t.id];
                        const cardPrUrl = t.prUrl || tele?.prUrl;
                        const hasDiffStats =
                          tele && ((tele.additions ?? 0) > 0 || (tele.deletions ?? 0) > 0);
                        return (
                        <article
                          key={t.id}
                          className="tk-kanban-card"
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
                            opacity: draggingTaskId === t.id ? 0.55 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                            <strong style={{ fontSize: 12, lineHeight: 1.35, color: 'var(--ink)' }}>{t.title}</strong>
                            <button
                              type="button"
                              className="tk-ghost tk-ghost-xs"
                              style={{ padding: '0 4px', fontSize: 11, flexShrink: 0 }}
                              onClick={() => onRemoveTask(t.id)}
                              title="Remove task"
                            >
                              ×
                            </button>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span
                              className="tk-badge"
                              style={{ fontSize: 9.5, fontFamily: 'var(--mono)', ...sandboxChipStyle }}
                            >
                              {sandboxLabel}
                            </span>
                            {tele?.liveSessionStatus === 'running' && (
                              <span
                                className="tk-badge"
                                style={{
                                  fontSize: 9.5,
                                  fontFamily: 'var(--mono)',
                                  color: 'var(--accent)',
                                  background: 'color-mix(in srgb, var(--accent) 12%, var(--surface))',
                                  borderColor: 'color-mix(in srgb, var(--accent) 36%, var(--line))',
                                }}
                              >
                                ● Live
                              </span>
                            )}
                            {hasDiffStats && (
                              <span
                                className="tk-badge tk-num"
                                style={{ fontSize: 9.5, fontFamily: 'var(--mono)', gap: 4 }}
                                title={tele?.filesChanged ? `${tele.filesChanged} file(s) changed` : 'Live worktree diff'}
                              >
                                <span style={{ color: 'var(--status-good)' }}>+{tele?.additions ?? 0}</span>
                                <span style={{ color: 'var(--status-critical)' }}>-{tele?.deletions ?? 0}</span>
                              </span>
                            )}
                            {tele?.checksStatus && tele.checksStatus !== 'unknown' && (
                              <span
                                className="tk-badge"
                                style={{
                                  fontSize: 9.5,
                                  fontFamily: 'var(--mono)',
                                  color:
                                    tele.checksStatus === 'passed'
                                      ? 'var(--status-good)'
                                      : tele.checksStatus === 'failing'
                                        ? 'var(--status-critical)'
                                        : 'var(--status-warning)',
                                }}
                              >
                                {tele.checksStatus === 'passed'
                                  ? '✓ CI'
                                  : tele.checksStatus === 'failing'
                                    ? '✕ CI'
                                    : '● CI'}
                              </span>
                            )}
                            {t.branch && (
                              <code
                                style={{
                                  fontSize: 10,
                                  fontFamily: 'var(--mono)',
                                  color: 'var(--ink-muted)',
                                  wordBreak: 'break-all',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <span
                                  style={{
                                    width: 5,
                                    height: 5,
                                    borderRadius: '50%',
                                    background: col.tone,
                                    flexShrink: 0,
                                  }}
                                />
                                {t.branch}
                              </code>
                            )}
                            {t.attempts && t.attempts > 1 && (
                              <span className="tk-badge tk-num" style={{ fontSize: 9.5, fontFamily: 'var(--mono)' }}>
                                {t.attempts}×
                              </span>
                            )}
                          </div>

                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                            {t.prompt.slice(0, 110)}
                            {t.prompt.length > 110 ? '…' : ''}
                          </div>

                          {t.summary && (
                            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', lineHeight: 1.35 }}>
                              {t.summary.slice(0, 120)}
                            </div>
                          )}

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 4,
                              flexWrap: 'wrap',
                              paddingTop: 5,
                              borderTop: '1px solid color-mix(in srgb, var(--line) 70%, transparent)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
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
                                  className="tk-ghost tk-ghost-xs"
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
                                  className="tk-ghost tk-ghost-xs"
                                  style={{ fontSize: 10.5, padding: '1px 5px' }}
                                  disabled={busy}
                                  onClick={() => onMarkStatus(t.id, 'queued')}
                                >
                                  ↺ Queue
                                </button>
                              )}
                            </div>
                            {cardPrUrl && (
                              <a
                                href={cardPrUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="tk-badge"
                                style={{ fontSize: 10, color: 'var(--accent)', textDecoration: 'none' }}
                              >
                                {tele?.prNumber ? `PR #${tele.prNumber} ↗` : 'Draft PR ↗'}
                              </a>
                            )}
                          </div>
                        </article>
                        );
                      })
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

        {/* Compact Runtime Status Footer */}
        <div
          className="tk-chrome-rail"
          style={{
            padding: '7px 16px',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 11,
            color: 'var(--ink-muted)',
            flexShrink: 0,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: 'var(--mono)' }}>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: spendBlocked ? 'var(--status-warning)' : 'var(--status-good)',
              }}
            />
            Sandbox: {sandboxLabel} · Auto-Test: {autoRunTests ? 'On' : 'Off'} · Sync: .taksal/worklist.json
          </span>
          <span className="tk-num" style={{ fontFamily: 'var(--mono)' }}>
            {queuedCount} queued · {runningCount} running · {doneCount} done
          </span>
        </div>
      </section>
    </DialogLayer>
  );
}
