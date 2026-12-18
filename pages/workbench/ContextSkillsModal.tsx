import { DialogLayer } from './DialogLayer.tsx';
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
import { useState } from 'react';
import { BudgetMeter } from '@mistriwork/agent-ui';
import { Select, TextField } from '@mistriwork/mistri/page';
import { formatTokens } from '../workbenchHelpers.ts';
import {
  KnowledgeBasePanel,
  type KnowledgeCitationUiItem,
  type KnowledgeDocUiItem,
} from './KnowledgeBasePanel.tsx';
import { UiIcon } from './uiPrimitives.tsx';

export interface RepoMemoryEntryView {
  readonly id: string;
  readonly category: 'architecture' | 'testing' | 'pitfall' | 'style' | 'decision';
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly updatedAt: string;
}

export interface AgentPersonaView {
  readonly slug: string;
  readonly name: string;
  readonly role: 'lead' | 'researcher' | 'coder' | 'reviewer';
  readonly summary: string;
  readonly instructions: string;
  readonly recommendedTier: 'flagship' | 'balanced' | 'fast';
  readonly source: 'builtin' | 'repo';
  readonly filePath?: string;
}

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

export interface ExternalMcpProbeView {
  readonly name: string;
  readonly transport: 'stdio' | 'http';
  readonly status: 'connected' | 'unreachable';
  readonly latencyMs: number;
  readonly tools: readonly { readonly name: string; readonly description: string }[];
  readonly sourceFile: string;
  readonly error?: string;
}

export interface SessionEvalReportView {
  readonly suite: string;
  readonly trials: number;
  readonly maxCostUsd: number;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly passRate: number;
  readonly passAtK: number;
  readonly meanTokens: number;
  readonly meanSteps: number;
  readonly meanCostUsd: number;
  readonly pausedAndResumed: boolean;
  readonly baselineSaved?: boolean;
  readonly aiUsage?: {
    readonly calls: number;
    readonly totalTokens: number;
    readonly estimatedCostUsd: number;
  };
  readonly baselineComparison?: {
    readonly ok: boolean;
    readonly passRateDelta: number;
    readonly meanCostDeltaUsd: number;
    readonly regressedCases: readonly string[];
    readonly improvedCases: readonly string[];
  } | null;
  readonly cases: readonly {
    readonly name: string;
    readonly passed: boolean;
    readonly totalTokens: number;
    readonly modelSteps: number;
    readonly estimatedCostUsd: number;
    readonly failures: readonly string[];
  }[];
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
  readonly externalMcpProbes?: readonly ExternalMcpProbeView[] | null;
  readonly probingMcp?: boolean;
  readonly onProbeExternalMcp?: () => void;
  readonly evalReport?: SessionEvalReportView | null;
  readonly runningEval?: boolean;
  readonly onRunEvalBenchmark?: (trials: number, saveBaseline?: boolean) => void;
  readonly repoMemory?: readonly RepoMemoryEntryView[];
  readonly repoPersonas?: readonly AgentPersonaView[];
  readonly onLoadMemoryAndPersonas?: () => void;
  readonly onAddRepoMemory?: (input: { category: string; title: string; content: string }) => void;
  readonly onRemoveRepoMemory?: (entryId: string) => void;
  readonly onApplyPersona?: (persona: AgentPersonaView) => void;
  readonly knowledgeDocs?: readonly KnowledgeDocUiItem[];
  readonly knowledgeCitations?: readonly KnowledgeCitationUiItem[];
  readonly onLoadKnowledgeDocs?: () => void;
  readonly onSaveKnowledgeDoc?: (input: { readonly filename: string; readonly textContent?: string; readonly base64Content?: string }) => void;
  readonly onRemoveKnowledgeDoc?: (filename: string) => void;
  readonly onSearchKnowledgeDocs?: (query: string) => void;
  readonly busy: boolean;
  readonly initialTab?: 'context' | 'prompt' | 'skills' | 'plugins' | 'memory' | 'knowledge';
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
  readonly onCompactAndContinue?: () => void;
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
  externalMcpProbes = null,
  probingMcp = false,
  onProbeExternalMcp,
  evalReport = null,
  runningEval = false,
  onRunEvalBenchmark,
  repoMemory = [],
  repoPersonas = [],
  onLoadMemoryAndPersonas,
  onAddRepoMemory,
  onRemoveRepoMemory,
  onApplyPersona,
  knowledgeDocs = [],
  knowledgeCitations = [],
  onLoadKnowledgeDocs,
  onSaveKnowledgeDoc,
  onRemoveKnowledgeDoc,
  onSearchKnowledgeDocs,
  busy,
  initialTab = 'context',
  onClose,
  onSyncCatalog,
  onInspectPrompt,
  onUpsertContext,
  onCompactHistory,
  onCompactAndContinue,
  onUpdateBudget,
  onSaveContextPack,
  onApplyContextPack,
  onWriteMcpJson,
  onOpenFile,
}: ContextSkillsModalProps) {
  const [tab, setTab] = useState<'context' | 'prompt' | 'skills' | 'plugins' | 'memory' | 'knowledge'>(initialTab);
  const [pinPath, setPinPath] = useState(activeFilePath || 'SPEC.md');
  const [noteText, setNoteText] = useState('');
  const [packNameInput, setPackNameInput] = useState('');
  const [memCategory, setMemCategory] = useState<'architecture' | 'testing' | 'pitfall' | 'style' | 'decision'>('architecture');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [budgetCapInput, setBudgetCapInput] = useState(String(efficiency?.tokenBudget ?? 250000));
  const [autoCompactInput, setAutoCompactInput] = useState(String(efficiency?.autoCompactPct ?? 70));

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
    <DialogLayer title="Context and skills" onDismiss={onClose}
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
    >
      <section
        aria-label="Skills, Plugins and Context Management"
        className="tk-modal-card"
        style={{
          width: 'min(720px, 94vw)',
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
              Context, Memory, Skills &amp; Plugins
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

        <div
          className="tk-underline-tabs"
          style={{
            borderBottom: '1px solid var(--line)',
            maxWidth: '100%',
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          <button
            type="button"
            className="tk-underline-tab"
            data-active={tab === 'context' ? 'true' : undefined}
            onClick={() => setTab('context')}
          >
            Context ({budget.utilizationPct}%)
          </button>
          <button
            type="button"
            className="tk-underline-tab"
            data-active={tab === 'memory' ? 'true' : undefined}
            onClick={() => {
              setTab('memory');
              if (onLoadMemoryAndPersonas) onLoadMemoryAndPersonas();
            }}
          >
            Memory &amp; Personas ({repoMemory.length})
          </button>
          <button
            type="button"
            className="tk-underline-tab"
            data-active={tab === 'knowledge' ? 'true' : undefined}
            onClick={() => {
              setTab('knowledge');
              if (onLoadKnowledgeDocs) onLoadKnowledgeDocs();
            }}
          >
            Knowledge ({knowledgeDocs.length})
          </button>
          <button
            type="button"
            className="tk-underline-tab"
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
            className="tk-underline-tab"
            data-active={tab === 'skills' ? 'true' : undefined}
            onClick={() => setTab('skills')}
          >
            Skills ({skills.length})
          </button>
          <button
            type="button"
            className="tk-underline-tab"
            data-active={tab === 'plugins' ? 'true' : undefined}
            onClick={() => setTab('plugins')}
          >
            Plugins &amp; MCP ({plugins.length})
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'knowledge' && (
            <KnowledgeBasePanel
              docs={knowledgeDocs}
              citations={knowledgeCitations}
              busy={busy}
              onSaveDoc={(input) => onSaveKnowledgeDoc?.(input)}
              onRemoveDoc={(fname) => onRemoveKnowledgeDoc?.(fname)}
              onSearch={(q) => onSearchKnowledgeDocs?.(q)}
              onPinCitation={(c) =>
                onUpsertContext({
                  kind: 'spec',
                  ref: `.taksal/knowledge/${c.filename}`,
                  title: c.citationTag,
                  content: c.excerpt,
                  enabled: true,
                })
              }
            />
          )}
          {tab === 'memory' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Add Repo Memory Form */}
              {onAddRepoMemory && (
                <form
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--raised)',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!memTitle.trim() || !memContent.trim()) return;
                    onAddRepoMemory({
                      category: memCategory,
                      title: memTitle.trim(),
                      content: memContent.trim(),
                    });
                    setMemTitle('');
                    setMemContent('');
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="tk-section-kicker">Project Memory (.taksal/memory.md)</span>
                    <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                      auto-injected in beforeTurn() · zero-secret redacted
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 6 }}>
                    <div className="tk-toolbar-select">
                      <Select
                        label="Memory category"
                        labelHidden
                        value={memCategory}
                        onValueChange={(v) => setMemCategory(v as typeof memCategory)}
                        options={[
                          { value: 'architecture', label: 'Architecture' },
                          { value: 'testing', label: 'Testing' },
                          { value: 'pitfall', label: 'Pitfall' },
                          { value: 'style', label: 'Style' },
                          { value: 'decision', label: 'Decision' },
                        ]}
                      />
                    </div>
                    <div className="tk-compact-field">
                      <TextField
                        label="Learning title"
                        labelHidden
                        value={memTitle}
                        onValueChange={setMemTitle}
                        placeholder="Short title (e.g. Always keep single SQLite migration)…"
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div className="tk-compact-field" style={{ flex: 1 }}>
                      <TextField
                        label="Learning detail"
                        labelHidden
                        value={memContent}
                        onValueChange={setMemContent}
                        placeholder="Concise repo invariant or quirk future sessions should remember…"
                      />
                    </div>
                    <button
                      type="submit"
                      className="tk-primary-cta"
                      disabled={busy || !memTitle.trim() || !memContent.trim()}
                    >
                      Save Memory
                    </button>
                  </div>
                </form>
              )}

              {/* Saved Memory Entries */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="tk-section-kicker">Saved Project Learnings ({repoMemory.length})</span>
                {repoMemory.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 2px' }}>
                    No persistent learnings saved in <code>.taksal/memory.json</code> yet. Add one above so every future session starts with repo-specific wisdom.
                  </div>
                ) : (
                  repoMemory.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--surface)',
                        padding: '8px 11px',
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                            {entry.category}
                          </span>
                          <strong style={{ fontSize: 12 }}>{entry.title}</strong>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3, lineHeight: 1.45 }}>
                          {entry.content}
                        </div>
                      </div>
                      {onRemoveRepoMemory && (
                        <button
                          type="button"
                          className="tk-ghost tk-ghost-sm"
                          disabled={busy}
                          onClick={() => onRemoveRepoMemory(entry.id)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Agent Personas */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="tk-section-kicker">Agent Personas ({repoPersonas.length})</span>
                  <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    .taksal/personas/*.json
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
                  {repoPersonas.map((p) => (
                    <div
                      key={p.slug}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--raised)',
                        padding: '9px 11px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <strong style={{ fontSize: 12 }}>{p.name}</strong>
                          <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                            {p.role} · {p.recommendedTier}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3, lineHeight: 1.4 }}>
                          {p.summary}
                        </div>
                      </div>
                      {onApplyPersona && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="tk-btn-secondary"
                            style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                            disabled={busy}
                            onClick={() => onApplyPersona(p)}
                          >
                            Apply to Session
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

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
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                    {[
                      { label: 'Cache Hit', value: `${cacheHitPct}%`, sub: `${formatTokens(efficiency.cachedTokens)} cached` },
                      { label: 'Pruned / Saved', value: formatTokens(efficiency.tokensSaved), sub: 'stale tools pruned' },
                      { label: 'Split I/O', value: `${formatTokens(efficiency.inputTokens)} / ${formatTokens(efficiency.outputTokens)}`, sub: 'in / out tokens' },
                      { label: 'Session Cost', value: `$${efficiency.estimatedCostUsd.toFixed(4)}`, sub: `cap ${formatTokens(efficiency.tokenBudget)}` },
                    ].map((m) => (
                      <div
                        key={m.label}
                        className="tk-kpi-card"
                        style={{ padding: '8px 10px' }}
                      >
                        <span className="tk-kpi-label">{m.label}</span>
                        <strong className="tk-num" style={{ fontSize: 13.5, fontFamily: 'var(--mono)', color: 'var(--ink)' }}>
                          {m.value}
                        </strong>
                        <span style={{ fontSize: 10, color: 'var(--ink-muted)' }}>{m.sub}</span>
                      </div>
                    ))}
                  </div>
                  <BudgetMeter
                    compact
                    usage={{
                      inputTokens: efficiency.inputTokens,
                      outputTokens: efficiency.outputTokens,
                      cachedInputTokens: efficiency.cachedTokens,
                      costUsd: efficiency.estimatedCostUsd,
                    }}
                    budget={{
                      maxTokens: efficiency.tokenBudget,
                      warningThreshold: Math.max(0.5, Math.min(0.9, (efficiency.autoCompactPct || 70) / 100)),
                    }}
                  />
                </>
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
                      <div className="tk-compact-field" style={{ width: 96 }}>
                        <TextField label="Budget cap" labelHidden value={budgetCapInput} onValueChange={setBudgetCapInput} placeholder="250000" />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Auto %</span>
                      <div className="tk-compact-field" style={{ width: 54 }}>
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      disabled={busy}
                      onClick={onCompactHistory}
                    >
                      Compact History
                    </button>
                    {onCompactAndContinue && (
                      <button
                        type="button"
                        className="tk-subtle-accent-btn"
                        disabled={busy}
                        onClick={onCompactAndContinue}
                        title="Distill this thread into a continuation brief, drop stale pinned files, and open a fresh linked session"
                      >
                        Compact &amp; Continue →
                      </button>
                    )}
                  </div>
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
                <div className="tk-compact-field" style={{ flex: 1, minWidth: 0 }}>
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
                <div className="tk-compact-field" style={{ flex: 1, minWidth: 0 }}>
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
                      <div className="tk-compact-field" style={{ flex: 1, minWidth: 0 }}>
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

              {/* Mistri 1.7.0 Eval Benchmark (pass@k & USD Spend Ceiling) */}
              {onRunEvalBenchmark && (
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
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="tk-dot" style={{ background: 'var(--status-good)' }} />
                        <strong style={{ fontSize: 12 }}>Agent Eval, Baselines &amp; USD Guardrail</strong>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                        Hard USD turn cap derived from session budget (<code>${Math.max(0.5, Number(((efficiency?.tokenBudget ?? 250000) / 100000).toFixed(2))).toFixed(2)}</code>/turn), sandboxed <code>pass@k</code> benchmark, and <code>.taksal/evals/baseline.json</code> regression gate.
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="tk-btn-secondary"
                        disabled={busy || runningEval}
                        onClick={() => onRunEvalBenchmark(1, false)}
                      >
                        {runningEval ? 'Running Eval…' : 'Run pass@1 Eval'}
                      </button>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy || runningEval}
                        onClick={() => onRunEvalBenchmark(2, false)}
                      >
                        pass@2
                      </button>
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy || runningEval}
                        onClick={() => onRunEvalBenchmark(1, true)}
                        title="Run eval and save snapshot to .taksal/evals/baseline.json"
                      >
                        Save Baseline
                      </button>
                    </div>
                  </div>
                  {evalReport && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="tk-num" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, fontFamily: 'var(--mono)' }}>
                        <span style={{ color: evalReport.failed === 0 ? 'var(--status-good)' : 'var(--status-critical)' }}>
                          {evalReport.passed}/{evalReport.total} passed
                        </span>
                        <span>pass@{evalReport.trials}: {Math.round(evalReport.passAtK * 100)}%</span>
                        <span>mean {evalReport.meanTokens} tok</span>
                        <span>mean ${evalReport.meanCostUsd.toFixed(4)}</span>
                        <span>checkpoint resume: {evalReport.pausedAndResumed ? 'OK' : 'FAIL'}</span>
                        {evalReport.aiUsage && (
                          <span style={{ color: 'var(--ink-muted)' }}>
                            metered {evalReport.aiUsage.calls} calls · {evalReport.aiUsage.totalTokens} tok
                          </span>
                        )}
                        {evalReport.baselineSaved && (
                          <span style={{ color: 'var(--status-good)' }}>baseline saved</span>
                        )}
                        {evalReport.baselineComparison && (
                          <span
                            style={{
                              color: evalReport.baselineComparison.ok ? 'var(--status-good)' : 'var(--status-critical)',
                              fontWeight: 600,
                            }}
                          >
                            vs baseline: {evalReport.baselineComparison.ok ? 'PASS' : `REGRESSED (${evalReport.baselineComparison.regressedCases.length})`}
                            {' '}({evalReport.baselineComparison.passRateDelta >= 0 ? '+' : ''}{Math.round(evalReport.baselineComparison.passRateDelta * 100)}%)
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {evalReport.cases.map((c) => (
                          <span
                            key={c.name}
                            className="tk-badge"
                            style={{
                              borderColor: c.passed ? 'var(--status-good)' : 'var(--status-critical)',
                              color: c.passed ? 'var(--status-good)' : 'var(--status-critical)',
                              fontFamily: 'var(--mono)',
                              fontSize: 10.5,
                            }}
                            title={c.failures.length ? c.failures.join('; ') : `${c.modelSteps} step(s), ${c.totalTokens} tok`}
                          >
                            {c.passed ? '✓' : '✕'} {c.name}
                          </span>
                        ))}
                      </div>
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

              {/* Live External .mcp.json Server Probe & Mounted Tools */}
              {onProbeExternalMcp && (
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
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 12 }}>External Workspace MCP Servers (<code>.mcp.json</code>)</strong>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        Probe live stdio/HTTP servers and expose their tools via approval-gated <code>external_mcp_call</code>.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="tk-btn-secondary"
                      disabled={busy || probingMcp}
                      onClick={onProbeExternalMcp}
                    >
                      {probingMcp ? 'Probing Servers…' : 'Probe Live Servers'}
                    </button>
                  </div>
                  {externalMcpProbes && (
                    externalMcpProbes.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        No external servers configured in <code>.mcp.json</code> or <code>.taksal/mcp.json</code> (Taksal self-MCP entries are skipped to avoid recursion).
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {externalMcpProbes.map((srv) => (
                          <div
                            key={srv.name}
                            style={{
                              border: '1px solid var(--line)',
                              borderRadius: 'var(--radius)',
                              background: 'var(--surface)',
                              padding: '7px 10px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span
                                  className="tk-dot"
                                  style={{ background: srv.status === 'connected' ? 'var(--status-good)' : 'var(--status-critical)' }}
                                />
                                <strong style={{ fontSize: 12 }}>{srv.name}</strong>
                                <span className="tk-badge">{srv.transport}</span>
                                <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                                  {srv.sourceFile}
                                </span>
                              </div>
                              <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                                {srv.status} · {srv.latencyMs}ms
                              </span>
                            </div>
                            {srv.error && (
                              <div style={{ fontSize: 11, color: 'var(--status-critical)', fontFamily: 'var(--mono)' }}>
                                {srv.error}
                              </div>
                            )}
                            {srv.tools.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                {srv.tools.slice(0, 12).map((t) => (
                                  <span
                                    key={t.name}
                                    className="tk-badge"
                                    style={{ fontFamily: 'var(--mono)', fontSize: 10 }}
                                    title={t.description || t.name}
                                  >
                                    {t.name}
                                  </span>
                                ))}
                                {srv.tools.length > 12 && (
                                  <span style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                                    +{srv.tools.length - 12} more
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              )}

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
    </DialogLayer>
  );
}
