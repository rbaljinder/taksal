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
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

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
