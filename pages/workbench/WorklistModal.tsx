/**
 * Autonomous Task Worklist Modal (`pages/workbench/WorklistModal.tsx`).
 *
 * Wave 48.3: Queue multiple tasks per repository (`.taksal/worklist.json`),
 * launch any queued task directly into a fresh session or copy the Morning Digest.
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
  readonly onRunQueue?: (opts: { readonly autoRunTests: boolean; readonly maxTasks: number }) => void;
  readonly onCopyDigest: () => void;
  readonly onClose: () => void;
}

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
          width: 'min(740px, 95vw)',
          maxHeight: '85vh',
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
          <div>
            <strong style={{ fontSize: 13.5, fontWeight: 600 }}>Autonomous Task Worklist · {repoName}</strong>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              Persisted in <code>.taksal/worklist.json</code> · Guardrails, spend-cap &amp; auto-test queue runner
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {onRunQueue && (
              <>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  data-active={autoRunTests ? 'true' : undefined}
                  onClick={() => setAutoRunTests((v) => !v)}
                  title="Automatically run the workspace test suite after each queued task"
                >
                  Auto-Test: {autoRunTests ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ fontSize: 11.5, height: 26, padding: '0 10px' }}
                  disabled={busy || spendBlocked || queuedCount === 0}
                  onClick={() => onRunQueue({ autoRunTests, maxTasks: Math.max(1, queuedCount) })}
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

          {tasks.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center', padding: '18px 8px' }}>
              No queued tasks yet. Add tasks above to build a repo worklist.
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
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3 }}>
                      {t.prompt.slice(0, 160)}
                      {t.prompt.length > 160 ? '…' : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                    {t.status === 'queued' && (
                      <button
                        type="button"
                        className="tk-primary-cta"
                        style={{ height: 24, fontSize: 11, padding: '0 9px' }}
                        disabled={busy || spendBlocked}
                        onClick={() => onRunTaskNow(t)}
                      >
                        Dispatch →
                      </button>
                    )}
                    {t.status !== 'completed' && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-xs"
                        onClick={() => onMarkStatus(t.id, 'completed')}
                      >
                        Done
                      </button>
                    )}
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      style={{ color: 'var(--status-critical)' }}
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
