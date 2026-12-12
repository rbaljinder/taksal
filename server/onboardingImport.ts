/**
 * Zero-Friction External Rules & Local CLI Session Importer (`server/onboardingImport.ts`).
 *
 * Wave 59: Discovers and imports:
 * 1. Existing agent rules from the workspace (`.cursor/rules/*.mdc`, `.cursorrules`,
 *    `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`) into Taksal's
 *    repo-native `.taksal/knowledge/` or `.taksal/memory.json`.
 * 2. Recent local CLI coding sessions from `~/.claude/projects/` and `~/.codex/sessions/`
 *    (bounded read-only scan with automatic secret redaction) so users can bring
 *    in-flight CLI context straight into Taksal with one click.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { saveKnowledgeDoc } from './knowledgeBase.ts';
import { addRepoMemoryEntry } from './memory.ts';

export interface DiscoveredRuleFile {
  readonly source: 'cursor' | 'claude' | 'agents' | 'copilot';
  readonly relativePath: string;
  readonly title: string;
  readonly bytes: number;
  readonly preview: string;
}

export interface DiscoveredCliSession {
  readonly id: string;
  readonly tool: 'claude_code' | 'codex_cli';
  readonly filePath: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly messageCount: number;
  readonly preview: string;
}

const SECRET_REDACT_PATTERNS: readonly RegExp[] = [
  /sk-ant-[a-zA-Z0-9_-]{12,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
];

function redactExternalText(text: string): string {
  let out = text;
  for (const rx of SECRET_REDACT_PATTERNS) {
    out = out.replace(rx, '[REDACTED]');
  }
  return out;
}

/** Scan a repository root for `.cursor/rules/*.mdc`, `.cursorrules`, `CLAUDE.md`, `AGENTS.md`, and Copilot instructions. */
export function discoverExternalRepoRules(repoRoot: string): readonly DiscoveredRuleFile[] {
  const root = resolve(repoRoot);
  const found: DiscoveredRuleFile[] = [];

  const singleCandidates: readonly { readonly rel: string; readonly source: DiscoveredRuleFile['source']; readonly title: string }[] = [
    { rel: '.cursorrules', source: 'cursor', title: 'Cursor Rules (.cursorrules)' },
    { rel: 'CLAUDE.md', source: 'claude', title: 'Claude Code Instructions (CLAUDE.md)' },
    { rel: 'AGENTS.md', source: 'agents', title: 'Repository Agent Rules (AGENTS.md)' },
    { rel: '.github/copilot-instructions.md', source: 'copilot', title: 'Copilot Instructions' },
  ];

  for (const cand of singleCandidates) {
    const abs = resolve(root, cand.rel);
    if (!abs.startsWith(`${root}/`) || !existsSync(abs)) continue;
    try {
      const st = statSync(abs);
      if (!st.isFile() || st.size === 0 || st.size > 512_000) continue;
      const content = redactExternalText(readFileSync(abs, 'utf8'));
      found.push({
        source: cand.source,
        relativePath: cand.rel,
        title: cand.title,
        bytes: st.size,
        preview: content.replace(/\s+/g, ' ').trim().slice(0, 180),
      });
    } catch {
      // ignore unreadable file
    }
  }

  const cursorRulesDir = resolve(root, '.cursor', 'rules');
  if (cursorRulesDir.startsWith(`${root}/`) && existsSync(cursorRulesDir)) {
    try {
      const entries = readdirSync(cursorRulesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!/\.(mdc|md|txt)$/i.test(entry.name)) continue;
        const abs = resolve(cursorRulesDir, entry.name);
        if (!abs.startsWith(`${cursorRulesDir}/`)) continue;
        const st = statSync(abs);
        if (st.size === 0 || st.size > 256_000) continue;
        const content = redactExternalText(readFileSync(abs, 'utf8'));
        found.push({
          source: 'cursor',
          relativePath: relative(root, abs).replace(/\\/g, '/'),
          title: `Cursor Rule · ${entry.name.replace(/\.(mdc|md|txt)$/i, '')}`,
          bytes: st.size,
          preview: content.replace(/\s+/g, ' ').trim().slice(0, 180),
        });
      }
    } catch {
      // ignore directory errors
    }
  }

  return found.slice(0, 32);
}

/** Import discovered external rules into `.taksal/knowledge/` and/or `.taksal/memory.json`. */
export function importExternalRepoRules(
  repoRoot: string,
  options?: {
    readonly relativePaths?: readonly string[];
    readonly target?: 'knowledge' | 'memory' | 'both';
  },
): {
  readonly importedCount: number;
  readonly importedPaths: readonly string[];
  readonly target: 'knowledge' | 'memory' | 'both';
} {
  const root = resolve(repoRoot);
  const target = options?.target ?? 'both';
  const discovered = discoverExternalRepoRules(root);
  const filterSet =
    options?.relativePaths && options.relativePaths.length > 0
      ? new Set(options.relativePaths)
      : null;

  const selected = filterSet
    ? discovered.filter((d) => filterSet.has(d.relativePath))
    : discovered;

  const importedPaths: string[] = [];

  for (const item of selected) {
    const abs = resolve(root, item.relativePath);
    if (!abs.startsWith(`${root}/`) || !existsSync(abs)) continue;
    const raw = redactExternalText(readFileSync(abs, 'utf8')).trim();
    if (!raw) continue;

    if (target === 'knowledge' || target === 'both') {
      const safeName = `imported-${item.source}-${basename(item.relativePath).replace(/[^a-zA-Z0-9._-]/g, '-')}.md`;
      saveKnowledgeDoc(root, {
        filename: safeName,
        textContent: `# ${item.title}\n\nSource: \`${item.relativePath}\`\n\n${raw.slice(0, 48_000)}`,
      });
    }

    if (target === 'memory' || target === 'both') {
      addRepoMemoryEntry(root, {
        title: item.title,
        category: 'architecture',
        content: raw.slice(0, 1200),
        tags: ['imported', item.source],
        source: `import:${item.relativePath}`,
      });
    }

    importedPaths.push(item.relativePath);
  }

  return {
    importedCount: importedPaths.length,
    importedPaths,
    target,
  };
}

function walkJsonlFiles(dir: string, maxFiles: number, depth = 0): string[] {
  if (depth > 4 || !existsSync(dir)) return [];
  const results: string[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkJsonlFiles(full, maxFiles - results.length, depth + 1));
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        results.push(full);
      }
    }
  } catch {
    // ignore unreadable directory
  }
  return results;
}

function extractTextFromJsonlRecord(obj: Record<string, unknown>): { readonly role: string; readonly text: string } | null {
  // Claude Code JSONL shape: { type: 'user'|'assistant', message: { role, content } }
  const msg = (obj.message && typeof obj.message === 'object' ? (obj.message as Record<string, unknown>) : obj);
  const roleRaw = String(msg.role ?? obj.type ?? '').toLowerCase();
  if (roleRaw !== 'user' && roleRaw !== 'assistant') return null;

  const content = msg.content ?? obj.content ?? obj.text;
  let text = '';
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string') return p.text;
          if (typeof p.content === 'string') return p.content;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  const clean = redactExternalText(text).trim();
  if (!clean) return null;
  return { role: roleRaw, text: clean };
}

/** Parse a local CLI `.jsonl` session file into bounded, secret-redacted messages. */
export function readLocalCliSessionTranscript(
  filePath: string,
  maxMessages = 20,
): {
  readonly title: string;
  readonly messages: readonly { readonly role: string; readonly text: string }[];
  readonly markdownSummary: string;
} {
  const abs = resolve(filePath);
  const raw = readFileSync(abs, 'utf8').slice(0, 512_000);
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const messages: { role: string; text: string }[] = [];

  for (const line of lines) {
    if (messages.length >= maxMessages) break;
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      const extracted = extractTextFromJsonlRecord(parsed);
      if (extracted) {
        messages.push({ role: extracted.role, text: extracted.text.slice(0, 1200) });
      }
    } catch {
      // skip malformed line
    }
  }

  const firstUser = messages.find((m) => m.role === 'user')?.text ?? basename(abs, '.jsonl');
  const title = firstUser.replace(/\s+/g, ' ').trim().slice(0, 72) || 'Imported CLI Session';
  const markdownSummary = [
    `# Imported CLI Session: ${title}`,
    '',
    ...messages.map((m) => `### ${m.role === 'user' ? 'User' : 'Assistant'}\n${m.text}\n`),
  ].join('\n');

  return { title, messages, markdownSummary };
}

/** Scan local `~/.claude/projects` and `~/.codex/sessions` (or custom home dir for tests) for recent CLI sessions. */
export function discoverLocalCliSessions(options?: {
  readonly homeDir?: string;
  readonly limit?: number;
}): readonly DiscoveredCliSession[] {
  const home = resolve(options?.homeDir ?? homedir());
  const limit = Math.max(1, Math.min(30, options?.limit ?? 12));

  const roots: readonly { readonly dir: string; readonly tool: DiscoveredCliSession['tool'] }[] = [
    { dir: join(home, '.claude', 'projects'), tool: 'claude_code' },
    { dir: join(home, '.codex', 'sessions'), tool: 'codex_cli' },
  ];

  const candidates: { filePath: string; tool: DiscoveredCliSession['tool']; mtimeMs: number }[] = [];
  for (const r of roots) {
    for (const filePath of walkJsonlFiles(r.dir, 40)) {
      try {
        const st = statSync(filePath);
        if (st.size > 0) {
          candidates.push({ filePath, tool: r.tool, mtimeMs: st.mtimeMs });
        }
      } catch {
        // ignore stat errors
      }
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const out: DiscoveredCliSession[] = [];
  for (const cand of candidates.slice(0, limit)) {
    try {
      const parsed = readLocalCliSessionTranscript(cand.filePath, 12);
      if (parsed.messages.length === 0) continue;
      out.push({
        id: `${cand.tool}:${basename(cand.filePath, '.jsonl')}`,
        tool: cand.tool,
        filePath: cand.filePath,
        title: parsed.title,
        updatedAt: new Date(cand.mtimeMs).toISOString(),
        messageCount: parsed.messages.length,
        preview: parsed.messages[0]?.text.replace(/\s+/g, ' ').slice(0, 160) ?? '',
      });
    } catch {
      // skip unreadable session
    }
  }

  return out;
}
