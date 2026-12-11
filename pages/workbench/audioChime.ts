/**
 * Subtle Turn-Complete Audio Chime & OS Notification Bridge (`pages/workbench/audioChime.ts`).
 *
 * Wave 44.4: Zero-dependency Web Audio soft two-note chime + optional Web Notification API
 * when a long turn completes, pauses for approval, or finishes Auto-Verify in a background tab.
 */

export const NOTIFY_CHIME_STORAGE_KEY = 'taksal.notify_chime.v1';

export interface NotifyChimePref {
  readonly audioEnabled: boolean;
  readonly desktopEnabled: boolean;
}

export const DEFAULT_NOTIFY_CHIME_PREF: NotifyChimePref = {
  audioEnabled: false,
  desktopEnabled: false,
};

export function loadNotifyChimePref(): NotifyChimePref {
  if (typeof window === 'undefined') return DEFAULT_NOTIFY_CHIME_PREF;
  try {
    const raw = window.localStorage.getItem(NOTIFY_CHIME_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFY_CHIME_PREF;
    const parsed = JSON.parse(raw) as Partial<NotifyChimePref>;
    return {
      audioEnabled: Boolean(parsed.audioEnabled),
      desktopEnabled: Boolean(parsed.desktopEnabled),
    };
  } catch {
    return DEFAULT_NOTIFY_CHIME_PREF;
  }
}

export function saveNotifyChimePref(pref: NotifyChimePref): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIFY_CHIME_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // ignore quota errors
  }
}

/** Synthesize a quiet, pleasant two-tone marimba-like chime via Web Audio API. */
export function playTurnCompleteChime(kind: 'done' | 'approval' | 'error' = 'done'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const notes =
      kind === 'approval' ? [523.25, 659.25] : kind === 'error' ? [349.23, 293.66] : [587.33, 880];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.26);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore autoplay restrictions
  }
}

/** Fire an optional OS desktop notification when the tab is hidden and permission is granted. */
export function fireDesktopTurnAlert(title: string, body: string): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body: body.slice(0, 140), silent: true });
  } catch {
    // ignore notification errors
  }
}
