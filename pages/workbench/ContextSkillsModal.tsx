/**
 * Unified Skills, Plugins & Context Management Modal.
 *
 * Keeps code visibility front-and-center:
 * - Context Budget tab: live token breakdown (System, Skills, Pinned Code/Specs, History),
 *   pinned files/specs with jump-to-code links, quick pin actions, and one-click Compact History.
 * - Skills tab: built-in + repo-discovered SKILL.md entries (.taksal / .claude / .agents)
 *   with per-session enable/disable toggles.
 * - Plugins & MCP tab: built-in Taksal toolkits + discovered .mcp.json servers.
 */
import { useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { formatTokens } from '../workbenchHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export interface SessionContextItemRow {
  readonly id: number;
  readonly session_id: number;
  readonly kind: string;
  readonly ref: string;
  readonly title: string;
  readonly content: string | null;
  readonly tokens_est: number | null;
  readonly pinned: boolean | number | null;
  readonly enabled: boolean | number | null;
  readonly created_at: string;
}

export interface DiscoveredSkillEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'builtin' | 'repo';
  readonly path: string;
  readonly tokensEst: number;
}

export interface DiscoveredPluginEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: 'builtin' | 'mcp';
  readonly description: string;
  readonly transport: string;
  readonly status: 'ready' | 'configured';
}

export interface ContextBudgetView {
  readonly limitTokens: number;
  readonly systemTokens: number;
  readonly skillsTokens: number;
  readonly pinnedFilesTokens: number;
  readonly historyTokens: number;
  readonly compactedTokens: number;
  readonly totalTokens: number;
  readonly utilizationPct: number;
  readonly status: 'healthy' | 'warn' | 'critical';
}

export interface SessionEfficiencyMetrics {
  readonly inputTokens: number;
  readonly cachedTokens: number;
  readonly outputTokens: number;
  readonly tokensSaved: number;
  readonly estimatedCostUsd: number;
  readonly tokenBudget: number;
  readonly autoCompactPct: number;
}

export interface PromptInspectorBlockView {
  readonly id: string;
  readonly label: string;
  readonly kind: 'system' | 'repo_map' | 'rules' | 'skills' | 'pinned' | 'compaction' | 'history';
  readonly cacheable: boolean;
  readonly tokensEst: number;
  readonly preview: string;
}

export interface PromptInspectorViewData {
  readonly totalTokens: number;
  readonly cacheableTokens: number;
  readonly cacheablePct: number;
  readonly repoMapFiles: number;
  readonly repoMapSymbols: number;
  readonly blocks: readonly PromptInspectorBlockView[];
}

export interface ContextSkillsModalProps {
  readonly sessionTitle: string;
  readonly modelLabel: string;
  readonly activeFilePath?: string | null;
  readonly budget: ContextBudgetView;
  readonly efficiency?: SessionEfficiencyMetrics;
  readonly promptInspector?: PromptInspectorViewData | null;
  readonly contextItems: readonly SessionContextItemRow[];
  readonly skills: readonly DiscoveredSkillEntry[];
  readonly plugins: readonly DiscoveredPluginEntry[];
  readonly contextPacks?: readonly {
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly files: readonly string[];
    readonly filePath: string;
  }[];
  readonly busy: boolean;
  readonly initialTab?: 'context' | 'prompt' | 'skills' | 'plugins';
  readonly onClose: () => void;
  readonly onSyncCatalog: () => void;
  readonly onInspectPrompt?: () => void;
  readonly onUpsertContext: (input: {
    kind: string;
    ref: string;
    title: string;
    content?: string;
    enabled?: boolean;
    remove?: boolean;
  }) => void;
  readonly onCompactHistory: () => void;
  readonly onUpdateBudget?: (tokenBudget: number, autoCompactPct: number) => void;
  readonly onSaveContextPack?: (name: string) => void;
  readonly onApplyContextPack?: (slug: string) => void;
  readonly onWriteMcpJson?: () => void;
  readonly onOpenFile: (path: string) => void;
}

export function ContextSkillsModal({
  sessionTitle,
  modelLabel,
  activeFilePath,
  budget,
  efficiency,
  promptInspector = null,
  contextItems,
  skills,
  plugins,
  contextPacks = [],
  busy,
  initialTab = 'context',
  onClose,
  onSyncCatalog,
  onInspectPrompt,
  onUpsertContext,
  onCompactHistory,
  onUpdateBudget,
  onSaveContextPack,
  onApplyContextPack,
  onWriteMcpJson,
  onOpenFile,
}: ContextSkillsModalProps) {
  const [tab, setTab] = useState<'context' | 'prompt' | 'skills' | 'plugins'>(initialTab);
  const [pinPath, setPinPath] = useState(activeFilePath || 'SPEC.md');
  const [noteText, setNoteText] = useState('');
  const [packNameInput, setPackNameInput] = useState('');
  const [budgetCapInput, setBudgetCapInput] = useState(String(efficiency?.tokenBudget ?? 250000));
  const [autoCompactInput, setAutoCompactInput] = useState(String(efficiency?.autoCompactPct ?? 70));

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cacheHitPct =
    efficiency && efficiency.inputTokens > 0
      ? Math.min(100, Math.round((efficiency.cachedTokens / efficiency.inputTokens) * 100))
      : 0;

  const disabledSkillRefs = new Set(
    contextItems
      .filter((c) => c.kind === 'skill' && !c.enabled)
      .map((c) => c.ref.toLowerCase()),
  );
  const disabledPluginRefs = new Set(
    contextItems
      .filter((c) => c.kind === 'plugin' && !c.enabled)
      .map((c) => c.ref.toLowerCase()),
  );

  const activePinnedItems = contextItems.filter(
    (c) => Boolean(c.enabled) && c.kind !== 'skill' && c.kind !== 'plugin',
  );

  const pctColor =
    budget.status === 'critical'
      ? 'var(--status-critical)'
      : budget.status === 'warn'
        ? 'var(--status-warning)'
        : 'var(--status-good)';

  const segPct = (tokens: number) =>
    `${Math.max(tokens > 0 ? 1.5 : 0, Math.min(100, (tokens / Math.max(1, budget.limitTokens)) * 100))}%`;

  return (
    <div
      className="tk-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        background: 'color-mix(in srgb, var(--ink) 45%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        aria-label="Skills, Plugins and Context Management"
        className="tk-modal-card"
        style={{
          width: 'min(680px, 94vw)',
          maxHeight: '86vh',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
              Context, Token Efficiency, Skills &amp; Plugins
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sessionTitle} · {modelLabel}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="tk-ghost tk-ghost-sm" disabled={busy} onClick={onSyncCatalog}>
              <UiIcon name="refresh" size={12} />
              <span>Rescan Repo</span>
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close modal">
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        <div className="tk-seg-track" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className="tk-seg"
            data-active={tab === 'context' ? 'true' : undefined}
            onClick={() => setTab('context')}
          >
            Context &amp; Efficiency ({budget.utilizationPct}%)
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={tab === 'prompt' ? 'true' : undefined}
            onClick={() => {
              setTab('prompt');
              if (!promptInspector && onInspectPrompt) onInspectPrompt();
            }}
          >
            Prompt Inspector
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={tab === 'skills' ? 'true' : undefined}
            onClick={() => setTab('skills')}
          >
            Skills ({skills.length})
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={tab === 'plugins' ? 'true' : undefined}
            onClick={() => setTab('plugins')}
          >
            Plugins &amp; MCP ({plugins.length})
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'prompt' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {promptInspector
                    ? `${formatTokens(promptInspector.totalTokens)} assembled · ${promptInspector.cacheablePct}% cacheable prefix · Repo Map (${promptInspector.repoMapFiles} files, ${promptInspector.repoMapSymbols} symbols)`
                    : 'Inspect the exact system prompt, Compact Repo Map, repo rules, live pinned context, and cacheable prefix ratio.'}
                </div>
                {onInspectPrompt && (
                  <button type="button" className="tk-btn-secondary" disabled={busy} onClick={onInspectPrompt}>
                    Refresh Breakdown
                  </button>
                )}
              </div>
              {!promptInspector ? (
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '12px 0' }}>
                  Click <strong>Refresh Breakdown</strong> to assemble the live prompt &amp; Compact Repo Map for this session.
                </div>
              ) : (
                promptInspector.blocks.map((blk) => (
                  <div
                    key={blk.id}
                    style={{
                      border: '1px solid var(--line)',
                      borderLeft: `3px solid ${blk.cacheable ? 'var(--status-good)' : 'var(--accent)'}`,
                      borderRadius: 'var(--radius)',
                      background: 'var(--raised)',
                      padding: '8px 10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong>{blk.label}</strong>
                        <span
                          style={{
                            fontSize: 10,
                            fontFamily: 'var(--mono)',
                            padding: '1px 6px',
                            borderRadius: 'var(--radius)',
                            border: '1px solid var(--line)',
                            background: 'var(--surface)',
                            color: blk.cacheable ? 'var(--status-good)' : 'var(--accent)',
                          }}
                        >
                          {blk.cacheable ? 'Cacheable Prefix' : 'Dynamic Turn'}
                        </span>
                      </div>
                      <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
                        {formatTokens(blk.tokensEst)}
                      </span>
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        padding: '6px 8px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--line)',
                        background: 'var(--ground)',
                        fontFamily: 'var(--mono)',
                        fontSize: 10.5,
                        lineHeight: 1.4,
                        maxHeight: 150,
                        overflow: 'auto',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {blk.preview}
                    </pre>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'context' && (
            <>
              {/* Split Token Efficiency & Cache Telemetry */}
              {efficiency && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                  {[
                    { label: 'Cache Hit', value: `${cacheHitPct}%`, sub: `${formatTokens(efficiency.cachedTokens)} cached`, tone: 'var(--status-good)' },
                    { label: 'Pruned / Saved', value: formatTokens(efficiency.tokensSaved), sub: 'stale tools pruned', tone: 'var(--accent)' },
                    { label: 'Split I/O', value: `${formatTokens(efficiency.inputTokens)} / ${formatTokens(efficiency.outputTokens)}`, sub: 'in / out tokens', tone: 'var(--ink)' },
                    { label: 'Session Cost', value: `$${efficiency.estimatedCostUsd.toFixed(4)}`, sub: `cap ${formatTokens(efficiency.tokenBudget)}`, tone: 'var(--ink)' },
                  ].map((m) => (
                    <div
                      key={m.label}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--raised)',
                        padding: '7px 9px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>{m.label}</span>
                      <strong className="tk-num" style={{ fontSize: 12.5, fontFamily: 'var(--mono)', color: m.tone }}>
                        {m.value}
                      </strong>
                      <span style={{ fontSize: 10, color: 'var(--ink-muted)' }}>{m.sub}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Stacked Token Utilization Bar */}
              <div
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                  <span style={{ fontWeight: 600 }}>Active Context Window</span>
                  <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: pctColor }}>
                    {formatTokens(budget.totalTokens)} / {formatTokens(budget.limitTokens)} ({budget.utilizationPct}%)
                  </span>
                </div>

                <div
                  style={{
                    height: 7,
                    width: '100%',
                    borderRadius: 4,
                    background: 'var(--surface)',
                    border: '1px solid var(--line)',
                    overflow: 'hidden',
                    display: 'flex',
                  }}
                >
                  <div style={{ width: segPct(budget.systemTokens), background: 'var(--ink-muted)' }} title="System prompt" />
                  <div style={{ width: segPct(budget.skillsTokens), background: 'var(--accent)' }} title="Active skills" />
                  <div style={{ width: segPct(budget.pinnedFilesTokens), background: 'var(--status-good)' }} title="Pinned code & specs" />
                  <div style={{ width: segPct(budget.historyTokens + budget.compactedTokens), background: 'var(--status-warning)' }} title="Conversation history" />
                </div>

                <div className="tk-num" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11, color: 'var(--ink-muted)' }}>
                  <span>System: {formatTokens(budget.systemTokens)}</span>
                  <span>Skills: {formatTokens(budget.skillsTokens)}</span>
                  <span>Pinned Code/Specs: {formatTokens(budget.pinnedFilesTokens)}</span>
                  <span>History: {formatTokens(budget.historyTokens)}</span>
                  {budget.compactedTokens > 0 && <span>Compacted: {formatTokens(budget.compactedTokens)}</span>}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4, flexWrap: 'wrap' }}>
                  {onUpdateBudget && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Cap</span>
                      <div style={{ width: 96 }}>
                        <TextField label="Budget cap" labelHidden value={budgetCapInput} onValueChange={setBudgetCapInput} placeholder="250000" />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Auto %</span>
                      <div style={{ width: 54 }}>
                        <TextField label="Auto-compact %" labelHidden value={autoCompactInput} onValueChange={setAutoCompactInput} placeholder="70" />
                      </div>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => {
                          const cap = Math.max(10_000, Number(budgetCapInput) || 250_000);
                          const pct = Math.min(95, Math.max(30, Number(autoCompactInput) || 70));
                          onUpdateBudget(cap, pct);
                        }}
                      >
                        Save Cap
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    disabled={busy}
                    onClick={onCompactHistory}
                  >
                    Compact History
                  </button>
                </div>
              </div>

              {/* Pin a Code File or Spec */}
              <form
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = pinPath.trim();
                  if (!p) return;
                  const isSpec = p.toLowerCase().endsWith('.md');
                  onUpsertContext({ kind: isSpec ? 'spec' : 'file', ref: p, title: p, enabled: true });
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <TextField
                    label="File or spec path"
                    labelHidden
                    value={pinPath}
                    onValueChange={setPinPath}
                    placeholder="server/worktree.ts or SPEC.md"
                  />
                </div>
                <button type="submit" className="tk-primary-cta" disabled={busy || !pinPath.trim()}>
                  Pin File / Spec
                </button>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  disabled={busy}
                  onClick={() => onUpsertContext({ kind: 'spec', ref: 'SPEC.md', title: 'SPEC.md', enabled: true })}
                >
                  + SPEC.md
                </button>
              </form>

              {/* Quick Steering / Architecture Note */}
              <form
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const txt = noteText.trim();
                  if (!txt) return;
                  onUpsertContext({
                    kind: 'note',
                    ref: `note-${Date.now()}`,
                    title: txt.slice(0, 64),
                    content: txt,
                    enabled: true,
                  });
                  setNoteText('');
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <TextField
                    label="Pinned architecture note"
                    labelHidden
                    value={noteText}
                    onValueChange={setNoteText}
                    placeholder="Pin a coding constraint or invariant (e.g. Never weaken path containment)..."
                  />
                </div>
                <button type="submit" className="tk-btn-secondary" disabled={busy || !noteText.trim()}>
                  Pin Note
                </button>
              </form>

              {/* Pinned Items List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Pinned Code, Specs &amp; Checkpoints ({activePinnedItems.length})
                </div>
                {activePinnedItems.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '8px 0' }}>
                    No pinned files or specs yet. Pin key source files so the agent stays anchored to your code.
                  </div>
                ) : (
                  activePinnedItems.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '7px 10px',
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--surface)',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="tk-badge">{item.kind}</span>
                          <strong style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.title}
                          </strong>
                          <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                            ~{item.tokens_est ?? 0} tok
                          </span>
                        </div>
                        {item.content && (
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.content}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        {(item.kind === 'file' || item.kind === 'spec') && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            onClick={() => {
                              onOpenFile(item.ref);
                              onClose();
                            }}
                          >
                            Inspect
                          </button>
                        )}
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          disabled={busy}
                          onClick={() =>
                            onUpsertContext({ kind: item.kind, ref: item.ref, title: item.title, remove: true })
                          }
                        >
                          Unpin
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Reusable Repo-Native Context Packs (.taksal/packs/*.json) */}
              {(onSaveContextPack || onApplyContextPack) && (
                <div
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--raised)',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 11.5 }}>Reusable Context Packs (<code>.taksal/packs/*.json</code>)</strong>
                    <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                      {contextPacks.length} saved pack{contextPacks.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {onSaveContextPack && (
                    <form
                      style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!packNameInput.trim()) return;
                        onSaveContextPack(packNameInput.trim());
                        setPackNameInput('');
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <TextField
                          label="Context pack name"
                          labelHidden
                          value={packNameInput}
                          onValueChange={setPackNameInput}
                          placeholder="Save pinned items as pack (e.g. Auth & Worktree Core)…"
                        />
                      </div>
                      <button type="submit" className="tk-btn-secondary" disabled={busy || !packNameInput.trim()}>
                        Save Pack
                      </button>
                    </form>
                  )}
                  {contextPacks.length > 0 && onApplyContextPack && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {contextPacks.map((pk) => (
                        <button
                          key={pk.slug}
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          style={{ fontFamily: 'var(--mono)', fontSize: 11 }}
                          disabled={busy}
                          onClick={() => onApplyContextPack(pk.slug)}
                          title={`${pk.filePath}: ${pk.files.join(', ') || pk.description}`}
                        >
                          + Apply {pk.name} ({pk.files.length} files)
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'skills' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                Discovered from <code>.taksal/skills</code>, <code>.claude/skills</code>, <code>.agents/skills</code>, and built-in Taksal skills.
              </div>
              {skills.map((sk) => {
                const isEnabled = !disabledSkillRefs.has(sk.id.toLowerCase());
                return (
                  <div
                    key={sk.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 10px',
                      border: '1px solid var(--line)',
                      borderRadius: 'var(--radius)',
                      background: 'var(--surface)',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 12.5 }}>{sk.name}</strong>
                        <span className="tk-badge">{sk.source}</span>
                        <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                          ~{sk.tokensEst} tok
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                        {sk.description}
                      </div>
                      <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', marginTop: 2 }}>
                        {sk.path}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={isEnabled ? 'tk-btn-secondary' : 'tk-ghost tk-ghost-sm'}
                      disabled={busy}
                      onClick={() =>
                        onUpsertContext({
                          kind: 'skill',
                          ref: sk.id,
                          title: sk.name,
                          content: sk.description,
                          enabled: !isEnabled,
                        })
                      }
                    >
                      {isEnabled ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'plugins' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                Built-in Taksal toolkits, self-MCP control plane, and workspace <code>.mcp.json</code> / <code>.taksal/plugins.json</code> servers.
              </div>

              {/* Taksal Self-MCP Exposure Card */}
              {(() => {
                const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4111';
                const mcpUrl = `${origin}/api/apps/taksal/v1/$mcp`;
                const claudeAddCmd = `claude mcp add --transport http taksal ${mcpUrl}`;
                const snippet = JSON.stringify(
                  {
                    mcpServers: {
                      taksal: { type: 'http', url: mcpUrl },
                      'taksal-stdio': { command: 'npx', args: ['taksal', 'mcp', '--url', origin] },
                    },
                  },
                  null,
                  2,
                );
                return (
                  <div
                    style={{
                      border: '1px solid var(--line)',
                      borderLeft: '3px solid var(--accent)',
                      borderRadius: 'var(--radius)',
                      background: 'var(--raised)',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="tk-dot" style={{ background: 'var(--status-good)' }} />
                        <strong style={{ fontSize: 12.5 }}>Control Taksal via MCP (Self + Claude / Codex / Cursor)</strong>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          onClick={() => {
                            void navigator.clipboard?.writeText(claudeAddCmd);
                          }}
                        >
                          Copy claude mcp add
                        </button>
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          onClick={() => {
                            void navigator.clipboard?.writeText(mcpUrl);
                          }}
                        >
                          Copy HTTP URL
                        </button>
                        <button
                          type="button"
                          className="tk-btn-secondary"
                          style={{ fontSize: 11, padding: '3px 8px' }}
                          onClick={() => {
                            void navigator.clipboard?.writeText(snippet);
                          }}
                        >
                          Copy .mcp.json
                        </button>
                        {onWriteMcpJson && (
                          <button
                            type="button"
                            className="tk-primary-cta"
                            style={{ fontSize: 11, padding: '3px 9px' }}
                            disabled={busy}
                            onClick={onWriteMcpJson}
                          >
                            Write .mcp.json to Repo
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span>Claude Code: {claudeAddCmd}</span>
                      <span>Stdio Bridge: npx taksal mcp --url {origin}</span>
                      <span>In-Agent Tools: taksal_mcp_list · taksal_mcp_read · taksal_mcp_run (approval-gated)</span>
                    </div>
                  </div>
                );
              })()}

              {plugins.map((pl) => {
                const isEnabled = !disabledPluginRefs.has(pl.id.toLowerCase());
                return (
                  <div
                    key={pl.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 10px',
                      border: '1px solid var(--line)',
                      borderRadius: 'var(--radius)',
                      background: 'var(--surface)',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          className="tk-dot"
                          style={{ background: isEnabled ? 'var(--status-good)' : 'var(--ink-muted)' }}
                        />
                        <strong style={{ fontSize: 12.5 }}>{pl.name}</strong>
                        <span className="tk-badge">{pl.transport}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                        {pl.description}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={isEnabled ? 'tk-btn-secondary' : 'tk-ghost tk-ghost-sm'}
                      disabled={busy}
                      onClick={() =>
                        onUpsertContext({
                          kind: 'plugin',
                          ref: pl.id,
                          title: pl.name,
                          content: pl.description,
                          enabled: !isEnabled,
                        })
                      }
                    >
                      {isEnabled ? 'Connected' : 'Paused'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
