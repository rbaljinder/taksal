/**
 * Taksal Environment & Provider Doctor (`server/doctor.ts`).
 *
 * Inspects local AI credentials (presence-only — NEVER reads or returns raw secret values),
 * external ACP CLI workers (`claude-agent-acp`, `codex-acp`, `gemini`), and local dev toolchain
 * (`git`, `gh` auth, `rg`, `docker`, optional `playwright`) so first-time users see in 1 click
 * what is ready and exact copyable setup commands for anything missing.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveAcpBinaryAvailability } from './agent.ts';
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

/**
 * Inspect local AI keys, ACP CLI workers, and developer toolchain.
 * Strictly zero-secret: only reports boolean env var presence, never values.
 */
export async function runEnvironmentDoctor(opts?: {
  readonly extraEnvVars?: readonly string[];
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

  // 2. External / Bundled ACP CLI workers (via bundled node_modules/.bin + PATH guard)
  const acpWorkers: Array<{
    id: string;
    name: string;
    kind: 'acp_claude' | 'acp_codex' | 'acp_gemini';
    authHint: string;
  }> = [
    {
      id: 'acp_claude',
      name: 'Claude Code ACP Harness',
      kind: 'acp_claude',
      authHint: 'uses your Claude login or ANTHROPIC_API_KEY',
    },
    {
      id: 'acp_codex',
      name: 'OpenAI Codex ACP Harness',
      kind: 'acp_codex',
      authHint: 'uses your Codex login or OPENAI_API_KEY',
    },
    {
      id: 'acp_gemini',
      name: 'Gemini CLI ACP Harness',
      kind: 'acp_gemini',
      authHint: 'uses your Gemini login or GEMINI_API_KEY',
    },
  ];
  let anyAcpReady = false;
  for (const w of acpWorkers) {
    const check = resolveAcpBinaryAvailability(w.kind);
    if (check.available) anyAcpReady = true;
    items.push({
      id: w.id,
      name: w.name,
      category: 'acp_workers',
      status: check.available ? 'ready' : 'missing',
      detail: check.available
        ? check.bundled
          ? `Bundled with Taksal (\`${check.binary}\`) — ${w.authHint}`
          : `Found \`${check.binary}\` on PATH — ${w.authHint}`
        : `\`${check.binary}\` not found (native harness fallback active)`,
      ...(check.available ? {} : { setupCommand: check.installHint }),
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
  };
}
