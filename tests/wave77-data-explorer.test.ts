import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  assertReadOnlySql,
  discoverWorktreeDatabases,
  inspectWorktreeSqliteDb,
  queryWorktreeSqliteDb,
  redactDbUrl,
} from '../server/worktreeDbExplorer.ts';

test('Wave 77.1: discovers local SQLite/Parquet files, redacts .env secrets, and blocks symlink escapes', () => {
  const root = mkdtempSync(join(tmpdir(), 'taksal-w77-'));
  const outside = mkdtempSync(join(tmpdir(), 'taksal-w77-out-'));
  try {
    // Create real SQLite DB inside worktree
    const dbPath = join(root, 'app.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, role TEXT NOT NULL);
      INSERT INTO users (email, role) VALUES ('ada@taksal.dev', 'admin'), ('lin@taksal.dev', 'operator');
      CREATE INDEX idx_users_role ON users(role);
    `);
    db.close();

    // Create dummy parquet + .env with secret password + outside symlink
    writeFileSync(join(root, 'events.parquet'), 'PAR1', 'utf8');
    writeFileSync(
      join(root, '.env'),
      'DATABASE_URL=postgres://admin:super_secret_pw@db.internal:5432/prod\nCLICKHOUSE_URL=clickhouse://user:topsecret@ch.local:8123/analytics\n',
      'utf8',
    );
    const outsideDb = join(outside, 'secret.sqlite');
    new DatabaseSync(outsideDb).close();
    symlinkSync(outsideDb, join(root, 'escape.sqlite'));

    const discovered = discoverWorktreeDatabases(root);
    assert.ok(discovered.some((d) => d.location === 'app.sqlite' && d.dialect === 'sqlite' && d.queryableLocally));
    assert.ok(discovered.some((d) => d.location === 'events.parquet' && d.dialect === 'parquet'));
    const pg = discovered.find((d) => d.dialect === 'postgres');
    assert.ok(pg, 'Should discover Postgres URL from .env');
    assert.ok(!pg.location.includes('super_secret_pw'), 'Must redact password from .env URL');
    assert.equal(pg.location, 'postgres://***@db.internal:5432/prod');
    assert.equal(discovered.some((d) => d.label === 'escape.sqlite'), false, 'Must skip symlinked DB files');

    // Explicit symlink escape must also be rejected
    const escapeRes = inspectWorktreeSqliteDb(root, 'escape.sqlite');
    assert.equal(escapeRes.ok, false);
    assert.match(escapeRes.error ?? '', /regular file|escapes/i);

    // Real schema inspection + read-only query + CSV/Markdown export
    const inspected = inspectWorktreeSqliteDb(root, 'app.sqlite');
    assert.equal(inspected.ok, true);
    assert.equal(inspected.tables.length, 1);
    assert.equal(inspected.tables[0]?.name, 'users');
    assert.equal(inspected.tables[0]?.rowCount, 2);
    assert.ok(inspected.schemaMarkdown.includes('**users** (2 rows)'));

    const qr = queryWorktreeSqliteDb(root, 'app.sqlite', 'SELECT id, email, role FROM users ORDER BY id ASC;', 10);
    assert.equal(qr.ok, true);
    assert.equal(qr.rowCount, 2);
    assert.equal(qr.rows[0]?.email, 'ada@taksal.dev');
    assert.ok(qr.csv.includes('ada@taksal.dev'));
    assert.ok(qr.markdownTable.includes('| id | email | role |'));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('Wave 77.2: assertReadOnlySql blocks mutations, DDL, PRAGMA writes, and multi-statements', () => {
  assert.equal(assertReadOnlySql('  -- comment\nSELECT 1;'), 'SELECT 1');
  assert.equal(assertReadOnlySql('WITH x AS (SELECT 1) SELECT * FROM x'), 'WITH x AS (SELECT 1) SELECT * FROM x');
  assert.equal(redactDbUrl('mysql://root:hunter2@127.0.0.1:3306/app'), 'mysql://***@127.0.0.1:3306/app');

  for (const bad of [
    'DELETE FROM users',
    'UPDATE users SET role = "admin"',
    'INSERT INTO users VALUES (1, "a", "b")',
    'DROP TABLE users',
    'SELECT 1; DROP TABLE users',
    'PRAGMA foreign_keys = OFF',
    'ATTACH DATABASE "/etc/passwd" AS p',
  ]) {
    assert.throws(() => assertReadOnlySql(bad), `Expected rejection for: ${bad}`);
  }
});
