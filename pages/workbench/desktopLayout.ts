// Preferences belong to the user. Recompute the visible layout on each window change
// without writing temporary laptop constraints back to the saved split.
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const BUILD_RATIO = 0.36;

export function fitDesktop(width: number, sidebar: 'wide' | 'thin' | 'hidden', sessions: number,
  files: number, showFiles: boolean, split: boolean, ratio: number) {
  const desktop = width > 900;
  const fileWidth = clamp(files, 156, 340);
  // 5px handles, 32px diff padding. Keep at least 480px for a patch and 380px for chat.
  const stageMin = 512 + (split ? 385 : 0);
  const mode = desktop && sidebar === 'wide' && width < stageMin + 201 ? 'thin' : sidebar;
  const sidebarWidth = clamp(sessions, 196, Math.min(400, width - stageMin - 5));
  const stage = width - (mode === 'wide' ? sidebarWidth + 5 : mode === 'thin' ? 48 : 0);
  const dockable = !desktop || stage >= stageMin + fileWidth + 5;
  const tree = showFiles && dockable;
  const available = Math.max(1, stage - 5);
  const min = desktop ? Math.min(380, available * 0.45) : available * 0.24;
  const max = desktop ? Math.max(min, Math.min(820, available - 512 - (tree ? fileWidth + 5 : 0))) : available * 0.72;
  const chat = clamp(available * ratio, min, max);
  return { mode, sidebarWidth, fileWidth, tree, dockable, available, min, max, chat, ratio: chat / available };
}

export function drawerLimit(height: number, fixedChrome: number) {
  return clamp(height - fixedChrome - 205, 140, 520);
}

export function shortcut(keys: string) {
  if (typeof navigator === 'undefined' || /Mac|iPhone|iPad/.test(navigator.platform)) return keys;
  return keys.replaceAll('⌘', 'Ctrl+').replaceAll('⇧', 'Shift+').replace(/\+$/, '');
}
