#!/usr/bin/env node
/**
 * Build a production prebuilt Mistri bundle into ./dist/ for fast startup (`npx taksal`).
 *
 * `mistri build` requires `--out` to sit outside the App directory so it isn't
 * re-read during typecheck/reload. This script builds to a clean temp directory,
 * verifies the build manifest + server bundle + client chunks, and copies them
 * atomically into ./dist/ (which is gitignored and included in the npm tarball).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = join(repoRoot, 'dist');
const mistriBin = join(repoRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'mistri.cmd' : 'mistri');

if (!existsSync(mistriBin)) {
  console.error('Error: mistri CLI not found in node_modules/.bin. Run "npm install" first.');
  process.exit(1);
}

const started = Date.now();
const tmpOut = join(tmpdir(), `taksal-dist-build-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

try {
  // Remove any previous build output first so mistri build never sees stale artifacts.
  rmSync(distDir, { recursive: true, force: true });

  // Ensure local SQLite schema exists so `mistri build` validates cleanly against taksal.db
  if (!existsSync(join(repoRoot, 'taksal.db'))) {
    console.log('[build] Initializing taksal.db schema for build validation...');
    execFileSync(mistriBin, ['migrate', 'up', '--app', '.', '--no-check'], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
  }

  console.log('[build] Running mistri build --app . ...');
  execFileSync(mistriBin, ['build', '--app', '.', '--out', tmpOut], {
    cwd: repoRoot,
    stdio: 'inherit',
  });

  const required = ['app.json', 'mistri-build.json', 'server/commands.mjs', 'server/jobs.mjs', 'components'];
  for (const rel of required) {
    if (!existsSync(join(tmpOut, rel))) {
      throw new Error(`Expected built artifact missing: ${rel}`);
    }
  }

  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });
  // Note: Mistri verifies every file listed in mistri-build.json (including .map sourcemaps)
  // at boot, so dist/ must be copied verbatim without post-build filtering.
  cpSync(tmpOut, distDir, { recursive: true });

  writeFileSync(
    join(distDir, 'build-meta.json'),
    JSON.stringify(
      {
        builtAt: new Date().toISOString(),
        nodeVersion: process.version,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`[build] Ready in dist/ (${elapsedSec}s). Launch prebuilt with: npm start`);
} finally {
  rmSync(tmpOut, { recursive: true, force: true });
}
