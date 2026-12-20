/**
 * Workspace Knowledge Base & Hybrid Lexical + Float32 Vector RRF Citation Index (`server/knowledgeBase.ts`).
 *
 * Wave 55.2 + Wave 112 (Mistri 1.20.3 `@mistriwork/mistri/search`):
 * - Stores repo-native knowledge docs (`.md`, `.txt`, `.pdf`) inside `.taksal/knowledge/`
 *   with strict path containment, filename sanitization, and size caps.
 * - Extracts searchable plain text from `.md`, `.txt`, and `.pdf` files (including bounded
 *   `FlateDecode` zlib streams) with zero external PDF dependencies.
 * - Encodes compact IEEE-754 `Float32Array` document vectors via `@mistriwork/mistri/search`
 *   (`documentEmbeddingText`, `encodeFloat32Vector`, `decodeFloat32Vector`, `cosineSimilarity`)
 *   and fuses lexical + semantic rankings with Reciprocal Rank Fusion (`fuseReciprocalRank`).
 * - Supports pluggable OpenAI/Google/custom embedders via `createEmbeddingProvider` in
 *   `searchKnowledgeDocsAsync`, with a deterministic offline Float32 character-trigram + token
 *   projection fallback.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  cosineSimilarity,
  createEmbeddingProvider,
  decodeFloat32Vector,
  documentEmbeddingText,
  encodeFloat32Vector,
  fuseReciprocalRank,
  type EmbeddingProviderConfig,
  type SearchHit,
} from '@mistriwork/mistri/search';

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
  readonly matchMode?: 'hybrid' | 'lexical' | 'semantic';
  readonly similarity?: number;
}

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const MAX_DOCS_PER_REPO = 60;
const ALLOWED_EXTS = new Set(['.md', '.txt', '.pdf']);
const LOCAL_VECTOR_DIMS = 192;
const VECTOR_INDEX_FILE = '.vectors.json';

interface VectorCacheEntry {
  readonly mtimeMs: number;
  readonly dims: number;
  readonly vectorB64: string;
}

type VectorCacheMap = Record<string, VectorCacheEntry>;

function knowledgeDir(repoRoot: string): { readonly root: string; readonly dir: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal', 'knowledge');
  if (!dir.startsWith(`${root}/`)) {
    throw new Error('Knowledge base path escapes repository root.');
  }
  return { root, dir };
}

/** Deterministic offline 192-dim L2-normalized token + char-trigram vector for zero-key hybrid search. */
export function computeLocalProjectionVector(text: string, dims = LOCAL_VECTOR_DIMS): number[] {
  const vec = new Float64Array(dims);
  const normalized = text.toLowerCase().replace(/[^a-z0-9_./-]+/g, ' ').trim();
  if (!normalized) return Array.from(vec);

  const hashAdd = (feature: string, weight: number) => {
    let h1 = 2166136261;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < feature.length; i += 1) {
      const ch = feature.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ ch, 0x01000193);
    }
    const idx = (h1 >>> 0) % dims;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign * weight;
  };

  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2).slice(0, 1200);
  for (const tok of tokens) {
    hashAdd(`w:${tok}`, 2.0);
    if (tok.length >= 5) {
      hashAdd(`p:${tok.slice(0, 4)}`, 1.2);
    }
    const padded = `^${tok}$`;
    for (let i = 0; i <= padded.length - 3; i += 1) {
      hashAdd(`g:${padded.slice(i, i + 3)}`, 0.75);
    }
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) normSq += vec[i]! * vec[i]!;
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < dims; i += 1) vec[i] = vec[i]! / norm;
  }
  return Array.from(vec);
}

function loadVectorCache(dir: string): VectorCacheMap {
  const path = resolve(dir, VECTOR_INDEX_FILE);
  if (!path.startsWith(`${dir}/`) || !existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as VectorCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveVectorCache(dir: string, cache: VectorCacheMap): void {
  const path = resolve(dir, VECTOR_INDEX_FILE);
  if (!path.startsWith(`${dir}/`)) return;
  try {
    writeFileSync(path, JSON.stringify(cache), 'utf8');
  } catch {
    // Non-fatal: cache is purely an accelerator over source docs
  }
}

function getOrComputeDocVector(
  dir: string,
  cache: VectorCacheMap,
  filename: string,
  mtimeMs: number,
  fullText: string,
): { readonly vector: Float32Array; readonly mutated: boolean } {
  const cached = cache[filename];
  if (cached && cached.mtimeMs === mtimeMs && cached.dims === LOCAL_VECTOR_DIMS && cached.vectorB64) {
    try {
      const bytes = new Uint8Array(Buffer.from(cached.vectorB64, 'base64'));
      const decoded = decodeFloat32Vector(bytes);
      if (decoded.length === LOCAL_VECTOR_DIMS) {
        return { vector: decoded, mutated: false };
      }
    } catch {
      // recompute cleanly
    }
  }
  const embedInput = documentEmbeddingText({ id: filename, filename, content: fullText }, ['filename', 'content']);
  const encoded = encodeFloat32Vector(computeLocalProjectionVector(embedInput, LOCAL_VECTOR_DIMS));
  cache[filename] = {
    mtimeMs,
    dims: LOCAL_VECTOR_DIMS,
    vectorB64: Buffer.from(encoded).toString('base64'),
  };
  return { vector: decodeFloat32Vector(encoded), mutated: true };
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

  // Eagerly refresh Float32 vector cache entry on write
  try {
    const st = statSync(abs);
    const fullText = readDocText(abs, check.ext);
    const cache = loadVectorCache(dir);
    getOrComputeDocVector(dir, cache, check.filename, st.mtimeMs, fullText);
    saveVectorCache(dir, cache);
  } catch {
    // non-fatal vector cache warmup
  }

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
    const cache = loadVectorCache(dir);
    if (cache[check.filename]) {
      delete cache[check.filename];
      saveVectorCache(dir, cache);
    }
  }
  return listKnowledgeDocs(repoRoot);
}

function buildExcerpt(fullText: string, terms: readonly string[]): string {
  const lower = fullText.toLowerCase();
  let firstHit = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx >= 0 && (firstHit < 0 || idx < firstHit)) firstHit = idx;
    else if (term.length >= 4) {
      const stemIdx = lower.indexOf(term.slice(0, 4));
      if (stemIdx >= 0 && (firstHit < 0 || stemIdx < firstHit)) firstHit = stemIdx;
    }
  }
  const start = firstHit >= 0 ? Math.max(0, firstHit - 70) : 0;
  return fullText.slice(start, start + 220).replace(/\s+/g, ' ').trim();
}

/**
 * Search `.taksal/knowledge/` docs using Mistri 1.20.3 hybrid lexical + Float32 cosine RRF
 * (`cosineSimilarity`, `encodeFloat32Vector`, `decodeFloat32Vector`, `fuseReciprocalRank`),
 * returning ranked, verifiable numbered citations `[1]`, `[2]`, ...
 */
export function searchKnowledgeDocs(repoRoot: string, query: string, limit = 6): KnowledgeCitation[] {
  const { dir } = knowledgeDir(repoRoot);
  if (!existsSync(dir)) return [];
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const docs = listKnowledgeDocs(repoRoot);
  if (docs.length === 0) return [];

  const cache = loadVectorCache(dir);
  let cacheMutated = false;
  const queryVec = decodeFloat32Vector(encodeFloat32Vector(computeLocalProjectionVector(query, LOCAL_VECTOR_DIMS)));

  const lexicalHits: SearchHit[] = [];
  const vectorHits: SearchHit[] = [];
  const excerptByFile = new Map<string, string>();
  const similarityByFile = new Map<string, number>();
  const lexicalSet = new Set<string>();
  const semanticSet = new Set<string>();

  for (const doc of docs) {
    const abs = resolve(dir, doc.filename);
    const fullText = readDocText(abs, doc.ext);
    if (!fullText) continue;
    const st = statSync(abs);
    const lower = fullText.toLowerCase();

    let lexScore = 0;
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx >= 0) {
        lexScore += 3;
        if (doc.filename.toLowerCase().includes(term)) lexScore += 2;
      }
    }
    const { vector: docVec, mutated } = getOrComputeDocVector(dir, cache, doc.filename, st.mtimeMs, fullText);
    if (mutated) cacheMutated = true;
    const sim = cosineSimilarity(queryVec, docVec);
    similarityByFile.set(doc.filename, sim);

    const snippet = buildExcerpt(fullText, terms);
    excerptByFile.set(doc.filename, snippet);

    if (lexScore > 0) {
      lexicalSet.add(doc.filename);
      lexicalHits.push({ id: doc.filename, score: lexScore, snippet });
    }
    if (sim >= 0.14) {
      semanticSet.add(doc.filename);
      vectorHits.push({ id: doc.filename, score: sim, snippet });
    }
  }

  if (cacheMutated) saveVectorCache(dir, cache);

  lexicalHits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  vectorHits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const cappedLimit = Math.max(1, Math.min(20, limit));
  const fused = fuseReciprocalRank(lexicalHits, vectorHits, {
    lexicalWeight: 1.15,
    vectorWeight: 1.0,
    rrfK: 60,
    limit: cappedLimit,
  });

  return fused.map((hit, idx) => {
    const inLex = lexicalSet.has(hit.id);
    const inVec = semanticSet.has(hit.id);
    const sim = similarityByFile.get(hit.id) ?? 0;
    return {
      index: idx + 1,
      filename: hit.id,
      score: Number((hit.score * 1000).toFixed(2)),
      excerpt: hit.snippet ?? excerptByFile.get(hit.id) ?? '',
      citationTag: `[${idx + 1}] .taksal/knowledge/${hit.id}`,
      matchMode: inLex && inVec ? 'hybrid' : inLex ? 'lexical' : 'semantic',
      similarity: Number(sim.toFixed(3)),
    };
  });
}

/**
 * Async hybrid Knowledge Base search with optional pluggable Mistri 1.20.3 `createEmbeddingProvider`
 * (OpenAI, Google Gemini, or custom local embedding model) fused with lexical ranking via RRF.
 */
export async function searchKnowledgeDocsAsync(
  repoRoot: string,
  query: string,
  options?: {
    readonly limit?: number;
    readonly embeddingConfig?: EmbeddingProviderConfig;
  },
): Promise<KnowledgeCitation[]> {
  const limit = options?.limit ?? 6;
  if (!options?.embeddingConfig) {
    return searchKnowledgeDocs(repoRoot, query, limit);
  }
  const { dir } = knowledgeDir(repoRoot);
  if (!existsSync(dir)) return [];
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const docs = listKnowledgeDocs(repoRoot);
  if (docs.length === 0) return [];

  const loaded = docs
    .map((doc) => ({
      doc,
      fullText: readDocText(resolve(dir, doc.filename), doc.ext),
    }))
    .filter((x) => x.fullText.length > 0);
  if (loaded.length === 0) return [];

  const embedder = createEmbeddingProvider(options.embeddingConfig);
  const texts = [
    query,
    ...loaded.map(({ doc, fullText }) =>
      documentEmbeddingText({ id: doc.filename, filename: doc.filename, content: fullText }, ['filename', 'content']),
    ),
  ];
  const vectors = await embedder(texts);
  const queryVec = decodeFloat32Vector(encodeFloat32Vector(vectors[0] ?? []));

  const lexicalHits: SearchHit[] = [];
  const vectorHits: SearchHit[] = [];
  const lexicalSet = new Set<string>();
  const semanticSet = new Set<string>();
  const similarityByFile = new Map<string, number>();

  loaded.forEach(({ doc, fullText }, i) => {
    const lower = fullText.toLowerCase();
    let lexScore = 0;
    for (const term of terms) {
      if (lower.includes(term)) {
        lexScore += 3;
        if (doc.filename.toLowerCase().includes(term)) lexScore += 2;
      }
    }
    const snippet = buildExcerpt(fullText, terms);
    if (lexScore > 0) {
      lexicalSet.add(doc.filename);
      lexicalHits.push({ id: doc.filename, score: lexScore, snippet });
    }
    const docVec = decodeFloat32Vector(encodeFloat32Vector(vectors[i + 1] ?? []));
    const sim = cosineSimilarity(queryVec, docVec);
    similarityByFile.set(doc.filename, sim);
    if (sim >= 0.15) {
      semanticSet.add(doc.filename);
      vectorHits.push({ id: doc.filename, score: sim, snippet });
    }
  });

  lexicalHits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  vectorHits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const fused = fuseReciprocalRank(lexicalHits, vectorHits, {
    lexicalWeight: 1.0,
    vectorWeight: 1.2,
    rrfK: 60,
    limit: Math.max(1, Math.min(20, limit)),
  });

  return fused.map((hit, idx) => {
    const inLex = lexicalSet.has(hit.id);
    const inVec = semanticSet.has(hit.id);
    const sim = similarityByFile.get(hit.id) ?? 0;
    return {
      index: idx + 1,
      filename: hit.id,
      score: Number((hit.score * 1000).toFixed(2)),
      excerpt: hit.snippet ?? '',
      citationTag: `[${idx + 1}] .taksal/knowledge/${hit.id}`,
      matchMode: inLex && inVec ? 'hybrid' : inLex ? 'lexical' : 'semantic',
      similarity: Number(sim.toFixed(3)),
    };
  });
}

