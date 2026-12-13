import { resizeKeys } from './desktopControls.tsx';
/**
 * Drag-resizable Tree File Browser for code review & multi-repo exploration.
 * Uses recessed neutral canvas depth, authored 1.5px SVG chevrons/checkmarks,
 * readable leaf filenames with unobtrusive diff counts, and pointer-captured resizing.
 */
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { DefaultFileTree, type FileTreeEntry, type FileTreeRoot } from '@mistriwork/agent-ui';
import { TextField } from '@mistriwork/mistri/page';
import type { ReviewTreeNode } from '../workbenchHelpers.ts';
import {
  gitStatusTone,
  UiIcon,
  type AttachedWorkspaceItem,
  type FileBrowserTab,
  type MultiRepoFilePatch,
  type ReviewPane,
} from './uiPrimitives.tsx';

export interface ReviewFileTreeProps {
  readonly width: number;
  readonly dragging: boolean;
  readonly fileBrowserTab: FileBrowserTab;
  readonly reviewPane: ReviewPane;
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly reviewFileTree: readonly ReviewTreeNode<MultiRepoFilePatch>[];
  readonly activeDiffKey?: string;
  readonly diffShowAllStacked: boolean;
  readonly viewedFiles: Readonly<Record<string, boolean>>;
  readonly viewedFileCount: number;
  readonly collapsedReviewDirs: Readonly<Record<string, boolean>>;
  readonly attachedWorkspaces: readonly AttachedWorkspaceItem[];
  readonly focusedWorkspaceId?: number;
  readonly fileTreeEntries: readonly FileTreeEntry[];
  readonly fileTreeRoots: readonly FileTreeRoot[];
  readonly loadedFilePath?: string;
  readonly busy: boolean;
  readonly onChangeTab: (tab: FileBrowserTab) => void;
  readonly onSelectAllChanged: () => void;
  readonly onSelectChangedFile: (file: MultiRepoFilePatch) => void;
  readonly onOpenChangedFileInEditor: (file: MultiRepoFilePatch) => void;
  readonly onToggleDir: (dirId: string) => void;
  readonly onCopyPatch: () => void;
  readonly onSelectRepoRoot: (workspaceId: number) => void;
  readonly onSelectRepoFile: (path: string) => void;
  readonly onSelectFileInRoot: (workspaceId: number, path: string) => void;
  readonly onStartResize: (ev: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onResizeWidth: (width: number) => void;
  readonly onResetWidth: () => void;
  readonly bulkMode?: boolean;
  readonly selectedFileKeys?: readonly string[];
  readonly bulkRunning?: boolean;
  readonly onToggleBulkMode?: () => void;
  readonly onToggleSelectFile?: (key: string) => void;
  readonly onBulkStageSelected?: () => void;
  readonly onBulkUnstageSelected?: () => void;
  readonly fileOverlapsByKey?: Readonly<
    Record<
      string,
      {
        readonly otherSessions: readonly {
          readonly sessionId: number;
          readonly sessionTitle: string;
          readonly branch: string;
        }[];
      }
    >
  >;
  readonly onOpenConflicts?: () => void;
  readonly diffScope?: 'working' | 'staged' | 'branch_base';
  readonly onChangeDiffScope?: (scope: 'working' | 'staged' | 'branch_base') => void;
}

export function ReviewFileTree({
  width,
  dragging,
  fileBrowserTab,
  reviewPane,
  multiRepoFilePatches,
  reviewFileTree,
  activeDiffKey,
  diffShowAllStacked,
  viewedFiles,
  viewedFileCount,
  collapsedReviewDirs,
  attachedWorkspaces,
  focusedWorkspaceId,
  fileTreeEntries,
  fileTreeRoots,
  loadedFilePath,
  busy,
  onChangeTab,
  onSelectAllChanged,
  onSelectChangedFile,
  onOpenChangedFileInEditor,
  onToggleDir,
  onCopyPatch,
  onSelectRepoRoot,
  onSelectRepoFile,
  onSelectFileInRoot,
  onStartResize,
  onResetWidth,
  onResizeWidth,
  bulkMode = false,
  selectedFileKeys = [],
  bulkRunning = false,
  onToggleBulkMode,
  onToggleSelectFile,
  onBulkStageSelected,
  onBulkUnstageSelected,
  fileOverlapsByKey,
  onOpenConflicts,
  diffScope = 'working',
  onChangeDiffScope,
}: ReviewFileTreeProps) {
  const [fileFilter, setFileFilter] = useState('');
  const renderNode = (node: ReviewTreeNode<MultiRepoFilePatch>): ReactNode => {
    if (node.kind === 'dir') {
      const collapsed = Boolean(collapsedReviewDirs[node.id]);
      return (
        <div key={node.id} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            style={{
              width: '100%',
              justifyContent: 'space-between',
              padding: '3px 6px',
              fontSize: node.isRepoRoot ? 11 : 11.5,
              fontWeight: node.isRepoRoot ? 600 : 500,
              color: node.isRepoRoot ? 'var(--ink)' : 'var(--ink-muted)',
              fontFamily: node.isRepoRoot ? undefined : 'var(--mono)',
            }}
            onClick={() => onToggleDir(node.id)}
            title={node.name}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden' }}>
              <UiIcon name="chevron" size={10} open={!collapsed} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {node.name}
              </span>
            </span>
            <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-muted)', flexShrink: 0 }}>
              {node.fileCount}
            </span>
          </button>
          {!collapsed && (
            <div className="tk-tree-branch" style={{ marginLeft: 10, paddingLeft: 6 }}>
              {node.children.map((child) => renderNode(child))}
            </div>
          )}
        </div>
      );
    }

    const f = node.file;
    const active = reviewPane === 'diff' && !diffShowAllStacked && activeDiffKey === f.key;
    const isViewed = Boolean(viewedFiles[f.key]);
    const isChecked = selectedFileKeys.includes(f.key);
    const overlap = fileOverlapsByKey?.[f.key];
    return (
      <button
        key={f.key}
        type="button"
        className="tk-file-row"
        aria-pressed={bulkMode ? isChecked : undefined}
        data-active={active ? 'true' : undefined}
        style={{
          color: isViewed ? 'var(--ink-muted)' : 'var(--ink)',
          padding: '4px 6px',
          textAlign: 'left',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 5,
          width: '100%',
        }}
        onClick={() => (bulkMode && onToggleSelectFile ? onToggleSelectFile(f.key) : onSelectChangedFile(f))}
        onDoubleClick={() => {
          if (!bulkMode) onOpenChangedFileInEditor(f);
        }}
        title={
          bulkMode
            ? `Toggle ${f.path} for bulk Git action`
            : overlap
              ? `${f.path} (+${f.additions} -${f.deletions}) · Overlap: also edited in ${overlap.otherSessions.map((s) => s.sessionTitle).join(', ')}`
              : `${f.path} (+${f.additions} -${f.deletions}) · Click for diff · Double-click to edit`
        }
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden', flex: 1 }}>
          {bulkMode ? (
            <span
              aria-hidden="true"
              style={{
                width: 13,
                height: 13,
                borderRadius: 'var(--radius)',
                border: `1px solid ${isChecked ? 'var(--accent)' : 'var(--line)'}`,
                background: isChecked ? 'var(--accent)' : 'transparent',
                color: 'var(--accent-ink, var(--surface))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {isChecked && <UiIcon name="check" size={9} />}
            </span>
          ) : isViewed ? (
            <span style={{ color: 'var(--status-good)', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
              <UiIcon name="check" size={11} />
            </span>
          ) : (
            <span
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10,
                fontWeight: 700,
                color: gitStatusTone(f.status),
                width: 11,
                textAlign: 'center',
                flexShrink: 0,
              }}
            >
              {f.status}
            </span>
          )}
          <span
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 11.5,
              fontWeight: active ? 600 : 400,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {node.name}
          </span>
          {overlap && (
            <span
              onClick={(ev) => {
                if (!onOpenConflicts) return;
                ev.stopPropagation();
                onOpenConflicts();
              }}
              style={{
                color: 'var(--status-warning)',
                fontSize: 10,
                fontWeight: 700,
                flexShrink: 0,
                padding: '0 4px',
                borderRadius: 4,
                background: 'color-mix(in srgb, var(--status-warning) 14%, transparent)',
              }}
              title={`Overlap: also edited in ${overlap.otherSessions.map((s) => `${s.sessionTitle} (${s.branch})`).join(', ')}`}
            >
              ⚡{overlap.otherSessions.length}
            </span>
          )}
        </span>
        {width >= 205 && (
          <span className="tk-file-stats tk-num" style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', flexShrink: 0 }}>
            <span style={{ color: 'var(--status-good)' }}>+{f.additions}</span>
            {f.deletions > 0 && (
              <>
                {' '}
                <span style={{ color: 'var(--status-critical)' }}>-{f.deletions}</span>
              </>
            )}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      <div
        className="tk-canvas"
        style={{
          width,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }}
      >
        <div
          style={{
            padding: '0 10px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div className="tk-underline-tabs">
            <button
              type="button"
              className="tk-underline-tab tk-num"
              data-active={fileBrowserTab === 'changed' ? 'true' : undefined}
              onClick={() => onChangeTab('changed')}
            >
              Changed ({multiRepoFilePatches.length})
            </button>
            <button
              type="button"
              className="tk-underline-tab"
              data-active={fileBrowserTab === 'all' ? 'true' : undefined}
              onClick={() => onChangeTab('all')}
            >
              Files
            </button>
          </div>
          {fileBrowserTab === 'changed' && bulkMode && onToggleBulkMode && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                data-active="true"
                onClick={onToggleBulkMode}
              >
                Done ({selectedFileKeys.length})
              </button>
              {selectedFileKeys.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {onBulkStageSelected && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={bulkRunning || busy}
                      onClick={onBulkStageSelected}
                    >
                      Stage
                    </button>
                  )}
                  {onBulkUnstageSelected && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={bulkRunning || busy}
                      onClick={onBulkUnstageSelected}
                    >
                      Unstage
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {fileBrowserTab === 'changed' ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '6px 6px', display: 'flex', flexDirection: 'column', gap: 3 }}>
            {multiRepoFilePatches.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '3px 6px',
                  marginBottom: 2,
                  borderRadius: 6,
                  background: 'var(--raised)',
                  border: '1px solid var(--line)',
                  fontSize: 10.5,
                  color: 'var(--ink-muted)',
                }}
                title="Keyboard review: j/k files · [/] hunks · a accept · x revert · c comment · v viewed"
              >
                <span className="tk-num">
                  Reviewed <strong style={{ color: 'var(--ink)' }}>{viewedFileCount}/{multiRepoFilePatches.length}</strong>
                </span>
                <span className="tk-review-progress-track" aria-hidden="true">
                  <span
                    className="tk-review-progress-fill"
                    style={{ width: `${Math.round((viewedFileCount / multiRepoFilePatches.length) * 100)}%` }}
                  />
                </span>
              </div>
            )}
            {onChangeDiffScope && (
              <div
                className="tk-seg-track"
                style={{ display: 'flex', width: '100%', marginBottom: 4 }}
                title="Switch diff scope: Working tree, Staged index, or vs Base branch"
              >
                {(['working', 'staged', 'branch_base'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    className="tk-seg"
                    style={{ flex: 1, fontSize: 10.5, padding: '2px 4px', justifyContent: 'center' }}
                    data-active={diffScope === sc ? 'true' : undefined}
                    onClick={() => onChangeDiffScope(sc)}
                  >
                    {sc === 'working' ? 'Working' : sc === 'staged' ? 'Staged' : 'vs Base'}
                  </button>
                ))}
              </div>
            )}
            {multiRepoFilePatches.length > 4 && (
              <div className="tk-compact-field" style={{ marginBottom: 2 }}>
                <TextField
                  label="Filter changed files"
                  labelHidden
                  value={fileFilter}
                  onValueChange={setFileFilter}
                  placeholder="Filter files…"
                />
              </div>
            )}
            {multiRepoFilePatches.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <button
                  type="button"
                  className="tk-file-row"
                  data-active={reviewPane === 'diff' && diffShowAllStacked ? 'true' : undefined}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '4px 6px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    fontWeight: reviewPane === 'diff' && diffShowAllStacked ? 600 : 500,
                    color: reviewPane === 'diff' && diffShowAllStacked ? 'var(--ink)' : 'var(--ink-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                  onClick={onSelectAllChanged}
                >
                  <span>All changed</span>
                  <span className="tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                    {viewedFileCount > 0 ? `${viewedFileCount}/${multiRepoFilePatches.length}` : multiRepoFilePatches.length}
                  </span>
                </button>
                {!bulkMode && onToggleBulkMode && (
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-xs"
                    style={{ padding: '0 4px', flexShrink: 0 }}
                    onClick={onToggleBulkMode}
                    title="Select multiple files to bulk stage or unstage"
                    aria-label="Select files"
                  >
                    <UiIcon name="checklist" size={11} />
                  </button>
                )}
              </div>
            )}

            {reviewFileTree.length === 0 ? (
              <div style={{ padding: '12px 6px', fontSize: 11.5, color: 'var(--ink-muted)' }}>
                No uncommitted changes. Switch to <strong>Files</strong> to browse the repo tree.
              </div>
            ) : fileFilter.trim() ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {multiRepoFilePatches
                  .filter((f) => f.path.toLowerCase().includes(fileFilter.trim().toLowerCase()))
                  .map((f) => renderNode({ kind: 'file', id: f.key, name: f.path, file: f }))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {reviewFileTree.map((node) => renderNode(node))}
              </div>
            )}

            {multiRepoFilePatches.length > 0 && (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ marginTop: 'auto', paddingTop: 6, justifyContent: 'flex-start', fontSize: 11 }}
                disabled={busy}
                onClick={onCopyPatch}
              >
                <UiIcon name="copy" size={11.5} />
                <span>Copy patch</span>
              </button>
            )}
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Quick repo focus pills (also lazily populates full file list for secondary repos) */}
            {attachedWorkspaces.length > 1 && (
              <div
                style={{
                  padding: '5px 8px',
                  borderBottom: '1px solid var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  overflowX: 'auto',
                  flexShrink: 0,
                }}
              >
                {attachedWorkspaces.map((att) => (
                  <button
                    key={att.workspaceId}
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{ fontSize: 10.5, padding: '2px 5px' }}
                    data-active={focusedWorkspaceId === att.workspaceId ? 'true' : undefined}
                    onClick={() => onSelectRepoRoot(att.workspaceId)}
                    title={`${att.alias} · ${att.branch}`}
                  >
                    {att.shortLabel}
                  </button>
                ))}
              </div>
            )}
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              {fileTreeRoots.length > 1 ? (
                <DefaultFileTree
                  roots={fileTreeRoots}
                  selectedRoot={focusedWorkspaceId !== undefined ? String(focusedWorkspaceId) : undefined}
                  selectedPath={loadedFilePath}
                  searchable
                  onSelect={onSelectRepoFile}
                  onSelectInRoot={(rootId, path) => {
                    const wsId = Number(rootId);
                    if (Number.isFinite(wsId)) onSelectFileInRoot(wsId, path);
                    else onSelectRepoFile(path);
                  }}
                />
              ) : (
                <DefaultFileTree
                  entries={fileTreeEntries}
                  selectedPath={loadedFilePath}
                  searchable
                  onSelect={onSelectRepoFile}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* GPU-composited Drag Handle: File Tree Browser <-> Diff/Code Surface */}
      <div
        className="tk-resizer-v"
        {...resizeKeys('File tree width', width, 156, 340, onResizeWidth, onResetWidth)}
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={onStartResize}
        onDoubleClick={onResetWidth}
        title="Drag to resize file tree browser · Double-click to reset"
      />
    </>
  );
}
