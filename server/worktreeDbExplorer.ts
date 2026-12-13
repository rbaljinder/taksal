/**
 * Worktree Database & Data Explorer Engine (`server/worktreeDbExplorer.ts`).
 *
 * Wave 77 (Powered by Mistri 1.14 multi-database dialect support + Node built-in `node:sqlite`):
 * - Auto-discovers local SQLite (`.sqlite`, `.sqlite3`, `.db`), DuckDB / Parquet (`.duckdb`, `.parquet`),
 *   and redacted `.env` / `mistri.json` database targets (PostgreSQL, MySQL/MariaDB, ClickHouse, SQL Server).
 * - Enforces strict `lstatSync` + `realpathSync` symlink containment inside the isolated worktree.
 * - Enforces a deterministic read-only SQL guard (blocks `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`,
 *   `CREATE`, `ATTACH`, `DETACH`, `VACUUM`, `REPLACE`, `TRUNCATE`, `PRAGMA ... =`, and multi-statements).
 * - Inspects SQLite schemas (tables, columns, indexes, row counts) and runs capped read-only queries (`<= 200` rows)
 *   with zero-dependency CSV & Markdown table exports for 1-click "Attach Schema / Rows -> Agent".
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type DiscoveredDbDialect =
  | 'sqlite'
  | 'postgres'
  | 'mysql'
  | 'duckdb'
  | 'parquet'
  | 'mssql'
  | 'clickhouse';

export interface DiscoveredWorktreeDatabase {
  readonly id: string;
  readonly label: string;
  readonly dialect: DiscoveredDbDialect;
  readonly source: 'file' | 'env' | 'mistri_config';
  /** Relative worktree path (for local files) or credential-redacted display URI (for env/config). */
  readonly location: string;
  readonly sizeBytes?: number;
  readonly queryableLocally: boolean;
}

export interface DbTableColumnInfo {
  readonly name: string;
  readonly type: string;
  readonly notNull: boolean;
  readonly primaryKey: boolean;
}

export interface DbTableSchemaInfo {
  readonly name: string;
  readonly rowCount: number;
  readonly columns: readonly DbTableColumnInfo[];
  readonly indexes: readonly string[];
}

export interface DbInspectionResult {
  readonly ok: boolean;
  readonly databaseLabel: string;
  readonly dialect: DiscoveredDbDialect;
  readonly tables: readonly DbTableSchemaInfo[];
  readonly schemaMarkdown: string;
  readonly error?: string;
}

export interface DbQueryResult {
  readonly ok: boolean;
  readonly columns: readonly string[];
  readonly rows: readonly Readonly<Record<string, string | number | boolean | null>>[];
  readonly rowCount: number;
  readonly truncated: boolean;
  readonly durationMs: number;
  readonly csv: string;
  readonly markdownTable: string;
  readonly error?: string;
}

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.turbo',
  'coverage',
  'target',
  '.venv',
  '__pycache__',
]);

const DB_FILE_EXTENSIONS: Readonly<Record<string, DiscoveredDbDialect>> = {
  '.sqlite': 'sqlite',
  '.sqlite3': 'sqlite',
  '.db': 'sqlite',
  '.duckdb': 'duckdb',
  '.parquet': 'parquet',
};

/** Redact credentials from any database connection URL before displaying to UI or agent. */
export function redactDbUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/^["']|["']$/g, '');
  return trimmed.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/@\s]+@)/g, '$1***@');
}

export function detectDialectFromUrl(rawUrl: string): DiscoveredDbDialect | null {
  const low = rawUrl.trim().toLowerCase();
  if (low.startsWith('postgres://') || low.startsWith('postgresql://')) return 'postgres';
  if (low.startsWith('mysql://') || low.startsWith('mariadb://')) return 'mysql';
  if (low.startsWith('mssql://') || low.startsWith('sqlserver://')) return 'mssql';
  if (low.startsWith('clickhouse://') || low.startsWith('clickhouse+https://') || low.startsWith('ch://')) {
    return 'clickhouse';
  }
  if (low.startsWith('duckdb:') || low.endsWith('.duckdb')) return 'duckdb';
  if (low.endsWith('.parquet')) return 'parquet';
  if (low.startsWith('sqlite:') || low.endsWith('.sqlite') || low.endsWith('.sqlite3') || low.endsWith('.db')) {
    return 'sqlite';
  }
  return null;
}

/** Verify `relPath` resolves strictly inside `worktreeRoot` with zero symlink escape. */
export function resolveContainedDbPath(worktreeRoot: string, relPath: string): string {
  if (!relPath || relPath.includes('\0')) {
    throw new Error('Invalid database path');
  }
  const canonicalRoot = realpathSync(resolve(worktreeRoot));
  const candidate = resolve(canonicalRoot, relPath);
  if (candidate !== canonicalRoot && !candidate.startsWith(canonicalRoot + sep)) {
    throw new Error(`Database path escapes worktree root: ${relPath}`);
  }
  if (!existsSync(candidate)) {
    throw new Error(`Database file not found: ${relPath}`);
  }
  const st = lstatSync(candidate);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Database target must be a regular file inside the worktree: ${relPath}`);
  }
  const canonicalTarget = realpathSync(candidate);
  if (canonicalTarget !== canonicalRoot && !canonicalTarget.startsWith(canonicalRoot + sep)) {
    throw new Error(`Database symlink escapes worktree root: ${relPath}`);
  }
  return canonicalTarget;
}

/** Discover local SQLite/DuckDB/Parquet files and redacted `.env`/`mistri.json` DB targets inside a worktree. */
export function discoverWorktreeDatabases(
  worktreeRoot: string,
  maxDepth = 4,
): readonly DiscoveredWorktreeDatabase[] {
  const results: DiscoveredWorktreeDatabase[] = [];
  if (!existsSync(worktreeRoot)) return results;

  const canonicalRoot = realpathSync(resolve(worktreeRoot));
  const seenLocations = new Set<string>();

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || results.length >= 24) return;
    let entries: readonly { readonly name: string; isSymbolicLink(): boolean; isDirectory(): boolean; isFile(): boolean }[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= 24) break;
      const name = String(entry.name);
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(dir, name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name)) continue;
        walk(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(name).toLowerCase();
      const dialect = DB_FILE_EXTENSIONS[ext];
      if (!dialect) continue;
      try {
        const st = lstatSync(fullPath);
        if (!st.isFile() || st.isSymbolicLink()) continue;
        const rel = relative(canonicalRoot, fullPath).replace(/\\/g, '/');
        if (seenLocations.has(rel)) continue;
        seenLocations.add(rel);
        results.push({
          id: `file:${rel}`,
          label: name,
          dialect,
          source: 'file',
          location: rel,
          sizeBytes: st.size,
          queryableLocally: dialect === 'sqlite',
        });
      } catch {
        // skip unreadable files
      }
    }
  };

  walk(canonicalRoot, 0);

  // Scan mistri.json (if present) for configured sources
  const mistriJsonPath = join(canonicalRoot, 'mistri.json');
  if (existsSync(mistriJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(mistriJsonPath, 'utf8')) as {
        connections?: Record<string, string | { url?: string; file?: string }>;
      };
      if (parsed?.connections && typeof parsed.connections === 'object') {
        for (const [connName, val] of Object.entries(parsed.connections)) {
          const raw = typeof val === 'string' ? val : val?.url ?? val?.file ?? '';
          if (!raw) continue;
          const dialect = detectDialectFromUrl(raw) ?? 'sqlite';
          const loc = raw.startsWith('sqlite:') ? raw.replace(/^sqlite:(\/\/)?/, '') : redactDbUrl(raw);
          if (seenLocations.has(loc)) continue;
          seenLocations.add(loc);
          const localSqlite = dialect === 'sqlite' && !raw.includes('://') && existsSync(resolve(canonicalRoot, loc));
          results.push({
            id: `mistri:${connName}`,
            label: `${connName} (mistri.json)`,
            dialect,
            source: 'mistri_config',
            location: loc,
            queryableLocally: localSqlite,
          });
        }
      }
    } catch {
      // ignore malformed mistri.json
    }
  }

  // Scan .env / .env.local for declared DB URLs (redacting all passwords/credentials!)
  for (const envFile of ['.env', '.env.local']) {
    const envPath = join(canonicalRoot, envFile);
    if (!existsSync(envPath)) continue;
    try {
      const st = lstatSync(envPath);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 128_000) continue;
      const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/^\s*([A-Z0-9_]*(?:DATABASE|DB|POSTGRES|MYSQL|CLICKHOUSE|DUCKDB|SQLITE)[A-Z0-9_]*)\s*=\s*(.+)$/);
        if (!m) continue;
        const key = m[1]!;
        const val = m[2]!.trim().replace(/^["']|["']$/g, '');
        const dialect = detectDialectFromUrl(val);
        if (!dialect) continue;
        const redacted = redactDbUrl(val);
        if (seenLocations.has(redacted)) continue;
        seenLocations.add(redacted);
        results.push({
          id: `env:${key}`,
          label: `${key} (${envFile})`,
          dialect,
          source: 'env',
          location: redacted,
          queryableLocally: false,
        });
      }
    } catch {
      // ignore unreadable env files
    }
  }

  return results;
}

const FORBIDDEN_SQL_RX =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|VACUUM|REINDEX|REPLACE|TRUNCATE|GRANT|REVOKE|MERGE|COPY|LOAD_EXTENSION)\b/i;

/** Validate that a SQL string is strictly single-statement and read-only. */
export function assertReadOnlySql(rawSql: string): string {
  const withoutComments = rawSql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .trim();
  if (!withoutComments) {
    throw new Error('SQL query cannot be empty.');
  }
  // Allow a single optional trailing semicolon, reject embedded semicolons (multi-statement)
  const stripped = withoutComments.replace(/;\s*$/, '');
  if (stripped.includes(';')) {
    throw new Error('Only single-statement read-only queries are permitted.');
  }
  const firstWord = stripped.split(/\s+/)[0]?.toUpperCase() ?? '';
  if (!['SELECT', 'WITH', 'EXPLAIN', 'PRAGMA', 'SHOW'].includes(firstWord)) {
    throw new Error(`Read-only explorer only allows SELECT, WITH, EXPLAIN, or read-only PRAGMA (got "${firstWord}").`);
  }
  if (firstWord === 'PRAGMA' && stripped.includes('=')) {
    throw new Error('PRAGMA assignments are blocked in read-only mode.');
  }
  if (FORBIDDEN_SQL_RX.test(stripped)) {
    throw new Error('Mutation or DDL keywords are blocked in read-only Data Explorer.');
  }
  return stripped;
}

function escapeCsvCell(val: string | number | boolean | null): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function formatResultsAsCsv(
  columns: readonly string[],
  rows: readonly Readonly<Record<string, string | number | boolean | null>>[],
): string {
  const header = columns.map(escapeCsvCell).join(',');
  const body = rows.map((r) => columns.map((c) => escapeCsvCell(r[c] ?? null)).join(','));
  return [header, ...body].join('\n');
}

function formatResultsAsMarkdown(
  columns: readonly string[],
  rows: readonly Readonly<Record<string, string | number | boolean | null>>[],
): string {
  if (columns.length === 0) return '_No columns returned._';
  const head = `| ${columns.join(' | ')} |`;
  const sepRow = `| ${columns.map(() => '---').join(' | ')} |`;
  const body = rows.slice(0, 30).map((r) =>
    `| ${columns.map((c) => String(r[c] ?? 'NULL').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 80)).join(' | ')} |`,
  );
  return [head, sepRow, ...body].join('\n');
}

function normalizeCell(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'bigint') return Number(val);
  if (val instanceof Uint8Array) return `<Buffer ${val.byteLength}B>`;
  return String(val);
}

/** Inspect tables, columns, indexes, and row counts of a worktree-contained SQLite database (read-only). */
export function inspectWorktreeSqliteDb(worktreeRoot: string, relPath: string): DbInspectionResult {
  let db: DatabaseSync | null = null;
  try {
    const absPath = resolveContainedDbPath(worktreeRoot, relPath);
    db = new DatabaseSync(absPath, { readOnly: true });
    const tableRows = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
      )
      .all() as { name: string }[];

    const tables: DbTableSchemaInfo[] = [];
    for (const tr of tableRows.slice(0, 60)) {
      const safeName = tr.name.replace(/"/g, '""');
      const colRows = db.prepare(`PRAGMA table_info("${safeName}")`).all() as {
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }[];
      const idxRows = db.prepare(`PRAGMA index_list("${safeName}")`).all() as { name: string }[];
      let rowCount = 0;
      try {
        const cnt = db.prepare(`SELECT COUNT(*) AS cnt FROM "${safeName}"`).get() as { cnt: number };
        rowCount = Number(cnt?.cnt ?? 0);
      } catch {
        rowCount = 0;
      }
      tables.push({
        name: tr.name,
        rowCount,
        columns: colRows.map((c) => ({
          name: c.name,
          type: c.type || 'TEXT',
          notNull: Boolean(c.notnull),
          primaryKey: Boolean(c.pk),
        })),
        indexes: idxRows.map((ix) => ix.name),
      });
    }

    const mdLines = [`### Database Schema (\`${relPath}\` · sqlite)`, ''];
    for (const t of tables) {
      const cols = t.columns.map((c) => `${c.name}: ${c.type}${c.primaryKey ? ' PK' : ''}`).join(', ');
      mdLines.push(`- **${t.name}** (${t.rowCount} rows): ${cols}`);
    }

    return {
      ok: true,
      databaseLabel: relPath,
      dialect: 'sqlite',
      tables,
      schemaMarkdown: mdLines.join('\n'),
    };
  } catch (err) {
    return {
      ok: false,
      databaseLabel: relPath,
      dialect: 'sqlite',
      tables: [],
      schemaMarkdown: '',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

/** Execute a strictly read-only SQL query against a worktree-contained SQLite database with row caps. */
export function queryWorktreeSqliteDb(
  worktreeRoot: string,
  relPath: string,
  sql: string,
  maxRows = 100,
): DbQueryResult {
  const started = Date.now();
  let db: DatabaseSync | null = null;
  try {
    const cleanSql = assertReadOnlySql(sql);
    const absPath = resolveContainedDbPath(worktreeRoot, relPath);
    const cap = Math.max(1, Math.min(200, Math.floor(maxRows)));
    db = new DatabaseSync(absPath, { readOnly: true });
    const rawRows = db.prepare(cleanSql).all() as Record<string, unknown>[];
    const truncated = rawRows.length > cap;
    const sliced = rawRows.slice(0, cap);
    const columns = sliced.length > 0 ? Object.keys(sliced[0]!) : [];
    const rows = sliced.map((r) => {
      const out: Record<string, string | number | boolean | null> = {};
      for (const col of columns) {
        out[col] = normalizeCell(r[col]);
      }
      return out;
    });
    return {
      ok: true,
      columns,
      rows,
      rowCount: rows.length,
      truncated,
      durationMs: Math.max(1, Date.now() - started),
      csv: formatResultsAsCsv(columns, rows),
      markdownTable: formatResultsAsMarkdown(columns, rows),
    };
  } catch (err) {
    return {
      ok: false,
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      durationMs: Math.max(1, Date.now() - started),
      csv: '',
      markdownTable: '',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}
