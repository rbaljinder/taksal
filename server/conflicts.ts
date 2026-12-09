/**
 * Git Merge Conflict Scanner & Safe Per-Hunk Resolver (`server/conflicts.ts`).
 *
 * Wave 28:
 * - Parses 2-way (`<<<<<<<` / `=======` / `>>>>>>>`) and diff3 (`|||||||`) conflict blocks.
 * - Resolves individual hunks (`ours` | `theirs` | `both` | `custom`) without touching
 *   surrounding lines or unmerged sibling blocks.
 * - Strictly path-contained inside the worktree; runs `git add -- <file>` via `execFile`
 *   when all conflict blocks in a file are resolved.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type ConflictResolutionStrategy = 'ours' | 'theirs' | 'both' | 'custom';

export interface ParsedConflictBlock {
  readonly index: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly oursLabel: string;
  readonly theirsLabel: string;
  readonly ours: string;
  readonly base?: string;
  readonly theirs: string;
}

export interface ConflictedFileSummary {
  readonly path: string;
  readonly blocks: readonly ParsedConflictBlock[];
}

function ensureContainedFile(worktreePath: string, relPath: string): string {
  const root = resolve(worktreePath);
  const cleanRel = relPath.trim().replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) {
    throw new Error('Invalid or traversing file path.');
  }
  const full = resolve(root, cleanRel);
  if (full !== root && !full.startsWith(`${root}${sep}`)) {
    throw new Error('Path traversal outside worktree root is blocked.');
  }
  return full;
}

/** Parse all Git merge conflict blocks (`<<<<<<< ... ======= ... >>>>>>>`) in file content. */
export function parseConflictBlocks(content: string): readonly ParsedConflictBlock[] {
  const lines = content.split('\n');
  const blocks: ParsedConflictBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.startsWith('<<<<<<<')) {
      i += 1;
      continue;
    }

    const startLine = i + 1;
    const oursLabel = line.slice(7).trim() || 'HEAD';
    const oursLines: string[] = [];
    const baseLines: string[] = [];
    const theirsLines: string[] = [];
    let section: 'ours' | 'base' | 'theirs' = 'ours';
    let theirsLabel = 'incoming';
    let closed = false;
    i += 1;

    while (i < lines.length) {
      const cur = lines[i]!;
      if (cur.startsWith('|||||||') && section === 'ours') {
        section = 'base';
        i += 1;
        continue;
      }
      if (cur.startsWith('=======') && (section === 'ours' || section === 'base')) {
        section = 'theirs';
        i += 1;
        continue;
      }
      if (cur.startsWith('>>>>>>>') && section === 'theirs') {
        theirsLabel = cur.slice(7).trim() || 'incoming';
        closed = true;
        blocks.push({
          index: blocks.length,
          startLine,
          endLine: i + 1,
          oursLabel,
          theirsLabel,
          ours: oursLines.join('\n'),
          ...(baseLines.length > 0 ? { base: baseLines.join('\n') } : {}),
          theirs: theirsLines.join('\n'),
        });
        i += 1;
        break;
      }

      if (section === 'ours') oursLines.push(cur);
      else if (section === 'base') baseLines.push(cur);
      else theirsLines.push(cur);
      i += 1;
    }

    if (!closed) break;
  }

  return blocks;
}

/** Replace one conflict block (by 0-based `blockIndex`) with the chosen resolution strategy. */
export function resolveConflictBlockInContent(
  content: string,
  blockIndex: number,
  strategy: ConflictResolutionStrategy,
  customText?: string,
): { readonly content: string; readonly resolved: boolean; readonly remainingCount: number } {
  const blocks = parseConflictBlocks(content);
  const target = blocks[blockIndex];
  if (!target) {
    return { content, resolved: false, remainingCount: blocks.length };
  }

  const lines = content.split('\n');
  let replacement: string;
  if (strategy === 'ours') {
    replacement = target.ours;
  } else if (strategy === 'theirs') {
    replacement = target.theirs;
  } else if (strategy === 'both') {
    replacement = target.ours && target.theirs ? `${target.ours}\n${target.theirs}` : target.ours || target.theirs;
  } else {
    replacement = customText ?? '';
  }

  const replacementLines = replacement === '' ? [] : replacement.split('\n');
  const updatedLines = [
    ...lines.slice(0, target.startLine - 1),
    ...replacementLines,
    ...lines.slice(target.endLine),
  ];
  const updated = updatedLines.join('\n');
  const remainingCount = parseConflictBlocks(updated).length;
  return { content: updated, resolved: true, remainingCount };
}

/** Scan a worktree for unmerged/conflicted files and parse their conflict blocks. */
export async function scanWorktreeConflicts(worktreePath: string): Promise<readonly ConflictedFileSummary[]> {
  if (!worktreePath || !existsSync(worktreePath)) return [];
  const root = resolve(worktreePath);
  const candidateFiles = new Set<string>();

  try {
    const unmerged = await execFileAsync('git', ['diff', '--name-only', '--diff-filter=U'], {
      cwd: root,
      maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of unmerged.stdout.split('\n')) {
      const f = line.trim();
      if (f) candidateFiles.add(f);
    }
  } catch {
    // Fallback to checking modified/untracked files from git status
  }

  try {
    const status = await execFileAsync('git', ['status', '--porcelain'], {
      cwd: root,
      maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of status.stdout.split('\n')) {
      if (line.length < 4) continue;
      const code = line.slice(0, 2);
      const file = line.slice(3).trim();
      if (!file) continue;
      if (code.includes('U') || code === 'AA' || code === 'DD' || code.includes('M')) {
        candidateFiles.add(file);
      }
    }
  } catch {
    // ignore
  }

  const results: ConflictedFileSummary[] = [];
  for (const rel of candidateFiles) {
    try {
      const full = ensureContainedFile(root, rel);
      if (!existsSync(full)) continue;
      const text = readFileSync(full, 'utf8');
      if (!text.includes('<<<<<<<') || !text.includes('>>>>>>>')) continue;
      const blocks = parseConflictBlocks(text);
      if (blocks.length > 0) {
        results.push({ path: rel, blocks });
      }
    } catch {
      // Skip binary/unreadable files
    }
  }
  return results;
}

/** Resolve a single conflict hunk inside a worktree file and optionally `git add` when clean. */
export async function resolveWorktreeConflict(options: {
  readonly worktreePath: string;
  readonly filePath: string;
  readonly blockIndex: number;
  readonly strategy: ConflictResolutionStrategy;
  readonly customText?: string;
  readonly stageWhenClean?: boolean;
}): Promise<{
  readonly ok: boolean;
  readonly staged: boolean;
  readonly remainingCount: number;
  readonly message: string;
}> {
  const full = ensureContainedFile(options.worktreePath, options.filePath);
  if (!existsSync(full)) {
    return { ok: false, staged: false, remainingCount: 0, message: `File not found: ${options.filePath}` };
  }
  const original = readFileSync(full, 'utf8');
  const outcome = resolveConflictBlockInContent(
    original,
    options.blockIndex,
    options.strategy,
    options.customText,
  );
  if (!outcome.resolved) {
    return {
      ok: false,
      staged: false,
      remainingCount: outcome.remainingCount,
      message: `Conflict hunk #${options.blockIndex + 1} not found in ${options.filePath}.`,
    };
  }
  writeFileSync(full, outcome.content, 'utf8');

  let staged = false;
  if (options.stageWhenClean !== false && outcome.remainingCount === 0) {
    try {
      await execFileAsync('git', ['add', '--', options.filePath], { cwd: resolve(options.worktreePath) });
      staged = true;
    } catch {
      staged = false;
    }
  }

  return {
    ok: true,
    staged,
    remainingCount: outcome.remainingCount,
    message:
      outcome.remainingCount === 0
        ? `Resolved final conflict in ${options.filePath}${staged ? ' and staged with git add' : ''}.`
        : `Resolved hunk #${options.blockIndex + 1} (${options.strategy}) in ${options.filePath}; ${outcome.remainingCount} remaining.`,
  };
}
