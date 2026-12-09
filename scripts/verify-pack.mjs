#!/usr/bin/env node
/**
 * Clean-machine packaging verification for Taksal (`scripts/verify-pack.mjs`).
 *
 * Wave 37:
 * 1. Runs `npm pack --pack-destination <tmp>` (leaves zero tarballs in repo root).
 * 2. Extracts the packed tarball into an isolated temp directory.
 * 3. Verifies required runtime/modular files are present and no dev/secret/DB files leaked.
 * 4. Runs the unpacked `bin/taksal.mjs` CLI (`--help`, `doctor --json`, `workflows --json`,
 *    `stats --json`, `status --json`) from outside the source tree against a fresh state dir.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const asJson = process.argv.includes('--json');

const REQUIRED_PACKED_FILES = [
  'package.json',
  'mistri.json',
  'app.ts',
  'commands.ts',
  'resources.ts',
  'views.ts',
  'dashboard.ts',
  'bin/taksal.mjs',
  'db/migrations/V1__create.sql',
  'routes/workflow-stream.route.ts',
  'server/commands/gitHistoryCommands.ts',
  'server/commands/intelligenceCommands.ts',
  'server/diagnostics.ts',
  'server/visualDiff.ts',
  'server/replayReport.ts',
  'server/analytics.ts',
  'pages/workbench.page.tsx',
  'pages/workbench/PrePrReviewCard.tsx',
  'pages/workbench/ClusterStudioTab.tsx',
  'pages/workbench/DiagnosticsStrip.tsx',
  'README.md',
];

const FORBIDDEN_PREFIXES = [
  '.git/',
  'node_modules/',
  'tests/',
  '.env',
];

const FORBIDDEN_EXTENSIONS = ['.sqlite', '.sqlite3', '.db', '.tgz'];

function walkFiles(dir, base = '') {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkFiles(join(dir, entry.name), rel));
    } else {
      out.push(rel);
    }
  }
  return out;
}

const workDir = join(tmpdir(), `taksal-pack-verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
mkdirSync(workDir, { recursive: true });

try {
  // 1. Pack into isolated temp dir
  const packOut = execFileSync('npm', ['pack', '--pack-destination', workDir], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const tarballName = packOut.split(/\r?\n/).filter(Boolean).pop();
  if (!tarballName || !tarballName.endsWith('.tgz')) {
    throw new Error(`Unexpected npm pack output: ${packOut}`);
  }
  const tarballPath = join(workDir, tarballName);
  if (!existsSync(tarballPath)) {
    throw new Error(`Packed tarball missing at ${tarballPath}`);
  }

  // 2. Extract tarball cleanly
  execFileSync('tar', ['-xzf', tarballPath, '-C', workDir], { stdio: 'pipe' });
  const unpackedDir = join(workDir, 'package');
  if (!existsSync(unpackedDir)) {
    throw new Error('Tarball did not extract a package/ directory');
  }

  // 3. Audit packaged files
  const packedFiles = walkFiles(unpackedDir);
  const packedSet = new Set(packedFiles);
  const missing = REQUIRED_PACKED_FILES.filter((rel) => !packedSet.has(rel));
  if (missing.length > 0) {
    throw new Error(`Missing required files in packed artifact: ${missing.join(', ')}`);
  }

  const leaked = packedFiles.filter((rel) => {
    if (FORBIDDEN_PREFIXES.some((p) => rel.startsWith(p))) return true;
    if (FORBIDDEN_EXTENSIONS.some((ext) => rel.endsWith(ext))) return true;
    return false;
  });
  if (leaked.length > 0) {
    throw new Error(`Forbidden files leaked into packed artifact: ${leaked.join(', ')}`);
  }

  // 4. Link node_modules into unpacked dir for clean offline smoke test (no network install)
  const repoNodeModules = join(repoRoot, 'node_modules');
  if (existsSync(repoNodeModules)) {
    symlinkSync(repoNodeModules, join(unpackedDir, 'node_modules'), 'dir');
  }

  // 5. Run packed CLI commands from an isolated outside directory with a fresh state dir
  const isolatedCwd = join(workDir, 'outside-cwd');
  const freshStateDir = join(workDir, 'state');
  mkdirSync(isolatedCwd, { recursive: true });
  mkdirSync(freshStateDir, { recursive: true });

  const binPath = join(unpackedDir, 'bin/taksal.mjs');
  const cliEnv = {
    ...process.env,
    TAKSAL_DB: join(freshStateDir, 'taksal.sqlite'),
    PAGER: 'cat',
  };

  const runCli = (args) =>
    execFileSync(process.execPath, [binPath, ...args], {
      cwd: isolatedCwd,
      env: cliEnv,
      encoding: 'utf8',
      timeout: 20_000,
    });

  const helpOut = runCli(['--help']);
  if (!helpOut.includes('taksal')) {
    throw new Error('Packed CLI --help output did not mention taksal');
  }

  const doctorJson = JSON.parse(runCli(['doctor', '--json']));
  if (!doctorJson || !Array.isArray(doctorJson.items) || doctorJson.items.length === 0) {
    throw new Error('Packed CLI doctor --json returned invalid payload');
  }

  const workflowsJson = JSON.parse(runCli(['workflows', '--json']));
  if (!Array.isArray(workflowsJson) || workflowsJson.length === 0) {
    throw new Error('Packed CLI workflows --json returned invalid payload');
  }

  const statusJson = JSON.parse(runCli(['status', '--json']));
  if (!statusJson || typeof statusJson.activeWorkspaces !== 'number') {
    throw new Error('Packed CLI status --json returned invalid payload');
  }

  const statsJson = JSON.parse(runCli(['stats', '--json']));
  if (!statsJson || typeof statsJson !== 'object' || !statsJson.report) {
    throw new Error('Packed CLI stats --json returned invalid payload');
  }

  const result = {
    ok: true,
    tarball: tarballName,
    fileCount: packedFiles.length,
    requiredVerified: REQUIRED_PACKED_FILES.length,
    verifiedCommands: ['--help', 'doctor --json', 'workflows --json', 'status --json', 'stats --json'],
    doctorItems: doctorJson.items.length,
    workflowTemplates: workflowsJson.length,
  };

  if (asJson) {
    console.log(JSON.stringify(result));
  } else {
    console.log(
      `[verify-pack] OK — ${result.tarball} (${result.fileCount} files, ${result.requiredVerified} required files verified, ${result.verifiedCommands.length} CLI smoke checks passed)`,
    );
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
