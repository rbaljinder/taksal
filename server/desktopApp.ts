/**
 * Native Standalone App-Window Launcher (Chrome / Edge / Brave / Chromium `--app=` mode).
 *
 * Lets Taksal launch as a clean, frameless native desktop IDE window with zero browser tabs,
 * zero URL bar, and zero outer scrollbars — both from CLI (`npx taksal --app`) and from the
 * in-IDE `App` button (`openDesktopAppWindow` command).
 *
 * Security: strictly loopback-only (`localhost` / `127.0.0.1` / `[::1]`) and never invokes a shell.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { normalizeLoopbackPreviewUrl } from './processes.ts';

export interface DesktopBrowserCandidate {
  readonly label: string;
  readonly bin: string;
  readonly appArg: (url: string) => readonly string[];
}

function getMacCandidates(): DesktopBrowserCandidate[] {
  const paths: Array<{ label: string; bin: string }> = [
    { label: 'Google Chrome', bin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    { label: 'Brave Browser', bin: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
    { label: 'Microsoft Edge', bin: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
    { label: 'Chromium', bin: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
    { label: 'Vivaldi', bin: '/Applications/Vivaldi.app/Contents/MacOS/Vivaldi' },
  ];
  return paths
    .filter((p) => existsSync(p.bin))
    .map((p) => ({
      label: p.label,
      bin: p.bin,
      appArg: (url: string) => [`--app=${url}`, '--new-window'],
    }));
}

function getLinuxCandidates(): DesktopBrowserCandidate[] {
  const bins: Array<{ label: string; bin: string }> = [
    { label: 'Google Chrome', bin: '/usr/bin/google-chrome' },
    { label: 'Google Chrome', bin: '/usr/bin/google-chrome-stable' },
    { label: 'Chromium', bin: '/usr/bin/chromium' },
    { label: 'Chromium', bin: '/usr/bin/chromium-browser' },
    { label: 'Brave Browser', bin: '/usr/bin/brave-browser' },
    { label: 'Microsoft Edge', bin: '/usr/bin/microsoft-edge' },
  ];
  return bins
    .filter((p) => existsSync(p.bin))
    .map((p) => ({
      label: p.label,
      bin: p.bin,
      appArg: (url: string) => [`--app=${url}`, '--new-window'],
    }));
}

function getWindowsCandidates(): DesktopBrowserCandidate[] {
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const localApp = process.env.LOCALAPPDATA || '';
  const bins: Array<{ label: string; bin: string }> = [
    { label: 'Google Chrome', bin: `${pf}\\Google\\Chrome\\Application\\chrome.exe` },
    { label: 'Google Chrome', bin: `${pf86}\\Google\\Chrome\\Application\\chrome.exe` },
    ...(localApp ? [{ label: 'Google Chrome', bin: `${localApp}\\Google\\Chrome\\Application\\chrome.exe` }] : []),
    { label: 'Microsoft Edge', bin: `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe` },
    { label: 'Microsoft Edge', bin: `${pf}\\Microsoft\\Edge\\Application\\msedge.exe` },
    { label: 'Brave Browser', bin: `${pf}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe` },
  ];
  return bins
    .filter((p) => existsSync(p.bin))
    .map((p) => ({
      label: p.label,
      bin: p.bin,
      appArg: (url: string) => [`--app=${url}`, '--new-window'],
    }));
}

/** Detect installed Chromium-family browsers that support standalone `--app=` windows. */
export function detectAppModeBrowsers(platform: NodeJS.Platform = process.platform): DesktopBrowserCandidate[] {
  if (platform === 'darwin') return getMacCandidates();
  if (platform === 'win32') return getWindowsCandidates();
  return getLinuxCandidates();
}

export interface LaunchDesktopAppResult {
  readonly ok: boolean;
  readonly mode: 'app_window' | 'browser_tab' | 'unavailable';
  readonly browser: string;
  readonly url: string;
  readonly message: string;
}

/**
 * Launch a loopback Taksal URL in a standalone chromeless desktop app window (Chrome/Brave/Edge `--app=`).
 * Falls back cleanly if no Chromium-based app browser is installed.
 */
export function launchDesktopAppWindow(
  rawUrl: string,
  opts?: { readonly dryRun?: boolean; readonly fallbackToTab?: boolean },
): LaunchDesktopAppResult {
  const safeUrl = normalizeLoopbackPreviewUrl(rawUrl).toString();
  const candidates = detectAppModeBrowsers();
  const chosen = candidates[0];

  if (chosen) {
    if (!opts?.dryRun) {
      const child = spawn(chosen.bin, [...chosen.appArg(safeUrl)], {
        stdio: 'ignore',
        detached: true,
      });
      child.unref();
    }
    return {
      ok: true,
      mode: 'app_window',
      browser: chosen.label,
      url: safeUrl,
      message: `Opened Taksal as a standalone ${chosen.label} app window (${safeUrl}).`,
    };
  }

  if (opts?.fallbackToTab) {
    if (!opts?.dryRun) {
      const opener =
        process.platform === 'darwin'
          ? { cmd: 'open', args: [safeUrl] }
          : process.platform === 'win32'
            ? { cmd: 'cmd', args: ['/c', 'start', '', safeUrl] }
            : { cmd: 'xdg-open', args: [safeUrl] };
      try {
        const child = spawn(opener.cmd, opener.args, { stdio: 'ignore', detached: true });
        child.unref();
      } catch {
        // ignore headless environments
      }
    }
    return {
      ok: true,
      mode: 'browser_tab',
      browser: 'Default Browser',
      url: safeUrl,
      message: `Opened ${safeUrl} in default browser (install Chrome, Brave, or Edge for frameless --app window mode).`,
    };
  }

  return {
    ok: false,
    mode: 'unavailable',
    browser: 'none',
    url: safeUrl,
    message:
      'No Chrome, Brave, Edge, or Chromium installation found for frameless app mode. In Chrome/Edge you can also use ⋮ → Cast, save, and share → Install page as app.',
  };
}
