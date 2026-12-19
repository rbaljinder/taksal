/**
 * Wave 90: PWA Install Detection, Desktop App Launch & Drag Resizers (`pages/workbench/useWorkbenchPwaAndResize.ts`).
 * Extracted cleanly from `pages/workbench.page.tsx`.
 */
import { useEffect, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type RefObject, type SetStateAction } from 'react';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface UseWorkbenchPwaAndResizeArgs {
  readonly focusedRepoId?: number;
  readonly fallbackRepoId?: number;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly cmdOpenDesktopApp: {
    readonly run: (target: { id: number }, input: { url: string }) => Promise<unknown>;
  };
  readonly fit: {
    readonly sidebarWidth: number;
    readonly ratio: number;
    readonly min: number;
    readonly max: number;
    readonly available: number;
  };
  readonly filesRailWidth: number;
  readonly bottomHeight: number;
  readonly chatPosition: 'center' | 'right';
  readonly workspaceStageRef: RefObject<HTMLDivElement | null>;
  readonly setDraggingPane: Dispatch<SetStateAction<'sidebar' | 'files' | 'split' | 'bottom' | null>>;
  readonly setSidebarWidth: Dispatch<SetStateAction<number>>;
  readonly setFilesRailWidth: Dispatch<SetStateAction<number>>;
  readonly setChatRatio: Dispatch<SetStateAction<number>>;
  readonly setBottomHeight: Dispatch<SetStateAction<number>>;
}

export function useWorkbenchPwaAndResize(args: UseWorkbenchPwaAndResizeArgs) {
  const {
    focusedRepoId,
    fallbackRepoId,
    notify,
    runAction,
    cmdOpenDesktopApp,
    fit,
    filesRailWidth,
    bottomHeight,
    chatPosition,
    workspaceStageRef,
    setDraggingPane,
    setSidebarWidth,
    setFilesRailWidth,
    setChatRatio,
    setBottomHeight,
  } = args;

  const [isStandaloneApp, setIsStandaloneApp] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEventLike | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: minimal-ui)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsStandaloneApp(standalone);

    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      setDeferredInstallPrompt(ev as BeforeInstallPromptEventLike);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandaloneApp(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  async function handleOpenAsApp() {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        setDeferredInstallPrompt(null);
        if (choice.outcome === 'accepted') {
          notify('good', 'Taksal installed as a standalone desktop app!');
          return;
        }
      } catch {
        // Fall through to native Chrome/Brave/Edge --app= window launch
      }
    }
    const repoId = focusedRepoId ?? fallbackRepoId;
    const targetUrl = typeof window !== 'undefined' ? window.location.href : 'http://localhost:4111/';
    if (!repoId) {
      notify(
        'info',
        'Run `npx taksal --app` (or Chrome ⋮ → Cast, save, and share → Install page as app) to open as a standalone window.',
      );
      return;
    }
    await runAction(() => cmdOpenDesktopApp.run({ id: repoId }, { url: targetUrl }));
  }

  const startResizeDrag =
    (which: 'sidebar' | 'files' | 'split' | 'bottom') => (ev: ReactPointerEvent<HTMLDivElement>) => {
      if (!ev.isPrimary) return;
      ev.preventDefault();
      const target = ev.currentTarget;
      const pointerId = ev.pointerId;
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Ignore if element is detached or synthetic event lacks an active pointer.
      }
      setDraggingPane(which);
      const startX = ev.clientX;
      const startY = ev.clientY;
      const startSidebarW = fit.sidebarWidth;
      const startFilesW = filesRailWidth;
      const startBottomH = bottomHeight;
      const startStageW = workspaceStageRef.current?.offsetWidth ?? 0;
      const startChatR = fit.ratio;

      const onMove = (moveEv: PointerEvent) => {
        if (moveEv.pointerId !== pointerId) return;
        if (which === 'sidebar') {
          const nextW = Math.min(400, Math.max(196, startSidebarW + (moveEv.clientX - startX)));
          setSidebarWidth(Math.round(nextW));
        } else if (which === 'files') {
          const nextW = Math.min(340, Math.max(156, startFilesW + (moveEv.clientX - startX)));
          setFilesRailWidth(Math.round(nextW));
        } else if (which === 'split' && startStageW > 300) {
          const deltaRatio = (moveEv.clientX - startX) / startStageW;
          const raw = chatPosition === 'center' ? startChatR + deltaRatio : startChatR - deltaRatio;
          const nextRatio = clamp(raw, fit.min / fit.available, fit.max / fit.available);
          setChatRatio(Number(nextRatio.toFixed(3)));
        } else if (which === 'bottom') {
          const nextH = clamp(startBottomH + startY - moveEv.clientY, 140, 520);
          setBottomHeight(Math.round(nextH));
        }
      };

      const onEnd = (endEv: PointerEvent) => {
        if (endEv.pointerId !== pointerId) return;
        setDraggingPane(null);
        try {
          if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
        } catch {
          // Ignore release errors.
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

  return {
    isStandaloneApp,
    deferredInstallPrompt,
    handleOpenAsApp,
    startResizeDrag,
  };
}
