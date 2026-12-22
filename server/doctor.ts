/**
 * Taksal Environment & Provider Doctor (`server/doctor.ts`).
 *
 * Inspects local AI credentials (presence-only — NEVER reads or returns raw secret values),
 * external ACP CLI workers (`claude-agent-acp`, `codex-acp`, `gemini`), and local dev toolchain
 * (`git`, `gh` auth, `rg`, `docker`, optional `playwright`) so first-time users see in 1 click
 * what is ready and exact copyable setup commands for anything missing.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createPermissionBroker } from '@mistriwork/mistri/agents';
import { openWorktreeSandbox } from './worktree.ts';
import { createAcpRuntimeForKind, redactSecrets, resolveAcpBinaryAvailability } from './agent.ts';
import { listDurableAcpSessions } from './acpSessionStore.ts';
import { probeDockerSandbox } from './dockerSandbox.ts';
import { probeOsSandbox } from './osSandbox.ts';
import { loadOptionalPlaywright } from './processes.ts';

const execFileAsync = promisify(execFile);

export type DoctorCategory = 'ai_providers' | 'acp_workers' | 'toolchain';
export type DoctorStatus = 'ready' | 'missing' | 'warning';

export interface DoctorCheckItem {
  readonly id: string;
  readonly name: string;
  readonly category: DoctorCategory;
  readonly status: DoctorStatus;
  readonly detail: string;
  readonly connection?: CodexConnection;
  readonly setupCommand?: string;
}

export interface EnvironmentDoctorReport {
  readonly checkedAt: string;
  readonly nodeVersion: string;
  readonly platform: string;
  readonly readyCount: number;
  readonly totalCount: number;
  readonly canRunLiveAi: boolean;
  readonly items: readonly DoctorCheckItem[];
  readonly summary: string;
  readonly deployReadiness?: {
    readonly readyCount: number;
    readonly totalCount: number;
    readonly checks: readonly DeployReadinessCheck[];
  };
}

/** Zero-secret presence check for local CLI login credentials (never reads file or env contents). */
export function detectLocalCliAuth(kind: 'acp_claude' | 'acp_codex' | 'acp_gemini'): {
  readonly signedIn: boolean;
  readonly source: string | null;
} {
  const home = homedir();
  if (kind === 'acp_claude') {
    if (process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim() || process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim()) {
      return { signedIn: true, source: 'env token/key' };
    }
    const cfgDir = process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, '.claude');
    if (existsSync(join(cfgDir, '.credentials.json')) || existsSync(join(home, '.claude.json'))) {
      return { signedIn: true, source: 'Claude CLI login' };
    }
    return { signedIn: false, source: null };
  }
  if (kind === 'acp_codex') {
    if (process.env.OPENAI_API_KEY?.trim()) {
      return { signedIn: true, source: 'OPENAI_API_KEY' };
    }
    const codexHome = process.env.CODEX_HOME?.trim() || join(home, '.codex');
    if (existsSync(join(codexHome, 'auth.json'))) {
      return { signedIn: true, source: 'Codex CLI login' };
    }
    return { signedIn: false, source: null };
  }
  if (process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()) {
    return { signedIn: true, source: 'GEMINI_API_KEY' };
  }
  if (existsSync(join(home, '.gemini', 'oauth_creds.json')) || existsSync(join(home, '.gemini', 'google_accounts.json'))) {
    return { signedIn: true, source: 'Google CLI login' };
  }
  return { signedIn: false, source: null };
}

async function probeBinaryVersion(
  cmd: string,
  args: readonly string[] = ['--version'],
  timeoutMs = 2500,
): Promise<{ readonly available: boolean; readonly version: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, [...args], { timeout: timeoutMs, maxBuffer: 64 * 1024 });
    const firstLine = `${stdout ?? ''}\n${stderr ?? ''}`
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean);
    return { available: true, version: (firstLine ?? 'installed').slice(0, 80) };
  } catch {
    return { available: false, version: '' };
  }
}

async function checkGhAuthStatus(): Promise<{ readonly authenticated: boolean; readonly detail: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('gh', ['auth', 'status'], { timeout: 3000, maxBuffer: 64 * 1024 });
    const combined = `${stdout ?? ''}\n${stderr ?? ''}`;
    const userMatch = /Logged in to github\.com account\s+([A-Za-z0-9_.-]+)/i.exec(combined);
    return {
      authenticated: true,
      detail: userMatch ? `Authenticated as @${userMatch[1]}` : 'Authenticated with GitHub CLI',
    };
  } catch {
    return {
      authenticated: false,
      detail: 'Installed, not signed in (run `gh auth login`)',
    };
  }
}

type CodexConnection = 'unverified' | 'verified' | 'sign-in' | 'timeout' | 'failed';

// A successful ACP initialize/newSession does not prove the next turn is authorized.
// Never pass a task prompt, checkout, Self-MCP tools or raw provider errors into this check.
export async function testCodexConnection(factory = createAcpRuntimeForKind): Promise<CodexConnection> {
  const cwd = await mkdtemp(join(tmpdir(), 'taksal-check-'));
  const signal = AbortSignal.timeout(20_000);
  let runtime: ReturnType<typeof factory> | undefined;
  try {
    runtime = factory('acp_codex', cwd, { injectSelfMcp: false });
    const answer = await runtime.prompt('Reply with exactly TAKSAL_OK. Do not use tools or read files.', {
      cwd, signal,
      principal: { accountId: 'setup', roles: [] },
      permissions: createPermissionBroker({ mode: 'plan', confirmDestructiveInAuto: true }),
      sandbox: openWorktreeSandbox(cwd),
      emit: () => {},
    });
    if (signal.aborted) return 'timeout';
    return answer.text.trim() === 'TAKSAL_OK' ? 'verified' : 'failed';
  } catch (error) {
    if (signal.aborted) return 'timeout';
    return /authentication|sign[ -]?in|login|unauthorized|401|api key/i.test(String(error)) ? 'sign-in' : 'failed';
  } finally {
    try { await runtime?.close?.(); }
    finally { await rm(cwd, { recursive: true, force: true }); }
  }
}

// Passive checks only inspect credential presence. A test prompt requires explicit opt-in.
export async function runEnvironmentDoctor(opts?: {
  readonly extraEnvVars?: readonly string[];
  readonly testCodex?: boolean;
  readonly cwd?: string;
}): Promise<EnvironmentDoctorReport> {
  const items: DoctorCheckItem[] = [];

  // 1. LLM API keys (presence-only, zero-secret)
  const coreKeys: Array<{ id: string; name: string; envVar: string; exportHint: string }> = [
    {
      id: 'env_anthropic',
      name: 'Anthropic (Claude)',
      envVar: 'ANTHROPIC_API_KEY',
      exportHint: 'export ANTHROPIC_API_KEY="sk-ant-..."',
    },
    {
      id: 'env_openai',
      name: 'OpenAI (GPT / Codex)',
      envVar: 'OPENAI_API_KEY',
      exportHint: 'export OPENAI_API_KEY="sk-..."',
    },
    {
      id: 'env_gemini',
      name: 'Google Gemini',
      envVar: 'GEMINI_API_KEY',
      exportHint: 'export GEMINI_API_KEY="AIza..."',
    },
  ];

  const seenEnv = new Set<string>();
  let anyApiKeyReady = false;
  for (const k of coreKeys) {
    seenEnv.add(k.envVar);
    const present = Boolean(process.env[k.envVar]?.trim());
    if (present) anyApiKeyReady = true;
    items.push({
      id: k.id,
      name: k.name,
      category: 'ai_providers',
      status: present ? 'ready' : 'missing',
      detail: present ? `${k.envVar} detected in environment` : `${k.envVar} not set`,
      ...(present ? {} : { setupCommand: k.exportHint }),
    });
  }

  for (const extraRaw of opts?.extraEnvVars ?? []) {
    const envVar = extraRaw.trim();
    if (!envVar || seenEnv.has(envVar) || !/^[A-Z0-9_]{3,64}$/.test(envVar)) continue;
    seenEnv.add(envVar);
    const present = Boolean(process.env[envVar]?.trim());
    if (present) anyApiKeyReady = true;
    items.push({
      id: `env_${envVar.toLowerCase()}`,
      name: `Custom Provider (${envVar})`,
      category: 'ai_providers',
      status: present ? 'ready' : 'missing',
      detail: present ? `${envVar} detected in environment` : `${envVar} not set`,
      ...(present ? {} : { setupCommand: `export ${envVar}="..."` }),
    });
  }

  // 2. External / Bundled ACP CLI workers (via bundled node_modules/.bin + PATH guard + local auth probe)
  const acpWorkers: Array<{
    id: string;
    name: string;
    kind: 'acp_claude' | 'acp_codex' | 'acp_gemini';
    loginCommand: string;
  }> = [
    {
      id: 'acp_claude',
      name: 'Claude Code ACP Harness',
      kind: 'acp_claude',
      loginCommand: 'claude login',
    },
    {
      id: 'acp_codex',
      name: 'OpenAI Codex ACP Harness',
      kind: 'acp_codex',
      loginCommand: 'codex login',
    },
    {
      id: 'acp_gemini',
      name: 'Gemini CLI ACP Harness',
      kind: 'acp_gemini',
      loginCommand: 'npx gemini',
    },
  ];
  let anyAcpReady = false;
  for (const w of acpWorkers) {
    const check = resolveAcpBinaryAvailability(w.kind);
    const auth = detectLocalCliAuth(w.kind);
    if (w.kind === 'acp_codex' && check.available) {
      const connection = opts?.testCodex ? await testCodexConnection() : auth.signedIn ? 'unverified' : 'sign-in';
      const details = {
        verified: 'Codex ACP returned the expected test reply.',
        unverified: `${auth.source} detected. Test Codex to verify the connection.`,
        'sign-in': opts?.testCodex ? 'Codex ACP rejected the test prompt. Sign in again and retest.' : 'Sign in to Codex, then test the connection.',
        timeout: 'Codex ACP timed out. Check your connection and retry.',
        failed: 'Codex ACP did not return the expected reply. Check the CLI and retry.',
      };
      if (connection === 'verified') anyAcpReady = true;
      items.push({
        id: w.id, name: w.name, category: 'acp_workers', connection,
        status: connection === 'verified' ? 'ready' : 'warning', detail: details[connection],
        ...(connection === 'sign-in' ? { setupCommand: w.loginCommand } : {}),
      });
      continue;
    }
    if (check.available && auth.signedIn) anyAcpReady = true;
    const locationLabel = check.bundled ? `Bundled (\`${check.binary}\`)` : `Found \`${check.binary}\` on PATH`;
    items.push({
      id: w.id,
      name: w.name,
      category: 'acp_workers',
      status: !check.available ? 'missing' : auth.signedIn ? 'ready' : 'warning',
      detail: !check.available
        ? `\`${check.binary}\` not found — run \`npm install\` or install globally`
        : auth.signedIn
          ? `${locationLabel} · authenticated via ${auth.source}`
          : `${locationLabel} · sign in once (\`${w.loginCommand}\`) or export API key`,
      ...(!check.available
        ? { setupCommand: check.installHint }
        : auth.signedIn
          ? {}
          : { setupCommand: w.loginCommand }),
    });
  }

  // 3. Local developer & IDE toolchain
  const [gitProbe, ghProbe, rgProbe, dockerProbe, pwMod] = await Promise.all([
    probeBinaryVersion('git', ['--version']),
    probeBinaryVersion('gh', ['--version']),
    probeBinaryVersion('rg', ['--version']),
    probeBinaryVersion('docker', ['--version']),
    loadOptionalPlaywright(),
  ]);

  items.push({
    id: 'tool_git',
    name: 'Git (Worktree Sandbox)',
    category: 'toolchain',
    status: gitProbe.available ? 'ready' : 'missing',
    detail: gitProbe.available ? gitProbe.version : 'git CLI not found on PATH',
    ...(gitProbe.available ? {} : { setupCommand: 'brew install git' }),
  });

  if (ghProbe.available) {
    const auth = await checkGhAuthStatus();
    items.push({
      id: 'tool_gh',
      name: 'GitHub CLI (`gh`)',
      category: 'toolchain',
      status: auth.authenticated ? 'ready' : 'warning',
      detail: auth.detail,
      ...(auth.authenticated ? {} : { setupCommand: 'gh auth login' }),
    });
  } else {
    items.push({
      id: 'tool_gh',
      name: 'GitHub CLI (`gh`)',
      category: 'toolchain',
      status: 'missing',
      detail: 'Needed for live PR sync, reviews, and Actions logs',
      setupCommand: 'brew install gh && gh auth login',
    });
  }

  items.push({
    id: 'tool_rg',
    name: 'Ripgrep (`rg`)',
    category: 'toolchain',
    status: rgProbe.available ? 'ready' : 'warning',
    detail: rgProbe.available ? rgProbe.version : 'Not installed (JS fallback active for code search)',
    ...(rgProbe.available ? {} : { setupCommand: 'brew install ripgrep' }),
  });

  const osSandboxProbe = probeOsSandbox();
  items.push({
    id: 'tool_os_sandbox',
    name: `OS Sandbox (${osSandboxProbe.engine === 'sandbox-exec' ? 'macOS Seatbelt' : osSandboxProbe.engine === 'bwrap' ? 'Linux Bubblewrap' : 'Zero-Docker'})`,
    category: 'toolchain',
    status: osSandboxProbe.available ? 'ready' : 'warning',
    detail: osSandboxProbe.note,
    ...(osSandboxProbe.available
      ? {}
      : { setupCommand: process.platform === 'linux' ? 'sudo apt-get install -y bubblewrap' : 'xcode-select --install' }),
  });

  items.push({
    id: 'tool_docker',
    name: 'Docker / Compose',
    category: 'toolchain',
    status: dockerProbe.available ? 'ready' : 'warning',
    detail: dockerProbe.available ? dockerProbe.version : 'Optional — enables isolated worktree container tracking',
    ...(dockerProbe.available ? {} : { setupCommand: 'brew install --cask docker' }),
  });

  items.push({
    id: 'tool_playwright',
    name: 'Playwright (Visual QA)',
    category: 'toolchain',
    status: pwMod ? 'ready' : 'warning',
    detail: pwMod
      ? 'Playwright runtime loaded (interactive preview & 3-viewport screenshots ready)'
      : 'Optional — enables live SPA click/scroll preview & multi-viewport PNG captures',
    ...(pwMod ? {} : { setupCommand: 'npm install --no-save playwright && npx playwright install chromium' }),
  });

  const deployReadiness = await probeDeployReadiness(opts?.cwd ?? process.cwd());
  const readyCount = items.filter((i) => i.status === 'ready').length;
  const canRunLiveAi = anyApiKeyReady || anyAcpReady;
  const summary = canRunLiveAi
    ? `Environment ready (${readyCount}/${items.length} checks ready · Live AI enabled).`
    : `Offline demo mode (${readyCount}/${items.length} checks ready · set 1 API key or install an ACP CLI for live AI).`;

  return {
    checkedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: `${process.platform}/${process.arch}`,
    readyCount,
    totalCount: items.length,
    canRunLiveAi,
    items,
    summary,
    deployReadiness,
  };
}

export type CliSignInTarget = 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'tool_gh';

export interface CliSignInResult {
  readonly ok: boolean;
  readonly launched: boolean;
  readonly target: CliSignInTarget;
  readonly command: string;
  readonly message: string;
}

const SIGN_IN_SPECS: Record<CliSignInTarget, { readonly label: string; readonly command: string }> = {
  acp_claude: { label: 'Claude Code CLI', command: 'claude login' },
  acp_codex: { label: 'OpenAI Codex CLI', command: 'codex login' },
  acp_gemini: { label: 'Gemini CLI', command: 'npx gemini' },
  tool_gh: { label: 'GitHub CLI', command: 'gh auth login --web' },
};

/**
 * Launch an allowlisted interactive CLI login command in the user's native Terminal
 * (macOS Terminal.app via osascript) or return the exact copyable command on headless Linux.
 * Strictly allowlisted to the 4 known auth targets — never executes arbitrary shell input.
 */
export async function launchCliSignInFlow(
  target: CliSignInTarget,
  options?: { readonly dryRun?: boolean; readonly cwd?: string },
): Promise<CliSignInResult> {
  const spec = SIGN_IN_SPECS[target];
  if (!spec) {
    throw new Error(`Unsupported sign-in target: ${String(target)}`);
  }
  if (options?.dryRun) {
    return {
      ok: true,
      launched: false,
      target,
      command: spec.command,
      message: `Dry-run: would run \`${spec.command}\` to sign in to ${spec.label}.`,
    };
  }
  if (process.platform === 'darwin') {
    const safeCmd = spec.command.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    try {
      await execFileAsync(
        'osascript',
        ['-e', `tell application "Terminal" to do script "${safeCmd}"`, '-e', 'tell application "Terminal" to activate'],
        { timeout: 5000 },
      );
      return {
        ok: true,
        launched: true,
        target,
        command: spec.command,
        message: `Opened Terminal running \`${spec.command}\` — complete sign-in there, then click Re-check.`,
      };
    } catch {
      // fall through to manual copyable command
    }
  }
  return {
    ok: true,
    launched: false,
    target,
    command: spec.command,
    message: `Run \`${spec.command}\` in your terminal to sign in to ${spec.label}, then click Re-check.`,
  };
}

export interface DeployReadinessCheck {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
  readonly hint: string;
}

/** Wave 51 — Probe Mistri 1.11.0 team self-host deploy readiness (dist/, docker, wrangler, Fly.io, Kubernetes, deploy verify). */
export async function probeDeployReadiness(cwd = process.cwd()): Promise<{
  readonly readyCount: number;
  readonly totalCount: number;
  readonly checks: readonly DeployReadinessCheck[];
}> {
  const hasDist = existsSync(join(cwd, 'dist', 'app.json')) || existsSync(join(cwd, 'dist', 'mistri-build.json'));
  const hasMistriJson = existsSync(join(cwd, 'mistri.json'));
  const hasDockerfile = existsSync(join(cwd, 'Dockerfile'));
  const hasWrangler = existsSync(join(cwd, 'wrangler.toml')) || existsSync(join(cwd, 'wrangler.jsonc'));
  const hasFlyToml = existsSync(join(cwd, 'fly.toml'));
  const hasK8sManifest = existsSync(join(cwd, 'k8s')) || existsSync(join(cwd, 'deploy', 'k8s'));

  const [dockerVer, wranglerVer, flyVer, kubectlVer] = await Promise.all([
    probeBinaryVersion('docker', ['--version']),
    probeBinaryVersion('wrangler', ['--version']),
    probeBinaryVersion('flyctl', ['version']),
    probeBinaryVersion('kubectl', ['version', '--client']),
  ]);

  const checks: DeployReadinessCheck[] = [
    {
      id: 'dist-bundle',
      label: 'Prebuilt dist/ Bundle',
      ok: hasDist,
      detail: hasDist ? 'dist/ built and ready' : 'dist/ missing',
      hint: 'Run `npm run build` to build the precompiled Mistri 1.11.0 bundle.',
    },
    {
      id: 'mistri-manifest',
      label: 'Mistri Manifest & Contract Verify',
      ok: hasMistriJson,
      detail: hasMistriJson ? 'mistri.json present' : 'mistri.json missing',
      hint: 'Run `npx mistri deploy verify --local` to validate /readyz, headers, auth, and /api/live.',
    },
    {
      id: 'container-runtime',
      label: 'Container / Cloud Run / ECS',
      ok: dockerVer.available,
      detail: dockerVer.available
        ? `${dockerVer.version}${hasDockerfile ? ' · Dockerfile' : ''}`
        : 'docker not in PATH',
      hint: 'Run `npx mistri deploy init --target cloud-run` or `--target ecs` for CI workflows.',
    },
    {
      id: 'cloudflare-pages',
      label: 'Cloudflare Containers / Pages',
      ok: wranglerVer.available || hasWrangler,
      detail: wranglerVer.available
        ? wranglerVer.version
        : hasWrangler
          ? 'wrangler config present'
          : 'wrangler not installed',
      hint: 'Run `npx mistri deploy init --target cloudflare` or `npx wrangler pages deploy`.',
    },
    {
      id: 'fly-k8s-targets',
      label: 'Fly.io / Kubernetes (Mistri 1.26)',
      ok: flyVer.available || hasFlyToml || kubectlVer.available || hasK8sManifest,
      detail:
        flyVer.available || hasFlyToml
          ? `${flyVer.available ? 'flyctl' : ''}${hasFlyToml ? ' · fly.toml' : ''}`.replace(/^ · /, '')
          : kubectlVer.available || hasK8sManifest
            ? `${kubectlVer.available ? 'kubectl' : ''}${hasK8sManifest ? ' · k8s/' : ''}`.replace(/^ · /, '')
            : 'flyctl/kubectl not detected',
      hint: 'Run `npx mistri deploy init --target fly` or `--target k8s` to scaffold manifests.',
    },
    {
      id: 'mistri-upgrade-verify',
      label: 'Mistri 1.26 Live Health & Upgrade Gate',
      ok: hasMistriJson && hasDist,
      detail: hasMistriJson && hasDist
        ? 'mistri.json + dist/ ready for `mistri doctor --live` & `mistri verify-upgrade`'
        : 'Build dist/ to enable live upgrade verification',
      hint: 'Run `npx mistri doctor --live` and `npx mistri verify-upgrade --app .` before deploying upgrades.',
    },
  ];

  return {
    readyCount: checks.filter((c) => c.ok).length,
    totalCount: checks.length,
    checks,
  };
}

export interface RedactedDoctorBundle {
  readonly schemaVersion: '1.0';
  readonly redacted: true;
  readonly generatedAt: string;
  readonly runtime: {
    readonly nodeVersion: string;
    readonly platform: string;
    readonly arch: string;
    readonly cwdRedacted: string;
  };
  readonly doctor: EnvironmentDoctorReport;
  readonly sandboxes: {
    readonly osSandbox: ReturnType<typeof probeOsSandbox>;
    readonly docker: ReturnType<typeof probeDockerSandbox>;
  };
  readonly acpStore: {
    readonly sessionCount: number;
    readonly recentSessionIds: readonly string[];
  };
  readonly envKeyPresence: Record<string, boolean>;
}

const DIAGNOSTIC_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'TAKSAL_PORT',
  'TAKSAL_HOST',
  'TAKSAL_APP_DIR',
  'NODE_ENV',
] as const;

/** Wave 120.3: Build a zero-secret, redacted diagnostic bundle suitable for issue reports & support. */
export async function buildRedactedDoctorBundle(opts?: {
  readonly cwd?: string;
}): Promise<RedactedDoctorBundle> {
  const cwd = opts?.cwd ?? process.cwd();
  const doctor = await runEnvironmentDoctor({ cwd });
  const osSandbox = probeOsSandbox();
  const docker = probeDockerSandbox();
  const acpSessions = await listDurableAcpSessions({ limit: 20 }).catch(() => []);
  const envKeyPresence: Record<string, boolean> = {};
  for (const key of DIAGNOSTIC_ENV_KEYS) {
    envKeyPresence[key] = Boolean(process.env[key]?.trim());
  }

  const home = homedir();
  const cwdRedacted = home && cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
  const rawBundle: RedactedDoctorBundle = {
    schemaVersion: '1.0',
    redacted: true,
    generatedAt: new Date().toISOString(),
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      cwdRedacted,
    },
    doctor,
    sandboxes: {
      osSandbox,
      docker,
    },
    acpStore: {
      sessionCount: acpSessions.length,
      recentSessionIds: acpSessions.slice(0, 10).map((s) => s.id),
    },
    envKeyPresence,
  };

  // Defense-in-depth secret scrubbing over serialized JSON
  return JSON.parse(redactSecrets(JSON.stringify(rawBundle))) as RedactedDoctorBundle;
}


