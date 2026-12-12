/**
 * Workspace Knowledge Base & Bounded PDF/Markdown Citation Index (`server/knowledgeBase.ts`).
 *
 * Wave 55.2 (Mistri 1.12.0 alignment):
 * - Stores repo-native knowledge docs (`.md`, `.txt`, `.pdf`) inside `.taksal/knowledge/`
 *   with strict path containment, filename sanitization, and size caps.
 * - Extracts searchable plain text from `.md`, `.txt`, and `.pdf` files (including bounded
 *   `FlateDecode` zlib streams) with zero external PDF dependencies.
 * - Supports keyword search with verifiable numbered citations (`[1] doc.pdf — excerpt`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

export interface KnowledgeDocEntry {
  readonly id: string;
  readonly filename: string;
  readonly ext: '.md' | '.txt' | '.pdf';
  readonly sizeBytes: number;
  readonly charsExtracted: number;
  readonly preview: string;
  readonly updatedAt: string;
}

export interface KnowledgeCitation {
  readonly index: number;
  readonly filename: string;
  readonly score: number;
  readonly excerpt: string;
  readonly citationTag: string;
}

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const MAX_DOCS_PER_REPO = 60;
const ALLOWED_EXTS = new Set(['.md', '.txt', '.pdf']);

function knowledgeDir(repoRoot: string): { readonly root: string; readonly dir: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal', 'knowledge');
  if (!dir.startsWith(`${root}/`)) {
    throw new Error('Knowledge base path escapes repository root.');
  }
  return { root, dir };
}

export function sanitizeKnowledgeFilename(rawName: string): { readonly ok: boolean; readonly filename: string; readonly ext: '.md' | '.txt' | '.pdf'; readonly reason?: string } {
  const base = basename(rawName.trim()).replace(/^\.+/, '');
  const ext = extname(base).toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) {
    return { ok: false, filename: 'doc.md', ext: '.md', reason: `Unsupported knowledge doc type "${ext || 'none'}" (use .md, .txt, or .pdf).` };
  }
  const stem = base
    .slice(0, -ext.length)
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'doc';
  return { ok: true, filename: `${stem}${ext}`, ext: ext as '.md' | '.txt' | '.pdf' };
}

/** Bounded zero-dependency PDF text extractor (plain text operators + FlateDecode streams). */
export function extractBoundedPdfText(pdfBuffer: Buffer, maxChars = 48_000): string {
  if (pdfBuffer.length < 5 || !pdfBuffer.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
    throw new Error('Invalid PDF header (missing %PDF- magic bytes).');
  }
  const raw = pdfBuffer.toString('latin1');
  const chunks: string[] = [];
  let collected = 0;

  const collectTextOperators = (source: string) => {
    if (collected >= maxChars) return;
    // Match parenthesized PDF literal strings `(Hello world) Tj` or arrays `[(A) -10 (B)] TJ`
    const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = litRe.exec(source)) !== null && collected < maxChars) {
      const cleaned = m[1]!
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\')
        .replace(/[^\x20-\x7e\n]/g, ' ')
        .trim();
      if (cleaned.length >= 2) {
        chunks.push(cleaned);
        collected += cleaned.length + 1;
      }
    }
  };

  // 1. Scan uncompressed text objects
  collectTextOperators(raw);

  // 2. Scan bounded FlateDecode streams
  const streamRe = /stream\r?\n([\s\S]{1,262144}?)\r?\nendstream/g;
  let sm: RegExpExecArray | null;
  let streamCount = 0;
  while ((sm = streamRe.exec(raw)) !== null && collected < maxChars && streamCount < 24) {
    streamCount += 1;
    const body = Buffer.from(sm[1]!, 'latin1');
    try {
      const inflated = inflateSync(body, { maxOutputLength: 262_144 }).toString('latin1');
      collectTextOperators(inflated);
    } catch {
      // Not a zlib stream or truncated — ignore safely
    }
  }

  return chunks
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

function readDocText(absPath: string, ext: '.md' | '.txt' | '.pdf'): string {
  const buf = readFileSync(absPath);
  if (ext === '.pdf') {
    try {
      return extractBoundedPdfText(buf, 48_000);
    } catch {
      return '';
    }
  }
  return buf.toString('utf8').slice(0, 48_000);
}

export function listKnowledgeDocs(repoRoot: string): KnowledgeDocEntry[] {
  const { dir } = knowledgeDir(repoRoot);
  if (!existsSync(dir)) return [];
  const out: KnowledgeDocEntry[] = [];
  for (const name of readdirSync(dir)) {
    const ext = extname(name).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) continue;
    const abs = resolve(dir, name);
    if (!abs.startsWith(`${dir}/`)) continue;
    try {
      const st = statSync(abs);
      if (!st.isFile()) continue;
      const text = readDocText(abs, ext as '.md' | '.txt' | '.pdf');
      out.push({
        id: name,
        filename: name,
        ext: ext as '.md' | '.txt' | '.pdf',
        sizeBytes: st.size,
        charsExtracted: text.length,
        preview: text.replace(/\s+/g, ' ').trim().slice(0, 180),
        updatedAt: st.mtime.toISOString(),
      });
    } catch {
      // skip unreadable file
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_DOCS_PER_REPO);
}

export function saveKnowledgeDoc(
  repoRoot: string,
  input: {
    readonly filename: string;
    readonly textContent?: string;
    readonly base64Content?: string;
  },
): { readonly saved: KnowledgeDocEntry; readonly docs: KnowledgeDocEntry[] } {
  const check = sanitizeKnowledgeFilename(input.filename);
  if (!check.ok) {
    throw new Error(check.reason ?? 'Invalid knowledge filename.');
  }
  const { dir } = knowledgeDir(repoRoot);
  mkdirSync(dir, { recursive: true });

  const existing = listKnowledgeDocs(repoRoot);
  if (existing.length >= MAX_DOCS_PER_REPO && !existing.some((d) => d.filename === check.filename)) {
    throw new Error(`Knowledge base limit reached (${MAX_DOCS_PER_REPO} documents). Remove an old doc first.`);
  }

  let buf: Buffer;
  if (check.ext === '.pdf') {
    const rawB64 = (input.base64Content ?? '').replace(/^data:application\/pdf;base64,/i, '').trim();
    if (!rawB64) throw new Error('PDF upload requires base64Content.');
    buf = Buffer.from(rawB64, 'base64');
    if (buf.length === 0 || buf.length > MAX_DOC_BYTES) {
      throw new Error(`PDF exceeds ${(MAX_DOC_BYTES / (1024 * 1024)).toFixed(0)} MB cap or is empty.`);
    }
    // Validate magic bytes before writing to disk
    extractBoundedPdfText(buf, 512);
  } else {
    const text = (input.textContent ?? '').trim();
    if (!text) throw new Error('Document text content is required.');
    buf = Buffer.from(text, 'utf8');
    if (buf.length > MAX_DOC_BYTES) {
      throw new Error(`Document exceeds ${(MAX_DOC_BYTES / (1024 * 1024)).toFixed(0)} MB cap.`);
    }
  }

  const abs = resolve(dir, check.filename);
  if (!abs.startsWith(`${dir}/`)) {
    throw new Error('Target knowledge file escapes .taksal/knowledge/.');
  }
  writeFileSync(abs, buf);
  const docs = listKnowledgeDocs(repoRoot);
  const saved = docs.find((d) => d.filename === check.filename) ?? docs[0]!;
  return { saved, docs };
}

export function removeKnowledgeDoc(repoRoot: string, filename: string): KnowledgeDocEntry[] {
  const check = sanitizeKnowledgeFilename(filename);
  if (!check.ok) return listKnowledgeDocs(repoRoot);
  const { dir } = knowledgeDir(repoRoot);
  const abs = resolve(dir, check.filename);
  if (abs.startsWith(`${dir}/`) && existsSync(abs)) {
    unlinkSync(abs);
  }
  return listKnowledgeDocs(repoRoot);
}

/** Search `.taksal/knowledge/` docs and return ranked, verifiable numbered citations `[1]`, `[2]`, ... */
export function searchKnowledgeDocs(repoRoot: string, query: string, limit = 6): KnowledgeCitation[] {
  const { dir } = knowledgeDir(repoRoot);
  if (!existsSync(dir)) return [];
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const scored: { readonly filename: string; readonly score: number; readonly excerpt: string }[] = [];
  for (const doc of listKnowledgeDocs(repoRoot)) {
    const abs = resolve(dir, doc.filename);
    const fullText = readDocText(abs, doc.ext);
    if (!fullText) continue;
    const lower = fullText.toLowerCase();
    let score = 0;
    let firstHit = -1;
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx >= 0) {
        score += 3;
        if (firstHit < 0 || idx < firstHit) firstHit = idx;
        if (doc.filename.toLowerCase().includes(term)) score += 2;
      }
    }
    if (score > 0) {
      const start = Math.max(0, firstHit - 70);
      const excerpt = fullText.slice(start, start + 220).replace(/\s+/g, ' ').trim();
      scored.push({ filename: doc.filename, score, excerpt });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.filename.localeCompare(b.filename))
    .slice(0, Math.max(1, Math.min(20, limit)))
    .map((hit, idx) => ({
      index: idx + 1,
      filename: hit.filename,
      score: hit.score,
      excerpt: hit.excerpt,
      citationTag: `[${idx + 1}] .taksal/knowledge/${hit.filename}`,
    }));
}
