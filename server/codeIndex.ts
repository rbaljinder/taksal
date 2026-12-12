/**
 * Hybrid Semantic Codebase Index, Import Graph & Symbol Intelligence (`server/codeIndex.ts`).
 *
 * Wave 62.1 & 62.2:
 * - Persists an incremental, mtime/size-cached index in `.taksal/code-index.json`.
 * - Extracts multi-language symbols + verbatim signatures + leading JSDoc/docstrings
 *   (TypeScript, JavaScript, Python, Go, Rust) and resolves local import/dependency edges.
 * - Ranks conceptual `@codebase` queries using BM25 term scoring (with CamelCase/snake_case
 *   identifier splitting) + symbol-name boost + filename boost + import-graph centrality.
 * - Resolves exact symbol Go-to-Definition, hover signatures, and reverse importer callers.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, relative, resolve } from 'node:path';

export interface IndexedSymbol {
  readonly name: string;
  readonly kind: 'function' | 'class' | 'interface' | 'type' | 'const' | 'struct' | 'trait';
  readonly line: number;
  readonly exported: boolean;
  readonly signature: string;
  readonly doc?: string;
}

export interface IndexedFileEntry {
  readonly path: string;
  readonly mtimeMs: number;
  readonly size: number;
  readonly lineCount: number;
  readonly symbols: readonly IndexedSymbol[];
  readonly imports: readonly string[];
  readonly tokens: Readonly<Record<string, number>>;
  readonly tokenCount: number;
}

export interface PersistedCodeIndex {
  readonly version: 1;
  readonly generatedAt: string;
  readonly files: Readonly<Record<string, IndexedFileEntry>>;
}

export interface SemanticSearchResult {
  readonly path: string;
  readonly score: number;
  readonly line: number;
  readonly matchedSymbols: readonly {
    readonly name: string;
    readonly kind: string;
    readonly line: number;
    readonly signature: string;
  }[];
  readonly imports: readonly string[];
  readonly importedBy: readonly string[];
  readonly snippet: string;
}

export interface SymbolDefinitionHit {
  readonly name: string;
  readonly kind: string;
  readonly path: string;
  readonly line: number;
  readonly exported: boolean;
  readonly signature: string;
  readonly doc?: string;
  readonly importedBy: readonly string[];
  readonly priority: 'direct_import' | 'exported' | 'local';
}

const INDEXABLE_EXTS = new Set([
  '.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.kt', '.rb', '.md',
]);

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.next', '.taksal', 'coverage',
  '.turbo', 'target', '__pycache__', '.venv', 'vendor',
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was',
  'not', 'but', 'can', 'use', 'return', 'const', 'let', 'var', 'import', 'export',
  'true', 'false', 'null', 'undefined', 'void', 'string', 'number', 'boolean',
]);

const MAX_INDEXED_FILES = 800;
const MAX_FILE_BYTES = 256_000;

/** Split identifiers on CamelCase, snake_case, kebab-case, and punctuation into lowercase terms. */
export function tokenizeCodeText(text: string): string[] {
  const splitCamel = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  const raw = splitCamel.toLowerCase().split(/[^a-z0-9]+/);
  const out: string[] = [];
  for (const tok of raw) {
    if (tok.length < 2 || tok.length > 42) continue;
    if (STOP_WORDS.has(tok)) continue;
    if (/^\d+$/.test(tok)) continue;
    out.push(tok);
  }
  return out;
}

function extractLeadingDoc(lines: readonly string[], defLineIdx: number): string | undefined {
  const collected: string[] = [];
  for (let i = defLineIdx - 1; i >= Math.max(0, defLineIdx - 8); i -= 1) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed) {
      if (collected.length > 0) break;
      continue;
    }
    if (
      trimmed.startsWith('/**') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('*/')
    ) {
      const cleaned = trimmed
        .replace(/^\/\*\*?/, '')
        .replace(/\*\/$/, '')
        .replace(/^\*\s?/, '')
        .replace(/^\/\/\/?\s?/, '')
        .replace(/^#\s?/, '')
        .trim();
      if (cleaned) collected.unshift(cleaned);
      if (trimmed.startsWith('/**')) break;
    } else {
      break;
    }
  }
  const joined = collected.join(' ').trim();
  return joined ? joined.slice(0, 220) : undefined;
}

function extractSymbolsFromSource(content: string, ext: string): IndexedSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: IndexedSymbol[] = [];
  const seen = new Set<string>();

  const pushSym = (
    name: string,
    kind: IndexedSymbol['kind'],
    lineIdx: number,
    exported: boolean,
  ) => {
    const key = `${kind}:${name}:${lineIdx}`;
    if (!name || seen.has(key) || symbols.length >= 120) return;
    seen.add(key);
    // Capture up to 2 lines for concise signature preview
    const sigLine = (lines[lineIdx] ?? '').trim();
    const nextLine = (lines[lineIdx + 1] ?? '').trim();
    const sig =
      sigLine.endsWith('(') && nextLine
        ? `${sigLine} ${nextLine}`.slice(0, 180)
        : sigLine.slice(0, 180);
    const doc = extractLeadingDoc(lines, lineIdx);
    symbols.push({
      name,
      kind,
      line: lineIdx + 1,
      exported,
      signature: sig,
      ...(doc ? { doc } : {}),
    });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (ext === '.py') {
      const m = /^(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line.trim());
      if (m) {
        pushSym(m[2]!, m[1] === 'class' ? 'class' : 'function', i, !m[2]!.startsWith('_'));
      }
      continue;
    }
    if (ext === '.go') {
      const fnM = /^func\s+(?:\([^)]*\)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(line);
      if (fnM) {
        pushSym(fnM[1]!, 'function', i, /^[A-Z]/.test(fnM[1]!));
        continue;
      }
      const typeM = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/.exec(line);
      if (typeM) {
        pushSym(typeM[1]!, typeM[2] === 'interface' ? 'interface' : 'struct', i, /^[A-Z]/.test(typeM[1]!));
      }
      continue;
    }
    if (ext === '.rs') {
      const rsM = /^(pub\s+)?(?:async\s+)?(fn|struct|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line.trim());
      if (rsM) {
        const kind =
          rsM[2] === 'fn' ? 'function' : rsM[2] === 'struct' ? 'struct' : rsM[2] === 'trait' ? 'trait' : 'type';
        pushSym(rsM[3]!, kind, i, Boolean(rsM[1]));
      }
      continue;
    }
    // TS / JS family
    const tsM =
      /^(export\s+(?:default\s+)?)?(?:declare\s+)?(?:async\s+)?(function|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
        line.trim(),
      );
    if (tsM) {
      pushSym(tsM[3]!, tsM[2] as IndexedSymbol['kind'], i, Boolean(tsM[1]));
      continue;
    }
    const constM =
      /^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|[A-Za-z_$]+\s*=>|defineCommand|defineApp|definePage|defineResource|defineView)/.exec(
        line.trim(),
      );
    if (constM) {
      pushSym(constM[1]!, 'const', i, true);
    }
  }

  return symbols;
}

function extractLocalImports(content: string, fileRelPath: string, allFilesSet: ReadonlySet<string>): string[] {
  const imports = new Set<string>();
  const dir = dirname(fileRelPath);
  const rx = /(?:from\s+['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)|require\s*\(\s*['"](\.[^'"]+)['"]\s*\))/g;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(content)) !== null) {
    const spec = match[1] ?? match[2] ?? match[3] ?? '';
    if (!spec) continue;
    const base = normalize(join(dir, spec)).replace(/\\/g, '/').replace(/^\.\//, '');
    const candidates = [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.js`,
      `${base}.mjs`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
      `${base}/index.js`,
      base.replace(/\.js$/, '.ts'),
      base.replace(/\.js$/, '.tsx'),
    ];
    for (const c of candidates) {
      if (allFilesSet.has(c)) {
        imports.add(c);
        break;
      }
    }
  }
  return [...imports].slice(0, 40);
}

function isRealPathInside(canonicalRoot: string, candidateAbs: string): boolean {
  try {
    const lst = lstatSync(candidateAbs);
    if (lst.isSymbolicLink()) return false;
    const real = realpathSync(candidateAbs);
    const prefix = canonicalRoot.endsWith('/') ? canonicalRoot : `${canonicalRoot}/`;
    return real === canonicalRoot || real.startsWith(prefix);
  } catch {
    return false;
  }
}

function walkSourceFiles(root: string): string[] {
  const canonicalRoot = existsSync(root) ? realpathSync(root) : resolve(root);
  const files: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 8 || files.length >= MAX_INDEXED_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_INDEXED_FILES) break;
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      if (entry.isSymbolicLink()) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        if (!isRealPathInside(canonicalRoot, abs)) continue;
        walk(abs, depth + 1);
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (!INDEXABLE_EXTS.has(ext)) continue;
        if (!isRealPathInside(canonicalRoot, abs)) continue;
        const rel = relative(root, abs).replace(/\\/g, '/');
        files.push(rel);
      }
    }
  };
  walk(root, 0);
  return files;
}

function indexFilePath(repoRoot: string): { readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'code-index.json');
  if (!abs.startsWith(`${root}/`)) {
    throw new Error('Code index path escapes repository root.');
  }
  return { dir, abs };
}

/** Build or incrementally refresh `.taksal/code-index.json` for a repository/worktree. */
export function buildOrRefreshCodeIndex(repoRoot: string): {
  readonly index: PersistedCodeIndex;
  readonly stats: {
    readonly filesIndexed: number;
    readonly cachedHits: number;
    readonly reparsed: number;
    readonly totalSymbols: number;
    readonly totalEdges: number;
    readonly durationMs: number;
  };
} {
  const startedAt = Date.now();
  const root = resolve(repoRoot);
  const canonicalRoot = existsSync(root) ? realpathSync(root) : root;
  const { dir, abs } = indexFilePath(root);

  let prevFiles: Record<string, IndexedFileEntry> = {};
  if (existsSync(abs)) {
    try {
      const parsed = JSON.parse(readFileSync(abs, 'utf8')) as Partial<PersistedCodeIndex>;
      if (parsed.version === 1 && parsed.files && typeof parsed.files === 'object') {
        prevFiles = parsed.files as Record<string, IndexedFileEntry>;
      }
    } catch {
      prevFiles = {};
    }
  }

  const relFiles = walkSourceFiles(root);
  const allFilesSet = new Set(relFiles);
  const nextFiles: Record<string, IndexedFileEntry> = {};
  let cachedHits = 0;
  let reparsed = 0;

  for (const rel of relFiles) {
    const full = resolve(root, rel);
    if (!full.startsWith(`${root}/`)) continue;
    if (!isRealPathInside(canonicalRoot, full)) continue;
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.size === 0 || st.size > MAX_FILE_BYTES) continue;

    const prev = prevFiles[rel];
    if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
      nextFiles[rel] = prev;
      cachedHits += 1;
      continue;
    }

    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const ext = extname(rel).toLowerCase();
    const symbols = extractSymbolsFromSource(content, ext);
    const imports = extractLocalImports(content, rel, allFilesSet);
    const tokensList = tokenizeCodeText(`${rel} ${symbols.map((s) => `${s.name} ${s.doc ?? ''}`).join(' ')} ${content.slice(0, 32_000)}`);
    const tf: Record<string, number> = {};
    for (const tok of tokensList) {
      tf[tok] = (tf[tok] ?? 0) + 1;
    }
    // Bound stored token map to top 180 terms per file to keep .taksal/code-index.json lean
    const boundedTokens: Record<string, number> = {};
    const topTerms = Object.entries(tf)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 180);
    for (const [term, count] of topTerms) {
      boundedTokens[term] = count;
    }

    nextFiles[rel] = {
      path: rel,
      mtimeMs: st.mtimeMs,
      size: st.size,
      lineCount: content.split(/\r?\n/).length,
      symbols,
      imports,
      tokens: boundedTokens,
      tokenCount: tokensList.length,
    };
    reparsed += 1;
  }

  const index: PersistedCodeIndex = {
    version: 1,
    generatedAt: new Date().toISOString(),
    files: nextFiles,
  };

  if (reparsed > 0 || Object.keys(prevFiles).length !== Object.keys(nextFiles).length || !existsSync(abs)) {
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(abs, JSON.stringify(index), 'utf8');
    } catch {
      // non-fatal if repo dir is read-only
    }
  }

  let totalSymbols = 0;
  let totalEdges = 0;
  for (const f of Object.values(nextFiles)) {
    totalSymbols += f.symbols.length;
    totalEdges += f.imports.length;
  }

  return {
    index,
    stats: {
      filesIndexed: Object.keys(nextFiles).length,
      cachedHits,
      reparsed,
      totalSymbols,
      totalEdges,
      durationMs: Math.max(0, Date.now() - startedAt),
    },
  };
}

function buildReverseImportGraph(index: PersistedCodeIndex): Map<string, string[]> {
  const rev = new Map<string, string[]>();
  for (const f of Object.values(index.files)) {
    for (const imp of f.imports) {
      const list = rev.get(imp) ?? [];
      list.push(f.path);
      rev.set(imp, list);
    }
  }
  return rev;
}

/** Hybrid BM25 + symbol-boost + import-graph semantic codebase search (`@codebase`). */
export function searchCodebaseSemantic(
  repoRoot: string,
  query: string,
  options?: { readonly limit?: number },
): {
  readonly query: string;
  readonly results: readonly SemanticSearchResult[];
  readonly stats: ReturnType<typeof buildOrRefreshCodeIndex>['stats'];
} {
  const { index, stats } = buildOrRefreshCodeIndex(repoRoot);
  const limit = Math.max(1, Math.min(30, options?.limit ?? 10));
  const queryTerms = [...new Set(tokenizeCodeText(query))];
  if (queryTerms.length === 0) {
    return { query, results: [], stats };
  }

  const docs = Object.values(index.files);
  const N = Math.max(1, docs.length);
  const avgDocLen =
    docs.reduce((sum, d) => sum + Math.max(1, d.tokenCount), 0) / N;

  // Document frequency per query term
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const d of docs) {
      if ((d.tokens[term] ?? 0) > 0) count += 1;
    }
    df.set(term, count);
  }

  const revGraph = buildReverseImportGraph(index);
  const k1 = 1.5;
  const b = 0.75;
  const qLower = query.trim().toLowerCase();

  const scored: SemanticSearchResult[] = [];
  for (const doc of docs) {
    let bm25 = 0;
    const dl = Math.max(1, doc.tokenCount);
    for (const term of queryTerms) {
      const tf = doc.tokens[term] ?? 0;
      if (tf === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
      bm25 += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgDocLen)));
    }

    // Symbol name + doc boost
    const matchedSymbols = doc.symbols.filter((s) => {
      const sTokens = tokenizeCodeText(`${s.name} ${s.doc ?? ''}`);
      return (
        s.name.toLowerCase().includes(qLower) ||
        queryTerms.some((qt) => sTokens.includes(qt))
      );
    });
    const symbolBoost =
      matchedSymbols.reduce((acc, s) => {
        const exact = s.name.toLowerCase() === qLower ? 5.0 : s.name.toLowerCase().includes(qLower) ? 2.5 : 1.1;
        return acc + exact * (s.exported ? 1.25 : 1.0);
      }, 0);

    // Path match boost
    const pathTokens = tokenizeCodeText(doc.path);
    const pathBoost = queryTerms.filter((qt) => pathTokens.includes(qt)).length * 1.4;

    const totalScore = bm25 + symbolBoost + pathBoost;
    if (totalScore <= 0.1) continue;

    const importedBy = revGraph.get(doc.path) ?? [];
    const centralityBoost = Math.min(1.5, Math.log1p(importedBy.length) * 0.35);
    const finalScore = Math.round((totalScore + centralityBoost) * 100) / 100;

    const topSym = matchedSymbols[0] ?? doc.symbols[0];
    const snippet =
      matchedSymbols.length > 0
        ? matchedSymbols
            .slice(0, 3)
            .map((s) => `${s.kind} ${s.name} (L${s.line})${s.doc ? ` — ${s.doc.slice(0, 90)}` : ''}`)
            .join(' · ')
        : `${doc.lineCount} lines · ${doc.symbols.length} symbols · imports ${doc.imports.length} local file(s)`;

    scored.push({
      path: doc.path,
      score: finalScore,
      line: topSym?.line ?? 1,
      matchedSymbols: matchedSymbols.slice(0, 5).map((s) => ({
        name: s.name,
        kind: s.kind,
        line: s.line,
        signature: s.signature,
      })),
      imports: doc.imports.slice(0, 6),
      importedBy: importedBy.slice(0, 6),
      snippet,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    query,
    results: scored.slice(0, limit),
    stats,
  };
}

/** Resolve Go-to-Definition, hover signature + JSDoc, and reverse importer callers for a symbol. */
export function resolveSymbolDefinition(
  repoRoot: string,
  symbolName: string,
  fromFile?: string,
): {
  readonly symbol: string;
  readonly definitions: readonly SymbolDefinitionHit[];
  readonly stats: ReturnType<typeof buildOrRefreshCodeIndex>['stats'];
} {
  const { index, stats } = buildOrRefreshCodeIndex(repoRoot);
  const target = symbolName.trim();
  if (!target) return { symbol: '', definitions: [], stats };

  const revGraph = buildReverseImportGraph(index);
  const directImports = new Set<string>(
    fromFile && index.files[fromFile] ? index.files[fromFile]!.imports : [],
  );

  const hits: SymbolDefinitionHit[] = [];
  for (const doc of Object.values(index.files)) {
    for (const sym of doc.symbols) {
      if (sym.name !== target) continue;
      const priority: SymbolDefinitionHit['priority'] = directImports.has(doc.path)
        ? 'direct_import'
        : sym.exported
          ? 'exported'
          : 'local';
      hits.push({
        name: sym.name,
        kind: sym.kind,
        path: doc.path,
        line: sym.line,
        exported: sym.exported,
        signature: sym.signature,
        ...(sym.doc ? { doc: sym.doc } : {}),
        importedBy: (revGraph.get(doc.path) ?? []).slice(0, 12),
        priority,
      });
    }
  }

  const rank: Record<SymbolDefinitionHit['priority'], number> = {
    direct_import: 0,
    exported: 1,
    local: 2,
  };
  hits.sort((a, b) => rank[a.priority] - rank[b.priority] || b.importedBy.length - a.importedBy.length);

  return {
    symbol: target,
    definitions: hits.slice(0, 15),
    stats,
  };
}
