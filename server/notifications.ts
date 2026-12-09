/**
 * Cross-Platform Desktop Notification & Inbox Alert Bridge (`server/notifications.ts`).
 *
 * Wave 26:
 * - Zero-dependency OS notifications (`notify-send` on Linux, `osascript` on macOS,
 *   PowerShell toast on Windows) using `execFile` with explicit argv (zero shell injection).
 * - Gracefully no-ops in CI, headless Linux (no DISPLAY/WAYLAND_DISPLAY), or when
 *   `TAKSAL_DESKTOP_NOTIFY=0`.
 * - Persists alerts into Taksal's SQLite `notification` table so both browser inbox
 *   and OS notifications stay in sync when background daemons run unattended.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type AlertUrgency = 'low' | 'normal' | 'critical';

export interface DesktopNotificationInput {
  readonly title: string;
  readonly body: string;
  readonly urgency?: AlertUrgency;
  readonly enabled?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
}

export interface DesktopNotificationResult {
  readonly delivered: boolean;
  readonly backend: 'notify-send' | 'osascript' | 'powershell' | 'noop';
  readonly reason?: string;
}

function sanitizeNotificationText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '')
    .trim()
    .slice(0, maxLen);
}

/** Decide whether desktop notifications should be attempted in the current runtime environment. */
export function canDeliverDesktopNotification(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): { readonly ok: boolean; readonly reason?: string } {
  const flag = (env.TAKSAL_DESKTOP_NOTIFY ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') {
    return { ok: false, reason: 'Disabled via TAKSAL_DESKTOP_NOTIFY=0' };
  }
  if (env.CI === 'true' || env.CI === '1') {
    return { ok: false, reason: 'Skipped in CI environment' };
  }
  if (platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return { ok: false, reason: 'Headless Linux session (no DISPLAY/WAYLAND_DISPLAY)' };
  }
  return { ok: true };
}

/** Dispatch a best-effort native OS desktop notification without ever throwing. */
export async function sendDesktopNotification(
  input: DesktopNotificationInput,
): Promise<DesktopNotificationResult> {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  if (input.enabled === false) {
    return { delivered: false, backend: 'noop', reason: 'Explicitly disabled' };
  }
  const check = canDeliverDesktopNotification(platform, env);
  if (!check.ok) {
    return { delivered: false, backend: 'noop', reason: check.reason };
  }

  const title = sanitizeNotificationText(input.title || 'Taksal', 120);
  const body = sanitizeNotificationText(input.body || '', 260);
  const urgency: AlertUrgency = input.urgency ?? 'normal';

  try {
    if (platform === 'darwin') {
      const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const script = `display notification "${esc(body)}" with title "${esc(title)}"`;
      await execFileAsync('osascript', ['-e', script], { timeout: 3_000 });
      return { delivered: true, backend: 'osascript' };
    }
    if (platform === 'linux') {
      await execFileAsync('notify-send', ['-u', urgency, '-a', 'Taksal', title, body], { timeout: 3_000 });
      return { delivered: true, backend: 'notify-send' };
    }
    if (platform === 'win32') {
      const esc = (s: string) => s.replace(/'/g, "''");
      const ps = [
        '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null;',
        `$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);`,
        `$n = $t.GetElementsByTagName('text'); $n.Item(0).AppendChild($t.CreateTextNode('${esc(title)}')) | Out-Null; $n.Item(1).AppendChild($t.CreateTextNode('${esc(body)}')) | Out-Null;`,
        `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Taksal').Show([Windows.UI.Notifications.ToastNotification]::new($t));`,
      ].join(' ');
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 4_000 });
      return { delivered: true, backend: 'powershell' };
    }
    return { delivered: false, backend: 'noop', reason: `Unsupported platform: ${platform}` };
  } catch (err) {
    return {
      delivered: false,
      backend: 'noop',
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface BackgroundAlertInput {
  readonly kind: 'approval' | 'routine' | 'ci' | 'pr' | 'system';
  readonly severity?: 'info' | 'warning' | 'critical' | 'good';
  readonly title: string;
  readonly body: string;
  readonly sessionId?: number | null;
  readonly desktopNotify?: boolean;
}

/** Persist a background alert into SQLite `notification` inbox and optionally fire a native OS toast. */
export async function recordBackgroundAlert(
  dbPath: string,
  alert: BackgroundAlertInput,
): Promise<{ readonly persisted: boolean; readonly desktop: DesktopNotificationResult }> {
  let persisted = false;
  if (dbPath && existsSync(dbPath)) {
    const db = new DatabaseSync(dbPath);
    try {
      const hasTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notification'")
        .get();
      if (hasTable) {
        db.prepare(
          `INSERT INTO notification (kind, severity, title, body, session_id, read, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`,
        ).run(
          alert.kind,
          alert.severity ?? 'info',
          alert.title.slice(0, 140),
          alert.body.slice(0, 400),
          alert.sessionId ?? null,
          new Date().toISOString(),
        );
        persisted = true;
      }
    } catch {
      persisted = false;
    } finally {
      db.close();
    }
  }

  const urgency: AlertUrgency =
    alert.severity === 'critical' ? 'critical' : alert.severity === 'warning' ? 'normal' : 'low';
  const desktop = await sendDesktopNotification({
    title: alert.title,
    body: alert.body,
    urgency,
    enabled: alert.desktopNotify !== false,
  });

  return { persisted, desktop };
}
