/**
 * Drag-Resizable Bottom Drawer Shell (`pages/workbench/BottomDrawerShell.tsx`).
 *
 * Wave 47.1 extraction out of `pages/workbench.page.tsx`:
 * Renders the top resize handle, tabbed drawer chrome (`Needs You`, `Processes`,
 * `Verify`, `Terminal`, plus extensible slots), contextual header toolbar actions,
 * and scrollable drawer body.
 */
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { TabStrip, type TabStripItem } from '@mistriwork/agent-ui';

export interface BottomDrawerShellProps {
  readonly open: boolean;
  readonly height: number;
  readonly dragging: boolean;
  readonly activeTab: string;
  readonly tabs: readonly TabStripItem[];
  readonly headerActions?: ReactNode;
  readonly onStartResize: (ev: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onResetHeight: () => void;
  readonly onSelectTab: (tabId: string) => void;
  readonly onHide: () => void;
  readonly children: ReactNode;
}

export function BottomDrawerShell({
  open,
  height,
  dragging,
  activeTab,
  tabs,
  headerActions,
  onStartResize,
  onResetHeight,
  onSelectTab,
  onHide,
  children,
}: BottomDrawerShellProps) {
  if (!open) return null;

  return (
    <>
      <div
        className="tk-resizer-h"
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={onStartResize}
        onDoubleClick={onResetHeight}
        title="Drag to resize drawer · Double-click to reset"
      />
      <div style={{ height, flexShrink: 0, display: 'flex', flexDirection: 'column', background: 'var(--surface)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '2px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--surface)',
          }}
        >
          <TabStrip activeId={activeTab} onSelect={onSelectTab} tabs={[...tabs]} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {headerActions}
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onHide}>
              Hide
            </button>
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {children}
        </div>
      </div>
    </>
  );
}
