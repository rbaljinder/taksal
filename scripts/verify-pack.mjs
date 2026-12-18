#!/usr/bin/env node
/**
 * Clean-machine packaging verification for Taksal (`scripts/verify-pack.mjs`).
 *
 * 1. Runs `npm pack --pack-destination <tmp>` (leaves zero tarballs in repo root).
 * 2. Extracts the packed tarball into an isolated temp directory.
 * 3. Verifies required runtime/modular files are present and no dev/secret/DB files leaked.
 * 4. Runs the unpacked `bin/taksal.mjs` CLI (`--help`, `doctor --json`, `workflows --json`,
 *    `status --json`, `stats --json`) from outside the source tree against a fresh DB path.
 * 5. With `--prebuilt` (or whenever `dist/mistri-build.json` is packed), verifies the prebuilt
 *    bundle is included AND boots the unpacked `bin/taksal.mjs start` from outside the repo
 *    until `HTTP 200` on an ephemeral port!
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const asJson = process.argv.includes('--json');
const requirePrebuilt = process.argv.includes('--prebuilt');

const REQUIRED_PACKED_FILES = [
  'LICENSE',
  'package.json',
  'mistri.json',
  'app.ts',
  'commands.ts',
  'jobs.ts',
  'resources.ts',
  'views.ts',
  'dashboard.ts',
  'bin/taksal.mjs',
  'db/schema.sql',
  'db/migrations/V1__create.sql',
  'db/migrations/V2__github_pr_head.sql',
  'db/migrations/V3__query_indexes.sql',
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

const PREBUILT_REQUIRED_FILES = [
  'dist/app.json',
  'dist/mistri-build.json',
  'dist/server/commands.mjs',
  'dist/server/jobs.mjs',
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

async function getFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', rejectPort);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4195;
      srv.close(() => resolvePort(port));
    });
  });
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

  const hasPrebuilt = packedSet.has('dist/mistri-build.json');
  if (requirePrebuilt || hasPrebuilt) {
    const missingPrebuilt = PREBUILT_REQUIRED_FILES.filter((rel) => !packedSet.has(rel));
    if (missingPrebuilt.length > 0) {
      throw new Error(`Missing prebuilt dist/ files in packed artifact: ${missingPrebuilt.join(', ')}`);
    }
    const componentChunks = packedFiles.filter((f) => f.startsWith('dist/components/'));
    if (componentChunks.length === 0) {
      throw new Error('Prebuilt dist/components/ has no bundled assets');
    }
    const workbenchEntry = componentChunks.find((f) => /^dist\/components\/page-workbench-[^/]+\.js$/.test(f));
    if (workbenchEntry) {
      const entryBytes = statSync(join(unpackedDir, workbenchEntry)).size;
      const budgetBytes = Math.round(2.6 * 1024 * 1024);
      if (entryBytes > budgetBytes) {
        throw new Error(`Workbench entry bundle exceeded budget: ${(entryBytes / (1024 * 1024)).toFixed(2)} MB > 2.60 MB (${workbenchEntry})`);
      }
    }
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

  // 5. Run packed CLI commands from an isolated outside directory with a fresh DB path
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

  // 6. If prebuilt dist/ is packed, boot the unpacked server from outside-cwd and verify HTTP 200!
  let prebuiltBootMs = null;
  if (requirePrebuilt || hasPrebuilt) {
    const port = await getFreePort();
    const t0 = performance.now();
    const srv = spawn(process.execPath, [binPath, 'start', '--port', String(port), '--no-open'], {
      cwd: isolatedCwd,
      env: cliEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    srv.stdout.on('data', (d) => { logs += d.toString(); });
    srv.stderr.on('data', (d) => { logs += d.toString(); });
    try {
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        if (srv.exitCode !== null) {
          throw new Error(`Packed prebuilt server exited early (${srv.exitCode}):\n${logs.slice(-800)}`);
        }
        try {
          const res = await fetch(`http://127.0.0.1:${port}/`);
          if (res.ok) {
            prebuiltBootMs = Math.round(performance.now() - t0);
            break;
          }
        } catch {
          // still starting
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      if (prebuiltBootMs === null) {
        throw new Error(`Packed prebuilt server did not answer HTTP 200 within 25s:\n${logs.slice(-800)}`);
      }
      if (!logs.includes('(prebuilt)')) {
        throw new Error(`Expected packed server to launch in prebuilt mode, logs:\n${logs.slice(-400)}`);
      }

      // Verify Mistri native PWA endpoints served from the prebuilt artifact
      const manRes = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
      if (!manRes.ok || !(manRes.headers.get('content-type') || '').includes('manifest+json')) {
        throw new Error(`PWA manifest endpoint invalid: HTTP ${manRes.status} (${manRes.headers.get('content-type')})`);
      }
      const manJson = await manRes.json();
      if (manJson.display !== 'standalone' || !Array.isArray(manJson.icons) || manJson.icons.length < 2) {
        throw new Error('PWA manifest payload missing standalone display or icons');
      }

      const swRes = await fetch(`http://127.0.0.1:${port}/sw.js`);
      if (!swRes.ok || !(swRes.headers.get('content-type') || '').includes('javascript')) {
        throw new Error(`PWA service worker endpoint invalid: HTTP ${swRes.status}`);
      }

      const regRes = await fetch(`http://127.0.0.1:${port}/pwa/register.js`);
      if (!regRes.ok) {
        throw new Error(`PWA register script invalid: HTTP ${regRes.status}`);
      }

      const iconRes = await fetch(`http://127.0.0.1:${port}/pwa/icon-192.png`);
      if (!iconRes.ok || !(iconRes.headers.get('content-type') || '').includes('image/png')) {
        throw new Error(`PWA 192px PNG icon invalid: HTTP ${iconRes.status}`);
      }
    } finally {
      srv.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  const result = {
    ok: true,
    tarball: tarballName,
    fileCount: packedFiles.length,
    requiredVerified: REQUIRED_PACKED_FILES.length,
    prebuilt: hasPrebuilt,
    prebuiltBootMs,
    verifiedCommands: ['--help', 'doctor --json', 'workflows --json', 'status --json', 'stats --json'],
    doctorItems: doctorJson.items.length,
    workflowTemplates: workflowsJson.length,
  };

  if (asJson) {
    console.log(JSON.stringify(result));
  } else {
    console.log(
      `[verify-pack] OK — ${result.tarball} (${result.fileCount} files, ${result.requiredVerified} required files verified, ${result.verifiedCommands.length} CLI smoke checks passed${prebuiltBootMs !== null ? `, prebuilt HTTP 200 in ${prebuiltBootMs}ms` : ''})`,
    );
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
