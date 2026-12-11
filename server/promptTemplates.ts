/**
 * Reusable Prompt Templates & Snippets Library (`server/promptTemplates.ts`).
 *
 * Combines curated built-in coding prompts with workspace-scoped `.taksal/prompts/*.md`
 * and user-global `~/.taksal/prompts/*.md` templates, supporting `{{file}}`, `{{branch}}`,
 * and `{{repo}}` variable slot expansion.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

export interface PromptTemplateItem {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly source: 'builtin' | 'workspace' | 'user';
  readonly filePath?: string;
}

export const BUILTIN_PROMPT_TEMPLATES: readonly PromptTemplateItem[] = [
  {
    slug: 'review-pr',
    name: 'review-pr',
    description: 'Audit current branch diff for bugs, edge cases, and regressions',
    source: 'builtin',
    body: 'Review all changes on branch `{{branch}}` in `{{repo}}`. Focus on correctness, edge cases, security/path-traversal safety, and missing tests. Cite exact `file:line` references and propose concise fixes.',
  },
  {
    slug: 'add-tests',
    name: 'add-tests',
    description: 'Write targeted unit & edge-case tests for the active file or diff',
    source: 'builtin',
    body: 'Add focused unit tests covering the happy path, boundary conditions, and error handling for `{{file}}` (branch `{{branch}}`). Run the test suite and report results.',
  },
  {
    slug: 'refactor-safe',
    name: 'refactor-safe',
    description: 'Simplify and modularize code without changing external behavior',
    source: 'builtin',
    body: 'Refactor `{{file}}` on `{{branch}}` to reduce duplication and improve clarity while keeping all public signatures and behavior identical. Verify with typecheck and tests.',
  },
  {
    slug: 'explain-diff',
    name: 'explain-diff',
    description: 'Summarize what changed, why it matters, and potential risk areas',
    source: 'builtin',
    body: 'Explain the current changes on `{{branch}}` in plain language: summarize architectural intent, key modified files (starting with `{{file}}`), and any subtle risks to double-check before merging.',
  },
  {
    slug: 'fix-types',
    name: 'fix-types',
    description: 'Resolve TypeScript/lint errors cleanly without weakening types',
    source: 'builtin',
    body: 'Inspect and fix all TypeScript, lint, and design-check issues in `{{repo}}` (focusing on `{{file}}`). Avoid `any` casts or suppressing rules; re-run checks to confirm 0 errors.',
  },
  {
    slug: 'security-audit',
    name: 'security-audit',
    description: 'Check modified files for injection, auth, secret leaks, and traversal bugs',
    source: 'builtin',
    body: 'Perform a focused security audit on the current diff in `{{repo}}` (`{{branch}}`), checking shell quoting, path resolution, secret redaction, and input validation. List concrete findings with `file:line`.',
  },
];

export function sanitizeTemplateSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function parseTemplateMarkdown(raw: string, fallbackSlug: string): { name: string; description: string; body: string } {
  const trimmed = raw.trim();
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(trimmed);
  if (!fmMatch) {
    const firstLine = trimmed.split(/\r?\n/)[0] ?? '';
    return {
      name: fallbackSlug,
      description: firstLine.replace(/^#+\s*/, '').slice(0, 90) || `Custom prompt /${fallbackSlug}`,
      body: trimmed,
    };
  }
  const fm = fmMatch[1] ?? '';
  const body = (fmMatch[2] ?? '').trim();
  let name = fallbackSlug;
  let description = `Custom prompt /${fallbackSlug}`;
  for (const line of fm.split(/\r?\n/)) {
    const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim().replace(/^["']|["']$/g, '');
    if (key === 'name' && val) name = sanitizeTemplateSlug(val) || fallbackSlug;
    if (key === 'description' && val) description = val.slice(0, 120);
  }
  return { name, description, body: body || trimmed };
}

function loadPromptDir(dirPath: string, source: 'workspace' | 'user'): PromptTemplateItem[] {
  if (!existsSync(dirPath)) return [];
  try {
    const files = readdirSync(dirPath)
      .filter((f) => f.endsWith('.md') || f.endsWith('.txt'))
      .sort()
      .slice(0, 50);
    const out: PromptTemplateItem[] = [];
    for (const file of files) {
      const full = join(dirPath, file);
      const raw = readFileSync(full, 'utf8');
      const fallbackSlug = sanitizeTemplateSlug(basename(file, file.endsWith('.md') ? '.md' : '.txt'));
      if (!fallbackSlug) continue;
      const parsed = parseTemplateMarkdown(raw, fallbackSlug);
      out.push({
        slug: parsed.name || fallbackSlug,
        name: parsed.name || fallbackSlug,
        description: parsed.description,
        body: parsed.body,
        source,
        filePath: full,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Discover built-in, user-global (`~/.taksal/prompts`), and repo-local (`.taksal/prompts`) templates. */
export function discoverPromptTemplates(repoPath?: string | null): PromptTemplateItem[] {
  const bySlug = new Map<string, PromptTemplateItem>();
  for (const t of BUILTIN_PROMPT_TEMPLATES) {
    bySlug.set(t.slug, t);
  }
  const userDir = join(homedir(), '.taksal', 'prompts');
  for (const t of loadPromptDir(userDir, 'user')) {
    bySlug.set(t.slug, t);
  }
  if (repoPath && existsSync(repoPath)) {
    const repoDir = join(resolve(repoPath), '.taksal', 'prompts');
    for (const t of loadPromptDir(repoDir, 'workspace')) {
      bySlug.set(t.slug, t);
    }
  }
  return [...bySlug.values()];
}

/** Save a reusable prompt template into `<repoPath>/.taksal/prompts/<slug>.md`. */
export function saveWorkspacePromptTemplate(options: {
  readonly repoPath: string;
  readonly name: string;
  readonly description?: string;
  readonly body: string;
}): { readonly ok: boolean; readonly slug: string; readonly filePath: string; readonly message: string } {
  const slug = sanitizeTemplateSlug(options.name);
  if (!slug) {
    return { ok: false, slug: '', filePath: '', message: 'Template name must contain letters or numbers.' };
  }
  const body = options.body.trim();
  if (!body) {
    return { ok: false, slug, filePath: '', message: 'Template body cannot be empty.' };
  }
  const root = resolve(options.repoPath);
  const promptsDir = join(root, '.taksal', 'prompts');
  mkdirSync(promptsDir, { recursive: true });
  const targetPath = resolve(promptsDir, `${slug}.md`);
  if (!targetPath.startsWith(`${promptsDir}/`)) {
    return { ok: false, slug, filePath: '', message: 'Invalid template path.' };
  }
  const desc = (options.description?.trim() || `Workspace prompt /${slug}`).replace(/\r?\n/g, ' ').slice(0, 120);
  const content = `---\nname: ${slug}\ndescription: ${desc}\n---\n\n${body}\n`;
  writeFileSync(targetPath, content, 'utf8');
  return {
    ok: true,
    slug,
    filePath: `.taksal/prompts/${slug}.md`,
    message: `Saved /${slug} to .taksal/prompts/${slug}.md`,
  };
}

/** Expand `{{file}}`, `{{branch}}`, and `{{repo}}` variable slots inside a prompt template. */
export function expandPromptTemplate(
  body: string,
  vars: { readonly file?: string | null; readonly branch?: string | null; readonly repo?: string | null },
): string {
  const fileVal = vars.file?.trim() || 'the active changes';
  const branchVal = vars.branch?.trim() || 'current branch';
  const repoVal = vars.repo?.trim() || 'this repository';
  return body
    .replace(/\{\{\s*file\s*\}\}/gi, fileVal)
    .replace(/\{\{\s*branch\s*\}\}/gi, branchVal)
    .replace(/\{\{\s*repo\s*\}\}/gi, repoVal);
}
