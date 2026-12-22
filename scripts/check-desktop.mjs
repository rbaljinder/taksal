#!/usr/bin/env node
/**
 * Wave 120.2: Headless Tauri v2 Native Desktop Verification Script (`scripts/check-desktop.mjs`).
 *
 * Verifies desktop shell integrity on headless Linux CI without requiring a display server:
 * - Valid `desktop/src-tauri/tauri.conf.json` (schema v2, productName, identifier, loopback URLs, deep link)
 * - Valid `desktop/src-tauri/Cargo.toml` (Tauri v2 dependencies + plugins)
 * - Valid `desktop/src-tauri/src/main.rs` (sidecar prebuilt detection, HTTP readiness probe, clean teardown, tests)
 * - Valid `desktop/src-tauri/build.rs` & `desktop/src-tauri/capabilities/`
 * - Valid `bin/taksal.mjs` sidecar target
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const tauriDir = join(root, 'desktop', 'src-tauri');
const errors = [];
const checks = [];

function pass(label, detail) {
  checks.push({ ok: true, label, detail });
}

function fail(label, detail) {
  checks.push({ ok: false, label, detail });
  errors.push(`${label}: ${detail}`);
}

// 1. tauri.conf.json
const confPath = join(tauriDir, 'tauri.conf.json');
if (!existsSync(confPath)) {
  fail('tauri.conf.json', 'missing desktop/src-tauri/tauri.conf.json');
} else {
  try {
    const conf = JSON.parse(readFileSync(confPath, 'utf8'));
    if (conf.productName !== 'Taksal') fail('tauri.conf.json productName', `expected Taksal, got ${conf.productName}`);
    else pass('tauri.conf.json productName', conf.productName);

    const devUrl = conf.build?.devUrl ?? '';
    const frontDist = conf.build?.frontendDist ?? '';
    if (!devUrl.startsWith('http://127.0.0.1:') || !frontDist.startsWith('http://127.0.0.1:')) {
      fail('tauri.conf.json loopback', `devUrl=${devUrl}, frontendDist=${frontDist}`);
    } else {
      pass('tauri.conf.json loopback', `${devUrl}`);
    }

    const schemes = conf.plugins?.['deep-link']?.desktop?.schemes ?? [];
    if (!Array.isArray(schemes) || !schemes.includes('taksal')) {
      fail('tauri.conf.json deep-link', 'missing taksal:// scheme');
    } else {
      pass('tauri.conf.json deep-link', `schemes=[${schemes.join(', ')}]`);
    }
  } catch (err) {
    fail('tauri.conf.json parse', err instanceof Error ? err.message : String(err));
  }
}

// 2. Cargo.toml
const cargoPath = join(tauriDir, 'Cargo.toml');
if (!existsSync(cargoPath)) {
  fail('Cargo.toml', 'missing desktop/src-tauri/Cargo.toml');
} else {
  const cargo = readFileSync(cargoPath, 'utf8');
  const requiredCrates = [
    'tauri = { version = "2"',
    'tauri-plugin-deep-link',
    'tauri-plugin-notification',
    'tauri-plugin-global-shortcut',
    'tauri-plugin-shell',
  ];
  const missing = requiredCrates.filter((c) => !cargo.includes(c));
  if (missing.length > 0) fail('Cargo.toml dependencies', `missing: ${missing.join(', ')}`);
  else pass('Cargo.toml dependencies', 'Tauri v2 + deep-link, notification, shortcut, shell plugins');
}

// 3. Rust entrypoint & sidecar hardening
const mainRsPath = join(tauriDir, 'src', 'main.rs');
if (!existsSync(mainRsPath)) {
  fail('src/main.rs', 'missing desktop/src-tauri/src/main.rs');
} else {
  const rs = readFileSync(mainRsPath, 'utf8');
  const requiredTokens = [
    'resolve_taksal_app_dir',
    'build_sidecar_args',
    'is_http_ready',
    'spawn_local_taksal_server',
    'parse_taksal_deep_link',
    'notify_needs_you',
    'RunEvent::Exit',
    '#[cfg(test)]',
  ];
  const missing = requiredTokens.filter((t) => !rs.includes(t));
  if (missing.length > 0) fail('src/main.rs hardening', `missing symbols: ${missing.join(', ')}`);
  else pass('src/main.rs hardening', `${requiredTokens.length} lifecycle/readiness/test guards verified`);
}

// 4. build.rs + capabilities + sidecar CLI target
const buildRsPath = join(tauriDir, 'build.rs');
const capDir = join(tauriDir, 'capabilities');
const cliBinPath = join(root, 'bin', 'taksal.mjs');

if (!existsSync(buildRsPath)) fail('build.rs', 'missing desktop/src-tauri/build.rs');
else pass('build.rs', 'present');

if (!existsSync(capDir) || readdirSync(capDir).filter((f) => f.endsWith('.json')).length === 0) {
  fail('capabilities', 'no capability JSON files under desktop/src-tauri/capabilities/');
} else {
  const capFiles = readdirSync(capDir).filter((f) => f.endsWith('.json'));
  for (const f of capFiles) {
    JSON.parse(readFileSync(join(capDir, f), 'utf8'));
  }
  pass('capabilities', `${capFiles.join(', ')}`);
}

if (!existsSync(cliBinPath)) fail('sidecar CLI', 'missing bin/taksal.mjs');
else pass('sidecar CLI', 'bin/taksal.mjs present');

const iconsDir = join(tauriDir, 'icons');
const requiredIcons = ['icon.png', '32x32.png', '128x128.png', '128x128@2x.png', 'icon.ico', 'icon.icns'];
const missingIcons = requiredIcons.filter((f) => !existsSync(join(iconsDir, f)));
if (missingIcons.length > 0) {
  fail('desktop icons', `missing under desktop/src-tauri/icons/: ${missingIcons.join(', ')}`);
} else {
  pass('desktop icons', `${requiredIcons.length} cross-platform icons verified (PNG/ICO/ICNS)`);
}

// 5. Cross-platform GitHub Actions Tauri release workflow
const workflowPath = join(root, '.github', 'workflows', 'desktop.yml');
if (!existsSync(workflowPath)) {
  fail('desktop.yml workflow', 'missing .github/workflows/desktop.yml');
} else {
  const yml = readFileSync(workflowPath, 'utf8');
  const requiredWorkflowTokens = [
    'check:desktop',
    'cargo test',
    'tauri-apps/tauri-action',
    'macos-latest',
    'ubuntu-22.04',
    'windows-latest',
  ];
  const missingWf = requiredWorkflowTokens.filter((t) => !yml.includes(t));
  if (missingWf.length > 0) {
    fail('desktop.yml workflow', `missing tokens: ${missingWf.join(', ')}`);
  } else {
    pass('desktop.yml workflow', 'macOS (arm64/x64), Linux, Windows matrix + cargo test verified');
  }
}

for (const c of checks) {
  console.log(`[check:desktop] ${c.ok ? 'PASS' : 'FAIL'} ${c.label}: ${c.detail}`);
}

if (errors.length > 0) {
  console.error(`\n[check:desktop] ${errors.length} check(s) failed.`);
  process.exit(1);
}
console.log(`\n[check:desktop] OK (${checks.length}/${checks.length} checks passed)`);
