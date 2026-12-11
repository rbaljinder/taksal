/**
 * First-Class Workbench Settings & Appearance Modal (`pages/workbench/SettingsModal.tsx`).
 *
 * Exposes Theme (System / Light / Dark), Accent Palette, UI Density, Diff layout,
 * Reasoning defaults, and quick jumps to Env & Keys / Smart Routing / Context / Shortcuts.
 */
import { useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/ui';
import { playTurnCompleteChime, type NotifyChimePref } from './audioChime.ts';
import { UiIcon } from './uiPrimitives.tsx';

export type ThemeModePref = 'system' | 'light' | 'dark';
export type AccentPalettePref = 'cobalt' | 'emerald' | 'amber' | 'rose' | 'graphite';
export type DensityPref = 'compact' | 'comfortable' | 'spacious';

export interface SpendCapSettingsPref {
  readonly dailyWarnUsd: number;
  readonly dailyHardCapUsd: number;
  readonly repoWarnUsd: number;
  readonly hardPauseEnabled: boolean;
}

export interface SettingsModalProps {
  readonly open: boolean;
  readonly themePref: ThemeModePref;
  readonly resolvedTheme: 'light' | 'dark';
  readonly accentPalette: AccentPalettePref;
  readonly densityPref: DensityPref;
  readonly diffStyle: 'unified' | 'split';
  readonly chatPosition: 'center' | 'right';
  readonly autoWatchDiff: boolean;
  readonly compactChatMeta: boolean;
  readonly expandReasoningByDefault: boolean;
  readonly reasoningEffort: 'off' | 'low' | 'medium' | 'high';
  readonly spendCapPolicy?: SpendCapSettingsPref;
  readonly todaySpendUsd?: number;
  readonly repoSpendUsd?: number;
  readonly onChangeSpendCapPolicy?: (next: SpendCapSettingsPref) => void;
  readonly notifyChimePref?: NotifyChimePref;
  readonly onChangeNotifyChimePref?: (next: NotifyChimePref) => void;
  readonly repoPermissions?: {
    readonly allowCommands: readonly string[];
    readonly askCommands: readonly string[];
    readonly denyCommands: readonly string[];
    readonly denyPaths: readonly string[];
    readonly existsOnDisk: boolean;
  } | null;
  readonly onSaveRepoPermissions?: (patch: {
    readonly allowCsv: string;
    readonly askCsv: string;
    readonly denyCsv: string;
    readonly denyPathsCsv: string;
  }) => void;
  readonly onChangeTheme: (mode: ThemeModePref) => void;
  readonly onChangeAccent: (accent: AccentPalettePref) => void;
  readonly onChangeDensity: (density: DensityPref) => void;
  readonly onChangeDiffStyle: (style: 'unified' | 'split') => void;
  readonly onChangeChatPosition: (pos: 'center' | 'right') => void;
  readonly onToggleAutoWatchDiff: () => void;
  readonly onToggleCompactChatMeta: () => void;
  readonly onToggleExpandReasoning: () => void;
  readonly onChangeReasoningEffort: (effort: 'off' | 'low' | 'medium' | 'high') => void;
  readonly isStandaloneApp?: boolean;
  readonly hasDeferredInstallPrompt?: boolean;
  readonly onOpenDoctor: () => void;
  readonly onOpenAnalytics: () => void;
  readonly onOpenContext: () => void;
  readonly onOpenShortcuts: () => void;
  readonly onOpenAsApp?: () => void;
  readonly onClose: () => void;
}

const ACCENTS: readonly { readonly id: AccentPalettePref; readonly label: string; readonly swatch: string }[] = [
  { id: 'cobalt', label: 'Cobalt', swatch: '#4c82f7' },
  { id: 'emerald', label: 'Emerald', swatch: '#3fb950' },
  { id: 'amber', label: 'Amber', swatch: '#e3a008' },
  { id: 'rose', label: 'Rose', swatch: '#f43f5e' },
  { id: 'graphite', label: 'Graphite', swatch: '#94a3b8' },
];

export function SettingsModal({
  open,
  themePref,
  resolvedTheme,
  accentPalette,
  densityPref,
  diffStyle,
  chatPosition,
  autoWatchDiff,
  compactChatMeta,
  expandReasoningByDefault,
  reasoningEffort,
  spendCapPolicy,
  todaySpendUsd = 0,
  repoSpendUsd = 0,
  onChangeSpendCapPolicy,
  notifyChimePref,
  onChangeNotifyChimePref,
  repoPermissions,
  onSaveRepoPermissions,
  isStandaloneApp = false,
  hasDeferredInstallPrompt = false,
  onChangeTheme,
  onChangeAccent,
  onChangeDensity,
  onChangeDiffStyle,
  onChangeChatPosition,
  onToggleAutoWatchDiff,
  onToggleCompactChatMeta,
  onToggleExpandReasoning,
  onChangeReasoningEffort,
  onOpenDoctor,
  onOpenAnalytics,
  onOpenContext,
  onOpenShortcuts,
  onOpenAsApp,
  onClose,
}: SettingsModalProps) {
  const [allowRules, setAllowRules] = useState('');
  const [askRules, setAskRules] = useState('');
  const [denyRules, setDenyRules] = useState('');
  const [denyPaths, setDenyPaths] = useState('');

  useEffect(() => {
    if (!repoPermissions) return;
    setAllowRules(repoPermissions.allowCommands.join(', '));
    setAskRules(repoPermissions.askCommands.join(', '));
    setDenyRules(repoPermissions.denyCommands.join(', '));
    setDenyPaths(repoPermissions.denyPaths.join(', '));
  }, [repoPermissions]);

  if (!open) return null;

  return (
    <div
      className="tk-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 84,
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
          width: 'min(620px, 94vw)',
          maxHeight: '86vh',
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
            padding: '11px 16px',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <UiIcon name="settings" size={14} />
              <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
                Settings &amp; Appearance
              </strong>
              <kbd className="tk-kbd">⌘,</kbd>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              Theme, accent, chat ergonomics, diff layout, and agent defaults · Currently {resolvedTheme} mode
            </span>
          </div>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={onClose}
            aria-label="Close settings"
          >
            <UiIcon name="close" size={13} />
          </button>
        </div>

        <div style={{ padding: '16px 18px 18px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Appearance */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
              Appearance
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Color Theme</div>
                <div className="tk-settings-hint">Applies across workbench, syntax diffs, and previews</div>
              </div>
              <div className="tk-seg-track">
                {(['system', 'light', 'dark'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="tk-seg"
                    data-active={themePref === m ? 'true' : undefined}
                    onClick={() => onChangeTheme(m)}
                  >
                    {m[0]!.toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Accent Color</div>
                <div className="tk-settings-hint">Primary highlights, active tabs, and focus rings</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    data-active={accentPalette === a.id ? 'true' : undefined}
                    onClick={() => onChangeAccent(a.id)}
                    style={{ gap: 6 }}
                  >
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: '50%',
                        background: a.swatch,
                        display: 'inline-block',
                      }}
                    />
                    <span>{a.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Interface Density</div>
                <div className="tk-settings-hint">Controls spacing in lists, menus, and panels</div>
              </div>
              <div className="tk-seg-track">
                {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="tk-seg"
                    data-active={densityPref === d ? 'true' : undefined}
                    onClick={() => onChangeDensity(d)}
                  >
                    {d[0]!.toUpperCase() + d.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <div style={{ height: 1, background: 'var(--line)' }} />

          {/* Chat & Workbench */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
              Chat &amp; Workbench
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Diff Presentation</div>
                <div className="tk-settings-hint">Choose inline unified diff or side-by-side split</div>
              </div>
              <div className="tk-seg-track">
                {(['unified', 'split'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="tk-seg"
                    data-active={diffStyle === s ? 'true' : undefined}
                    onClick={() => onChangeDiffStyle(s)}
                  >
                    {s === 'unified' ? 'Unified' : 'Split'}
                  </button>
                ))}
              </div>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Assistant Pane Side</div>
                <div className="tk-settings-hint">Place the chat thread on the left or right of the diff</div>
              </div>
              <div className="tk-seg-track">
                <button
                  type="button"
                  className="tk-seg"
                  data-active={chatPosition === 'center' ? 'true' : undefined}
                  onClick={() => onChangeChatPosition('center')}
                >
                  Left
                </button>
                <button
                  type="button"
                  className="tk-seg"
                  data-active={chatPosition === 'right' ? 'true' : undefined}
                  onClick={() => onChangeChatPosition('right')}
                >
                  Right
                </button>
              </div>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Reasoning Effort</div>
                <div className="tk-settings-hint">Default thinking depth for agent turns</div>
              </div>
              <div className="tk-seg-track">
                {(['off', 'low', 'medium', 'high'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className="tk-seg"
                    data-active={reasoningEffort === lvl ? 'true' : undefined}
                    onClick={() => onChangeReasoningEffort(lvl)}
                  >
                    {lvl[0]!.toUpperCase() + lvl.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Quiet Chat Headers</div>
                <div className="tk-settings-hint">Hide model badges and timestamps on completed turns</div>
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={compactChatMeta ? 'true' : undefined}
                onClick={onToggleCompactChatMeta}
              >
                {compactChatMeta ? 'On' : 'Off'}
              </button>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Expand Thought Process by Default</div>
                <div className="tk-settings-hint">Keep off for a calm, answer-first chat feed</div>
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={expandReasoningByDefault ? 'true' : undefined}
                onClick={onToggleExpandReasoning}
              >
                {expandReasoningByDefault ? 'On' : 'Off'}
              </button>
            </div>

            <div className="tk-settings-row">
              <div>
                <div className="tk-settings-label">Auto-Watch Worktree Diff</div>
                <div className="tk-settings-hint">Automatically refresh git diff while editing or streaming</div>
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active={autoWatchDiff ? 'true' : undefined}
                onClick={onToggleAutoWatchDiff}
              >
                {autoWatchDiff ? 'On' : 'Off'}
              </button>
            </div>

            {onOpenAsApp && !isStandaloneApp && (
              <div className="tk-settings-row">
                <div>
                  <div className="tk-settings-label">Desktop App Window</div>
                  <div className="tk-settings-hint">Launch in a dedicated frameless PWA window</div>
                </div>
                <button
                  type="button"
                  className="tk-btn-secondary"
                  style={{ fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onOpenAsApp();
                  }}
                >
                  {hasDeferredInstallPrompt ? 'Install App' : 'Open as App'}
                </button>
              </div>
            )}
          </section>

          {spendCapPolicy && onChangeSpendCapPolicy && (
            <>
              <div style={{ height: 1, background: 'var(--line)' }} />
              <section style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                    Spend Cap Alerts
                  </div>
                  <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    Today: ${todaySpendUsd.toFixed(2)} · Active repo: ${repoSpendUsd.toFixed(2)}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  <TextField
                    label="Daily warn ($)"
                    value={String(spendCapPolicy.dailyWarnUsd)}
                    onValueChange={(v) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n >= 0) {
                        onChangeSpendCapPolicy({ ...spendCapPolicy, dailyWarnUsd: n });
                      }
                    }}
                  />
                  <TextField
                    label="Daily hard cap ($)"
                    value={String(spendCapPolicy.dailyHardCapUsd)}
                    onValueChange={(v) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n >= 0) {
                        onChangeSpendCapPolicy({ ...spendCapPolicy, dailyHardCapUsd: n });
                      }
                    }}
                  />
                  <TextField
                    label="Per-repo warn ($)"
                    value={String(spendCapPolicy.repoWarnUsd)}
                    onValueChange={(v) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n >= 0) {
                        onChangeSpendCapPolicy({ ...spendCapPolicy, repoWarnUsd: n });
                      }
                    }}
                  />
                </div>

                <div className="tk-settings-row">
                  <div>
                    <div className="tk-settings-label">Hard Pause on Multi-Agent Runs</div>
                    <div className="tk-settings-hint">Block launching new Race/DAG sweeps once daily hard cap is reached</div>
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    data-active={spendCapPolicy.hardPauseEnabled ? 'true' : undefined}
                    onClick={() =>
                      onChangeSpendCapPolicy({
                        ...spendCapPolicy,
                        hardPauseEnabled: !spendCapPolicy.hardPauseEnabled,
                      })
                    }
                  >
                    {spendCapPolicy.hardPauseEnabled ? 'Armed' : 'Warn Only'}
                  </button>
                </div>
              </section>
            </>
          )}

          {notifyChimePref && onChangeNotifyChimePref && (
            <>
              <div style={{ height: 1, background: 'var(--line)' }} />
              <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                  Turn Alerts &amp; Audio Chime
                </div>

                <div className="tk-settings-row">
                  <div>
                    <div className="tk-settings-label">Completion &amp; Approval Chime</div>
                    <div className="tk-settings-hint">Play a soft two-tone chime when an agent finishes or needs approval</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      onClick={() => playTurnCompleteChime('done')}
                      title="Preview soft completion chime"
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      data-active={notifyChimePref.audioEnabled ? 'true' : undefined}
                      onClick={() =>
                        onChangeNotifyChimePref({
                          ...notifyChimePref,
                          audioEnabled: !notifyChimePref.audioEnabled,
                        })
                      }
                    >
                      {notifyChimePref.audioEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>

                <div className="tk-settings-row">
                  <div>
                    <div className="tk-settings-label">Desktop OS Notifications</div>
                    <div className="tk-settings-hint">Fire a system alert when a background tab completes a turn</div>
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    data-active={notifyChimePref.desktopEnabled ? 'true' : undefined}
                    onClick={() => {
                      const nextEnabled = !notifyChimePref.desktopEnabled;
                      if (
                        nextEnabled &&
                        typeof Notification !== 'undefined' &&
                        Notification.permission === 'default'
                      ) {
                        void Notification.requestPermission();
                      }
                      onChangeNotifyChimePref({
                        ...notifyChimePref,
                        desktopEnabled: nextEnabled,
                      });
                    }}
                  >
                    {notifyChimePref.desktopEnabled ? 'On' : 'Off'}
                  </button>
                </div>
              </section>
            </>
          )}

          {repoPermissions && onSaveRepoPermissions && (
            <>
              <div style={{ height: 1, background: 'var(--line)' }} />
              <section style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                    Repo Permission Rules (.taksal/permissions.json)
                  </div>
                  <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                    {repoPermissions.existsOnDisk ? 'repo file' : 'defaults'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  <TextField label="Auto-allow commands" value={allowRules} onValueChange={setAllowRules} />
                  <TextField label="Always ask commands" value={askRules} onValueChange={setAskRules} />
                  <TextField label="Deny commands" value={denyRules} onValueChange={setDenyRules} />
                  <TextField label="Protected file globs" value={denyPaths} onValueChange={setDenyPaths} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ fontSize: 11.5 }}
                    onClick={() =>
                      onSaveRepoPermissions({
                        allowCsv: allowRules,
                        askCsv: askRules,
                        denyCsv: denyRules,
                        denyPathsCsv: denyPaths,
                      })
                    }
                  >
                    Save .taksal/permissions.json
                  </button>
                </div>
              </section>
            </>
          )}

          <div style={{ height: 1, background: 'var(--line)' }} />

          {/* Quick Jumps */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenDoctor();
                }}
              >
                Env &amp; Keys
              </button>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenAnalytics();
                }}
              >
                Cost &amp; Routing
              </button>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenContext();
                }}
              >
                Context &amp; Memory
              </button>
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  onClose();
                  onOpenShortcuts();
                }}
              >
                Shortcuts (?)
              </button>
            </div>
            <button type="button" className="tk-primary-cta" style={{ marginLeft: 'auto' }} onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
