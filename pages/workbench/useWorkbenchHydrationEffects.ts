/**
 * Workbench Background Hydration, Keyboard Palette Focus-Trap & Popover Effects
 * (`pages/workbench/useWorkbenchHydrationEffects.ts`).
 *
 * Extracted cleanly in Wave 117 from `pages/workbench.page.tsx`.
 */
import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { WorktreeCheckpointView } from './CheckpointsModal.tsx';
import type { WorktreeBranchStashSnapshot } from './GitBranchStashModal.tsx';
import type { PromptTemplateUiItem } from './dailyWorkflowHelpers.ts';
import type { WorkflowTemplateSummary } from './useWorkbenchPanelState.ts';
import type { MainTab } from './uiPrimitives.tsx';

interface CommandRunner {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (target: any, input: any, opts?: any) => Promise<any>;
}

export interface UseWorkbenchHydrationEffectsArgs {
  readonly paletteOpen: boolean;
  readonly setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  readonly setTaskQuery: Dispatch<SetStateAction<string | undefined>>;
  readonly chatMoreOpen: boolean;
  readonly diffMoreOpen: boolean;
  readonly setChatMoreOpen: Dispatch<SetStateAction<boolean>>;
  readonly setDiffMoreOpen: Dispatch<SetStateAction<boolean>>;
  readonly mainTab: MainTab;
  readonly focusedRepoId: number | undefined;
  readonly fallbackRepoId: number | undefined;
  readonly repoListLength: number;
  readonly activeSessionId: number | undefined;
  readonly activeSessionTurnsCount: number | null | undefined;
  readonly focusedWorkspaceId: number | undefined;
  readonly focusedWorkspaceRepoId: number | undefined;
  readonly focusedWorkspaceBranch: string | undefined;
  readonly autoWatchDiff: boolean;
  readonly busy: boolean;
  readonly streamToolCalls: readonly { readonly name: string; readonly status: string }[];
  readonly doctorAutoCheckedRef: MutableRefObject<boolean>;
  readonly lastMidTurnDiffRefreshRef: MutableRefObject<{ count: number; ts: number }>;
  readonly handleRunDoctor: (silent?: boolean) => Promise<void>;
  readonly setWorkflowTemplates: Dispatch<SetStateAction<readonly WorkflowTemplateSummary[]>>;
  readonly setCheckpointsList: Dispatch<SetStateAction<readonly WorktreeCheckpointView[]>>;
  readonly setPromptTemplates: Dispatch<SetStateAction<readonly PromptTemplateUiItem[]>>;
  readonly setBranchSnapshotByWs: Dispatch<SetStateAction<Record<number, WorktreeBranchStashSnapshot>>>;
  readonly commands: {
    readonly cmdListWorkflowTemplates: CommandRunner;
    readonly cmdListCheckpoints: CommandRunner;
    readonly cmdListPromptTemplates: CommandRunner;
    readonly cmdWorktreeBranchStash: CommandRunner;
    readonly cmdRefreshDiff: CommandRunner;
  };
}

export function useWorkbenchHydrationEffects(args: UseWorkbenchHydrationEffectsArgs) {
  const {
    paletteOpen,
    setPaletteOpen,
    setTaskQuery,
    chatMoreOpen,
    diffMoreOpen,
    setChatMoreOpen,
    setDiffMoreOpen,
    mainTab,
    focusedRepoId,
    fallbackRepoId,
    repoListLength,
    activeSessionId,
    activeSessionTurnsCount,
    focusedWorkspaceId,
    focusedWorkspaceRepoId,
    focusedWorkspaceBranch,
    autoWatchDiff,
    busy,
    streamToolCalls,
    doctorAutoCheckedRef,
    lastMidTurnDiffRefreshRef,
    handleRunDoctor,
    setWorkflowTemplates,
    setCheckpointsList,
    setPromptTemplates,
    setBranchSnapshotByWs,
    commands,
  } = args;

  // CommandPalette Ctrl/Cmd+Enter deep search + Tab focus wrap + focus restoration.
  useEffect(() => {
    if (!paletteOpen) return;
    const origin = document.activeElement;
    const palette = document.querySelector<HTMLElement>('.aui-palette');
    const input = palette?.querySelector<HTMLInputElement>('input');
    input?.focus();
    function searchHistory(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.isComposing || event.target !== input || !input) return;
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      setPaletteOpen(false);
      setTaskQuery(input.value.trim());
    }
    input?.addEventListener('keydown', searchHistory, true);
    function wrap(event: KeyboardEvent) {
      if (event.key !== 'Tab' || !palette || !input) return;
      const items = palette.querySelectorAll<HTMLButtonElement>('button:enabled');
      const last = items[items.length - 1] ?? input;
      if (document.activeElement === (event.shiftKey ? input : last)) {
        event.preventDefault();
        (event.shiftKey ? last : input).focus();
      }
    }
    palette?.addEventListener('keydown', wrap);
    return () => {
      palette?.removeEventListener('keydown', wrap);
      input?.removeEventListener('keydown', searchHistory, true);
      if (document.activeElement === document.body && origin instanceof HTMLElement) origin.focus();
    };
  }, [paletteOpen]);

  // Dismiss chat / diff overflow popovers on Escape or outside click.
  useEffect(() => {
    if (!chatMoreOpen && !diffMoreOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setChatMoreOpen(false);
        setDiffMoreOpen(false);
      }
    };
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && target.closest('.tk-popover-wrap')) return;
      setChatMoreOpen(false);
      setDiffMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [chatMoreOpen, diffMoreOpen]);

  // Hydrate repo workflow DAG templates when entering Routines tab.
  useEffect(() => {
    if (mainTab !== 'routines') return;
    const targetRepoId = focusedRepoId ?? fallbackRepoId;
    if (!targetRepoId) return;
    let active = true;
    void commands.cmdListWorkflowTemplates.run({ id: targetRepoId }, {}).then((res) => {
      if (!active || res.status !== 'applied' || !res.output) return;
      try {
        const parsed = JSON.parse(res.output.templates_json || '[]') as WorkflowTemplateSummary[];
        if (Array.isArray(parsed) && parsed.length > 0) setWorkflowTemplates(parsed);
      } catch {
        // ignore parse error
      }
    });
    return () => {
      active = false;
    };
  }, [mainTab, focusedRepoId, fallbackRepoId]);

  // Optional polling auto-watch diff fallback.
  useEffect(() => {
    if (!autoWatchDiff || !focusedWorkspaceId || busy) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void commands.cmdRefreshDiff.run({ id: focusedWorkspaceId }, {});
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [autoWatchDiff, focusedWorkspaceId, busy]);

  // One-time silent Environment Doctor probe on initial repo load.
  useEffect(() => {
    if (doctorAutoCheckedRef.current) return;
    if (!fallbackRepoId) return;
    doctorAutoCheckedRef.current = true;
    void handleRunDoctor(true);
  }, [fallbackRepoId]);

  // Silently hydrate checkpoints on session switch so per-turn diff chips render without opening the modal.
  useEffect(() => {
    if (!activeSessionId) return;
    let cancelled = false;
    void commands.cmdListCheckpoints
      .run({ id: activeSessionId }, {})
      .then((res) => {
        if (cancelled || res.status !== 'applied' || !res.output) return;
        try {
          const parsed = JSON.parse(res.output.checkpoints_json) as WorktreeCheckpointView[];
          if (Array.isArray(parsed)) setCheckpointsList(parsed);
        } catch {
          // ignore parse errors
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, activeSessionTurnsCount]);

  // Hydrate repo prompt templates.
  useEffect(() => {
    const targetRepoId = focusedWorkspaceRepoId ?? focusedRepoId ?? fallbackRepoId;
    if (!targetRepoId) return;
    let cancelled = false;
    void commands.cmdListPromptTemplates.run({ id: targetRepoId }, {}).then((res) => {
      if (cancelled || res.status !== 'applied' || !res.output) return;
      try {
        const parsed = JSON.parse(res.output.templates_json) as PromptTemplateUiItem[];
        if (Array.isArray(parsed)) setPromptTemplates(parsed);
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [focusedWorkspaceRepoId, focusedRepoId, repoListLength]);

  // Hydrate worktree branch & stash snapshot on focus change.
  useEffect(() => {
    if (!focusedWorkspaceId) return;
    let cancelled = false;
    void commands.cmdWorktreeBranchStash.run({ id: focusedWorkspaceId }, { op: 'list' }).then((res) => {
      if (cancelled || res.status !== 'applied' || !res.output) return;
      try {
        const snap = JSON.parse(res.output.snapshot_json) as WorktreeBranchStashSnapshot;
        setBranchSnapshotByWs((prev) => ({ ...prev, [focusedWorkspaceId]: snap }));
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [focusedWorkspaceId, focusedWorkspaceBranch]);

  // Auto-refresh Pierre diff mid-turn when a mutating tool completes on the live SSE stream (debounced 2.5s).
  useEffect(() => {
    if (!focusedWorkspaceId) return;
    const completedMutating = streamToolCalls.filter(
      (t) =>
        t.status === 'completed' &&
        (t.name === 'write_file' ||
          t.name === 'edit_file' ||
          t.name === 'apply_patch' ||
          t.name === 'run_shell' ||
          t.name === 'external_mcp_call'),
    ).length;
    if (completedMutating === 0) {
      lastMidTurnDiffRefreshRef.current.count = 0;
      return;
    }
    const nowMs = Date.now();
    if (
      completedMutating > lastMidTurnDiffRefreshRef.current.count &&
      nowMs - lastMidTurnDiffRefreshRef.current.ts > 2500
    ) {
      lastMidTurnDiffRefreshRef.current = { count: completedMutating, ts: nowMs };
      void commands.cmdRefreshDiff.run({ id: focusedWorkspaceId }, {});
    }
  }, [streamToolCalls, focusedWorkspaceId]);
}
