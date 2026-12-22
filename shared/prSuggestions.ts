/**
 * GitHub PR `suggestion` Block Parser, Safe Line Applier & Session Patch Comparator
 * (`shared/prSuggestions.ts`).
 *
 * Wave 128B:
 * - Parses GitHub ```suggestion fenced blocks inside PR review thread comments.
 * - Applies exact 1-indexed line-range replacements cleanly with unified diff preview.
 * - Compares unified patches from two competing sessions side-by-side (`compareSessionPatches`).
 */

export interface GithubSuggestionBlock {
  readonly index: number;
  readonly replacement: string;
  readonly lineCount: number;
}

export interface AppliedSuggestionResult {
  readonly ok: boolean;
  readonly nextContent: string;
  readonly originalSlice: string;
  readonly replacedSlice: string;
  readonly previewDiff: string;
  readonly error?: string;
}

export interface SessionPatchFileComparison {
  readonly path: string;
  readonly status: 'both-same' | 'both-different' | 'only-a' | 'only-b';
  readonly aAdd: number;
  readonly aDel: number;
  readonly bAdd: number;
  readonly bDel: number;
}

export interface SessionPatchComparison {
  readonly labelA: string;
  readonly labelB: string;
  readonly sharedFiles: number;
  readonly differingSharedFiles: number;
  readonly onlyInA: number;
  readonly onlyInB: number;
  readonly totalsA: { readonly files: number; readonly additions: number; readonly deletions: number };
  readonly totalsB: { readonly files: number; readonly additions: number; readonly deletions: number };
  readonly files: readonly SessionPatchFileComparison[];
}

const SUGGESTION_FENCE_RE = /```suggestion[^\n]*\r?\n([\s\S]*?)```/gi;

/** Extract GitHub ```suggestion code blocks from a PR review comment body. */
export function parseGithubSuggestionBlocks(body: string): readonly GithubSuggestionBlock[] {
  if (!body || !body.toLowerCase().includes('```suggestion')) return [];
  const blocks: GithubSuggestionBlock[] = [];
  SUGGESTION_FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let index = 0;
  while ((m = SUGGESTION_FENCE_RE.exec(body)) !== null) {
    // Strip a single trailing newline before the closing fence while preserving intentional blank lines.
    const raw = (m[1] ?? '').replace(/\r\n/g, '\n');
    const replacement = raw.endsWith('\n') ? raw.slice(0, -1) : raw;
    blocks.push({
      index,
      replacement,
      lineCount: replacement.length === 0 ? 0 : replacement.split('\n').length,
    });
    index += 1;
  }
  return blocks;
}

/**
 * Apply a 1-indexed inclusive `[startLine, endLine]` replacement onto `fileContent`.
 * Preserves original line ending style (LF vs CRLF) and trailing newline.
 */
export function applyLineSuggestionToContent(
  fileContent: string,
  startLine: number,
  endLine: number,
  replacement: string,
): AppliedSuggestionResult {
  const eol = fileContent.includes('\r\n') ? '\r\n' : '\n';
  const normalized = fileContent.replace(/\r\n/g, '\n');
  const hadTrailingNewline = normalized.endsWith('\n');
  const lines = hadTrailingNewline ? normalized.slice(0, -1).split('\n') : normalized.split('\n');

  const safeStart = Math.max(1, Math.floor(startLine));
  const safeEnd = Math.max(safeStart, Math.floor(endLine));
  if (safeStart > lines.length + 1) {
    return {
      ok: false,
      nextContent: fileContent,
      originalSlice: '',
      replacedSlice: replacement,
      previewDiff: '',
      error: `Target line ${safeStart} is beyond file length (${lines.length} lines).`,
    };
  }

  const clampedEnd = Math.min(safeEnd, lines.length);
  const originalLines = lines.slice(safeStart - 1, clampedEnd);
  const replacementLines = replacement === '' ? [] : replacement.replace(/\r\n/g, '\n').split('\n');

  const nextLines = [
    ...lines.slice(0, safeStart - 1),
    ...replacementLines,
    ...lines.slice(clampedEnd),
  ];

  const joined = nextLines.join(eol) + (hadTrailingNewline || nextLines.length > 0 ? eol : '');
  const previewLines = [
    `@@ -${safeStart},${originalLines.length} +${safeStart},${replacementLines.length} @@`,
    ...originalLines.map((l) => `-${l}`),
    ...replacementLines.map((l) => `+${l}`),
  ];

  return {
    ok: true,
    nextContent: joined,
    originalSlice: originalLines.join('\n'),
    replacedSlice: replacementLines.join('\n'),
    previewDiff: previewLines.join('\n'),
  };
}

interface ParsedPatchFileSummary {
  path: string;
  add: number;
  del: number;
  body: string;
}

function parsePatchByFile(patch: string): Map<string, ParsedPatchFileSummary> {
  const map = new Map<string, ParsedPatchFileSummary>();
  if (!patch || !patch.trim()) return map;

  const chunks = patch.split(/^diff --git /m).filter((c) => c.trim().length > 0);
  for (const chunk of chunks) {
    const lines = chunk.split(/\r?\n/);
    const header = lines[0] ?? '';
    const matchB = /\sb\/(.+)$/.exec(header);
    let path = matchB?.[1]?.trim() ?? '';
    if (!path) {
      const plusLine = lines.find((l) => l.startsWith('+++ '));
      if (plusLine) path = plusLine.replace(/^\+\+\+\s+(?:b\/)?/, '').trim();
    }
    if (!path || path === '/dev/null') continue;

    let add = 0;
    let del = 0;
    const hunks: string[] = [];
    for (const line of lines.slice(1)) {
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+')) {
        add += 1;
        hunks.push(line);
      } else if (line.startsWith('-')) {
        del += 1;
        hunks.push(line);
      }
    }
    map.set(path, { path, add, del, body: hunks.join('\n') });
  }
  return map;
}

/** Compare unified diffs from two sessions side-by-side. */
export function compareSessionPatches(
  patchA: string,
  patchB: string,
  labelA = 'Session A',
  labelB = 'Session B',
): SessionPatchComparison {
  const mapA = parsePatchByFile(patchA);
  const mapB = parsePatchByFile(patchB);
  const allPaths = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();

  const files: SessionPatchFileComparison[] = [];
  let sharedFiles = 0;
  let differingSharedFiles = 0;
  let onlyInA = 0;
  let onlyInB = 0;
  let aAddTotal = 0;
  let aDelTotal = 0;
  let bAddTotal = 0;
  let bDelTotal = 0;

  for (const path of allPaths) {
    const a = mapA.get(path);
    const b = mapB.get(path);
    if (a) {
      aAddTotal += a.add;
      aDelTotal += a.del;
    }
    if (b) {
      bAddTotal += b.add;
      bDelTotal += b.del;
    }

    if (a && b) {
      sharedFiles += 1;
      const same = a.body === b.body;
      if (!same) differingSharedFiles += 1;
      files.push({
        path,
        status: same ? 'both-same' : 'both-different',
        aAdd: a.add,
        aDel: a.del,
        bAdd: b.add,
        bDel: b.del,
      });
    } else if (a) {
      onlyInA += 1;
      files.push({ path, status: 'only-a', aAdd: a.add, aDel: a.del, bAdd: 0, bDel: 0 });
    } else if (b) {
      onlyInB += 1;
      files.push({ path, status: 'only-b', aAdd: 0, aDel: 0, bAdd: b.add, bDel: b.del });
    }
  }

  return {
    labelA,
    labelB,
    sharedFiles,
    differingSharedFiles,
    onlyInA,
    onlyInB,
    totalsA: { files: mapA.size, additions: aAddTotal, deletions: aDelTotal },
    totalsB: { files: mapB.size, additions: bAddTotal, deletions: bDelTotal },
    files,
  };
}
