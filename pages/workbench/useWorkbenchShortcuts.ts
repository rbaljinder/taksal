/**
 * Global Workbench Keyboard Shortcuts Hook (`pages/workbench/useWorkbenchShortcuts.ts`).
 *
 * Wave 47.1 extraction out of `pages/workbench.page.tsx`:
 * Handles Escape overlay dismissal, `?` shortcuts sheet,
 * `⌘,` Settings, `⌘K` Command Palette, `⌘P` Quick-Open, `⌘I` Inbox, `⌘1/2/3` Layout Presets,
 * `⌘B` / `⌘⇧B` Sidebar / Branch & Stash Drawer, `⌘E` / `⌘⇧E` Diff / File Tree, `⌘L` Chat,
 * `⌘J` Bottom Drawer, `⌘⇧F` Search, and `⌘⇧O` Live Cluster Observer.
 */
import { useEffect, useRef } from 'react';

export interface WorkbenchShortcutsHandlers {
  readonly settingsOpen: boolean;
  readonly shortcutsOpen: boolean;
  readonly doctorOpen: boolean;
  readonly quickOpenOpen: boolean;
  readonly inboxOpen: boolean;
  readonly paletteOpen: boolean;
  readonly hasModal: boolean;
  readonly onCloseSettings: () => void;
  readonly onCloseShortcuts: () => void;
  readonly onCloseDoctor: () => void;
  readonly onCloseQuickOpen: () => void;
  readonly onCloseInbox: () => void;
  readonly onCloseModal: () => void;
  readonly onPreviousSession?: () => void;
  readonly onToggleShortcuts: () => void;
  readonly onToggleSettings: () => void;
  readonly onTogglePalette: () => void;
  readonly onToggleQuickOpen: () => void;
  readonly onOpenSymbolJump?: () => void;
  readonly onToggleInbox: () => void;
  readonly onApplyLayoutPreset: (preset: 'build' | 'review' | 'chat') => void;
  readonly onOpenBranchDrawer: () => void;
  readonly onCycleSidebar: () => void;
  readonly onToggleFileTree: () => void;
  readonly onToggleDiffPane: () => void;
  readonly onToggleChatPane: () => void;
  readonly onToggleBottomDrawer: () => void;
  readonly onToggleZenMode?: () => void;
  readonly onToggleSearchTab: () => void;
  readonly onToggleObserveTab: () => void;
}

export function useWorkbenchShortcuts(handlers: WorkbenchShortcutsHandlers): void {
  const latestRef = useRef(handlers);
  latestRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing || ev.altKey) return;
      const h = latestRef.current;
      if (h.paletteOpen || document.querySelector('dialog[open].tk-modal-backdrop')) {
        // Leave text editing and native dialog dismissal to the focused control.
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          if (h.paletteOpen) h.onTogglePalette();
        }
        return;
      }
      if (ev.key === 'Escape' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        if (h.settingsOpen) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          h.onCloseSettings();
          return;
        }
        if (h.shortcutsOpen) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          h.onCloseShortcuts();
          return;
        }
        if (h.doctorOpen) {
          ev.preventDefault();
          h.onCloseDoctor();
          return;
        }
        if (h.quickOpenOpen) {
          ev.preventDefault();
          h.onCloseQuickOpen();
          return;
        }
        if (h.inboxOpen) {
          ev.preventDefault();
          h.onCloseInbox();
          return;
        }
        if (h.hasModal) {
          ev.preventDefault();
          h.onCloseModal();
          return;
        }
      }
      if (ev.key === '?' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        const el = ev.target as HTMLElement | null;
        const isEditable =
          el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable);
        if (!isEditable && !h.paletteOpen && !h.hasModal && !h.doctorOpen && !h.quickOpenOpen && !h.settingsOpen) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          h.onToggleShortcuts();
          return;
        }
      }
      const mod = ev.metaKey || ev.ctrlKey;
      if (!mod || h.hasModal) return;
      if (h.inboxOpen) {
        if (!ev.shiftKey && ev.key.toLowerCase() === 'i') {
          ev.preventDefault();
          h.onCloseInbox();
        }
        return;
      }
      if (ev.shiftKey && !['b', 'e', 'f', 'o', 'p'].includes(ev.key.toLowerCase())) return;
      const k = ev.key.toLowerCase();
      if (k === ';' && h.onPreviousSession) {
        ev.preventDefault();
        if (!ev.repeat) h.onPreviousSession();
      } else if (k === ',') {
        ev.preventDefault();
        h.onToggleSettings();
      } else if (k === 'k') {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        h.onTogglePalette();
      } else if (k === 'p' && ev.shiftKey && h.onOpenSymbolJump) {
        ev.preventDefault();
        h.onOpenSymbolJump();
      } else if (k === 'p') {
        ev.preventDefault();
        h.onToggleQuickOpen();
      } else if (k === 'i') {
        // Let the focused editor handle Inline Edit, including inside a shadow root.
        if (ev.composedPath().some(el => el instanceof Element && el.hasAttribute('data-tk-code-surface'))) return;
        ev.preventDefault();
        h.onToggleInbox();
      } else if (k === '1') {
        ev.preventDefault();
        h.onApplyLayoutPreset('build');
      } else if (k === '2') {
        ev.preventDefault();
        h.onApplyLayoutPreset('review');
      } else if (k === '3') {
        ev.preventDefault();
        h.onApplyLayoutPreset('chat');
      } else if (k === 'b' && ev.shiftKey) {
        ev.preventDefault();
        h.onOpenBranchDrawer();
      } else if (k === 'b') {
        ev.preventDefault();
        h.onCycleSidebar();
      } else if (k === 'e' && ev.shiftKey) {
        ev.preventDefault();
        h.onToggleFileTree();
      } else if (k === 'e') {
        ev.preventDefault();
        h.onToggleDiffPane();
      } else if (k === 'l') {
        ev.preventDefault();
        h.onToggleChatPane();
      } else if (k === 'j') {
        ev.preventDefault();
        h.onToggleBottomDrawer();
      } else if (k === '\\') {
        ev.preventDefault();
        if (h.onToggleZenMode) h.onToggleZenMode();
        else h.onToggleChatPane();
      } else if (k === 'f' && ev.shiftKey) {
        ev.preventDefault();
        h.onToggleSearchTab();
      } else if (k === 'o' && ev.shiftKey) {
        ev.preventDefault();
        h.onToggleObserveTab();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}
