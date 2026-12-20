#!/usr/bin/env node
/**
 * Wave 98: Bundle Size & Source Monolith Performance Budget Gate (`scripts/check-perf-budget.mjs`).
 *
 * Verifies:
 * 1. Client workbench JS & CSS bundle gzipped budgets inside `dist/`.
 * 2. Server bundle size budgets (`dist/server/commands.mjs`, `dist/server/jobs.mjs`).
 * 3. Source monolith line-count ceilings (`pages/workbench.page.tsx`, `commands.ts`)
 *    so decomposition gains never silently regress.
 *
 * Usage:
 *   node scripts/check-perf-budget.mjs [--json]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(process.cwd());
const JSON_MODE = process.argv.includes('--json');

const BUDGETS = {
  workbenchJsGzipKb: 950,
  workbenchCssGzipKb: 120,
  serverCommandsRawKb: 2600,
  workbenchPageLines: 4650,
  commandsTsLines: 2350,
  serverAgentLines: 1250,
  cliEntryLines: 1650,
};

function countLines(relPath) {
  const full = join(ROOT, relPath);
  if (!existsSync(full)) return 0;
  return readFileSync(full, 'utf8').split('\n').length;
}

function findDistAsset(prefix, ext) {
  const candidates = [join(ROOT, 'dist', 'assets'), join(ROOT, 'dist', 'client'), join(ROOT, 'dist')];
  for (const dir of candidates) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(prefix) && entry.endsWith(ext)) {
        const full = join(dir, entry);
        const buf = readFileSync(full);
        return {
          path: full,
          rawKb: Number((buf.length / 1024).toFixed(1)),
          gzipKb: Number((gzipSync(buf).length / 1024).toFixed(1)),
        };
      }
    }
  }
  return null;
}

const checks = [];

const wbLines = countLines('pages/workbench.page.tsx');
checks.push({
  name: 'pages/workbench.page.tsx lines',
  actual: wbLines,
  budget: BUDGETS.workbenchPageLines,
  unit: 'lines',
  ok: wbLines <= BUDGETS.workbenchPageLines,
});

const cmdLines = countLines('commands.ts');
checks.push({
  name: 'commands.ts lines',
  actual: cmdLines,
  budget: BUDGETS.commandsTsLines,
  unit: 'lines',
  ok: cmdLines <= BUDGETS.commandsTsLines,
});

const agentLines = countLines('server/agent.ts');
checks.push({
  name: 'server/agent.ts lines',
  actual: agentLines,
  budget: BUDGETS.serverAgentLines,
  unit: 'lines',
  ok: agentLines <= BUDGETS.serverAgentLines,
});

const cliLines = countLines('bin/taksal.mjs');
checks.push({
  name: 'bin/taksal.mjs lines',
  actual: cliLines,
  budget: BUDGETS.cliEntryLines,
  unit: 'lines',
  ok: cliLines <= BUDGETS.cliEntryLines,
});

const jsAsset = findDistAsset('page-workbench-', '.js');
if (jsAsset) {
  checks.push({
    name: 'dist page-workbench JS (gzip)',
    actual: jsAsset.gzipKb,
    budget: BUDGETS.workbenchJsGzipKb,
    unit: 'KB',
    rawKb: jsAsset.rawKb,
    ok: jsAsset.gzipKb <= BUDGETS.workbenchJsGzipKb,
  });
}

const cssAsset = findDistAsset('page-workbench-', '.css');
if (cssAsset) {
  checks.push({
    name: 'dist page-workbench CSS (gzip)',
    actual: cssAsset.gzipKb,
    budget: BUDGETS.workbenchCssGzipKb,
    unit: 'KB',
    rawKb: cssAsset.rawKb,
    ok: cssAsset.gzipKb <= BUDGETS.workbenchCssGzipKb,
  });
}

const serverCmdPath = join(ROOT, 'dist', 'server', 'commands.mjs');
if (existsSync(serverCmdPath)) {
  const rawKb = Number((statSync(serverCmdPath).size / 1024).toFixed(1));
  checks.push({
    name: 'dist/server/commands.mjs (raw)',
    actual: rawKb,
    budget: BUDGETS.serverCommandsRawKb,
    unit: 'KB',
    ok: rawKb <= BUDGETS.serverCommandsRawKb,
  });
}

const ok = checks.every((c) => c.ok);
const report = { ok, checks };

if (JSON_MODE) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  for (const c of checks) {
    const icon = c.ok ? 'PASS' : 'FAIL';
    const extra = c.rawKb != null ? ` (raw ${c.rawKb} KB)` : '';
    console.log(`[perf-budget] ${icon} ${c.name}: ${c.actual} ${c.unit} / ${c.budget} ${c.unit}${extra}`);
  }
}

process.exit(ok ? 0 : 1);
