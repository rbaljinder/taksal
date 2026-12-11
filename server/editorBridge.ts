/**
 * Safe External Editor & Native Terminal Handoff (`server/editorBridge.ts`).
 *
 * Lets developers jump from any Taksal worktree (or exact `file:line`) straight into
 * VS Code, Cursor, Zed, or a native terminal window — and pick edits right back up.
 *
 * Security: strict editor allowlist, strict worktree path containment, zero shell invocation.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export type ExternalEditorTarget = 'vscode' | 'cursor' | 'zed' | 'terminal';

export interface ExternalEditorCandidate {
  readonly id: ExternalEditorTarget;
  readonly label: string;
  readonly bin: string;
  readonly installed: boolean;
}

export interface OpenExternalEditorResult {
  readonly ok: boolean;
  readonly editor: ExternalEditorTarget;
  readonly label: string;
  readonly targetPath: string;
  readonly commandPreview: string;
  readonly message: string;
}

function resolveBinaryOnPath(candidates: readonly string[]): string | null {
  for (const bin of candidates) {
    if (bin.includes('/') || bin.includes('\\')) {
      if (existsSync(bin)) return bin;
      continue;
    }
    const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], {
      encoding: 'utf8',
      timeout: 2000,
    });
    if (probe.status === 0 && probe.stdout.trim()) {
      return probe.stdout.trim().split(/\r?\n/)[0]!.trim();
    }
  }
  return null;
}

function getEditorBinaries(target: ExternalEditorTarget, platform: NodeJS.Platform = process.platform): readonly string[] {
  if (target === 'vscode') {
    if (platform === 'darwin') {
      return ['code', '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'];
    }
    return ['code', '/usr/bin/code', '/usr/local/bin/code'];
  }
  if (target === 'cursor') {
    if (platform === 'darwin') {
      return ['cursor', '/Applications/Cursor.app/Contents/Resources/app/bin/cursor'];
    }
    return ['cursor', '/usr/bin/cursor', '/usr/local/bin/cursor'];
  }
  if (target === 'zed') {
    if (platform === 'darwin') {
      return ['zed', '/Applications/Zed.app/Contents/MacOS/cli'];
    }
    return ['zed', '/usr/bin/zed', '/usr/local/bin/zed'];
  }
  // terminal
  if (platform === 'darwin') return ['/usr/bin/open'];
  if (platform === 'win32') return ['wt.exe', 'cmd.exe'];
  return ['ghostty', 'kitty', 'alacritty', 'wezterm', 'gnome-terminal', 'x-terminal-emulator'];
}

const EDITOR_LABELS: Record<ExternalEditorTarget, string> = {
  vscode: 'VS Code',
  cursor: 'Cursor',
  zed: 'Zed',
  terminal: 'Terminal',
};

export function detectInstalledEditors(platform: NodeJS.Platform = process.platform): ExternalEditorCandidate[] {
  const targets: readonly ExternalEditorTarget[] = ['vscode', 'cursor', 'zed', 'terminal'];
  return targets.map((id) => {
    const found = resolveBinaryOnPath(getEditorBinaries(id, platform));
    return {
      id,
      label: EDITOR_LABELS[id],
      bin: found ?? id,
      installed: Boolean(found),
    };
  });
}

export function buildExternalEditorArgs(opts: {
  readonly editor: ExternalEditorTarget;
  readonly bin: string;
  readonly worktreePath: string;
  readonly filePath?: string;
  readonly line?: number;
  readonly platform?: NodeJS.Platform;
}): readonly string[] {
  const platform = opts.platform ?? process.platform;
  const root = resolve(opts.worktreePath);
  let safeFile: string | null = null;
  if (opts.filePath && opts.filePath.trim()) {
    const candidate = resolve(root, opts.filePath.trim());
    if (candidate === root || candidate.startsWith(`${root}${sep}`)) {
      safeFile = candidate;
    } else {
      throw new Error('Requested file escapes the active worktree directory.');
    }
  }
  const safeLine = typeof opts.line === 'number' && Number.isFinite(opts.line) && opts.line > 0 ? Math.floor(opts.line) : undefined;

  if (opts.editor === 'vscode' || opts.editor === 'cursor') {
    if (safeFile) {
      return ['--reuse-window', root, '--goto', safeLine ? `${safeFile}:${safeLine}` : safeFile];
    }
    return [root];
  }
  if (opts.editor === 'zed') {
    if (safeFile) {
      return [root, safeLine ? `${safeFile}:${safeLine}` : safeFile];
    }
    return [root];
  }
  // terminal
  if (platform === 'darwin') {
    return ['-a', 'Terminal', root];
  }
  if (opts.bin.endsWith('gnome-terminal')) {
    return [`--working-directory=${root}`];
  }
  if (opts.bin.endsWith('alacritty') || opts.bin.endsWith('ghostty')) {
    return ['--working-directory', root];
  }
  return [root];
}

export function launchExternalEditor(opts: {
  readonly editor: ExternalEditorTarget;
  readonly worktreePath: string;
  readonly filePath?: string;
  readonly line?: number;
  readonly dryRun?: boolean;
  readonly platform?: NodeJS.Platform;
}): OpenExternalEditorResult {
  const platform = opts.platform ?? process.platform;
  const label = EDITOR_LABELS[opts.editor];
  const root = resolve(opts.worktreePath);
  if (!existsSync(root)) {
    return {
      ok: false,
      editor: opts.editor,
      label,
      targetPath: root,
      commandPreview: '',
      message: `Worktree directory does not exist on disk: ${root}`,
    };
  }

  let args: readonly string[];
  const bin = resolveBinaryOnPath(getEditorBinaries(opts.editor, platform));
  try {
    args = buildExternalEditorArgs({
      editor: opts.editor,
      bin: bin ?? opts.editor,
      worktreePath: root,
      filePath: opts.filePath,
      line: opts.line,
      platform,
    });
  } catch (err) {
    return {
      ok: false,
      editor: opts.editor,
      label,
      targetPath: root,
      commandPreview: '',
      message: err instanceof Error ? err.message : 'Invalid file target.',
    };
  }

  const commandPreview = [bin ?? opts.editor, ...args].join(' ');
  if (!bin) {
    return {
      ok: false,
      editor: opts.editor,
      label,
      targetPath: root,
      commandPreview,
      message: `${label} CLI not found on PATH. Install it or run: ${commandPreview}`,
    };
  }

  if (!opts.dryRun) {
    const child = spawn(bin, [...args], {
      cwd: root,
      stdio: 'ignore',
      detached: true,
    });
    child.unref();
  }

  const suffix = opts.filePath ? ` (${opts.filePath}${opts.line ? `:${opts.line}` : ''})` : '';
  return {
    ok: true,
    editor: opts.editor,
    label,
    targetPath: root,
    commandPreview,
    message: `Opened ${label} in worktree${suffix}.`,
  };
}
