import { drawerLimit } from './desktopLayout.ts';
import { resizeKeys, useWindowSize } from './desktopControls.tsx';
/**
 * Drag-Resizable Bottom Drawer Shell (`pages/workbench/BottomDrawerShell.tsx`).
 *
 * Wave 47.1 extraction out of `pages/workbench.page.tsx`:
 * Renders the top resize handle, tabbed drawer chrome (`Needs You`, `Processes`,
 * `Verify`, `Terminal`, plus extensible slots), contextual header toolbar actions,
 * and scrollable drawer body.
 */
import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { TabStrip, type TabStripItem } from '@mistriwork/agent-ui';

export interface BottomDrawerShellProps {
  readonly open: boolean;
  readonly height: number;
  readonly dragging: boolean;
  readonly activeTab: string;
  readonly tabs: readonly TabStripItem[];
  readonly headerActions?: ReactNode;
  readonly onStartResize: (ev: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onResizeHeight: (height: number) => void;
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
  onResizeHeight,
  onSelectTab,
  onHide,
  children,
}: BottomDrawerShellProps) {
  const [expanded, setExpanded] = useState(false);

  const viewport = useWindowSize();
  const [chrome, setChrome] = useState(260);
  useEffect(() => {
    if (!open) return;
    const observer = new ResizeObserver(() => {
      const dock = document.querySelector('.tk-chat-dock');
      const top = document.querySelector('.tk-topbar');
      setChrome((dock?.clientHeight ?? 0) + (top?.clientHeight ?? 44) + 48);
    });
    for (const el of document.querySelectorAll('.tk-chat-dock, .tk-topbar')) observer.observe(el);
    return () => observer.disconnect();
  }, [open, activeTab]);
  const max = drawerLimit(viewport.height, chrome);
  const current = expanded ? max : Math.min(height, max);
  const reset = () => { setExpanded(false); onResetHeight(); };
  if (!open) return null;

  return (
    <>
      <div
        className="tk-resizer-h"
        {...resizeKeys('Drawer height', current, 140, max,
          size => { setExpanded(false); onResizeHeight(size); }, reset, true, true)}
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={(ev) => {
          if (expanded) setExpanded(false);
          onStartResize(ev);
        }}
        onDoubleClick={() => {
          setExpanded(false);
          onResetHeight();
        }}
        title="Drag to resize drawer · Double-click to reset"
      />
      <div
        style={{
          height: current,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--surface)',
          transition: dragging ? 'none' : 'height 150ms var(--tk-ease-out)',
        }}
      >
        <div
          className="tk-chrome-rail"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '2px 12px',
            borderBottom: '1px solid var(--line)',
            minHeight: 32,
          }}
        >
          <TabStrip activeId={activeTab} onSelect={onSelectTab} tabs={[...tabs]} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {headerActions}
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={expanded ? 'true' : undefined}
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? 'Restore compact drawer height' : 'Expand drawer for terminal & test output'}
            >
              {expanded ? '⤡ Compact' : '⤢ Expand'}
            </button>
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onHide}>
              Hide
            </button>
          </div>
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: activeTab === 'terminal' ? 'hidden' : 'auto',
            padding: activeTab === 'terminal' ? '8px 12px' : '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {children}
        </div>
      </div>
    </>
  );
}
