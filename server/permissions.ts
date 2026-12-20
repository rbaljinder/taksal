/**
 * Repo-Native Permission Rules Engine (`server/permissions.ts`).
 *
 * Wave 48.2: Loads, validates, saves, and evaluates `.taksal/permissions.json`
 * allow / ask / deny glob rules for shell commands and sensitive file paths,
 * shared cleanly across native and ACP coding sessions.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type SandboxShellMode = 'host' | 'os';
export type SandboxNetworkMode = 'none' | 'host';

export interface RepoPermissionPolicy {
  readonly version: 1;
  readonly allowCommands: readonly string[];
  readonly askCommands: readonly string[];
  readonly denyCommands: readonly string[];
  readonly denyPaths: readonly string[];
  readonly sandboxShell?: SandboxShellMode;
  readonly sandboxNetwork?: SandboxNetworkMode;
}

export const DEFAULT_REPO_PERMISSION_POLICY: RepoPermissionPolicy = {
  version: 1,
  allowCommands: [
    'git status*',
    'git diff*',
    'git log*',
    'npm test*',
    'npm run check*',
    'rg *',
  ],
  askCommands: [
    'git push*',
    'git reset --hard*',
    'rm -rf*',
    'curl *',
    'docker push*',
    'npm publish*',
  ],
  denyCommands: [
    'rm -rf /',
    'rm -rf / --no-preserve-root*',
    'sudo rm*',
    'mkfs*',
  ],
  denyPaths: [
    '.env',
    '.env.*',
    '*.pem',
    '*.key',
    'id_rsa*',
  ],
  sandboxShell: 'host',
  sandboxNetwork: 'none',
};

function normalizeSandboxShell(raw: unknown, fallback: SandboxShellMode): SandboxShellMode {
  return raw === 'os' || raw === 'host' ? raw : fallback;
}

function normalizeSandboxNetwork(raw: unknown, fallback: SandboxNetworkMode): SandboxNetworkMode {
  return raw === 'host' || raw === 'none' ? raw : fallback;
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function normalizePatterns(raw: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  return raw
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter((s) => s.length > 0 && s.length <= 160)
    .slice(0, 64);
}

/** Load `.taksal/permissions.json` from a repository/worktree root (falling back to safe defaults). */
export function loadRepoPermissionPolicy(repoRoot: string): {
  readonly policy: RepoPermissionPolicy;
  readonly existsOnDisk: boolean;
  readonly filePath: string;
} {
  const root = resolve(repoRoot);
  const abs = resolve(root, '.taksal', 'permissions.json');
  const filePath = '.taksal/permissions.json';
  if (!abs.startsWith(`${root}/`) || !existsSync(abs)) {
    return { policy: DEFAULT_REPO_PERMISSION_POLICY, existsOnDisk: false, filePath };
  }
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as Partial<RepoPermissionPolicy>;
    return {
      existsOnDisk: true,
      filePath,
      policy: {
        version: 1,
        allowCommands: normalizePatterns(parsed.allowCommands, DEFAULT_REPO_PERMISSION_POLICY.allowCommands),
        askCommands: normalizePatterns(parsed.askCommands, DEFAULT_REPO_PERMISSION_POLICY.askCommands),
        denyCommands: normalizePatterns(parsed.denyCommands, DEFAULT_REPO_PERMISSION_POLICY.denyCommands),
        denyPaths: normalizePatterns(parsed.denyPaths, DEFAULT_REPO_PERMISSION_POLICY.denyPaths),
        sandboxShell: normalizeSandboxShell(parsed.sandboxShell, DEFAULT_REPO_PERMISSION_POLICY.sandboxShell ?? 'host'),
        sandboxNetwork: normalizeSandboxNetwork(
          parsed.sandboxNetwork,
          DEFAULT_REPO_PERMISSION_POLICY.sandboxNetwork ?? 'none',
        ),
      },
    };
  } catch {
    return { policy: DEFAULT_REPO_PERMISSION_POLICY, existsOnDisk: true, filePath };
  }
}

/** Persist `.taksal/permissions.json` safely inside the repository root. */
export function saveRepoPermissionPolicy(
  repoRoot: string,
  patch: Partial<Omit<RepoPermissionPolicy, 'version'>>,
): RepoPermissionPolicy {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'permissions.json');
  if (!abs.startsWith(`${root}/`)) {
    throw new Error('Permission policy path escapes repository root.');
  }
  const current = loadRepoPermissionPolicy(root).policy;
  const next: RepoPermissionPolicy = {
    version: 1,
    allowCommands: patch.allowCommands !== undefined ? normalizePatterns(patch.allowCommands, []) : current.allowCommands,
    askCommands: patch.askCommands !== undefined ? normalizePatterns(patch.askCommands, []) : current.askCommands,
    denyCommands: patch.denyCommands !== undefined ? normalizePatterns(patch.denyCommands, []) : current.denyCommands,
    denyPaths: patch.denyPaths !== undefined ? normalizePatterns(patch.denyPaths, []) : current.denyPaths,
    sandboxShell: normalizeSandboxShell(patch.sandboxShell, current.sandboxShell ?? 'host'),
    sandboxNetwork: normalizeSandboxNetwork(patch.sandboxNetwork, current.sandboxNetwork ?? 'none'),
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

/** Evaluate a shell command against `.taksal/permissions.json` (deny > ask > allow > default). */
export function evaluateCommandPermission(
  policy: RepoPermissionPolicy,
  rawCommand: string,
): { readonly decision: 'allow' | 'ask' | 'deny' | 'default'; readonly matchedRule?: string } {
  const cmd = rawCommand.trim();
  if (!cmd) return { decision: 'default' };
  for (const rule of policy.denyCommands) {
    if (globToRegex(rule).test(cmd)) return { decision: 'deny', matchedRule: rule };
  }
  for (const rule of policy.askCommands) {
    if (globToRegex(rule).test(cmd)) return { decision: 'ask', matchedRule: rule };
  }
  for (const rule of policy.allowCommands) {
    if (globToRegex(rule).test(cmd)) return { decision: 'allow', matchedRule: rule };
  }
  return { decision: 'default' };
}

/** Evaluate whether writing a relative file path is denied by `.taksal/permissions.json`. */
export function evaluatePathPermission(
  policy: RepoPermissionPolicy,
  relPath: string,
): { readonly decision: 'allow' | 'deny'; readonly matchedRule?: string } {
  const clean = relPath.trim().replace(/^\/+/, '').replace(/\\/g, '/');
  const base = clean.split('/').pop() ?? clean;
  for (const rule of policy.denyPaths) {
    const rx = globToRegex(rule);
    if (rx.test(clean) || rx.test(base)) {
      return { decision: 'deny', matchedRule: rule };
    }
  }
  return { decision: 'allow' };
}
