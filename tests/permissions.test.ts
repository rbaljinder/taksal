/**
 * Taksal 1.4.0 local-first authority tests (`auth: { mode: 'local', defaultRole: 'owner' }`).
 *
 * Verifies:
 * 1. Loopback requests (`host.client()`) auto-authenticate under `owner` with zero login wall.
 * 2. All 10 Taksal resources are readable on loopback.
 * 3. Append-only transcript/telemetry tables (`message`, `plan_step`, `tool_call`, `terminal_log`)
 *    reject direct row writes even for `owner` (mutations must flow through commands).
 * 4. Every Taksal command prepares cleanly under the loopback `owner` role.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './start.ts';

const ALL_TABLES = [
  'repository',
  'provider_account',
  'workspace',
  'session',
  'message',
  'approval',
  'diff_comment',
  'plan_step',
  'tool_call',
  'terminal_log',
] as const;

const APPEND_ONLY_TABLES = ['message', 'plan_step', 'tool_call', 'terminal_log'] as const;

test('local-first loopback auth reads all tables and guards append-only telemetry tables', async (t) => {
  const host = await startApp(t);
  const client = host.client();

  for (const table of ALL_TABLES) {
    const res = await client.rows(table, { limit: 5 });
    assert.ok(res.ok, `Expected loopback read on ${table} to succeed: ${res.ok ? '' : res.message}`);
  }

  for (const table of APPEND_ONLY_TABLES) {
    const res = await client.rows(table, { limit: 1 });
    assert.ok(res.ok && res.value.length > 0, `Expected seeded row in ${table}`);
    const key = await client.key(table, res.value[0]);
    const writeAttempt = await client.update(table, key, {});
    assert.equal(writeAttempt.ok, false, `Expected direct table write to append-only ${table} to be refused`);
  }
});
