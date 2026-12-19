/**
 * Wave 89: Native Tauri v2 Desktop Companion Bridge (`pages/workbench/desktopBridge.ts`).
 *
 * Detects when Taksal is running inside the native desktop shell (`window.__TAURI_INTERNALS__`)
 * and routes folder picking, Needs You OS notifications, and `taksal://` deep links to native IPC
 * while degrading gracefully in standard web/PWA browsers.
 */

interface TauriInternalsLike {
  readonly invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternalsLike['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    __TAURI_INTERNALS__?: TauriInternalsLike;
    __TAURI__?: { core?: TauriInternalsLike };
  };
  return w.__TAURI_INTERNALS__?.invoke ?? w.__TAURI__?.core?.invoke ?? null;
}

export function isTauriDesktop(): boolean {
  return Boolean(getTauriInvoke());
}

export async function pickNativeLocalFolder(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const selected = await invoke<string | null>('pick_local_folder');
    return typeof selected === 'string' && selected.trim() ? selected.trim() : null;
  } catch {
    return null;
  }
}

export async function sendDesktopOrWebNotification(title: string, body: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      return Boolean(await invoke<boolean>('notify_needs_you', { title, body }));
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export interface ParsedTaksalDeepLink {
  readonly kind: 'session' | 'pr' | 'view' | 'approvals' | 'home';
  readonly sessionId?: number;
  readonly prSlug?: string;
  readonly viewTab?: string;
}

/**
 * Pure parser for `taksal://` deep links (mirrors `desktop/src-tauri/src/main.rs`).
 */
export function parseTaksalDeepLink(rawUrl: string): ParsedTaksalDeepLink | null {
  const trimmed = String(rawUrl || '').trim();
  if (!/^taksal:\/\//i.test(trimmed)) return null;
  const rest = trimmed.replace(/^taksal:\/\//i, '').replace(/^\/+|\/+$/g, '');
  if (!rest) return { kind: 'home' };
  const parts = rest.split('/').filter(Boolean);
  if (parts[0] === 'session' && parts[1] && /^\d+$/.test(parts[1])) {
    return { kind: 'session', sessionId: Number(parts[1]) };
  }
  if (parts[0] === 'pr' && parts[1] && parts[2] && parts[3] && /^\d+$/.test(parts[3])) {
    return { kind: 'pr', prSlug: `${parts[1]}/${parts[2]}#${parts[3]}`, viewTab: 'github' };
  }
  if (parts[0] === 'view' && parts[1] && /^[a-z0-9_-]+$/i.test(parts[1])) {
    return { kind: 'view', viewTab: parts[1].toLowerCase() };
  }
  if (parts[0] === 'approvals') {
    return { kind: 'approvals', viewTab: 'cluster' };
  }
  return { kind: 'home' };
}
