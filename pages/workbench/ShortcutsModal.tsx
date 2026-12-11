/**
 * Taksal Keyboard Shortcuts Cheat Sheet Modal (`pages/workbench/ShortcutsModal.tsx`).
 *
 * Triggered by `?` (when focus is outside inputs) or via the `⌘K` command palette.
 */
import { useEffect } from 'react';
import { UiIcon } from './uiPrimitives.tsx';

export interface ShortcutsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

interface ShortcutRow {
  readonly keys: readonly string[];
  readonly label: string;
}

const SHORTCUT_GROUPS: readonly { readonly title: string; readonly items: readonly ShortcutRow[] }[] = [
  {
    title: 'Command & Discovery',
    items: [
      { keys: ['⌘', 'K'], label: 'Open Command Palette (actions, modes, sessions)' },
      { keys: ['⌘', 'P'], label: 'Quick Open File & Code Symbol Jump' },
      { keys: ['⌘', '⇧', 'F'], label: 'Cross-Repo Ripgrep & Session History Search' },
      { keys: ['⌘', 'I'], label: 'Toggle Unified Notification Inbox' },
      { keys: ['⌘', ','], label: 'Open Settings & Appearance (Theme, Accent, Density)' },
      { keys: ['?'], label: 'Open this Keyboard Shortcuts Cheat Sheet' },
      { keys: ['Esc'], label: 'Close active modal, popover, or search overlay' },
    ],
  },
  {
    title: 'Workspace Layout & Panes',
    items: [
      { keys: ['⌘', '1'], label: 'Build Preset (Split Chat + Diff)' },
      { keys: ['⌘', '2'], label: 'Review Preset (Full-Width Split Diff)' },
      { keys: ['⌘', '3'], label: 'Chat Preset (Centered Thread)' },
      { keys: ['⌘', 'B'], label: 'Cycle Sessions Sidebar (Wide / Rail / Hidden)' },
      { keys: ['⌘', '⇧', 'B'], label: 'Open Branches & Stash Switcher Drawer' },
      { keys: ['⌘', 'E'], label: 'Toggle Diff & Code Pane' },
      { keys: ['⌘', '⇧', 'E'], label: 'Toggle Repository File Tree Rail' },
      { keys: ['⌘', 'L'], label: 'Toggle Assistant Chat Pane' },
      { keys: ['⌘', 'J'], label: 'Toggle Bottom Drawer (Terminal, Verify, Processes)' },
      { keys: ['⌘', '⇧', 'O'], label: 'Toggle Live Multi-Session Observe View' },
    ],
  },
  {
    title: 'Agent & Diff Review',
    items: [
      { keys: ['⇧', 'Tab'], label: 'Toggle Plan Mode vs. Execute Mode' },
      { keys: ['j', '/', 'k'], label: 'Next / Previous changed file in Diff view' },
      { keys: ['[', '/', ']'], label: 'Previous / Next hunk across changed files' },
      { keys: ['a'], label: 'Accept (Stage) focused hunk or file' },
      { keys: ['x'], label: 'Revert focused hunk (asks confirmation first)' },
      { keys: ['c'], label: 'Add inline review comment on focused hunk/file' },
      { keys: ['v'], label: 'Toggle Viewed checkmark on focused diff file' },
      { keys: ['s'], label: 'Stage / Unstage focused diff file' },
      { keys: ['r'], label: 'Run Pre-PR Diff Review on active worktree' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="tk-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 82,
        background: 'color-mix(in srgb, var(--ink) 42%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="tk-modal-card"
        style={{
          width: 'min(760px, 94vw)',
          maxHeight: '84vh',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          className="tk-chrome-rail"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <kbd className="tk-kbd">?</kbd>
            <strong style={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em' }}>
              Keyboard Shortcuts
            </strong>
            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              Use <code style={{ fontFamily: 'var(--mono)' }}>Ctrl</code> instead of{' '}
              <code style={{ fontFamily: 'var(--mono)' }}>⌘</code> on Linux / Windows
            </span>
          </div>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={onClose}
            aria-label="Close shortcuts"
          >
            <UiIcon name="close" size={13} />
          </button>
        </div>

        <div
          style={{
            padding: '14px 16px 18px',
            overflow: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
            gap: 14,
          }}
        >
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 8,
                background: 'var(--ground)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  color: 'var(--ink-muted)',
                  paddingBottom: 4,
                  borderBottom: '1px solid color-mix(in srgb, var(--line) 65%, transparent)',
                }}
              >
                {group.title}
              </div>
              {group.items.map((item) => (
                <div
                  key={item.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    fontSize: 11.5,
                    lineHeight: 1.35,
                  }}
                >
                  <span style={{ color: 'var(--ink)' }}>{item.label}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    {item.keys.map((k, idx) =>
                      k === '/' ? (
                        <span key={idx} style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          /
                        </span>
                      ) : (
                        <kbd key={idx} className="tk-kbd">
                          {k}
                        </kbd>
                      ),
                    )}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
