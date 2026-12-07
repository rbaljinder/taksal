/**
 * Taksal Skills, Plugins & Context Management Engine.
 *
 * Keeps skills and plugin definitions repo-native:
 * - Discovers SKILL.md files from `.taksal/skills/`, `.claude/skills/`, and `.agents/skills/`
 *   alongside Taksal's built-in Mistri skills (`code-review`, `bug-triage`, `pr-prep`, `visual-qa`).
 * - Discovers MCP / plugin configs from `.mcp.json` and `.taksal/plugins.json` alongside
 *   Taksal's built-in toolkits (`worktree-sandbox`, `github-pr`, `process-docker`, `visual-preview`).
 * - Computes live context-window budgets and deterministic conversation compaction summaries.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

export interface SkillCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'builtin' | 'repo';
  readonly path: string;
  readonly instructions: string;
  readonly tokensEst: number;
}

export interface PluginCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: 'builtin' | 'mcp';
  readonly description: string;
  readonly transport: string;
  readonly status: 'ready' | 'configured';
}

export interface ContextItemLike {
  readonly id?: number;
  readonly kind: string;
  readonly ref: string;
  readonly title: string;
  readonly content?: string | null;
  readonly tokens_est?: number | null;
  readonly pinned?: boolean | number | null;
  readonly enabled?: boolean | number | null;
}

export interface ContextMessageLike {
  readonly id?: number;
  readonly role: string;
  readonly content: string;
  readonly reasoning?: string | null;
  readonly tool_name?: string | null;
  readonly tokens?: number | null;
}

export interface ContextBudgetBreakdown {
  readonly modelId: string;
  readonly limitTokens: number;
  readonly systemTokens: number;
  readonly skillsTokens: number;
  readonly pinnedFilesTokens: number;
  readonly historyTokens: number;
  readonly compactedTokens: number;
  readonly totalTokens: number;
  readonly utilizationPct: number;
  readonly status: 'healthy' | 'warn' | 'critical';
  readonly activeSkillsCount: number;
  readonly pinnedItemsCount: number;
}

export function estimateTokens(text: string | null | undefined): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function getModelContextLimit(modelId?: string | null): number {
  const m = (modelId ?? '').toLowerCase();
  if (m.includes('gemini-2.5') || m.includes('gemini-3')) return 1_000_000;
  if (m.includes('claude') || m.includes('sonnet') || m.includes('opus') || m.includes('haiku')) return 200_000;
  if (m.includes('gpt-5') || m.includes('codex') || m.includes('o3') || m.includes('o4')) return 200_000;
  if (m.includes('gpt-4')) return 128_000;
  return 200_000;
}

export const BUILTIN_SKILLS: readonly SkillCatalogEntry[] = [
  {
    id: 'code-review',
    name: 'code-review',
    description: 'Audit a worktree diff for bugs, security issues, and missing tests.',
    source: 'builtin',
    path: 'builtin://code-review',
    instructions: [
      '1. Call git_diff to inspect every modified hunk.',
      '2. Check for authorization gaps, unhandled edge cases, and leaked secrets.',
      '3. Render diff_summary and report concrete file:line findings.',
    ].join('\n'),
    tokensEst: 62,
  },
  {
    id: 'bug-triage',
    name: 'bug-triage',
    description: 'Reproduce a bug, isolate root cause, write a regression test, and fix cleanly.',
    source: 'builtin',
    path: 'builtin://bug-triage',
    instructions: [
      '1. Search the worktree with search_code and read_file.',
      '2. Reproduce the failure with run_shell before editing code.',
      '3. Apply the minimal fix with edit_file and verify tests pass.',
    ].join('\n'),
    tokensEst: 58,
  },
  {
    id: 'pr-prep',
    name: 'pr-prep',
    description: 'Prepare a clean commit and pull request summary from the worktree diff.',
    source: 'builtin',
    path: 'builtin://pr-prep',
    instructions: [
      '1. Run git_diff to verify all changes are scoped and clean.',
      '2. Summarize user impact, verification commands, and remaining risks.',
    ].join('\n'),
    tokensEst: 52,
  },
  {
    id: 'visual-qa',
    name: 'visual-qa',
    description: 'Capture multi-viewport screenshots (Desktop, Tablet, Mobile) and verify zero console/network errors.',
    source: 'builtin',
    path: 'builtin://visual-qa',
    instructions: [
      '1. Ensure the session test app is listening on its isolated worktree port.',
      '2. Call capture_preview across desktop (1280), tablet (768), and mobile (390) viewports.',
      '3. Fix any console errors, failed 4xx/5xx requests, or layout overflows before handoff.',
    ].join('\n'),
    tokensEst: 76,
  },
];

export const BUILTIN_PLUGINS: readonly PluginCatalogEntry[] = [
  {
    id: 'worktree-sandbox',
    name: 'Worktree Sandbox & Diff',
    kind: 'builtin',
    description: 'Root-contained file read/write/search, Git worktree diffs, revert & merge tools.',
    transport: 'native',
    status: 'ready',
  },
  {
    id: 'visual-preview',
    name: 'Multi-Viewport Browser & Verify',
    kind: 'builtin',
    description: 'Headless Chromium screenshots (1280/768/390), console/network telemetry, and spec verification.',
    transport: 'native',
    status: 'ready',
  },
  {
    id: 'process-docker',
    name: 'Session Processes & Docker',
    kind: 'builtin',
    description: 'Deterministic per-worktree port allocation, isolated Compose projects, and process-tree cleanup.',
    transport: 'native',
    status: 'ready',
  },
  {
    id: 'github-pr',
    name: 'GitHub PR & CI Sync',
    kind: 'builtin',
    description: 'Branch push, linked multi-repo PRs, CI status checks, and failing job log inspection.',
    transport: 'native',
    status: 'ready',
  },
  {
    id: 'taksal-self-mcp',
    name: 'Taksal Self-MCP Control Plane',
    kind: 'mcp',
    description:
      'Control Taksal from Taksal (and Claude Code / Cursor / Codex / Gemini CLI) via Streamable HTTP (/api/apps/taksal/v1/$mcp) or stdio (`npx taksal mcp`).',
    transport: 'mcp',
    status: 'ready',
  },
];

/** Parse lightweight YAML frontmatter (`name` + `description`) from a SKILL.md document. */
export function parseSkillMarkdown(raw: string, fallbackName: string): {
  readonly name: string;
  readonly description: string;
  readonly body: string;
} {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('---')) {
    const firstLine = trimmed.split('\n').find((l) => l.trim().length > 0)?.replace(/^#+\s*/, '') ?? fallbackName;
    return { name: fallbackName, description: firstLine.slice(0, 180), body: trimmed };
  }
  const endIdx = trimmed.indexOf('\n---', 3);
  if (endIdx < 0) {
    return { name: fallbackName, description: fallbackName, body: trimmed };
  }
  const frontmatter = trimmed.slice(3, endIdx);
  const body = trimmed.slice(endIdx + 4).trim();
  let name = fallbackName;
  let description = '';
  for (const line of frontmatter.split('\n')) {
    const m = /^\s*([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.replace(/^['"]|['"]$/g, '').trim();
    if (key === 'name' && val) name = val;
    if (key === 'description' && val) description = val;
  }
  return {
    name,
    description: description || `Workspace skill "${name}"`,
    body: body || trimmed,
  };
}

function collectSkillFiles(rootDir: string, maxDepth = 3): string[] {
  const found: string[] = [];
  if (!existsSync(rootDir)) return found;

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.startsWith('.') && entry !== '.taksal' && entry !== '.claude' && entry !== '.agents') continue;
      const full = join(dir, entry);
      try {
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full, depth + 1);
        } else if (st.isFile() && entry.toUpperCase() === 'SKILL.MD') {
          found.push(full);
        }
      } catch {
        // ignore unreadable paths
      }
    }
  };

  walk(rootDir, 0);
  return found;
}

/** Discover repo-native skills from `.taksal/skills`, `.claude/skills`, `.agents/skills` + built-ins. */
export function discoverRepoSkills(worktreePath: string): SkillCatalogEntry[] {
  const byId = new Map<string, SkillCatalogEntry>();
  for (const builtin of BUILTIN_SKILLS) {
    byId.set(builtin.id, builtin);
  }

  if (worktreePath && existsSync(worktreePath)) {
    const roots = [
      join(worktreePath, '.taksal', 'skills'),
      join(worktreePath, '.claude', 'skills'),
      join(worktreePath, '.agents', 'skills'),
    ];
    for (const root of roots) {
      for (const file of collectSkillFiles(root)) {
        try {
          const raw = readFileSync(file, 'utf8').slice(0, 12_000);
          const fallbackName = basename(dirname(file)) || 'skill';
          const parsed = parseSkillMarkdown(raw, fallbackName);
          const relPath = relative(worktreePath, file).replace(/\\/g, '/');
          const id = parsed.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
          byId.set(id, {
            id,
            name: parsed.name,
            description: parsed.description.slice(0, 220),
            source: 'repo',
            path: relPath,
            instructions: parsed.body.slice(0, 3500),
            tokensEst: estimateTokens(parsed.body),
          });
        } catch {
          // skip unreadable skill file
        }
      }
    }
  }

  return Array.from(byId.values());
}

/** Discover built-in Taksal toolkits plus any repo-configured `.mcp.json` / `.taksal/plugins.json` servers. */
export function discoverRepoPlugins(worktreePath: string): PluginCatalogEntry[] {
  const plugins: PluginCatalogEntry[] = [...BUILTIN_PLUGINS];
  if (!worktreePath || !existsSync(worktreePath)) return plugins;

  const candidates = [join(worktreePath, '.mcp.json'), join(worktreePath, '.taksal', 'plugins.json')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
        mcpServers?: Record<string, { command?: string; url?: string; description?: string }>;
        plugins?: Array<{ id: string; name?: string; description?: string; transport?: string }>;
      };
      if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
        for (const [key, cfg] of Object.entries(parsed.mcpServers)) {
          plugins.push({
            id: `mcp:${key}`,
            name: key,
            kind: 'mcp',
            description: cfg.description || `MCP server (${cfg.url || cfg.command || 'configured'})`,
            transport: cfg.url ? 'http-mcp' : 'stdio-mcp',
            status: 'configured',
          });
        }
      }
      if (Array.isArray(parsed.plugins)) {
        for (const p of parsed.plugins) {
          if (!p?.id) continue;
          plugins.push({
            id: p.id,
            name: p.name || p.id,
            kind: 'mcp',
            description: p.description || 'Workspace plugin',
            transport: p.transport || 'mcp',
            status: 'configured',
          });
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return plugins;
}

/** Calculate live context-window utilization across system prompt, skills, pinned files/specs, and history. */
export function estimateContextBudget(opts: {
  readonly messages: readonly ContextMessageLike[];
  readonly contextItems: readonly ContextItemLike[];
  readonly modelId?: string | null;
  readonly catalogSkillsCount?: number;
}): ContextBudgetBreakdown {
  const modelId = opts.modelId ?? 'claude-sonnet-4-6';
  const limitTokens = getModelContextLimit(modelId);
  const systemTokens = 850; // Base Taksal system prompt + tool schemas

  let skillsTokens = 0;
  let pinnedFilesTokens = 0;
  let compactedTokens = 0;
  let activeSkillsCount = 0;
  let pinnedItemsCount = 0;

  for (const item of opts.contextItems) {
    if (item.enabled === false || item.enabled === 0) continue;
    const tok = item.tokens_est && item.tokens_est > 0 ? item.tokens_est : estimateTokens(item.content);
    if (item.kind === 'skill') {
      skillsTokens += tok || 70;
      activeSkillsCount += 1;
    } else if (item.kind === 'compaction') {
      compactedTokens += tok;
    } else if (item.kind === 'file' || item.kind === 'spec' || item.kind === 'note') {
      pinnedFilesTokens += tok || 120;
      pinnedItemsCount += 1;
    }
  }

  if (activeSkillsCount === 0 && (opts.catalogSkillsCount ?? 0) > 0) {
    activeSkillsCount = Math.min(4, opts.catalogSkillsCount ?? 0);
    skillsTokens = activeSkillsCount * 65;
  }

  // If a compaction checkpoint exists, only count the latest 4 messages verbatim plus the compacted digest.
  const hasCompaction = compactedTokens > 0;
  const activeMessages = hasCompaction ? opts.messages.slice(-4) : opts.messages;
  let historyTokens = 0;
  for (const msg of activeMessages) {
    const contentTok = estimateTokens(msg.content) + estimateTokens(msg.reasoning);
    historyTokens += Math.max(contentTok, Math.min(msg.tokens ?? 0, contentTok * 2 + 40));
  }

  const totalTokens = systemTokens + skillsTokens + pinnedFilesTokens + historyTokens + compactedTokens;
  const utilizationPct = Math.min(100, Math.round((totalTokens / Math.max(1, limitTokens)) * 1000) / 10);
  const status: ContextBudgetBreakdown['status'] =
    utilizationPct >= 80 ? 'critical' : utilizationPct >= 55 ? 'warn' : 'healthy';

  return {
    modelId,
    limitTokens,
    systemTokens,
    skillsTokens,
    pinnedFilesTokens,
    historyTokens,
    compactedTokens,
    totalTokens,
    utilizationPct,
    status,
    activeSkillsCount,
    pinnedItemsCount,
  };
}

/** Discover repo-native agent rule files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`). */
export function discoverRepoRules(worktreePath: string): Array<{
  readonly path: string;
  readonly title: string;
  readonly content: string;
  readonly tokensEst: number;
}> {
  if (!worktreePath || !existsSync(worktreePath)) return [];
  const candidates = ['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.github/copilot-instructions.md'];
  const out: Array<{ path: string; title: string; content: string; tokensEst: number }> = [];
  for (const rel of candidates) {
    const abs = join(worktreePath, rel);
    if (!existsSync(abs)) continue;
    try {
      const content = readFileSync(abs, 'utf8').trim().slice(0, 8000);
      if (!content) continue;
      out.push({
        path: rel,
        title: `Repo Rules (${rel})`,
        content,
        tokensEst: estimateTokens(content),
      });
    } catch {
      // skip unreadable rule files
    }
  }
  return out;
}

/**
 * Re-read live disk content for a pinned file/spec ref (supports optional `path:start-end` line range)
 * so coding agents always inspect fresh code rather than stale pin-time snapshots.
 */
export function readLivePinnedContent(
  worktreePath: string,
  ref: string,
  maxChars = 6000,
): { readonly content: string; readonly tokensEst: number; readonly fromDisk: boolean } | null {
  if (!worktreePath || !ref) return null;
  const rangeMatch = ref.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  const relPath = (rangeMatch?.[1] ?? ref).replace(/^\/+/, '').trim();
  if (!relPath || relPath.includes('..')) return null;

  const abs = join(worktreePath, relPath);
  if (!existsSync(abs)) return null;
  try {
    const stat = statSync(abs);
    if (!stat.isFile() || stat.size > 512_000) return null;
    const full = readFileSync(abs, 'utf8');
    let sliced = full;
    if (rangeMatch?.[2]) {
      const start = Math.max(1, Number.parseInt(rangeMatch[2], 10));
      const end = rangeMatch[3] ? Math.max(start, Number.parseInt(rangeMatch[3], 10)) : start + 80;
      const lines = full.split('\n');
      sliced = lines
        .slice(start - 1, end)
        .map((ln, idx) => `${start + idx}: ${ln}`)
        .join('\n');
    }
    const content = sliced.slice(0, maxChars);
    return { content, tokensEst: estimateTokens(content), fromDisk: true };
  } catch {
    return null;
  }
}

/** Deterministically compact older conversation turns into a structured technical handoff checkpoint. */
export function buildCompactionSummary(
  messages: readonly ContextMessageLike[],
  opts?: {
    readonly modifiedFiles?: readonly string[];
    readonly planSteps?: readonly string[];
  },
): {
  readonly summary: string;
  readonly compactedCount: number;
  readonly keptCount: number;
  readonly beforeTokens: number;
  readonly afterTokens: number;
  readonly tokensSaved: number;
} {
  const keepRecent = 4;
  if (messages.length <= keepRecent) {
    const rawTokens = messages.reduce((sum, m) => sum + estimateTokens(m.content) + estimateTokens(m.reasoning), 0);
    return {
      summary: 'Session history is already compact (4 or fewer turns).',
      compactedCount: 0,
      keptCount: messages.length,
      beforeTokens: rawTokens,
      afterTokens: rawTokens,
      tokensSaved: 0,
    };
  }

  const older = messages.slice(0, messages.length - keepRecent);
  const recent = messages.slice(messages.length - keepRecent);
  const beforeTokens = messages.reduce((sum, m) => sum + estimateTokens(m.content) + estimateTokens(m.reasoning), 0);

  const userGoals = older
    .filter((m) => m.role === 'user')
    .slice(-4)
    .map((m) => `- ${m.content.replace(/\s+/g, ' ').trim().slice(0, 180)}`);
  const steering = older
    .filter((m) => m.role === 'steer')
    .map((m) => `- ${m.content.replace(/\s+/g, ' ').trim().slice(0, 180)}`);
  const toolsUsed = Array.from(
    new Set(
      older
        .map((m) => m.tool_name)
        .filter((t): t is string => Boolean(t && t.trim())),
    ),
  ).slice(0, 14);
  const keyOutputs = older
    .filter((m) => m.role === 'assistant')
    .slice(-3)
    .map((m) => `- ${m.content.replace(/\s+/g, ' ').trim().slice(0, 200)}`);
  const errorSignals = older
    .filter((m) => /\b(error|failed|exception|refused|ts\d{4})\b/i.test(m.content))
    .slice(-3)
    .map((m) => `- [${m.role}] ${m.content.replace(/\s+/g, ' ').trim().slice(0, 160)}`);

  const sections = [
    `Structured Checkpoint (Compacted ${older.length} earlier turn(s), kept latest ${recent.length} verbatim):`,
    userGoals.length > 0 ? `User Requests:\n${userGoals.join('\n')}` : null,
    steering.length > 0 ? `Steering Constraints:\n${steering.join('\n')}` : null,
    opts?.modifiedFiles && opts.modifiedFiles.length > 0
      ? `Modified Files (live worktree diff):\n${opts.modifiedFiles.slice(0, 16).map((f) => `- ${f}`).join('\n')}`
      : null,
    opts?.planSteps && opts.planSteps.length > 0
      ? `Active Plan Steps:\n${opts.planSteps.slice(0, 10).map((s) => `- ${s}`).join('\n')}`
      : null,
    keyOutputs.length > 0 ? `Key Progress:\n${keyOutputs.join('\n')}` : null,
    errorSignals.length > 0 ? `Recent Errors / Signals:\n${errorSignals.join('\n')}` : null,
    toolsUsed.length > 0 ? `Tools Executed: ${toolsUsed.join(', ')}` : null,
  ].filter(Boolean);

  const summary = sections.join('\n\n').slice(0, 3200);
  const recentTokens = recent.reduce((sum, m) => sum + estimateTokens(m.content) + estimateTokens(m.reasoning), 0);
  const afterTokens = recentTokens + estimateTokens(summary);

  return {
    summary,
    compactedCount: older.length,
    keptCount: recent.length,
    beforeTokens,
    afterTokens,
    tokensSaved: Math.max(0, beforeTokens - afterTokens),
  };
}

export interface CompactRepoMapResult {
  readonly text: string;
  readonly filesIndexed: number;
  readonly symbolsIndexed: number;
  readonly tokensEst: number;
}

const REPO_MAP_IGNORE = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.mistri',
  'coverage',
  '.cache',
  '__pycache__',
]);

const REPO_MAP_SYMBOL_RE =
  /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)|^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*defineCommand\b|^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/;

/**
 * Deterministically build a cacheable ~1.2k-2.5k token architectural skeleton of a worktree
 * (key files + exported symbols/commands/tables), ranked by modified-file proximity & entrypoints.
 */
export function buildCompactRepoMap(
  worktreePath: string,
  opts?: {
    readonly modifiedFiles?: readonly string[];
    readonly maxFiles?: number;
    readonly maxChars?: number;
  },
): CompactRepoMapResult {
  if (!worktreePath || !existsSync(worktreePath)) {
    return { text: '', filesIndexed: 0, symbolsIndexed: 0, tokensEst: 0 };
  }
  const maxFiles = Math.min(80, Math.max(10, opts?.maxFiles ?? 42));
  const maxChars = Math.min(10_000, Math.max(1500, opts?.maxChars ?? 6400));
  const modifiedSet = new Set((opts?.modifiedFiles ?? []).map((f) => f.replace(/^\/+/, '')));

  const candidates: Array<{ rel: string; abs: string; score: number }> = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 3 || candidates.length >= 260) return;
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (REPO_MAP_IGNORE.has(ent.name)) continue;
      if (ent.name.startsWith('.') && ent.name !== '.taksal') continue;
      const abs = join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(abs, depth + 1);
      } else if (ent.isFile()) {
        if (ent.name.endsWith('.d.ts') || ent.name.endsWith('.map') || ent.name.endsWith('.lock')) continue;
        if (!/\.(ts|tsx|js|jsx|mjs|sql|py|go|rs|md|json)$/i.test(ent.name)) continue;
        const rel = relative(worktreePath, abs).replace(/\\/g, '/');
        let score = 10 - depth * 2;
        if (modifiedSet.has(rel)) score += 100;
        if (/^(app|commands|resources|index|main|server|schema)\./i.test(ent.name)) score += 30;
        if (/^(server|pages|src|db|api|lib)\//.test(rel)) score += 15;
        if (/^(README|SPEC|AGENTS|CLAUDE)\.md$/i.test(ent.name)) score += 20;
        if (/test|spec\./i.test(rel)) score -= 6;
        candidates.push({ rel, abs, score });
      }
    }
  };
  walk(worktreePath, 0);

  candidates.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  const chosen = candidates.slice(0, maxFiles);
  const lines: string[] = ['Compact Repo Map (ranked by diff proximity & entrypoints):'];
  let symbolsIndexed = 0;

  for (const item of chosen) {
    const syms: string[] = [];
    try {
      const st = statSync(item.abs);
      if (st.size <= 160_000 && /\.(ts|tsx|js|jsx|mjs|sql)$/i.test(item.rel)) {
        const raw = readFileSync(item.abs, 'utf8');
        for (const line of raw.split('\n')) {
          const m = REPO_MAP_SYMBOL_RE.exec(line.trim());
          if (!m) continue;
          const sym = m[1] || m[2] || m[3];
          if (sym && !syms.includes(sym)) {
            syms.push(sym);
            symbolsIndexed += 1;
            if (syms.length >= 10) break;
          }
        }
      }
    } catch {
      // skip unreadable file
    }
    const modTag = modifiedSet.has(item.rel) ? ' [MODIFIED]' : '';
    const lineText = syms.length > 0 ? `- ${item.rel}${modTag}: ${syms.join(', ')}` : `- ${item.rel}${modTag}`;
    if (lines.join('\n').length + lineText.length + 2 > maxChars) break;
    lines.push(lineText);
  }

  const text = lines.join('\n');
  return {
    text,
    filesIndexed: Math.max(0, lines.length - 1),
    symbolsIndexed,
    tokensEst: estimateTokens(text),
  };
}

export interface PromptInspectorBlock {
  readonly id: string;
  readonly label: string;
  readonly kind: 'system' | 'repo_map' | 'rules' | 'skills' | 'pinned' | 'compaction' | 'history';
  readonly cacheable: boolean;
  readonly tokensEst: number;
  readonly preview: string;
}

export interface PromptInspectorReport {
  readonly totalTokens: number;
  readonly cacheableTokens: number;
  readonly cacheablePct: number;
  readonly repoMapFiles: number;
  readonly repoMapSymbols: number;
  readonly blocks: readonly PromptInspectorBlock[];
}

/** Assemble a transparent block-by-block Live Prompt & Cache Inspector breakdown for a coding session. */
export function buildPromptInspectorBreakdown(opts: {
  readonly worktreePath: string;
  readonly modelId?: string | null;
  readonly modifiedFiles?: readonly string[];
  readonly contextItems: readonly ContextItemLike[];
  readonly discoveredSkills: readonly SkillCatalogEntry[];
  readonly messages: readonly ContextMessageLike[];
}): PromptInspectorReport {
  const blocks: PromptInspectorBlock[] = [];

  const sysPreview = `Taksal Coding Agent system instructions + tool declarations (model: ${opts.modelId || 'default'}).`;
  blocks.push({
    id: 'system',
    label: 'System & Tool Schemas',
    kind: 'system',
    cacheable: true,
    tokensEst: 1850,
    preview: sysPreview,
  });

  const repoMap = buildCompactRepoMap(opts.worktreePath, { modifiedFiles: opts.modifiedFiles });
  if (repoMap.text) {
    blocks.push({
      id: 'repo_map',
      label: `Compact Repo Map (${repoMap.filesIndexed} files, ${repoMap.symbolsIndexed} symbols)`,
      kind: 'repo_map',
      cacheable: true,
      tokensEst: repoMap.tokensEst,
      preview: repoMap.text.slice(0, 1400),
    });
  }

  const rules = discoverRepoRules(opts.worktreePath);
  if (rules.length > 0) {
    const rulesTokens = rules.reduce((sum, r) => sum + r.tokensEst, 0);
    blocks.push({
      id: 'rules',
      label: `Repo Rules (${rules.map((r) => r.path).join(', ')})`,
      kind: 'rules',
      cacheable: true,
      tokensEst: rulesTokens,
      preview: rules.map((r) => `## ${r.path}\n${r.content.slice(0, 320)}`).join('\n\n'),
    });
  }

  const disabledSkillRefs = new Set(
    opts.contextItems.filter((c) => c.kind === 'skill' && !c.enabled).map((c) => c.ref.toLowerCase()),
  );
  const activeSkills = opts.discoveredSkills.filter((s) => !disabledSkillRefs.has(s.id.toLowerCase()));
  if (activeSkills.length > 0) {
    const skillTokens = activeSkills.reduce((sum, s) => sum + s.tokensEst, 0);
    blocks.push({
      id: 'skills',
      label: `Active Skills (${activeSkills.length})`,
      kind: 'skills',
      cacheable: true,
      tokensEst: skillTokens,
      preview: activeSkills.map((s) => `- ${s.name}: ${s.description.slice(0, 100)}`).join('\n'),
    });
  }

  const pinned = opts.contextItems.filter(
    (c) => Boolean(c.enabled) && c.kind !== 'skill' && c.kind !== 'plugin' && c.kind !== 'compaction',
  );
  if (pinned.length > 0) {
    const pinnedTokens = pinned.reduce((sum, c) => sum + Math.max(0, c.tokens_est ?? estimateTokens(c.content)), 0);
    blocks.push({
      id: 'pinned',
      label: `Live-Synced Pinned Context (${pinned.length})`,
      kind: 'pinned',
      cacheable: true,
      tokensEst: pinnedTokens,
      preview: pinned.map((p) => `- [${p.kind}] ${p.title} (${p.ref})`).join('\n'),
    });
  }

  const compactions = opts.contextItems.filter((c) => Boolean(c.enabled) && c.kind === 'compaction');
  if (compactions.length > 0) {
    const compTokens = compactions.reduce((sum, c) => sum + Math.max(0, c.tokens_est ?? estimateTokens(c.content)), 0);
    blocks.push({
      id: 'compaction',
      label: `Structured Compaction Checkpoints (${compactions.length})`,
      kind: 'compaction',
      cacheable: true,
      tokensEst: compTokens,
      preview: (compactions[compactions.length - 1]?.content ?? '').slice(0, 700),
    });
  }

  const historyTokens = opts.messages.reduce(
    (sum, m) => sum + estimateTokens(m.content) + estimateTokens(m.reasoning),
    0,
  );
  blocks.push({
    id: 'history',
    label: `Recent Conversation History (${opts.messages.length} turns)`,
    kind: 'history',
    cacheable: false,
    tokensEst: historyTokens,
    preview: opts.messages
      .slice(-4)
      .map((m) => `[${m.role}] ${m.content.replace(/\s+/g, ' ').slice(0, 140)}`)
      .join('\n') || '(No messages yet)',
  });

  const totalTokens = blocks.reduce((sum, b) => sum + b.tokensEst, 0);
  const cacheableTokens = blocks.filter((b) => b.cacheable).reduce((sum, b) => sum + b.tokensEst, 0);
  const cacheablePct = totalTokens > 0 ? Math.round((cacheableTokens / totalTokens) * 100) : 0;

  return {
    totalTokens,
    cacheableTokens,
    cacheablePct,
    repoMapFiles: repoMap.filesIndexed,
    repoMapSymbols: repoMap.symbolsIndexed,
    blocks,
  };
}

export interface ContextPackDef {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly files: readonly string[];
  readonly notes: readonly { readonly title: string; readonly content: string }[];
  readonly skills: readonly string[];
  readonly filePath: string;
  readonly source: 'repo' | 'builtin';
}

function slugifyPackName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'context-pack'
  );
}

/**
 * Discover reusable repo-native Context Packs stored in `.taksal/packs/*.json`.
 * Lets teams share subsystem context packs (key files, specs, architectural notes, skills) across sessions.
 */
export function discoverContextPacks(worktreePath: string): ContextPackDef[] {
  const packs: ContextPackDef[] = [];
  const packsDir = join(worktreePath, '.taksal', 'packs');
  if (worktreePath && existsSync(packsDir)) {
    try {
      const files = readdirSync(packsDir)
        .filter((f) => f.endsWith('.json'))
        .sort();
      for (const file of files.slice(0, 16)) {
        try {
          const raw = JSON.parse(readFileSync(join(packsDir, file), 'utf8')) as {
            name?: string;
            description?: string;
            files?: unknown;
            notes?: unknown;
            skills?: unknown;
          };
          const slug = file.replace(/\.json$/i, '');
          const fileList = Array.isArray(raw.files)
            ? raw.files.filter((x): x is string => typeof x === 'string' && !x.includes('..')).slice(0, 24)
            : [];
          const noteList = Array.isArray(raw.notes)
            ? raw.notes
                .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
                .map((n) => ({
                  title: String(n.title ?? 'Pack Note').slice(0, 120),
                  content: String(n.content ?? '').slice(0, 4000),
                }))
                .filter((n) => Boolean(n.content))
                .slice(0, 8)
            : [];
          const skillList = Array.isArray(raw.skills)
            ? raw.skills.filter((x): x is string => typeof x === 'string').slice(0, 12)
            : [];
          packs.push({
            slug,
            name: String(raw.name ?? slug).slice(0, 80),
            description: String(raw.description ?? `${fileList.length} file(s)`).slice(0, 200),
            files: fileList,
            notes: noteList,
            skills: skillList,
            filePath: `.taksal/packs/${file}`,
            source: 'repo',
          });
        } catch {
          // ignore malformed pack JSON
        }
      }
    } catch {
      // ignore unreadable packs dir
    }
  }
  return packs;
}

/** Save a shareable `.taksal/packs/<slug>.json` Context Pack inside the worktree. */
export function saveContextPack(
  worktreePath: string,
  opts: {
    readonly name: string;
    readonly description?: string;
    readonly files: readonly string[];
    readonly notes?: readonly { readonly title: string; readonly content: string }[];
    readonly skills?: readonly string[];
  },
): ContextPackDef {
  const slug = slugifyPackName(opts.name);
  const packsDir = join(worktreePath, '.taksal', 'packs');
  mkdirSync(packsDir, { recursive: true });
  const cleanFiles = Array.from(
    new Set(
      opts.files
        .map((f) => f.trim().replace(/^\/+/, ''))
        .filter((f) => Boolean(f) && !f.includes('..')),
    ),
  ).slice(0, 24);
  const cleanNotes = (opts.notes ?? [])
    .map((n) => ({ title: n.title.trim().slice(0, 120), content: n.content.trim().slice(0, 4000) }))
    .filter((n) => Boolean(n.title && n.content))
    .slice(0, 8);
  const cleanSkills = Array.from(new Set((opts.skills ?? []).map((s) => s.trim()).filter(Boolean))).slice(0, 12);

  const payload = {
    name: opts.name.trim().slice(0, 80),
    description: (opts.description?.trim() || `${cleanFiles.length} file(s), ${cleanNotes.length} note(s)`).slice(0, 200),
    files: cleanFiles,
    notes: cleanNotes,
    skills: cleanSkills,
  };
  const absPath = join(packsDir, `${slug}.json`);
  writeFileSync(absPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return {
    slug,
    name: payload.name,
    description: payload.description,
    files: cleanFiles,
    notes: cleanNotes,
    skills: cleanSkills,
    filePath: `.taksal/packs/${slug}.json`,
    source: 'repo',
  };
}

/** Read a Context Pack's referenced files live from disk (path-traversal guarded) ready to pin into a session. */
export function hydrateContextPackItems(
  worktreePath: string,
  pack: ContextPackDef,
): Array<{ readonly kind: 'file' | 'note'; readonly ref: string; readonly title: string; readonly content: string; readonly tokensEst: number }> {
  const root = resolve(worktreePath);
  const out: Array<{ readonly kind: 'file' | 'note'; readonly ref: string; readonly title: string; readonly content: string; readonly tokensEst: number }> = [];

  for (const rawRef of pack.files) {
    const relPath = rawRef.replace(/:\d+(?:-\d+)?$/, '').replace(/^\/+/, '').trim();
    const abs = resolve(root, relPath);
    if (abs !== root && !abs.startsWith(`${root}/`)) continue;
    const loaded = readLivePinnedContent(worktreePath, rawRef, 8000);
    if (!loaded) continue;
    out.push({
      kind: 'file',
      ref: rawRef,
      title: `${pack.name}: ${basename(relPath)}`,
      content: loaded.content,
      tokensEst: loaded.tokensEst,
    });
  }

  for (const note of pack.notes) {
    out.push({
      kind: 'note',
      ref: `pack:${pack.slug}:${slugifyPackName(note.title)}`,
      title: `${pack.name}: ${note.title}`,
      content: note.content,
      tokensEst: estimateTokens(note.content),
    });
  }

  return out;
}
