/**
 * Repo-Native Persistent Project Memory & Custom Agent Personas (`server/memory.ts`).
 *
 * Wave 27:
 * - Structured project memory stored in `.taksal/memory.json` with a readable
 *   `.taksal/memory.md` mirror (strictly path-contained and zero-secret redacted).
 * - Token-capped prompt block builder (`buildMemoryPromptBlock`) injected cleanly
 *   into `beforeTurn()` without breaking prompt cache prefixes.
 * - 5 built-in engineering personas + custom `.taksal/personas/*.json` discovery
 *   and persistence.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { redactSecrets } from './agent.ts';

export type MemoryCategory = 'architecture' | 'testing' | 'pitfall' | 'style' | 'decision';

export interface ProjectMemoryEntry {
  readonly id: string;
  readonly category: MemoryCategory;
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly source?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AgentPersonaPreset {
  readonly slug: string;
  readonly name: string;
  readonly role: 'lead' | 'researcher' | 'coder' | 'reviewer';
  readonly summary: string;
  readonly instructions: string;
  readonly recommendedTier: 'flagship' | 'balanced' | 'fast';
  readonly source: 'builtin' | 'repo';
  readonly filePath?: string;
}

const VALID_CATEGORIES = new Set<MemoryCategory>(['architecture', 'testing', 'pitfall', 'style', 'decision']);

function ensureContainedPath(repoPath: string, relSegments: readonly string[]): string {
  const root = resolve(repoPath);
  const full = resolve(root, ...relSegments);
  if (full !== root && !full.startsWith(`${root}${sep}`)) {
    throw new Error('Path traversal outside repository root is blocked.');
  }
  return full;
}

function sanitizeSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `persona-${randomBytes(3).toString('hex')}`;
}

function renderMemoryMarkdown(entries: readonly ProjectMemoryEntry[]): string {
  const lines: string[] = [
    '# Taksal Project Memory',
    '',
    'Auto-synced from `.taksal/memory.json` (zero-secret redacted). Keep entries concise so every session benefits within its context budget.',
    '',
  ];
  if (entries.length === 0) {
    lines.push('_No project learnings recorded yet._', '');
    return lines.join('\n');
  }
  const byCategory = new Map<MemoryCategory, ProjectMemoryEntry[]>();
  for (const e of entries) {
    const list = byCategory.get(e.category) ?? [];
    list.push(e);
    byCategory.set(e.category, list);
  }
  for (const [cat, list] of byCategory.entries()) {
    lines.push(`## ${cat.charAt(0).toUpperCase()}${cat.slice(1)}`, '');
    for (const item of list) {
      const tagSuffix = item.tags.length > 0 ? ` _(${item.tags.join(', ')})_` : '';
      lines.push(`- **${item.title}**${tagSuffix}: ${item.content}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Load all repo-native memory entries from `.taksal/memory.json`. */
export function loadRepoMemory(repoPath: string): readonly ProjectMemoryEntry[] {
  if (!repoPath || !existsSync(repoPath)) return [];
  try {
    const jsonPath = ensureContainedPath(repoPath, ['.taksal', 'memory.json']);
    if (!existsSync(jsonPath)) return [];
    const parsed = JSON.parse(readFileSync(jsonPath, 'utf8')) as { entries?: unknown[] };
    if (!Array.isArray(parsed.entries)) return [];
    const out: ProjectMemoryEntry[] = [];
    for (const raw of parsed.entries) {
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
      const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '';
      const content = typeof obj.content === 'string' && obj.content.trim() ? obj.content.trim() : '';
      if (!id || !title || !content) continue;
      const rawCat = String(obj.category ?? 'architecture').toLowerCase() as MemoryCategory;
      const category: MemoryCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'architecture';
      const tags = Array.isArray(obj.tags)
        ? obj.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
        : [];
      out.push({
        id,
        category,
        title,
        content,
        tags,
        source: typeof obj.source === 'string' ? obj.source : undefined,
        createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
        updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function writeRepoMemory(repoPath: string, entries: readonly ProjectMemoryEntry[]): void {
  const dir = ensureContainedPath(repoPath, ['.taksal']);
  const jsonPath = ensureContainedPath(repoPath, ['.taksal', 'memory.json']);
  const mdPath = ensureContainedPath(repoPath, ['.taksal', 'memory.md']);
  mkdirSync(dir, { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, 'utf8');
  writeFileSync(mdPath, renderMemoryMarkdown(entries), 'utf8');
}

/** Add or update a project memory entry with automatic secret redaction and Markdown mirror sync. */
export function addRepoMemoryEntry(
  repoPath: string,
  input: {
    readonly category?: MemoryCategory;
    readonly title: string;
    readonly content: string;
    readonly tags?: readonly string[];
    readonly source?: string;
  },
): { readonly entry: ProjectMemoryEntry; readonly entries: readonly ProjectMemoryEntry[] } {
  const category: MemoryCategory = input.category && VALID_CATEGORIES.has(input.category) ? input.category : 'architecture';
  const title = redactSecrets(input.title.trim()).slice(0, 120);
  const content = redactSecrets(input.content.trim()).slice(0, 1200);
  if (!title || !content) {
    throw new Error('Memory entry requires both title and content.');
  }
  const tags = (input.tags ?? [])
    .map((t) => redactSecrets(t.trim().toLowerCase()).slice(0, 28))
    .filter(Boolean)
    .slice(0, 8);
  const now = new Date().toISOString();
  const existing = [...loadRepoMemory(repoPath)];
  const dupIdx = existing.findIndex((e) => e.title.toLowerCase() === title.toLowerCase() && e.category === category);

  const entry: ProjectMemoryEntry =
    dupIdx >= 0
      ? {
          ...existing[dupIdx]!,
          content,
          tags: tags.length > 0 ? tags : existing[dupIdx]!.tags,
          source: input.source ?? existing[dupIdx]!.source,
          updatedAt: now,
        }
      : {
          id: `mem_${randomBytes(4).toString('hex')}`,
          category,
          title,
          content,
          tags,
          source: input.source,
          createdAt: now,
          updatedAt: now,
        };

  if (dupIdx >= 0) existing[dupIdx] = entry;
  else existing.unshift(entry);

  const capped = existing.slice(0, 80);
  writeRepoMemory(repoPath, capped);
  return { entry, entries: capped };
}

/** Remove a project memory entry by id and re-sync `.taksal/memory.md`. */
export function removeRepoMemoryEntry(
  repoPath: string,
  id: string,
): { readonly removed: boolean; readonly entries: readonly ProjectMemoryEntry[] } {
  const existing = loadRepoMemory(repoPath);
  const next = existing.filter((e) => e.id !== id);
  if (next.length === existing.length) {
    return { removed: false, entries: existing };
  }
  writeRepoMemory(repoPath, next);
  return { removed: true, entries: next };
}

/** Build a compact, token-capped system prompt block for `beforeTurn()` injection. */
export function buildMemoryPromptBlock(
  repoPath: string,
  options: { readonly maxChars?: number; readonly maxEntries?: number } = {},
): { readonly text: string; readonly count: number; readonly tokensEst: number } {
  const entries = loadRepoMemory(repoPath);
  if (entries.length === 0) return { text: '', count: 0, tokensEst: 0 };

  const maxChars = Math.max(400, options.maxChars ?? 2400);
  const maxEntries = Math.max(1, options.maxEntries ?? 16);
  const lines: string[] = ['Project memory (.taksal/memory.json — verified repo learnings):'];
  let totalChars = lines[0]!.length;
  let included = 0;

  for (const e of entries.slice(0, maxEntries)) {
    const line = `- [${e.category}] ${e.title}: ${e.content}`;
    if (totalChars + line.length + 1 > maxChars) break;
    lines.push(line);
    totalChars += line.length + 1;
    included += 1;
  }

  if (included === 0) return { text: '', count: 0, tokensEst: 0 };
  const text = lines.join('\n');
  return { text, count: included, tokensEst: Math.ceil(text.length / 4) };
}

export const BUILTIN_PERSONAS: readonly AgentPersonaPreset[] = [
  {
    slug: 'staff-architect',
    name: 'Staff Architect',
    role: 'lead',
    summary: 'Designs minimal, cohesive abstractions with clear data contracts and zero unnecessary churn.',
    instructions:
      'Think like a staff engineer: verify module boundaries, avoid leaky abstractions, prefer small reversible diffs, and call out schema/API trade-offs upfront.',
    recommendedTier: 'flagship',
    source: 'builtin',
  },
  {
    slug: 'security-auditor',
    name: 'Security Auditor',
    role: 'reviewer',
    summary: 'Hunts for secret leaks, path traversal, injection sinks, SSRF, and missing auth/origin checks.',
    instructions:
      'Audit every changed file for credential leaks, shell/SQL injection, path traversal outside the worktree, loopback/SSRF bypasses, and missing rel="noopener noreferrer". Cite exact file:line evidence.',
    recommendedTier: 'flagship',
    source: 'builtin',
  },
  {
    slug: 'frontend-craft-lead',
    name: 'Frontend Craft Lead',
    role: 'coder',
    summary: 'Prioritizes visual hierarchy, responsive zero-overflow layouts, dark/light contrast, and keyboard polish.',
    instructions:
      'Follow function-driven minimalism: refine typography and spacing hierarchy, avoid visual clutter or loud border stripes, ensure zero horizontal overflow across desktop/compact viewports, and verify visually.',
    recommendedTier: 'flagship',
    source: 'builtin',
  },
  {
    slug: 'performance-engineer',
    name: 'Performance Engineer',
    role: 'researcher',
    summary: 'Profiles hot paths, eliminates redundant renders/queries, and trims bundle/token overhead.',
    instructions:
      'Measure before optimizing: identify N+1 queries, unnecessary React re-renders, blocking sync I/O, and oversized payloads. Quantify every improvement.',
    recommendedTier: 'balanced',
    source: 'builtin',
  },
  {
    slug: 'test-qa-engineer',
    name: 'Test & QA Engineer',
    role: 'coder',
    summary: 'Writes deterministic unit, integration, and Playwright E2E regression tests for edge cases.',
    instructions:
      'Focus on hermetic, fast regression tests covering failure modes, boundary inputs, and user-visible workflows. Never weaken assertions to make tests pass.',
    recommendedTier: 'fast',
    source: 'builtin',
  },
];

/** Discover built-in + repo-native `.taksal/personas/*.json` agent personas. */
export function discoverRepoPersonas(repoPath: string): readonly AgentPersonaPreset[] {
  const map = new Map<string, AgentPersonaPreset>();
  for (const p of BUILTIN_PERSONAS) {
    map.set(p.slug, p);
  }
  if (!repoPath || !existsSync(repoPath)) return [...map.values()];

  try {
    const dir = ensureContainedPath(repoPath, ['.taksal', 'personas']);
    if (!existsSync(dir)) return [...map.values()];
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Partial<AgentPersonaPreset>;
        const slug = sanitizeSlug(raw.slug || file.replace(/\.json$/i, ''));
        const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : slug;
        const instructions = typeof raw.instructions === 'string' && raw.instructions.trim() ? raw.instructions.trim() : '';
        if (!instructions) continue;
        const role =
          raw.role === 'lead' || raw.role === 'researcher' || raw.role === 'coder' || raw.role === 'reviewer'
            ? raw.role
            : 'coder';
        const recommendedTier =
          raw.recommendedTier === 'flagship' || raw.recommendedTier === 'balanced' || raw.recommendedTier === 'fast'
            ? raw.recommendedTier
            : 'balanced';
        map.set(slug, {
          slug,
          name: redactSecrets(name).slice(0, 80),
          role,
          summary: redactSecrets(String(raw.summary ?? instructions)).slice(0, 220),
          instructions: redactSecrets(instructions).slice(0, 2000),
          recommendedTier,
          source: 'repo',
          filePath: `.taksal/personas/${file}`,
        });
      } catch {
        // Skip malformed persona JSON cleanly
      }
    }
  } catch {
    // Ignore read errors
  }

  return [...map.values()];
}

/** Persist a custom agent persona to `.taksal/personas/<slug>.json`. */
export function saveRepoPersona(
  repoPath: string,
  input: {
    readonly slug?: string;
    readonly name: string;
    readonly role?: 'lead' | 'researcher' | 'coder' | 'reviewer';
    readonly summary?: string;
    readonly instructions: string;
    readonly recommendedTier?: 'flagship' | 'balanced' | 'fast';
  },
): AgentPersonaPreset {
  const slug = sanitizeSlug(input.slug || input.name);
  const name = redactSecrets(input.name.trim()).slice(0, 80);
  const instructions = redactSecrets(input.instructions.trim()).slice(0, 2000);
  if (!name || !instructions) {
    throw new Error('Persona requires both name and instructions.');
  }
  const role = input.role ?? 'coder';
  const recommendedTier = input.recommendedTier ?? 'balanced';
  const summary = redactSecrets((input.summary?.trim() || instructions).slice(0, 220));
  const dir = ensureContainedPath(repoPath, ['.taksal', 'personas']);
  const filePath = ensureContainedPath(repoPath, ['.taksal', 'personas', `${slug}.json`]);
  mkdirSync(dir, { recursive: true });
  const record: AgentPersonaPreset = {
    slug,
    name,
    role,
    summary,
    instructions,
    recommendedTier,
    source: 'repo',
    filePath: `.taksal/personas/${slug}.json`,
  };
  writeFileSync(
    filePath,
    `${JSON.stringify({ slug, name, role, summary, instructions, recommendedTier }, null, 2)}\n`,
    'utf8',
  );
  return record;
}
