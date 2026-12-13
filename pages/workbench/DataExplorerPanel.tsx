/**
 * Worktree Database & Data Explorer Panel (`pages/workbench/DataExplorerPanel.tsx`).
 *
 * Wave 77 (Powered by Mistri 1.14 multi-database dialect support + `/taksal/worktree-db`):
 * - Auto-discovers local SQLite/DuckDB/Parquet files and redacted `.env`/`mistri.json` DB targets.
 * - Inspects tables, columns, indexes, and row counts strictly read-only.
 * - Runs capped read-only SQL queries (`⌘Enter`), downloads `.csv`, and offers
 *   1-click "Attach Schema -> Agent" and "Attach Rows -> Agent".
 */
import { useCallback, useEffect, useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { UiIcon } from './uiPrimitives.tsx';

interface DiscoveredDbItem {
  readonly id: string;
  readonly label: string;
  readonly dialect: string;
  readonly source: 'file' | 'env' | 'mistri_config';
  readonly location: string;
  readonly sizeBytes?: number;
  readonly queryableLocally: boolean;
}

interface TableSchemaItem {
  readonly name: string;
  readonly rowCount: number;
  readonly columns: readonly {
    readonly name: string;
    readonly type: string;
    readonly notNull: boolean;
    readonly primaryKey: boolean;
  }[];
  readonly indexes: readonly string[];
}

interface QueryResultState {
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

export interface DataExplorerPanelProps {
  readonly workspaceId: number | undefined;
  readonly branchLabel: string;
  readonly onSendToAgent: (prompt: string, toastMessage: string) => void;
}

function dialectColor(dialect: string): string {
  switch (dialect) {
    case 'sqlite':
      return 'var(--status-good)';
    case 'postgres':
      return 'var(--accent)';
    case 'mysql':
      return 'var(--status-warning)';
    case 'duckdb':
    case 'parquet':
      return 'var(--status-info)';
    default:
      return 'var(--ink-muted)';
  }
}

function resolveAppRoute(path: string): string {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/taksal/')) {
    return `/taksal${path}`;
  }
  return path;
}

export function DataExplorerPanel({ workspaceId, branchLabel, onSendToAgent }: DataExplorerPanelProps) {
  const [databases, setDatabases] = useState<readonly DiscoveredDbItem[]>([]);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [selectedDb, setSelectedDb] = useState<DiscoveredDbItem | null>(null);
  const [tables, setTables] = useState<readonly TableSchemaItem[]>([]);
  const [schemaMarkdown, setSchemaMarkdown] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [sql, setSql] = useState('SELECT name, type FROM sqlite_master WHERE type = \'table\' LIMIT 25;');
  const [queryResult, setQueryResult] = useState<QueryResultState | null>(null);
  const [runningQuery, setRunningQuery] = useState(false);

  const runInspect = useCallback(
    async (dbItem: DiscoveredDbItem) => {
      if (!workspaceId) return;
      setSelectedDb(dbItem);
      setInspectError(null);
      setQueryResult(null);
      if (!dbItem.queryableLocally) {
        setTables([]);
        setSchemaMarkdown('');
        setSelectedTable(null);
        return;
      }
      try {
        const res = await fetch(resolveAppRoute('/worktree-db'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'inspect', workspaceId, dbPath: dbItem.location }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          tables?: TableSchemaItem[];
          schemaMarkdown?: string;
          error?: string;
        };
        if (!data.ok) {
          setInspectError(data.error ?? 'Failed to inspect database.');
          setTables([]);
          return;
        }
        const nextTables = data.tables ?? [];
        setTables(nextTables);
        setSchemaMarkdown(data.schemaMarkdown ?? '');
        if (nextTables.length > 0) {
          const first = nextTables[0]!;
          const initialSql = `SELECT * FROM "${first.name.replace(/"/g, '""')}" LIMIT 25;`;
          setSelectedTable(first.name);
          setSql(initialSql);
          try {
            const qRes = await fetch(resolveAppRoute('/worktree-db'), {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'query', workspaceId, dbPath: dbItem.location, sql: initialSql, maxRows: 25 }),
            });
            const qData = (await qRes.json()) as QueryResultState;
            setQueryResult(qData);
          } catch {
            // ignore auto-preview error
          }
        }
      } catch (err) {
        setInspectError(err instanceof Error ? err.message : String(err));
      }
    },
    [workspaceId],
  );

  const runDiscover = useCallback(async () => {
    if (!workspaceId) return;
    setLoadingDiscover(true);
    setInspectError(null);
    try {
      const res = await fetch(resolveAppRoute('/worktree-db'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'discover', workspaceId }),
      });
      const data = (await res.json()) as { ok: boolean; databases?: DiscoveredDbItem[]; error?: string };
      if (data.ok && Array.isArray(data.databases)) {
        setDatabases(data.databases);
        const firstLocal = data.databases.find((d) => d.queryableLocally) ?? data.databases[0] ?? null;
        if (firstLocal) {
          void runInspect(firstLocal);
        } else {
          setSelectedDb(null);
          setTables([]);
        }
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDiscover(false);
    }
  }, [workspaceId, runInspect]);

  useEffect(() => {
    void runDiscover();
  }, [runDiscover]);

  const runQuery = async (sqlOverride?: string) => {
    if (!workspaceId || !selectedDb || !selectedDb.queryableLocally) return;
    const q = (sqlOverride ?? sql).trim();
    if (!q) return;
    setRunningQuery(true);
    try {
      const res = await fetch(resolveAppRoute('/worktree-db'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'query', workspaceId, dbPath: selectedDb.location, sql: q, maxRows: 100 }),
      });
      const data = (await res.json()) as QueryResultState;
      setQueryResult(data);
    } catch (err) {
      setQueryResult({
        ok: false,
        columns: [],
        rows: [],
        rowCount: 0,
        truncated: false,
        durationMs: 0,
        csv: '',
        markdownTable: '',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunningQuery(false);
    }
  };

  const downloadCsv = () => {
    if (!queryResult?.ok || !queryResult.csv) return;
    const blob = new Blob([queryResult.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedTable || 'query'}-export.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeTableInfo = tables.find((t) => t.name === selectedTable) ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%', minHeight: 0 }}>
      {/* Top Bar: Discovered DBs + Actions */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
            WORKTREE DB ({branchLabel}):
          </span>
          {databases.length === 0 ? (
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {loadingDiscover ? 'Scanning worktree…' : 'No local SQLite/DuckDB/Parquet or .env DBs found'}
            </span>
          ) : (
            databases.map((db) => {
              const active = selectedDb?.id === db.id;
              return (
                <button
                  key={db.id}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{
                    height: 22,
                    padding: '0 8px',
                    fontSize: 11,
                    fontFamily: 'var(--mono)',
                    borderColor: active ? 'var(--accent)' : 'var(--line)',
                    background: active ? 'color-mix(in srgb, var(--accent) 12%, var(--surface))' : 'var(--surface)',
                    color: active ? 'var(--accent)' : 'var(--ink)',
                  }}
                  onClick={() => void runInspect(db)}
                  title={`${db.dialect.toUpperCase()} · ${db.location}`}
                >
                  <span className="tk-dot" style={{ background: dialectColor(db.dialect) }} />
                  <span>{db.label}</span>
                  <span style={{ fontSize: 9.5, opacity: 0.72 }}>{db.dialect}</span>
                </button>
              );
            })
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {schemaMarkdown && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() =>
                onSendToAgent(
                  `Use this verified worktree database schema from \`${selectedDb?.location}\`:\n\n${schemaMarkdown}\n\n`,
                  'Attached database schema to chat composer.',
                )
              }
            >
              Attach Schema → Agent
            </button>
          )}
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={loadingDiscover || !workspaceId}
            onClick={() => void runDiscover()}
          >
            <UiIcon name="refresh" size={11} />
            <span>Rescan</span>
          </button>
        </div>
      </div>

      {inspectError && (
        <div style={{ fontSize: 11.5, color: 'var(--status-critical)', fontFamily: 'var(--mono)' }}>{inspectError}</div>
      )}

      {selectedDb && !selectedDb.queryableLocally ? (
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 8,
            background: 'var(--surface)',
            padding: '10px 12px',
            fontSize: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div>
            <strong>{selectedDb.label}</strong>{' '}
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: dialectColor(selectedDb.dialect) }}>
              ({selectedDb.dialect.toUpperCase()})
            </span>
          </div>
          <code style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
            {selectedDb.location}
          </code>
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            Credentials are redacted automatically. Mistri 1.14 supports PostgreSQL, MySQL 8/MariaDB, DuckDB/Parquet,
            SQL Server, and ClickHouse adapters via <code>mistri.json</code>.
          </div>
        </div>
      ) : selectedDb ? (
        <div style={{ display: 'grid', gridTemplateColumns: '190px minmax(0, 1fr)', gap: 10, flex: 1, minHeight: 0 }}>
          {/* Tables List */}
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 8,
              background: 'var(--surface)',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                padding: '6px 9px',
                borderBottom: '1px solid var(--line)',
                fontSize: 10.5,
                fontFamily: 'var(--mono)',
                color: 'var(--ink-muted)',
                fontWeight: 600,
              }}
            >
              TABLES ({tables.length})
            </div>
            {tables.length === 0 ? (
              <div style={{ padding: 10, fontSize: 11.5, color: 'var(--ink-muted)' }}>No tables found.</div>
            ) : (
              tables.map((t) => {
                const active = selectedTable === t.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    style={{
                      border: 'none',
                      borderBottom: '1px solid var(--line)',
                      background: active ? 'color-mix(in srgb, var(--accent) 10%, var(--surface))' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--ink)',
                      padding: '6px 9px',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      cursor: 'pointer',
                      fontSize: 11.5,
                      fontFamily: 'var(--mono)',
                    }}
                    onClick={() => {
                      setSelectedTable(t.name);
                      const nextSql = `SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 25;`;
                      setSql(nextSql);
                      void runQuery(nextSql);
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--ink-muted)', flexShrink: 0 }}>{t.rowCount}</span>
                  </button>
                );
              })
            )}
          </div>

          {/* Query Editor + Schema + Results */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, minHeight: 0 }}>
            {activeTableInfo && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  flexWrap: 'wrap',
                  fontSize: 10.5,
                  fontFamily: 'var(--mono)',
                  color: 'var(--ink-muted)',
                }}
              >
                <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{activeTableInfo.name}:</span>
                {activeTableInfo.columns.slice(0, 10).map((c) => (
                  <span
                    key={c.name}
                    style={{
                      padding: '1px 5px',
                      borderRadius: 4,
                      border: '1px solid var(--line)',
                      background: 'var(--surface)',
                    }}
                  >
                    {c.name}
                    {c.primaryKey ? ' PK' : ''} · {c.type}
                  </span>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div
                className="tk-compact-field"
                style={{ flex: 1, minWidth: 0 }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void runQuery();
                  }
                }}
              >
                <TextField
                  label="Read-only SQL query"
                  labelHidden
                  value={sql}
                  onValueChange={setSql}
                  placeholder="Read-only SQL (SELECT / WITH / EXPLAIN / PRAGMA)…"
                />
              </div>
              <button
                type="button"
                className="tk-primary-cta"
                style={{ height: 28, padding: '0 11px', fontSize: 11.5 }}
                disabled={runningQuery}
                onClick={() => void runQuery()}
              >
                {runningQuery ? 'Running…' : 'Run Read-Only'}
              </button>
              {queryResult?.ok && (
                <>
                  <button type="button" className="tk-ghost tk-ghost-sm" onClick={downloadCsv}>
                    Export .csv
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    onClick={() =>
                      onSendToAgent(
                        `Query result from \`${selectedDb.location}\`:\n\`\`\`sql\n${sql}\n\`\`\`\n\n${queryResult.markdownTable}\n\n`,
                        'Attached SQL query result to chat composer.',
                      )
                    }
                  >
                    Attach Rows → Agent
                  </button>
                </>
              )}
            </div>

            {queryResult && !queryResult.ok && (
              <div style={{ fontSize: 11.5, color: 'var(--status-critical)', fontFamily: 'var(--mono)' }}>
                {queryResult.error}
              </div>
            )}

            {queryResult?.ok && (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflow: 'auto',
                  border: '1px solid var(--line)',
                  borderRadius: 8,
                  background: 'var(--surface)',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, fontFamily: 'var(--mono)' }}>
                  <thead>
                    <tr style={{ background: 'var(--raised)', borderBottom: '1px solid var(--line)' }}>
                      {queryResult.columns.map((col) => (
                        <th
                          key={col}
                          style={{
                            textAlign: 'left',
                            padding: '5px 8px',
                            fontWeight: 600,
                            color: 'var(--ink-muted)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {queryResult.rows.map((row, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--line)' }}>
                        {queryResult.columns.map((col) => (
                          <td
                            key={col}
                            style={{
                              padding: '4px 8px',
                              maxWidth: 240,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              color: row[col] === null ? 'var(--ink-muted)' : 'var(--ink)',
                            }}
                            title={row[col] === null ? 'NULL' : String(row[col])}
                          >
                            {row[col] === null ? 'NULL' : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ padding: '4px 8px', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  {queryResult.rowCount} row(s){queryResult.truncated ? ' (capped at 100)' : ''} · {queryResult.durationMs}ms · read-only
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
