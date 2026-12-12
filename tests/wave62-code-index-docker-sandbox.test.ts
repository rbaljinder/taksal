/**
 * Wave 62 Regression Tests:
 * - Hybrid BM25 + Import-Graph Semantic Codebase Index (`.taksal/code-index.json`)
 * - Incremental mtime/size cache hits & CamelCase/snake_case splitting
 * - Exact Go-to-Definition, Hover Signature + JSDoc & reverse `importedBy` caller graph
 * - Hardened Docker Worktree Sandbox arg builder, validation & dry-run
 * - Headless CLI parity (`taksal index`, `taksal sandbox`)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildOrRefreshCodeIndex,
  resolveSymbolDefinition,
  searchCodebaseSemantic,
  tokenizeCodeText,
} from '../server/codeIndex.ts';
import {
  buildDockerSandboxArgs,
  probeDockerSandbox,
  runInDockerSandbox,
  sanitizeDockerImage,
} from '../server/dockerSandbox.ts';

function createFixtureRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w62-'));
  mkdirSync(join(dir, 'src'), { recursive: true });

  writeFileSync(
    join(dir, 'src/billing.ts'),
    `/**
 * Calculate prorated subscription refund for an invoice cycle.
 */
export function calculateProratedRefund(amountCents: number, daysRemaining: number): number {
  return Math.round((amountCents * daysRemaining) / 30);
}

export interface RefundReceipt {
  readonly amountCents: number;
  readonly currency: string;
}
`,
    'utf8',
  );

  writeFileSync(
    join(dir, 'src/checkout.ts'),
    `import { calculateProratedRefund, type RefundReceipt } from './billing.ts';

/** Execute customer cancellation and issue a prorated refund receipt. */
export function cancelSubscriptionCheckout(cents: number): RefundReceipt {
  return { amountCents: calculateProratedRefund(cents, 12), currency: 'USD' };
}
`,
    'utf8',
  );

  writeFileSync(
    join(dir, 'src/worker.py'),
    `# Run nightly reconciliation across payment ledgers.
def reconcile_payment_ledger(batch_id):
    return {"batch": batch_id, "ok": True}
`,
    'utf8',
  );

  return dir;
}

test('Wave 62.1: incremental .taksal/code-index.json build, caching, and BM25 + import-graph ranking', () => {
  const repo = createFixtureRepo();
  try {
    const tokens = tokenizeCodeText('calculateProratedRefund reconcile_payment_ledger');
    assert.ok(tokens.includes('prorated'));
    assert.ok(tokens.includes('refund'));
    assert.ok(tokens.includes('reconcile'));
    assert.ok(tokens.includes('ledger'));

    const first = buildOrRefreshCodeIndex(repo);
    assert.equal(first.stats.filesIndexed, 3);
    assert.equal(first.stats.reparsed, 3);
    assert.equal(first.stats.cachedHits, 0);
    assert.ok(first.stats.totalSymbols >= 4);
    assert.equal(first.stats.totalEdges, 1);
    assert.ok(existsSync(join(repo, '.taksal/code-index.json')));

    // Second run with unchanged mtime/size should hit cache for all 3 files
    const second = buildOrRefreshCodeIndex(repo);
    assert.equal(second.stats.cachedHits, 3);
    assert.equal(second.stats.reparsed, 0);

    // Conceptual semantic search should rank src/billing.ts #1 and expose importedBy=[src/checkout.ts]
    const search = searchCodebaseSemantic(repo, 'prorated subscription refund invoice');
    assert.ok(search.results.length >= 1);
    assert.equal(search.results[0]!.path, 'src/billing.ts');
    assert.ok(search.results[0]!.importedBy.includes('src/checkout.ts'));
    assert.ok(search.results[0]!.matchedSymbols.some((s) => s.name === 'calculateProratedRefund'));

    // Multi-language Python symbol search
    const pySearch = searchCodebaseSemantic(repo, 'reconcile payment ledger');
    assert.equal(pySearch.results[0]!.path, 'src/worker.py');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 62.2: Go-to-Definition resolves direct_import priority, hover signature, JSDoc, and callers', () => {
  const repo = createFixtureRepo();
  try {
    const def = resolveSymbolDefinition(repo, 'calculateProratedRefund', 'src/checkout.ts');
    assert.equal(def.definitions.length, 1);
    const hit = def.definitions[0]!;
    assert.equal(hit.path, 'src/billing.ts');
    assert.equal(hit.line, 4);
    assert.equal(hit.priority, 'direct_import');
    assert.equal(hit.exported, true);
    assert.match(hit.signature, /export function calculateProratedRefund/);
    assert.match(hit.doc ?? '', /prorated subscription refund/i);
    assert.deepEqual(hit.importedBy, ['src/checkout.ts']);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 62.3: Hardened Docker worktree sandbox arg builder, validation, probe & dry-run', async () => {
  const repo = createFixtureRepo();
  try {
    assert.equal(sanitizeDockerImage('node:22-alpine'), 'node:22-alpine');
    assert.throws(() => sanitizeDockerImage('--privileged'), /Invalid Docker image/);
    assert.throws(() => sanitizeDockerImage('bad image; rm -rf /'), /Invalid Docker image/);

    const built = buildDockerSandboxArgs({
      worktreePath: repo,
      command: 'npm test',
      image: 'node:22-alpine',
      networkMode: 'none',
      memoryMb: 512,
      cpus: 1.5,
    });
    assert.equal(built.image, 'node:22-alpine');
    assert.ok(built.args.includes('--cap-drop=ALL'));
    assert.ok(built.args.includes('--security-opt=no-new-privileges'));
    assert.ok(built.args.includes('--network=none'));
    assert.ok(built.args.includes('--memory=512m'));
    assert.ok(built.args.includes('--cpus=1.5'));
    assert.ok(built.args.includes(`${resolve(repo)}:/workspace:rw`));

    const dry = await runInDockerSandbox({
      worktreePath: repo,
      command: 'node --version',
      dryRun: true,
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.match(dry.stdout, /docker run --rm --init --cap-drop=ALL/);

    const probe = probeDockerSandbox();
    assert.equal(typeof probe.dockerInstalled, 'boolean');
    assert.equal(typeof probe.daemonReachable, 'boolean');
    assert.equal(probe.defaultImage, 'node:22-alpine');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('Wave 62.4: taksal index & taksal sandbox headless CLI --json parity', () => {
  const repo = createFixtureRepo();
  const binPath = resolve('bin/taksal.mjs');
  try {
    const statsRaw = execFileSync(process.execPath, [binPath, 'index', 'stats', '--json'], {
      cwd: repo,
      encoding: 'utf8',
    });
    const stats = JSON.parse(statsRaw) as { filesIndexed: number; totalSymbols: number };
    assert.equal(stats.filesIndexed, 3);
    assert.ok(stats.totalSymbols >= 4);

    const searchRaw = execFileSync(
      process.execPath,
      [binPath, 'index', 'search', 'prorated refund', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const searchOut = JSON.parse(searchRaw) as { results: { path: string }[] };
    assert.equal(searchOut.results[0]?.path, 'src/billing.ts');

    const defRaw = execFileSync(
      process.execPath,
      [binPath, 'index', 'def', 'calculateProratedRefund', '--from', 'src/checkout.ts', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const defOut = JSON.parse(defRaw) as { definitions: { path: string; priority: string }[] };
    assert.equal(defOut.definitions[0]?.path, 'src/billing.ts');
    assert.equal(defOut.definitions[0]?.priority, 'direct_import');

    const sandboxRaw = execFileSync(
      process.execPath,
      [binPath, 'sandbox', 'run', 'echo ok', '--dry-run', '--json'],
      { cwd: repo, encoding: 'utf8' },
    );
    const sandboxOut = JSON.parse(sandboxRaw) as { ok: boolean; dryRun: boolean; args: string[] };
    assert.equal(sandboxOut.ok, true);
    assert.equal(sandboxOut.dryRun, true);
    assert.ok(sandboxOut.args.includes('--cap-drop=ALL'));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
