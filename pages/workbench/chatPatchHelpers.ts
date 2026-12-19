/**
 * Wave 97: Safe Chat Code-Block Patch Extractor & Exact-Content Verification
 * (`pages/workbench/chatPatchHelpers.ts`).
 *
 * Detects fenced code blocks in assistant responses that target a specific repository file
 * (e.g. ```ts:server/foo.ts, ```tsx // file: pages/bar.tsx, or ```diff with +++ b/path)
 * and computes deterministic content fingerprints so applying a block never silently
 * overwrites newer worktree changes.
 */

export interface ExtractedFileCodeBlock {
  readonly filePath: string;
  readonly language: string;
  readonly content: string;
  readonly lineCount: number;
  readonly isDiff: boolean;
  readonly snippetFingerprint: string;
}

/** Deterministic 64-bit hex fingerprint (browser + Node safe, zero crypto polyfill needed). */
export function computeContentFingerprint(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyExactBaseFingerprint(
  currentFileContent: string,
  expectedBaseFingerprint: string,
): { readonly matched: boolean; readonly actualFingerprint: string; readonly reason?: string } {
  const actualFingerprint = computeContentFingerprint(currentFileContent);
  if (actualFingerprint !== expectedBaseFingerprint) {
    return {
      matched: false,
      actualFingerprint,
      reason: `Worktree file changed since preview (expected ${expectedBaseFingerprint}, found ${actualFingerprint}). Refresh before applying.`,
    };
  }
  return { matched: true, actualFingerprint };
}

function sanitizeRepoRelativePath(raw: string): string | null {
  const cleaned = raw.trim().replace(/^['"`]|['"`]$/g, '').replace(/^\.\//, '');
  if (!cleaned || cleaned.startsWith('/') || cleaned.includes('..') || /\s/.test(cleaned)) return null;
  if (!/[/.]/.test(cleaned)) return null;
  return cleaned;
}

export function extractFencedFileCodeBlocks(markdown: string): ExtractedFileCodeBlock[] {
  if (!markdown || !markdown.includes('```')) return [];
  const results: ExtractedFileCodeBlock[] = [];
  const seen = new Set<string>();
  const fenceRe = /```([^\n`]*)\n([\s\S]*?)```/g;

  for (const match of markdown.matchAll(fenceRe)) {
    const info = (match[1] ?? '').trim();
    const body = (match[2] ?? '').replace(/\n$/, '');
    if (!body.trim()) continue;

    let language = 'text';
    let filePath: string | null = null;
    const isDiff = /^diff\b/i.test(info);

    // Format 1: ```ts:server/foo.ts or ```tsx path=pages/bar.tsx
    const colonMatch = /^([a-zA-Z0-9_+-]+):([^\s]+)$/.exec(info);
    if (colonMatch) {
      language = colonMatch[1]!;
      filePath = sanitizeRepoRelativePath(colonMatch[2]!);
    } else {
      const parts = info.split(/\s+/).filter(Boolean);
      if (parts[0]) language = parts[0];
      const kvPart = parts.find((p) => /^(?:file|path)=/i.test(p));
      if (kvPart) {
        filePath = sanitizeRepoRelativePath(kvPart.replace(/^(?:file|path)=/i, ''));
      } else if (parts[1]) {
        filePath = sanitizeRepoRelativePath(parts[1]);
      }
    }

    // Format 2: first line comment like `// path: server/foo.ts` or `# file: scripts/a.py`
    if (!filePath) {
      const firstLine = body.split('\n', 1)[0] ?? '';
      const commentPath = /^(?:\/\/|#|\/\*|<!--)\s*(?:file|path):\s*([^\s*]+?)(?:\s*\*\/|\s*-->)?$/i.exec(
        firstLine.trim(),
      );
      if (commentPath?.[1]) {
        filePath = sanitizeRepoRelativePath(commentPath[1]);
      }
    }

    // Format 3: unified diff `+++ b/path/to/file.ts`
    if (!filePath && isDiff) {
      const diffPath = /^\+\+\+\s+b\/([^\s]+)/m.exec(body);
      if (diffPath?.[1]) {
        filePath = sanitizeRepoRelativePath(diffPath[1]);
      }
    }

    if (!filePath) continue;
    const fingerprint = computeContentFingerprint(body);
    const dedupeKey = `${filePath}:${fingerprint}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      filePath,
      language,
      content: body,
      lineCount: body.split('\n').length,
      isDiff,
      snippetFingerprint: fingerprint,
    });
  }

  return results;
}
