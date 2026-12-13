/**
 * Multi-Tab Open File Strip (`pages/workbench/EditorTabsStrip.tsx`).
 *
 * Wave 78:
 * - Keeps multiple open files pinned above `CodeSurface` with unsaved dirty indicators (`●`),
 *   1-click close (`×`), and a line-preserving `⇄ Diff` jump button.
 */
import { editorTabKey, type OpenEditorTab } from './editorTabsHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

export interface EditorTabsStripProps {
  readonly tabs: readonly OpenEditorTab[];
  readonly activeWorkspaceId: number | undefined;
  readonly activePath: string | undefined;
  readonly onSelectTab: (tab: OpenEditorTab) => void;
  readonly onCloseTab: (tab: OpenEditorTab) => void;
  readonly onJumpToDiff?: (path: string) => void;
}

export function EditorTabsStrip({
  tabs,
  activeWorkspaceId,
  activePath,
  onSelectTab,
  onCloseTab,
  onJumpToDiff,
}: EditorTabsStripProps) {
  if (tabs.length === 0) return null;
  const activeKey = activeWorkspaceId != null && activePath ? editorTabKey(activeWorkspaceId, activePath) : null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 3,
        padding: '4px 10px',
        borderBottom: '1px solid var(--line)',
        background: 'var(--bg)',
        overflowX: 'auto',
        scrollbarWidth: 'thin',
      }}
    >
      {tabs.map((tab) => {
        const key = editorTabKey(tab.workspaceId, tab.path);
        const isActive = key === activeKey;
        const baseName = tab.path.split('/').pop() || tab.path;
        return (
          <div
            key={key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              height: 24,
              padding: '0 6px 0 8px',
              borderRadius: 6,
              border: `1px solid ${isActive ? 'var(--line-strong)' : 'transparent'}`,
              background: isActive ? 'var(--surface)' : 'transparent',
              color: isActive ? 'var(--ink)' : 'var(--ink-muted)',
              fontSize: 11,
              fontFamily: 'var(--mono)',
              flexShrink: 0,
            }}
            title={tab.path}
          >
            <button
              type="button"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                font: 'inherit',
                padding: 0,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
              onClick={() => onSelectTab(tab)}
            >
              {tab.dirty && (
                <span
                  className="tk-dot"
                  style={{ width: 6, height: 6, background: 'var(--status-warning)' }}
                  title="Unsaved changes"
                />
              )}
              <span>{baseName}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${baseName}`}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-muted)',
                padding: 2,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
              }}
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab);
              }}
            >
              <UiIcon name="close" size={9.5} />
            </button>
          </div>
        );
      })}
      {activePath && onJumpToDiff && (
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          style={{ marginLeft: 'auto', fontSize: 10.5, height: 22, padding: '0 7px', flexShrink: 0 }}
          onClick={() => onJumpToDiff(activePath)}
          title="Jump directly to this file in the Diff view"
        >
          ⇄ Diff
        </button>
      )}
    </div>
  );
}
