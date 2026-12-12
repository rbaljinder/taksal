/**
 * Pure helper utilities for Taksal's Code/Diff viewer, GitHub PR summaries,
 * and multi-repo patch slicing (no DOM or server dependencies).
 */
import type { AgentSessionStatus, FileGitStatus } from '@mistriwork/agent-ui';

export function mapSessionStatus(status: string): AgentSessionStatus {
  switch (status) {
    case 'awaiting_approval':
      return 'waiting_approval';
    case 'running':
      return 'running';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'stopped':
      return 'paused';
    default:
      return 'idle';
  }
}

export function formatTokens(n: number | null | undefined): string {
  const val = Number(n ?? 0);
  if (val >= 1000) return `${(val / 1000).toFixed(1)}k tok`;
  return `${val} tok`;
}

export function shortRepoLabel(slugOrName: string | null | undefined): string {
  if (!slugOrName) return 'repo';
  const trimmed = slugOrName.trim();
  const parts = trimmed.split('/');
  return parts[parts.length - 1] || trimmed;
}

export function extractPrNumber(prUrl: string | null | undefined): number | null {
  if (!prUrl) return null;
  const m = prUrl.match(/\/pull\/(\d+)/);
  return m ? Number.parseInt(m[1]!, 10) : null;
}

export function summarizeApprovalPreview(
  toolName: string,
  raw: string,
): { summary: string; input?: Record<string, unknown> } {
  try {
    const parsed = JSON.parse(raw) as { tool?: string; input?: Record<string, unknown> };
    const input = parsed.input ?? {};
    const repoPrefix = typeof input.repo === 'string' && input.repo.trim() ? `[${input.repo.trim()}] ` : '';
    if (typeof input.command === 'string') return { summary: `${repoPrefix}$ ${input.command}`, input };
    if (typeof input.path === 'string') return { summary: `${repoPrefix}${toolName} ${input.path}`, input };
    if (toolName === 'attach_repository' && typeof input.repo_slug === 'string') {
      return { summary: `Attach repo ${input.repo_slug}`, input };
    }
    return { summary: `${repoPrefix}${toolName} ${JSON.stringify(input).slice(0, 120)}`, input };
  } catch {
    return { summary: raw.slice(0, 140) };
  }
}

export function extractPatchFromDiffSummary(summary: string | null | undefined): string {
  if (!summary) return '';
  const idx = summary.indexOf('diff --git ');
  return idx >= 0 ? summary.slice(idx) : '';
}

export interface SlicedFilePatch {
  readonly path: string;
  readonly patch: string;
  readonly additions: number;
  readonly deletions: number;
  readonly status: FileGitStatus;
}

/**
 * Ensure every `@@ -oldStart,oldCount +newStart,newCount @@` hunk header matches
 * the exact parsed line counts so `@pierre/diffs`'s strict `parsePatchContent`
 * never emits hunk-count mismatch errors (e.g. on capped/truncated diffs).
 */
export function normalizeUnifiedHunkHeaders(chunk: string): string {
  const lines = chunk.split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (!hunkMatch) {
      out.push(line);
      i += 1;
      continue;
    }
    const oldStart = hunkMatch[1]!;
    const newStart = hunkMatch[2]!;
    const trailer = hunkMatch[3] ?? '';
    const body: string[] = [];
    let oldCount = 0;
    let newCount = 0;
    i += 1;
    while (i < lines.length && !lines[i]!.startsWith('@@ ') && !lines[i]!.startsWith('diff --git ')) {
      const b = lines[i]!;
      if (b === '' && i === lines.length - 1) {
        i += 1;
        break;
      }
      if (b.startsWith('+')) {
        newCount += 1;
        body.push(b);
      } else if (b.startsWith('-')) {
        oldCount += 1;
        body.push(b);
      } else if (b.startsWith('\\')) {
        body.push(b);
      } else {
        oldCount += 1;
        newCount += 1;
        body.push(b.startsWith(' ') ? b : ` ${b}`);
      }
      i += 1;
    }
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${trailer}`);
    out.push(...body);
  }
  return out.join('\n').trimEnd() + '\n';
}

/**
 * Split a multi-file Git unified diff string into individual single-file patches
 * suitable for `@pierre/diffs`'s `<PatchDiff>` (which expects one file per instance).
 */
export function splitUnifiedPatchByFile(rawPatch: string): SlicedFilePatch[] {
  const trimmed = rawPatch.trim();
  if (!trimmed) return [];

  const chunks = trimmed.split(/(?=^diff --git )/m).filter((c) => c.trim().startsWith('diff --git '));
  const out: SlicedFilePatch[] = [];

  for (const chunk of chunks) {
    const headerMatch = chunk.match(/^diff --git a\/(.+?) b\/(.+?)\s*$/m);
    const plusMatch = chunk.match(/^\+\+\+ (?:b\/)?(.+?)\s*$/m);
    const minusMatch = chunk.match(/^--- (?:a\/)?(.+?)\s*$/m);
    const rawPath =
      (plusMatch && plusMatch[1] !== '/dev/null' ? plusMatch[1] : null) ??
      headerMatch?.[2] ??
      (minusMatch && minusMatch[1] !== '/dev/null' ? minusMatch[1] : null) ??
      'unknown';
    const path = rawPath.replace(/^"|"$/g, '');

    let status: FileGitStatus = 'M';
    if (/^new file mode /m.test(chunk) || /^--- \/dev\/null$/m.test(chunk)) status = 'A';
    else if (/^deleted file mode /m.test(chunk) || /^\+\+\+ \/dev\/null$/m.test(chunk)) status = 'D';
    else if (/^rename from /m.test(chunk)) status = 'R';

    let additions = 0;
    let deletions = 0;
    for (const line of chunk.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
      else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
    }

    out.push({
      path,
      patch: normalizeUnifiedHunkHeaders(chunk),
      additions,
      deletions,
      status,
    });
  }

  return out;
}

export function extractGitStatusMap(
  summary: string | null | undefined,
  patchFiles: readonly { path: string; status?: string }[],
): Map<string, FileGitStatus> {
  const map = new Map<string, FileGitStatus>();
  for (const pf of patchFiles) {
    if (pf.status) map.set(pf.path, pf.status as FileGitStatus);
  }
  if (summary) {
    for (const line of summary.split('\n')) {
      const m = line.match(/^\s+\[([MADRU])\]\s+([^\s(]+)/);
      if (m && !map.has(m[2]!)) {
        map.set(m[2]!, m[1] as FileGitStatus);
      }
    }
  }
  return map;
}

export interface ReviewTreeFileItem {
  readonly key: string;
  readonly path: string;
  readonly workspaceId: number;
  readonly shortRepo: string;
  readonly additions: number;
  readonly deletions: number;
  readonly status: FileGitStatus;
}

export type ReviewTreeNode<T extends ReviewTreeFileItem = ReviewTreeFileItem> =
  | {
      readonly kind: 'dir';
      readonly id: string;
      readonly name: string;
      readonly isRepoRoot?: boolean;
      readonly fileCount: number;
      readonly children: readonly ReviewTreeNode<T>[];
    }
  | {
      readonly kind: 'file';
      readonly id: string;
      readonly name: string;
      readonly file: T;
    };

interface MutableDirNode<T extends ReviewTreeFileItem> {
  name: string;
  id: string;
  isRepoRoot?: boolean;
  dirs: Map<string, MutableDirNode<T>>;
  files: Array<{ name: string; file: T }>;
}

function finalizeDirNode<T extends ReviewTreeFileItem>(
  dir: MutableDirNode<T>,
  compactSingleChildDirs: boolean,
): { nodes: ReviewTreeNode<T>[]; fileCount: number } {
  const dirChildren: ReviewTreeNode<T>[] = [];
  let totalFiles = dir.files.length;

  const sortedDirs = Array.from(dir.dirs.values()).sort((a, b) => a.name.localeCompare(b.name));
  for (const sub of sortedDirs) {
    // Compact chains of single-child folders (e.g. packages -> agent-ui -> src => packages/agent-ui/src).
    let cur = sub;
    let label = cur.name;
    while (compactSingleChildDirs && !cur.isRepoRoot && cur.files.length === 0 && cur.dirs.size === 1) {
      const next = cur.dirs.values().next().value!;
      label = `${label}/${next.name}`;
      cur = next;
    }
    const built = finalizeDirNode(cur, compactSingleChildDirs);
    totalFiles += built.fileCount;
    dirChildren.push({
      kind: 'dir',
      id: cur.id,
      name: label,
      isRepoRoot: sub.isRepoRoot,
      fileCount: built.fileCount,
      children: built.nodes,
    });
  }

  const sortedFiles: ReviewTreeNode<T>[] = [...dir.files]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({
      kind: 'file',
      id: f.file.key,
      name: f.name,
      file: f.file,
    }));

  return { nodes: [...dirChildren, ...sortedFiles], fileCount: totalFiles };
}

/**
 * Build a hierarchical collapsible directory tree for changed files in code review.
 * Groups by repository when multiple repos are present and compacts single-child
 * folder chains (GitHub PR / VS Code style) for clean horizontal ergonomics.
 */
export function buildCompactReviewTree<T extends ReviewTreeFileItem>(
  items: readonly T[],
  options?: { readonly groupByRepo?: boolean },
): ReviewTreeNode<T>[] {
  if (items.length === 0) return [];
  const distinctRepos = new Set(items.map((i) => `${i.workspaceId}:${i.shortRepo}`));
  const groupByRepo = options?.groupByRepo ?? distinctRepos.size > 1;

  const root: MutableDirNode<T> = {
    name: '',
    id: 'root',
    dirs: new Map(),
    files: [],
  };

  for (const item of items) {
    let cursor = root;
    if (groupByRepo) {
      const repoKey = `repo:${item.workspaceId}`;
      let repoNode = cursor.dirs.get(repoKey);
      if (!repoNode) {
        repoNode = {
          name: item.shortRepo,
          id: repoKey,
          isRepoRoot: true,
          dirs: new Map(),
          files: [],
        };
        cursor.dirs.set(repoKey, repoNode);
      }
      cursor = repoNode;
    }

    const segments = item.path.split('/').filter(Boolean);
    const fileName = segments.pop() ?? item.path;
    let prefix = cursor.id;
    for (const seg of segments) {
      prefix = `${prefix}/${seg}`;
      let nextDir = cursor.dirs.get(seg);
      if (!nextDir) {
        nextDir = {
          name: seg,
          id: `dir:${prefix}`,
          dirs: new Map(),
          files: [],
        };
        cursor.dirs.set(seg, nextDir);
      }
      cursor = nextDir;
    }
    cursor.files.push({ name: fileName, file: item });
  }

  return finalizeDirNode(root, true).nodes;
}

export type RichPreviewKind = 'markdown' | 'mermaid' | 'html' | 'svg' | null;

/**
 * Detect whether a file path or code-block language supports Taksal's
 * first-class Markdown, Mermaid.js, HTML, or SVG rich preview surface.
 */
export function detectRichPreviewKind(path?: string | null, language?: string | null): RichPreviewKind {
  const lang = (language ?? '').trim().toLowerCase();
  if (lang === 'mermaid' || lang === 'mmd') return 'mermaid';
  if (lang === 'markdown' || lang === 'md' || lang === 'mdx') return 'markdown';
  if (lang === 'html' || lang === 'htm') return 'html';
  if (lang === 'svg') return 'svg';

  const cleanPath = (path ?? '').trim().toLowerCase().split(/[?#]/)[0] ?? '';
  if (cleanPath.endsWith('.mmd') || cleanPath.endsWith('.mermaid')) return 'mermaid';
  if (cleanPath.endsWith('.md') || cleanPath.endsWith('.mdx') || cleanPath.endsWith('.markdown')) return 'markdown';
  if (cleanPath.endsWith('.html') || cleanPath.endsWith('.htm')) return 'html';
  if (cleanPath.endsWith('.svg')) return 'svg';
  return null;
}

/**
 * Strict allowlist URL sanitizer for Markdown links and images.
 * Permits http(s), mailto, hash anchors, and relative paths with no scheme.
 */
export function sanitizePreviewHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('mailto:')) {
    return trimmed;
  }
  // Allow plain relative file paths (e.g. `docs/spec.md`) only when there is no scheme colon before `/` or `?` or `#`.
  const firstDelimiter = trimmed.search(/[/?#]/);
  const head = firstDelimiter === -1 ? trimmed : trimmed.slice(0, firstDelimiter);
  if (!head.includes(':')) return trimmed;
  return null;
}

export interface FleetModifiedFile {
  readonly repoId: number;
  readonly repoLabel: string;
  readonly workspaceId: number;
  readonly path: string;
}

export interface FleetFileOverlap {
  readonly key: string;
  readonly sessionAId: number;
  readonly sessionBId: number;
  readonly repoLabel: string;
  readonly files: readonly string[];
  readonly sameWorktree: boolean;
}

/**
 * Detect files simultaneously modified by two or more active sessions in the same repository.
 * By default reports true cross-worktree merge conflicts (`workspaceIdA !== workspaceIdB`);
 * pass `{ includeSameWorktree: true }` to also include same-worktree concurrent overlaps.
 */
export function detectFleetFileOverlaps(
  sessions: readonly { readonly id: number; readonly modifiedFiles?: readonly FleetModifiedFile[] }[],
  opts?: { readonly includeSameWorktree?: boolean },
): FleetFileOverlap[] {
  const includeSameWorktree = Boolean(opts?.includeSameWorktree);
  const byRepoAndPath = new Map<
    string,
    { repoLabel: string; path: string; touches: Array<{ sessionId: number; workspaceId: number }> }
  >();

  for (const s of sessions) {
    const seenForSession = new Set<string>();
    for (const mf of s.modifiedFiles ?? []) {
      const normPath = mf.path.replace(/^\/+/, '').trim();
      if (!normPath) continue;
      const fileKey = `${mf.repoId}::${normPath}`;
      if (seenForSession.has(fileKey)) continue;
      seenForSession.add(fileKey);
      const entry = byRepoAndPath.get(fileKey) ?? {
        repoLabel: mf.repoLabel,
        path: normPath,
        touches: [],
      };
      entry.touches.push({ sessionId: s.id, workspaceId: mf.workspaceId });
      byRepoAndPath.set(fileKey, entry);
    }
  }

  const pairMap = new Map<
    string,
    { sessionAId: number; sessionBId: number; repoLabel: string; files: Set<string>; sameWorktree: boolean }
  >();

  for (const entry of byRepoAndPath.values()) {
    if (entry.touches.length < 2) continue;
    for (let i = 0; i < entry.touches.length; i += 1) {
      for (let j = i + 1; j < entry.touches.length; j += 1) {
        const t1 = entry.touches[i]!;
        const t2 = entry.touches[j]!;
        if (!includeSameWorktree && t1.workspaceId === t2.workspaceId) continue;
        const [a, b] = t1.sessionId < t2.sessionId ? [t1, t2] : [t2, t1];
        const pairKey = `${a.sessionId}-${b.sessionId}`;
        const existing = pairMap.get(pairKey) ?? {
          sessionAId: a.sessionId,
          sessionBId: b.sessionId,
          repoLabel: entry.repoLabel,
          files: new Set<string>(),
          sameWorktree: a.workspaceId === b.workspaceId,
        };
        existing.files.add(entry.path);
        if (a.workspaceId !== b.workspaceId) existing.sameWorktree = false;
        pairMap.set(pairKey, existing);
      }
    }
  }

  return Array.from(pairMap.entries()).map(([key, v]) => ({
    key,
    sessionAId: v.sessionAId,
    sessionBId: v.sessionBId,
    repoLabel: v.repoLabel,
    files: Array.from(v.files).sort(),
    sameWorktree: v.sameWorktree,
  }));
}

export interface ClientPatchHunk {
  readonly index: number;
  readonly header: string;
  readonly newStart: number;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string;
}

/**
 * Pure-browser helper splitting a single-file unified diff patch into standalone hunk patches
 * for inline per-hunk `Stage Hunk` / `Revert Hunk` actions.
 */
export function splitFilePatchIntoHunks(filePatch: string): readonly ClientPatchHunk[] {
  const normalized = filePatch.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const headerLines: string[] = [];
  const hunks: Array<{ start: number; header: string }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.startsWith('@@ ')) {
      hunks.push({ start: i, header: line });
    } else if (hunks.length === 0) {
      headerLines.push(line);
    }
  }
  if (hunks.length === 0) return [];
  const prefix = headerLines.join('\n').trimEnd();
  if (!prefix) return [];

  return hunks.map((h, idx) => {
    const end = idx + 1 < hunks.length ? hunks[idx + 1]!.start : lines.length;
    const bodyLines = lines.slice(h.start, end);
    while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === '') {
      bodyLines.pop();
    }
    let additions = 0;
    let deletions = 0;
    for (let j = 1; j < bodyLines.length; j += 1) {
      const l = bodyLines[j]!;
      if (l.startsWith('+') && !l.startsWith('+++')) additions += 1;
      else if (l.startsWith('-') && !l.startsWith('---')) deletions += 1;
    }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(h.header);
    const newStart = m ? Number(m[1]) : 1;
    return {
      index: idx,
      header: h.header,
      newStart,
      additions,
      deletions,
      patch: `${prefix}\n${bodyLines.join('\n')}\n`,
    };
  });
}

/**
 * Formats a session transcript as a clean shareable Markdown document.
 */
export function buildSessionMarkdownExport(input: {
  readonly title: string;
  readonly branch: string;
  readonly model: string;
  readonly tokensUsed: number;
  readonly messages: readonly {
    readonly role: string;
    readonly content: string;
    readonly model_used?: string | null;
    readonly created_at?: string | null;
  }[];
}): string {
  const lines: string[] = [
    `# ${input.title}`,
    '',
    `- **Branch:** \`${input.branch}\``,
    `- **Model:** \`${input.model}\``,
    `- **Tokens Used:** ${formatTokens(input.tokensUsed)}`,
    `- **Exported:** ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ];
  for (const m of input.messages) {
    const speaker =
      m.role === 'user' ? '## Operator' : m.role === 'assistant' ? `## Agent (${m.model_used || input.model})` : '## System';
    lines.push(speaker);
    if (m.created_at) {
      lines.push(`_${m.created_at}_`);
    }
    lines.push('', m.content.trim(), '', '---', '');
  }
  return lines.join('\n');
}

const KNOWN_FILE_EXTS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'mdx', 'css', 'scss', 'html', 'sql',
  'yml', 'yaml', 'toml', 'sh', 'bash', 'py', 'go', 'rs', 'java', 'kt', 'rb', 'php', 'c', 'h',
  'cpp', 'hpp', 'env', 'txt', 'svg', 'xml', 'prisma', 'graphql', 'gql', 'lock',
]);

/**
 * Parse an inline code token into a repository-relative `{ path, line? }` reference
 * when it looks like a real source/config file (and reject packages, versions, URLs, or calls).
 */
export function extractFileRefFromCodeSpan(raw: string): { readonly path: string; readonly line?: number } | null {
  const trimmed = raw.trim().replace(/^["'`(]+|["'`.,;)]+$/g, '');
  if (!trimmed || trimmed.length > 220) return null;
  if (
    trimmed.includes(' ') ||
    trimmed.includes('://') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('$') ||
    trimmed.includes('(') ||
    trimmed.includes(')') ||
    trimmed.includes('*') ||
    trimmed.includes('..')
  ) {
    return null;
  }

  let candidate = trimmed;
  let line: number | undefined;
  const lineMatch = candidate.match(/^(.*?):(\d+)(?::\d+)?$/);
  if (lineMatch) {
    candidate = lineMatch[1]!;
    const parsedLine = Number.parseInt(lineMatch[2]!, 10);
    if (Number.isFinite(parsedLine) && parsedLine > 0) line = parsedLine;
  }

  candidate = candidate.replace(/^\.\//, '');
  if (!candidate || candidate.startsWith('/') || candidate.endsWith('/')) return null;

  const base = candidate.split('/').pop() ?? '';
  if (!base) return null;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) return null;

  const ext = base.slice(dotIdx + 1).toLowerCase();
  if (!KNOWN_FILE_EXTS.has(ext)) return null;
  // Reject pure semver like 1.7.2 or numeric tokens
  if (/^\d+(?:\.\d+)+$/.test(base)) return null;

  return line !== undefined ? { path: candidate, line } : { path: candidate };
}

export interface CodeOutlineSymbol {
  readonly kind: 'fn' | 'class' | 'type' | 'const';
  readonly name: string;
  readonly line: number;
}

export function extractCodeOutlineSymbols(content: string, maxSymbols = 24): readonly CodeOutlineSymbol[] {
  if (!content) return [];
  const lines = content.split('\n');
  const out: CodeOutlineSymbol[] = [];
  const seen = new Set<string>();

  for (let idx = 0; idx < lines.length && out.length < maxSymbols; idx += 1) {
    const line = lines[idx]!;
    let match: RegExpMatchArray | null = null;
    let kind: CodeOutlineSymbol['kind'] | null = null;

    if ((match = line.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) {
      kind = 'fn';
    } else if ((match = line.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/))) {
      kind = 'class';
    } else if ((match = line.match(/^\s*(?:export\s+)?(?:interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/))) {
      kind = 'type';
    } else if ((match = line.match(/^\s*export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/))) {
      kind = 'const';
    } else if ((match = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) {
      kind = 'fn';
    } else if ((match = line.match(/^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*[<(]/))) {
      kind = 'fn';
    }

    if (kind && match?.[1]) {
      const name = match[1];
      const key = `${kind}:${name}:${idx + 1}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ kind, name, line: idx + 1 });
      }
    }
  }
  return out;
}

const ALLOWED_MULTIMODAL_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

export function verifyAttachmentMagicBytes(dataUrl: string, mimeType: string): boolean {
  const mime = mimeType.trim().toLowerCase();
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return false;
  const prefix = dataUrl.slice(0, commaIdx).toLowerCase();
  if (!prefix.startsWith(`data:${mime};base64`)) return false;
  const b64Head = dataUrl.slice(commaIdx + 1, commaIdx + 33);
  if (!b64Head) return false;
  try {
    const raw = typeof atob === 'function' ? atob(b64Head.slice(0, Math.floor(b64Head.length / 4) * 4)) : Buffer.from(b64Head, 'base64').toString('binary');
    if (mime === 'image/png') return raw.charCodeAt(0) === 0x89 && raw.slice(1, 4) === 'PNG';
    if (mime === 'image/jpeg') return raw.charCodeAt(0) === 0xff && raw.charCodeAt(1) === 0xd8 && raw.charCodeAt(2) === 0xff;
    if (mime === 'image/gif') return raw.startsWith('GIF87a') || raw.startsWith('GIF89a');
    if (mime === 'image/webp') return raw.startsWith('RIFF') && raw.slice(8, 12) === 'WEBP';
    if (mime === 'application/pdf') return raw.startsWith('%PDF-');
    return false;
  } catch {
    return false;
  }
}

export function validateImageAttachment(input: {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly maxBytes?: number;
}): { readonly ok: boolean; readonly safeName: string; readonly reason?: string } {
  const mime = input.mimeType.trim().toLowerCase();
  const isPdf = mime === 'application/pdf';
  const maxBytes = input.maxBytes ?? (isPdf ? 5 * 1024 * 1024 : 2 * 1024 * 1024);
  const safeName =
    input.name
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || (isPdf ? 'document.pdf' : 'screenshot.png');

  if (!ALLOWED_MULTIMODAL_MIMES.has(mime)) {
    return {
      ok: false,
      safeName,
      reason: `Unsupported attachment type "${mime || 'unknown'}" (use PNG, JPEG, WebP, GIF, or PDF).`,
    };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, safeName, reason: 'Empty attachment.' };
  }
  if (input.sizeBytes > maxBytes) {
    return {
      ok: false,
      safeName,
      reason: `Attachment "${safeName}" exceeds ${(maxBytes / (1024 * 1024)).toFixed(1)} MB cap.`,
    };
  }
  return { ok: true, safeName };
}

export type StreamingMarkdownSegment =
  | { readonly kind: 'markdown'; readonly text: string }
  | { readonly kind: 'code'; readonly lang: string; readonly code: string; readonly unclosed: boolean };

/**
 * Split assistant Markdown into prose and fenced code blocks cleanly even while streaming.
 * Unclosed ``` fences at the tail of a live stream are captured as `unclosed: true` code blocks
 * instead of flashing raw backticks in the chat prose.
 */
export function parseStreamingMarkdownSegments(content: string): readonly StreamingMarkdownSegment[] {
  if (!content) return [];
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const segments: StreamingMarkdownSegment[] = [];
  let proseBuf: string[] = [];
  let inCode = false;
  let codeLang = '';
  let codeBuf: string[] = [];
  let fenceTicks = 3;

  const flushProse = () => {
    const joined = proseBuf.join('\n');
    if (joined.trim().length > 0) {
      segments.push({ kind: 'markdown', text: joined });
    }
    proseBuf = [];
  };

  for (const line of lines) {
    if (!inCode) {
      const openMatch = line.match(/^\s*(`{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/);
      if (openMatch) {
        flushProse();
        inCode = true;
        fenceTicks = openMatch[1]!.length;
        codeLang = (openMatch[2] || '').trim().toLowerCase();
        codeBuf = [];
        continue;
      }
      proseBuf.push(line);
    } else {
      const closeMatch = line.match(/^\s*(`{3,})\s*$/);
      if (closeMatch && closeMatch[1]!.length >= fenceTicks) {
        segments.push({
          kind: 'code',
          lang: codeLang,
          code: codeBuf.join('\n'),
          unclosed: false,
        });
        inCode = false;
        codeLang = '';
        codeBuf = [];
        continue;
      }
      codeBuf.push(line);
    }
  }

  if (inCode) {
    segments.push({
      kind: 'code',
      lang: codeLang,
      code: codeBuf.join('\n'),
      unclosed: true,
    });
  } else {
    flushProse();
  }

  return segments;
}

/**
 * Gently stabilize incomplete trailing inline Markdown markers (`**`, `` ` ``) during live streaming
 * so tokens render formatted immediately without flashing raw delimiters.
 */
export function normalizeStreamingMarkdown(text: string, isStreaming: boolean): string {
  if (!isStreaming || !text) return text;
  let out = text;
  // Close odd inline backtick on the final line
  const lastLineIdx = out.lastIndexOf('\n');
  const tail = lastLineIdx >= 0 ? out.slice(lastLineIdx + 1) : out;
  const backticks = (tail.match(/`/g) ?? []).length;
  if (backticks % 2 === 1 && !tail.endsWith('`')) {
    out += '`';
  }
  const boldMarkers = (tail.match(/\*\*/g) ?? []).length;
  if (boldMarkers % 2 === 1 && !tail.endsWith('**')) {
    out += '**';
  }
  return out;
}
