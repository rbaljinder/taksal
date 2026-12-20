import { DialogLayer } from './DialogLayer.tsx';
import { shortcut } from './desktopLayout.ts';
/**
 * First-Class Workbench Settings & Appearance Modal (`pages/workbench/SettingsModal.tsx`).
 *
 * Exposes Theme (System / Light / Dark), Accent Palette, UI Density, Diff layout,
 * Reasoning defaults, and quick jumps to Env & Keys / Smart Routing / Context / Shortcuts.
 */
import { useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/ui';
import { playTurnCompleteChime, type NotifyChimePref } from './audioChime.ts';
import {
  RemoteCompanionSection,
  type RemoteCompanionInfoUi,
} from './RemoteCompanionSection.tsx';
import type { EnvironmentDoctorViewReport } from './EnvironmentDoctorModal.tsx';
import type { RoutingPresetView, SmartRoutingPolicyView } from './AnalyticsModal.tsx';
import type { ContextBudgetView } from './ContextSkillsModal.tsx';
import { UiIcon } from './uiPrimitives.tsx';

export type ThemeModePref = 'system' | 'light' | 'dark';
export type AccentPalettePref = 'mono' | 'warm' | 'cobalt' | 'emerald' | 'amber' | 'rose' | 'graphite';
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
    readonly sandboxShell?: 'host' | 'os';
    readonly sandboxNetwork?: 'none' | 'host';
    readonly existsOnDisk: boolean;
  } | null;
  readonly onSaveRepoPermissions?: (patch: {
    readonly allowCsv?: string;
    readonly askCsv?: string;
    readonly denyCsv?: string;
    readonly denyPathsCsv?: string;
    readonly sandboxShell?: 'host' | 'os';
    readonly sandboxNetwork?: 'none' | 'host';
  }) => void;
  readonly repoHooks?: {
    readonly hooks: readonly {
      readonly id: string;
      readonly event: string;
      readonly matcher?: string;
      readonly command: string;
      readonly description?: string;
      readonly enabled: boolean;
    }[];
    readonly presets: readonly {
      readonly id: string;
      readonly title: string;
      readonly description: string;
      readonly event: string;
    }[];
    readonly existsOnDisk: boolean;
    readonly lastTestMessage?: string | null;
  } | null;
  readonly onInstallHookPreset?: (presetId: string) => void;
  readonly onRemoveHook?: (hookId: string) => void;
  readonly onTestHooks?: (event: 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop' | 'SubagentStop') => void;
  readonly externalSetup?: {
    readonly rules: readonly {
      readonly source: string;
      readonly relativePath: string;
      readonly title: string;
      readonly preview: string;
    }[];
    readonly cliSessions: readonly {
      readonly id: string;
      readonly tool: string;
      readonly filePath: string;
      readonly title: string;
      readonly messageCount: number;
    }[];
    readonly lastMessage?: string | null;
  } | null;
  readonly onImportExternalRules?: () => void;
  readonly onImportCliSession?: (filePath: string) => void;
  readonly remoteRunners?: {
    readonly runners: readonly {
      readonly name: string;
      readonly host: string;
      readonly user: string;
      readonly port: number;
      readonly remoteWorkdir: string;
    }[];
    readonly dockerInstalled: boolean;
    readonly dockerDaemonReachable: boolean;
    readonly dockerNote: string;
    readonly osSandbox?: {
      readonly platform: string;
      readonly engine: 'sandbox-exec' | 'bwrap' | 'none';
      readonly available: boolean;
      readonly note: string;
    } | null;
    readonly lastMessage?: string | null;
  } | null;
  readonly onSaveRemoteRunner?: (input: { name: string; host: string; user: string; port: number; remoteWorkdir: string }) => void;
  readonly onRemoveRemoteRunner?: (name: string) => void;
  readonly onProbeRemoteRunner?: (name: string) => void;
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
  readonly remoteCompanionInfo?: RemoteCompanionInfoUi | null;
  readonly remoteCompanionLoading?: boolean;
  readonly onRefreshRemoteCompanion?: () => void;
  readonly doctorReport?: EnvironmentDoctorViewReport | null;
  readonly doctorLoading?: boolean;
  readonly onRefreshDoctor?: () => void;
  readonly routingPolicy?: SmartRoutingPolicyView | null;
  readonly savingRoutingPolicy?: boolean;
  readonly onChangeRoutingPreset?: (preset: RoutingPresetView) => void;
  readonly contextBudget?: ContextBudgetView | null;
  readonly activePinnedCount?: number;
  readonly activeSkillsCount?: number;
  readonly repoMemoryCount?: number;
  readonly onClose: () => void;
}

const ACCENTS: readonly { readonly id: AccentPalettePref; readonly label: string; readonly swatch: string }[] = [
  { id: 'mono', label: 'Monochrome', swatch: '#141413' },
  { id: 'warm', label: 'Warm Editorial', swatch: '#b85432' },
  { id: 'cobalt', label: 'Cobalt', swatch: '#4c82f7' },
  { id: 'emerald', label: 'Emerald', swatch: '#3fb950' },
  { id: 'amber', label: 'Amber', swatch: '#e3a008' },
  { id: 'rose', label: 'Rose', swatch: '#f43f5e' },
  { id: 'graphite', label: 'Graphite', swatch: '#94a3b8' },
];

export type SettingsSectionId =
  | 'appearance'
  | 'permissions'
  | 'hooks'
  | 'import'
  | 'sandboxes'
  | 'remote'
  | 'control_env'
  | 'control_cost'
  | 'control_context';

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
  repoHooks,
  onInstallHookPreset,
  onRemoveHook,
  onTestHooks,
  externalSetup,
  onImportExternalRules,
  onImportCliSession,
  remoteRunners,
  onSaveRemoteRunner,
  onRemoveRemoteRunner,
  onProbeRemoteRunner,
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
  remoteCompanionInfo = null,
  remoteCompanionLoading = false,
  onRefreshRemoteCompanion,
  doctorReport = null,
  doctorLoading = false,
  onRefreshDoctor,
  routingPolicy = null,
  savingRoutingPolicy = false,
  onChangeRoutingPreset,
  contextBudget = null,
  activePinnedCount = 0,
  activeSkillsCount = 0,
  repoMemoryCount = 0,
  onClose,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance');
  const [allowRules, setAllowRules] = useState('');
  const [askRules, setAskRules] = useState('');
  const [denyRules, setDenyRules] = useState('');
  const [denyPaths, setDenyPaths] = useState('');
  const [runnerName, setRunnerName] = useState('');
  const [runnerTarget, setRunnerTarget] = useState('');
  const [runnerDir, setRunnerDir] = useState('');

  useEffect(() => {
    if (!repoPermissions) return;
    setAllowRules(repoPermissions.allowCommands.join(', '));
    setAskRules(repoPermissions.askCommands.join(', '));
    setDenyRules(repoPermissions.denyCommands.join(', '));
    setDenyPaths(repoPermissions.denyPaths.join(', '));
  }, [repoPermissions]);

  if (!open) return null;

  const navItems: {
    readonly id: SettingsSectionId;
    readonly label: string;
    readonly badge?: string | number;
    readonly dotTone?: string;
    readonly visible: boolean;
  }[] = [
    { id: 'appearance', label: 'Appearance', visible: true },
    {
      id: 'permissions',
      label: 'Permissions',
      badge: repoPermissions?.existsOnDisk ? 'repo' : undefined,
      visible: Boolean(repoPermissions && onSaveRepoPermissions),
    },
    {
      id: 'hooks',
      label: 'Lifecycle Hooks',
      badge: repoHooks ? repoHooks.hooks.length : undefined,
      visible: Boolean(repoHooks && onInstallHookPreset),
    },
    {
      id: 'import',
      label: 'Import Rules',
      badge: externalSetup ? externalSetup.rules.length : undefined,
      visible: Boolean(externalSetup && (onImportExternalRules || onImportCliSession)),
    },
    {
      id: 'sandboxes',
      label: 'Sandboxes & SSH',
      dotTone:
        remoteRunners?.osSandbox?.available || remoteRunners?.dockerDaemonReachable
          ? 'var(--status-good)'
          : 'var(--line-strong)',
      visible: Boolean(remoteRunners),
    },
    {
      id: 'remote',
      label: 'Remote & Mobile',
      badge: 'QR',
      visible: Boolean(onRefreshRemoteCompanion),
    },
    {
      id: 'control_env',
      label: 'Env & Keys',
      visible: true,
    },
    {
      id: 'control_cost',
      label: 'Cost & Routing',
      badge: todaySpendUsd > 0 ? `$${todaySpendUsd.toFixed(2)}` : undefined,
      visible: true,
    },
    {
      id: 'control_context',
      label: 'Context & Memory',
      visible: true,
    },
  ];

  const visibleNavItems = navItems.filter((item) => item.visible);
  const effectiveSection: SettingsSectionId = visibleNavItems.some((item) => item.id === activeSection)
    ? activeSection
    : 'appearance';

  return (
    <DialogLayer title="Settings & Appearance" onDismiss={onClose}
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
    >
      <div
        className="tk-modal-card"
        style={{
          width: 'min(820px, 94vw)',
          height: 'min(620px, 86vh)',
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
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <UiIcon name="settings" size={14} />
              <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
                Settings &amp; Appearance
              </strong>
              <kbd className="tk-kbd">{shortcut('⌘,')}</kbd>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              Theme, accent, chat ergonomics, hooks, permissions, and sandboxes · Currently {resolvedTheme} mode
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

        <div className="tk-settings-body">
          <nav className="tk-settings-nav" aria-label="Settings categories">
            {visibleNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tk-settings-nav-btn"
                data-active={effectiveSection === item.id ? 'true' : undefined}
                onClick={() => setActiveSection(item.id)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  {item.dotTone && (
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: item.dotTone,
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.label}
                  </span>
                </span>
                {item.badge !== undefined && (
                  <span className="tk-badge tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)', padding: '0px 5px' }}>
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="tk-settings-pane">
            {effectiveSection === 'appearance' && (
              <>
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
              </>
            )}

            {effectiveSection === 'permissions' && repoPermissions && onSaveRepoPermissions && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Repo Permission Rules</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Deterministic allow / ask / deny shell policies stored in <code>.taksal/permissions.json</code>
                    </div>
                  </div>
                  <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                    {repoPermissions.existsOnDisk ? 'repo file' : 'defaults'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  <TextField label="Auto-allow commands" value={allowRules} onValueChange={setAllowRules} />
                  <TextField label="Always ask commands" value={askRules} onValueChange={setAskRules} />
                  <TextField label="Deny commands" value={denyRules} onValueChange={setDenyRules} />
                  <TextField label="Protected file globs" value={denyPaths} onValueChange={setDenyPaths} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                  <button
                    type="button"
                    className="tk-primary-cta"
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
            )}

            {effectiveSection === 'hooks' && repoHooks && onInstallHookPreset && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Lifecycle Hooks</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Deterministic shell hooks in <code>.taksal/hooks.json</code> for SessionStart, PreToolUse, PostToolUse, Stop, and SubagentStop
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="tk-badge tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)' }}>
                      {repoHooks.hooks.length} active
                    </span>
                    {onTestHooks && (
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ fontSize: 11 }}
                        onClick={() => onTestHooks('PreToolUse')}
                        title="Run a dry-run PreToolUse test against active hooks"
                      >
                        Dry-Run Test
                      </button>
                    )}
                  </div>
                </div>

                {repoHooks.hooks.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {repoHooks.hooks.map((h) => (
                      <div
                        key={h.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--line)',
                          background: 'var(--raised)',
                        }}
                      >
                        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="tk-badge" style={{ fontSize: 9.5, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                              {h.event}
                            </span>
                            <strong style={{ fontSize: 11.5 }}>{h.id}</strong>
                            {h.matcher && h.matcher !== '*' && (
                              <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                                match: {h.matcher}
                              </span>
                            )}
                          </div>
                          {h.description && (
                            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{h.description}</span>
                          )}
                        </div>
                        {onRemoveHook && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            style={{ fontSize: 10.5, flexShrink: 0 }}
                            onClick={() => onRemoveHook(h.id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ink-muted)',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px dashed var(--line-strong)',
                      background: 'color-mix(in srgb, var(--raised) 50%, transparent)',
                    }}
                  >
                    No active hooks installed yet. Pick a one-click preset below to write <code>.taksal/hooks.json</code>.
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                    One-Click Hook Presets
                  </div>
                  <div className="tk-settings-hook-grid">
                    {repoHooks.presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="tk-settings-hook-card"
                        onClick={() => onInstallHookPreset(p.id)}
                        title={p.description}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, width: '100%' }}>
                          <span className="tk-badge" style={{ fontSize: 9.5, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                            {p.event}
                          </span>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)' }}>+ Install</span>
                        </div>
                        <strong style={{ fontSize: 12, color: 'var(--ink)', lineHeight: 1.3 }}>{p.title}</strong>
                        <span style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.38 }}>{p.description}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {repoHooks.lastTestMessage && (
                  <div
                    style={{
                      fontSize: 11,
                      fontFamily: 'var(--mono)',
                      color: 'var(--ink-muted)',
                      padding: '6px 9px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                    }}
                  >
                    {repoHooks.lastTestMessage}
                  </div>
                )}
              </section>
            )}

            {effectiveSection === 'import' && externalSetup && (onImportExternalRules || onImportCliSession) && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Import Rules &amp; Local CLI Sessions</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Bring in repo instructions (<code>CLAUDE.md</code>, <code>AGENTS.md</code>, <code>.cursor/rules</code>) or recent CLI sessions
                    </div>
                  </div>
                  {onImportExternalRules && externalSetup.rules.length > 0 && (
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      style={{ fontSize: 11 }}
                      onClick={onImportExternalRules}
                    >
                      Import {externalSetup.rules.length} Rule File(s)
                    </button>
                  )}
                </div>

                {externalSetup.rules.length > 0 ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {externalSetup.rules.map((r) => (
                      <span
                        key={r.relativePath}
                        className="tk-badge"
                        style={{ fontSize: 10.5, fontFamily: 'var(--mono)' }}
                        title={r.preview}
                      >
                        {r.relativePath}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ink-muted)',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px dashed var(--line-strong)',
                      background: 'color-mix(in srgb, var(--raised) 50%, transparent)',
                    }}
                  >
                    No <code>.cursor/rules</code>, <code>CLAUDE.md</code>, or <code>AGENTS.md</code> files found in this repo.
                  </div>
                )}

                {externalSetup.cliSessions.length > 0 && onImportCliSession && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                      Recent Local CLI Threads (~/.claude &amp; ~/.codex)
                    </div>
                    {externalSetup.cliSessions.slice(0, 5).map((s) => (
                      <div
                        key={s.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 9px',
                          borderRadius: 8,
                          border: '1px solid var(--line)',
                          background: 'var(--raised)',
                        }}
                      >
                        <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 }}>
                          <span className="tk-badge" style={{ fontSize: 9.5, fontFamily: 'var(--mono)', marginRight: 6 }}>
                            {s.tool === 'claude_code' ? 'Claude' : 'Codex'}
                          </span>
                          {s.title}
                        </div>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          style={{ fontSize: 10.5, flexShrink: 0 }}
                          onClick={() => onImportCliSession(s.filePath)}
                        >
                          Import
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {externalSetup.lastMessage && (
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{externalSetup.lastMessage}</div>
                )}
              </section>
            )}

            {effectiveSection === 'sandboxes' && remoteRunners && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Remote SSH &amp; Docker Sandboxes</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Isolated containers &amp; remote SSH targets stored in <code>.taksal/runners.json</code>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {remoteRunners.osSandbox && (
                      <span
                        className="tk-badge"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 600,
                          color: remoteRunners.osSandbox.available ? 'var(--status-good)' : 'var(--ink-muted)',
                          background: remoteRunners.osSandbox.available
                            ? 'color-mix(in srgb, var(--status-good) 12%, var(--surface))'
                            : 'var(--raised)',
                          borderColor: remoteRunners.osSandbox.available
                            ? 'color-mix(in srgb, var(--status-good) 38%, var(--line))'
                            : 'var(--line)',
                        }}
                        title={remoteRunners.osSandbox.note}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: remoteRunners.osSandbox.available ? 'var(--status-good)' : 'var(--line-strong)',
                          }}
                        />
                        OS Sandbox:{' '}
                        {remoteRunners.osSandbox.available
                          ? remoteRunners.osSandbox.engine === 'sandbox-exec'
                            ? 'Seatbelt Ready'
                            : 'Bubblewrap Ready'
                          : 'Unavailable'}
                      </span>
                    )}
                    <span
                      className="tk-badge"
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: remoteRunners.dockerDaemonReachable ? 'var(--status-good)' : 'var(--ink-muted)',
                        background: remoteRunners.dockerDaemonReachable
                          ? 'color-mix(in srgb, var(--status-good) 12%, var(--surface))'
                          : 'var(--raised)',
                        borderColor: remoteRunners.dockerDaemonReachable
                          ? 'color-mix(in srgb, var(--status-good) 38%, var(--line))'
                          : 'var(--line)',
                      }}
                      title={remoteRunners.dockerNote}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: remoteRunners.dockerDaemonReachable ? 'var(--status-good)' : 'var(--line-strong)',
                        }}
                      />
                      Docker: {remoteRunners.dockerDaemonReachable ? 'Ready' : remoteRunners.dockerInstalled ? 'Daemon Offline' : 'Not Installed'}
                    </span>
                  </div>
                </div>

                {repoPermissions && onSaveRepoPermissions && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong style={{ fontSize: 12 }}>Agent <code>run_shell</code> Isolation</strong>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                          Route live agent shell commands through zero-Docker OS sandboxing (<code>bwrap</code> / <code>sandbox-exec</code>) with automatic host fallback.
                        </div>
                      </div>
                      <div className="tk-seg-track">
                        <button
                          type="button"
                          className="tk-seg"
                          data-active={(repoPermissions.sandboxShell ?? 'host') === 'host' ? 'true' : undefined}
                          onClick={() => onSaveRepoPermissions({ sandboxShell: 'host' })}
                        >
                          Host
                        </button>
                        <button
                          type="button"
                          className="tk-seg"
                          data-active={repoPermissions.sandboxShell === 'os' ? 'true' : undefined}
                          onClick={() => onSaveRepoPermissions({ sandboxShell: 'os' })}
                          title={remoteRunners.osSandbox?.note ?? 'Run agent shell commands in OS sandbox'}
                        >
                          OS Sandbox
                        </button>
                      </div>
                    </div>
                    {repoPermissions.sandboxShell === 'os' && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4, borderTop: '1px solid var(--line)' }}>
                        <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          Sandbox network policy (<code>.taksal/permissions.json</code>)
                        </span>
                        <div className="tk-seg-track">
                          <button
                            type="button"
                            className="tk-seg"
                            data-active={(repoPermissions.sandboxNetwork ?? 'none') === 'none' ? 'true' : undefined}
                            onClick={() => onSaveRepoPermissions({ sandboxNetwork: 'none' })}
                          >
                            Network: None
                          </button>
                          <button
                            type="button"
                            className="tk-seg"
                            data-active={repoPermissions.sandboxNetwork === 'host' ? 'true' : undefined}
                            onClick={() => onSaveRepoPermissions({ sandboxNetwork: 'host' })}
                          >
                            Network: Host
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {remoteRunners.runners.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {remoteRunners.runners.map((r) => (
                      <div
                        key={r.name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--line)',
                          background: 'var(--raised)',
                          fontSize: 11.5,
                        }}
                      >
                        <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong style={{ marginRight: 8 }}>{r.name}</strong>
                          <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                            {r.user}@{r.host}:{r.port} · {r.remoteWorkdir}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          {onProbeRemoteRunner && (
                            <button type="button" className="tk-ghost tk-ghost-xs" onClick={() => onProbeRemoteRunner(r.name)}>
                              Probe
                            </button>
                          )}
                          {onRemoveRemoteRunner && (
                            <button type="button" className="tk-ghost tk-ghost-xs" onClick={() => onRemoveRemoteRunner(r.name)}>
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ink-muted)',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px dashed var(--line-strong)',
                      background: 'color-mix(in srgb, var(--raised) 50%, transparent)',
                    }}
                  >
                    No remote SSH/VM runners configured yet. Add one below for unattended cloud/VM worklist runs.
                  </div>
                )}

                {onSaveRemoteRunner && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                      Add Remote SSH Runner
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 1.35fr) auto', gap: 8, alignItems: 'end' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--ink-muted)' }}>Runner</span>
                        <div className="tk-compact-field">
                          <TextField label="Runner name" labelHidden value={runnerName} onValueChange={setRunnerName} placeholder="cloud-vm" />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--ink-muted)' }}>Host</span>
                        <div className="tk-compact-field">
                          <TextField label="SSH target" labelHidden value={runnerTarget} onValueChange={setRunnerTarget} placeholder="user@host:22" />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--ink-muted)' }}>Workdir</span>
                        <div className="tk-compact-field">
                          <TextField label="Remote workdir" labelHidden value={runnerDir} onValueChange={setRunnerDir} placeholder="/srv/repo" />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ fontSize: 11, height: 26 }}
                        disabled={!runnerName.trim() || !runnerTarget.trim() || !runnerDir.trim()}
                        onClick={() => {
                          const raw = runnerTarget.trim();
                          const [uPart, hostPort] = raw.includes('@') ? raw.split('@', 2) : ['ubuntu', raw];
                          const [host, portStr] = (hostPort ?? '').split(':', 2);
                          onSaveRemoteRunner({
                            name: runnerName.trim(),
                            user: uPart || 'ubuntu',
                            host: host || '',
                            port: Number(portStr) || 22,
                            remoteWorkdir: runnerDir.trim(),
                          });
                          setRunnerName('');
                          setRunnerTarget('');
                          setRunnerDir('');
                        }}
                      >
                        Add Runner →
                      </button>
                    </div>
                  </div>
                )}

                {remoteRunners.lastMessage && (
                  <div
                    style={{
                      fontSize: 11,
                      fontFamily: 'var(--mono)',
                      color: 'var(--ink-muted)',
                      padding: '6px 9px',
                      borderRadius: 6,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                    }}
                  >
                    {remoteRunners.lastMessage}
                  </div>
                )}
              </section>
            )}

            {effectiveSection === 'remote' && onRefreshRemoteCompanion && (
              <section>
                <RemoteCompanionSection
                  info={remoteCompanionInfo}
                  loading={remoteCompanionLoading}
                  onRefresh={onRefreshRemoteCompanion}
                />
              </section>
            )}

            {effectiveSection === 'control_env' && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Environment Doctor, Provider Keys &amp; CLI Auth</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Live readiness for LLM keys, ACP workers, OS/Docker sandboxes, and CLI toolchain.
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {doctorReport && (
                      <span
                        className="tk-badge tk-num"
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--mono)',
                          color: doctorReport.canRunLiveAi ? 'var(--status-good)' : 'var(--status-warning)',
                        }}
                      >
                        {doctorReport.readyCount}/{doctorReport.totalCount} ready
                      </span>
                    )}
                    {onRefreshDoctor && (
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        style={{ fontSize: 11 }}
                        disabled={doctorLoading}
                        onClick={onRefreshDoctor}
                      >
                        {doctorLoading ? 'Checking…' : 'Re-check'}
                      </button>
                    )}
                  </div>
                </div>

                {doctorReport && doctorReport.items.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                    {doctorReport.items.slice(0, 8).map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--line)',
                          background: 'var(--raised)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <strong style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.name}
                          </strong>
                          <span
                            className="tk-badge"
                            style={{
                              fontSize: 9.5,
                              fontFamily: 'var(--mono)',
                              color:
                                item.status === 'ready'
                                  ? 'var(--status-good)'
                                  : item.status === 'warning'
                                    ? 'var(--status-warning)'
                                    : 'var(--ink-muted)',
                            }}
                          >
                            {item.status}
                          </span>
                        </div>
                        <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.detail}>
                          {item.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      border: '1px dashed var(--line-strong)',
                      borderRadius: 10,
                      padding: 12,
                      background: 'var(--raised)',
                      fontSize: 12,
                      color: 'var(--ink-muted)',
                    }}
                  >
                    Run a quick environment check to inspect API keys, ACP CLI workers, sandboxes, and toolchain status.
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    onClick={() => {
                      onClose();
                      onOpenDoctor();
                    }}
                  >
                    Open Full Doctor &amp; Diagnostic Bundle →
                  </button>
                </div>
              </section>
            )}

            {effectiveSection === 'control_cost' && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Spend Caps, Analytics &amp; Smart Routing</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      Live daily spend guardrails and automatic model-tier routing preset.
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Today Spend</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      ${todaySpendUsd.toFixed(3)}
                    </div>
                  </div>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Active Repo</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      ${repoSpendUsd.toFixed(3)}
                    </div>
                  </div>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Daily Hard Cap</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      ${(spendCapPolicy?.dailyHardCapUsd ?? 20).toFixed(2)}
                    </div>
                  </div>
                </div>

                {onChangeRoutingPreset && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 12 }}>Smart Routing Preset</strong>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                        Balances frontier reasoning models vs fast, low-cost worker tiers.
                      </div>
                    </div>
                    <div className="tk-seg-track">
                      {(['balanced', 'max_quality', 'low_cost'] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="tk-seg"
                          disabled={savingRoutingPolicy}
                          data-active={(routingPolicy?.preset ?? 'balanced') === preset ? 'true' : undefined}
                          onClick={() => onChangeRoutingPreset(preset)}
                        >
                          {preset === 'balanced' ? 'Balanced' : preset === 'max_quality' ? 'Max Quality' : 'Low Cost'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {spendCapPolicy && onChangeSpendCapPolicy && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                        <span style={{ color: 'var(--ink-muted)' }}>Warn $</span>
                        <div className="tk-compact-field" style={{ width: 68 }}>
                          <TextField
                            label="Daily warn USD"
                            labelHidden
                            value={String(spendCapPolicy.dailyWarnUsd)}
                            onValueChange={(raw) => {
                              const parsed = Number(raw);
                              if (!Number.isFinite(parsed) || parsed <= 0) return;
                              const val = Math.max(0.25, parsed);
                              onChangeSpendCapPolicy({
                                ...spendCapPolicy,
                                dailyWarnUsd: val,
                                dailyHardCapUsd: Math.max(val, spendCapPolicy.dailyHardCapUsd),
                              });
                            }}
                          />
                        </div>
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                        <span style={{ color: 'var(--ink-muted)' }}>Cap $</span>
                        <div className="tk-compact-field" style={{ width: 68 }}>
                          <TextField
                            label="Daily hard cap USD"
                            labelHidden
                            value={String(spendCapPolicy.dailyHardCapUsd)}
                            onValueChange={(raw) => {
                              const parsed = Number(raw);
                              if (!Number.isFinite(parsed) || parsed <= 0) return;
                              const val = Math.max(spendCapPolicy.dailyWarnUsd, parsed);
                              onChangeSpendCapPolicy({ ...spendCapPolicy, dailyHardCapUsd: val });
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      data-active={spendCapPolicy.hardPauseEnabled ? 'true' : undefined}
                      style={{ fontSize: 11 }}
                      onClick={() =>
                        onChangeSpendCapPolicy({
                          ...spendCapPolicy,
                          hardPauseEnabled: !spendCapPolicy.hardPauseEnabled,
                        })
                      }
                    >
                      Hard Pause: {spendCapPolicy.hardPauseEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    onClick={() => {
                      onClose();
                      onOpenAnalytics();
                    }}
                  >
                    Open Full Cost Analytics &amp; Tier Breakdown →
                  </button>
                </div>
              </section>
            )}

            {effectiveSection === 'control_context' && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <strong style={{ fontSize: 13 }}>Context Budget, Skills, Personas &amp; Repo Memory</strong>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                    Live token budget utilization and pinned context inventory for the active session.
                  </div>
                </div>

                {contextBudget && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--raised)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, fontFamily: 'var(--mono)' }}>
                      <span>
                        Token Budget: <strong>{contextBudget.totalTokens.toLocaleString()}</strong> / {contextBudget.limitTokens.toLocaleString()}
                      </span>
                      <span
                        className="tk-badge tk-num"
                        style={{
                          fontSize: 10,
                          color:
                            contextBudget.status === 'critical'
                              ? 'var(--status-critical)'
                              : contextBudget.status === 'warn'
                                ? 'var(--status-warning)'
                                : 'var(--status-good)',
                        }}
                      >
                        {contextBudget.utilizationPct}% · {contextBudget.status}
                      </span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--line)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(2, contextBudget.utilizationPct))}%`,
                          height: '100%',
                          background:
                            contextBudget.status === 'critical'
                              ? 'var(--status-critical)'
                              : contextBudget.status === 'warn'
                                ? 'var(--status-warning)'
                                : 'var(--accent)',
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Pinned Items</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      {activePinnedCount}
                    </div>
                  </div>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Repo Skills</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      {activeSkillsCount}
                    </div>
                  </div>
                  <div style={{ padding: '9px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--raised)' }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>Repo Memories</div>
                    <div className="tk-num" style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--mono)', marginTop: 3 }}>
                      {repoMemoryCount}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="tk-primary-cta"
                    onClick={() => {
                      onClose();
                      onOpenContext();
                    }}
                  >
                    Open Full Context, Skills &amp; Memory →
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Pinned Quick Jumps & Done Footer */}
        <div
          className="tk-chrome-rail"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '10px 16px',
            borderTop: '1px solid var(--line)',
            flexShrink: 0,
          }}
        >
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
    </DialogLayer>
  );
}
