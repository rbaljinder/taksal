import { shortcut } from './desktopLayout.ts';
/**
 * Memoized Workspace Code Editor Surface (`pages/workbench/WorkspaceCodeEditorPane.tsx`).
 *
 * Wave 79:
 * - Extracted from `pages/workbench.page.tsx` to isolate multi-tab code editing,
 *   rich Markdown/Mermaid/SVG/JSON previews, git blame, LSP outline/diagnostics,
 *   and `⌘I` inline code edit UI from the main workbench coordinator.
 */
import { memo, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import {
  CodeSurface,
  type CodeAnnotation,
  type CodeSelectionSnippet,
} from '@mistriwork/agent-ui';
import { detectRichPreviewKind } from '../workbenchHelpers.ts';
import { BlameGutterPanel, type BlameLineView } from './CommitHistoryPanel.tsx';
import {
  CodeOutlineStrip,
  type InlineCompletionUi,
  type SymbolDefinitionUi,
  type SymbolRenamePreviewUi,
} from './CodeOutlineStrip.tsx';
import type { DiagnosticItemView } from './DiagnosticsStrip.tsx';
import { EditorTabsStrip } from './EditorTabsStrip.tsx';
import type { OpenEditorTab } from './editorTabsHelpers.ts';
import { InlineCodeEditBar } from './InlineCodeEditBar.tsx';
import { RichPreviewSurface } from './RichPreviewSurface.tsx';
import { UiIcon } from './uiPrimitives.tsx';

export interface LoadedWorkspaceFileView {
  readonly workspaceId: number;
  readonly repoAlias: string;
  readonly path: string;
  readonly language?: string;
  readonly content: string;
}

export interface InlineEditPromptState {
  readonly startLine: number;
  readonly endLine?: number;
  readonly instruction?: string;
}

export interface WorkspaceCodeEditorPaneProps {
  readonly openEditorTabs: readonly OpenEditorTab[];
  readonly loadedFile: LoadedWorkspaceFileView | null;
  readonly fileLoading: boolean;
  readonly editingFile: boolean;
  readonly draftFileContent: string;
  readonly codeViewMode: 'preview' | 'split' | 'source';
  readonly themeMode: 'light' | 'dark';
  readonly busy: boolean;
  readonly blameOpen: boolean;
  readonly blameLoading: boolean;
  readonly blameLines: readonly BlameLineView[];
  readonly inspectedSymbol: SymbolDefinitionUi | null;
  readonly inspectSymbolLoading: boolean;
  readonly renamePreview: SymbolRenamePreviewUi | null;
  readonly autoInlineSuggest: boolean;
  readonly inlineCompletion: InlineCompletionUi | null;
  readonly activeFileDiagnostics: readonly DiagnosticItemView[];
  readonly activeFileAnnotations: readonly CodeAnnotation[];
  readonly inlineEditState: InlineEditPromptState | null;
  readonly onSelectTab: (tab: OpenEditorTab) => void;
  readonly onCloseTab: (tab: OpenEditorTab) => void;
  readonly onJumpToDiff: (filePath: string) => void;
  readonly onBackToDiffs: () => void;
  readonly onChangeCodeViewMode: (mode: 'preview' | 'split' | 'source') => void;
  readonly onToggleBlame: () => void;
  readonly onCloseBlame: () => void;
  readonly onExplainFile: (filePath: string) => void;
  readonly onRefactorFile: (filePath: string) => void;
  readonly onToggleInlineEdit: () => void;
  readonly onSetInlineEditState: (next: InlineEditPromptState | null) => void;
  readonly onToggleEditFile: (richKind: string | null) => void;
  readonly onSaveEditedFile: () => void;
  readonly onChangeDraftContent: (next: string) => void;
  readonly onAddToChat: (snippet: CodeSelectionSnippet) => void;
  readonly onCodeSurfaceKeyDown: (ev: ReactKeyboardEvent<HTMLDivElement>) => void;
  readonly onCodeSurfaceClick: (ev: ReactMouseEvent<HTMLDivElement>) => void;
  readonly onInspectSymbol: (sym: string) => void;
  readonly onClearInspectedSymbol: () => void;
  readonly onJumpToDefinition: (path: string) => void;
  readonly onPreviewRename: (oldName: string, newName: string) => void;
  readonly onApplyRename: (oldName: string, newName: string) => void;
  readonly onToggleAutoInlineSuggest: () => void;
  readonly onRequestInlineComplete: () => void;
  readonly onAcceptInlineComplete: (insertText: string) => void;
  readonly onDismissInlineComplete: () => void;
  readonly onFixFileDiagnostics?: () => void;
  readonly onQuickFixDiagnostic?: (diag: DiagnosticItemView) => void;
  readonly onFindReferences: (sym: string) => void;
  readonly onApplyInlineContent: (nextContent: string, summary: string) => void;
  readonly onDispatchScopedEdit: (prompt: string) => void;
  readonly externalDiskChangePending?: boolean;
  readonly onReloadFromDisk?: () => void;
  readonly onKeepLocalEdits?: () => void;
}

export const WorkspaceCodeEditorPane = memo(function WorkspaceCodeEditorPane(
  props: WorkspaceCodeEditorPaneProps,
) {
  const {
    openEditorTabs,
    loadedFile,
    fileLoading,
    editingFile,
    draftFileContent,
    codeViewMode,
    themeMode,
    busy,
    blameOpen,
    blameLoading,
    blameLines,
    inspectedSymbol,
    inspectSymbolLoading,
    renamePreview,
    autoInlineSuggest,
    inlineCompletion,
    activeFileDiagnostics,
    activeFileAnnotations,
    inlineEditState,
    onSelectTab,
    onCloseTab,
    onJumpToDiff,
    onBackToDiffs,
    onChangeCodeViewMode,
    onToggleBlame,
    onCloseBlame,
    onExplainFile,
    onRefactorFile,
    onToggleInlineEdit,
    onSetInlineEditState,
    onToggleEditFile,
    onSaveEditedFile,
    onChangeDraftContent,
    onAddToChat,
    onCodeSurfaceKeyDown,
    onCodeSurfaceClick,
    onInspectSymbol,
    onClearInspectedSymbol,
    onJumpToDefinition,
    onPreviewRename,
    onApplyRename,
    onToggleAutoInlineSuggest,
    onRequestInlineComplete,
    onAcceptInlineComplete,
    onDismissInlineComplete,
    onFixFileDiagnostics,
    onQuickFixDiagnostic,
    onFindReferences,
    onApplyInlineContent,
    onDispatchScopedEdit,
    externalDiskChangePending = false,
    onReloadFromDisk,
    onKeepLocalEdits,
  } = props;

  const [pinnedRef, setPinnedRef] = useState<{
    readonly path: string;
    readonly repoAlias: string;
    readonly content: string;
  } | null>(null);
  const [copiedPinnedRef, setCopiedPinnedRef] = useState(false);

  const richKind = loadedFile ? detectRichPreviewKind(loadedFile.path, loadedFile.language) : null;
  const effectiveView: 'preview' | 'split' | 'source' = richKind ? codeViewMode : 'source';
  const activeCodeText = editingFile
    ? draftFileContent
    : loadedFile?.content ?? '// Select a file from the left tree…';

  return (
    <>
      <EditorTabsStrip
        tabs={openEditorTabs}
        activeWorkspaceId={loadedFile?.workspaceId}
        activePath={loadedFile?.path}
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        onJumpToDiff={onJumpToDiff}
      />
      {externalDiskChangePending && loadedFile && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '5px 14px',
            borderBottom: '1px solid var(--line)',
            background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
            fontSize: 11.5,
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: 'var(--ink)', fontWeight: 500 }}>
            <strong>{loadedFile.path}</strong> changed on disk while you have unsaved edits.
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onReloadFromDisk && (
              <button type="button" className="tk-btn-secondary" style={{ height: 22, padding: '0 8px', fontSize: 11 }} onClick={onReloadFromDisk}>
                Reload from Disk
              </button>
            )}
            {onKeepLocalEdits && (
              <button type="button" className="tk-ghost tk-ghost-xs" onClick={onKeepLocalEdits}>
                Keep My Edits
              </button>
            )}
          </div>
        </div>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '0 14px',
          height: 38,
          borderBottom: '1px solid var(--line)',
          background: 'var(--surface)',
          fontSize: 12,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={onBackToDiffs}>
            <UiIcon name="arrow-left" size={12} />
            <span>Diffs</span>
          </button>
          <span
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 11.5,
              color: 'var(--ink-muted)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {fileLoading
              ? 'Loading file…'
              : loadedFile
                ? `${loadedFile.path} · ${loadedFile.repoAlias}`
                : 'Select a file to view or edit'}
          </span>
        </div>
        {loadedFile && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {richKind && (
              <div className="tk-seg-track">
                {(
                  [
                    ['preview', 'Preview'],
                    ['split', 'Split'],
                    ['source', 'Source'],
                  ] as const
                ).map(([modeId, label]) => (
                  <button
                    key={modeId}
                    type="button"
                    className="tk-seg"
                    data-active={effectiveView === modeId ? 'true' : undefined}
                    onClick={() => onChangeCodeViewMode(modeId)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={blameOpen ? 'true' : undefined}
              disabled={blameLoading}
              onClick={onToggleBlame}
              title="Toggle inline git blame annotations for this file"
            >
              {blameLoading ? 'Blame…' : 'Blame'}
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => onExplainFile(loadedFile.path)}
              title="Ask assistant to explain this file"
            >
              Explain
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => onRefactorFile(loadedFile.path)}
              title="Ask assistant to refactor this file"
            >
              Refactor
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={pinnedRef ? 'true' : undefined}
              onClick={() => {
                if (pinnedRef && pinnedRef.path === loadedFile.path) {
                  setPinnedRef(null);
                } else {
                  setPinnedRef({
                    path: loadedFile.path,
                    repoAlias: loadedFile.repoAlias,
                    content: activeCodeText,
                  });
                }
              }}
              title="Pin this file side-by-side as a read-only reference while viewing or editing other files"
            >
              {pinnedRef ? (pinnedRef.path === loadedFile.path ? 'Unpin Ref' : 'Pin Ref ✓') : 'Pin Ref'}
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={inlineEditState ? 'true' : undefined}
              onClick={onToggleInlineEdit}
              title={shortcut('Open Inline Edit (⌘I while focused on code)')}
            >
              Inline Edit
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={editingFile ? 'true' : undefined}
              onClick={() => onToggleEditFile(richKind)}
            >
              {editingFile ? 'Cancel' : 'Edit'}
            </button>
            {editingFile && (
              <button
                type="button"
                className="tk-primary-cta"
                disabled={busy}
                onClick={onSaveEditedFile}
              >
                Save
              </button>
            )}
          </div>
        )}
      </div>

      {/* Wave 93: Symbol Breadcrumb & LSP Diagnostic Quick-Fix Strip */}
      {loadedFile && !fileLoading && (() => {
        const symMatches = Array.from(
          activeCodeText.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z_][A-Za-z0-9_]*)/gm),
        )
          .map((m) => m[1]!)
          .filter((s, idx, arr) => arr.indexOf(s) === idx)
          .slice(0, 6);
        const topDiag = activeFileDiagnostics[0] ?? null;
        if (symMatches.length === 0 && !topDiag) return null;
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '4px 12px',
              borderBottom: '1px solid var(--line)',
              background: 'var(--raised)',
              fontSize: 11,
              fontFamily: 'var(--mono)',
              flexWrap: 'wrap',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
              <span style={{ color: 'var(--ink-muted)' }}>{loadedFile.repoAlias} ›</span>
              {symMatches.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ height: 20, padding: '0 6px', fontSize: 10.5, fontFamily: 'var(--mono)' }}
                  onClick={() => onInspectSymbol(sym)}
                  title={`Inspect symbol ${sym}`}
                >
                  {sym}
                </button>
              ))}
            </div>
            {topDiag && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span
                  style={{
                    color: topDiag.severity === 'error' ? 'var(--status-critical)' : 'var(--status-warning)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: 320,
                  }}
                  title={topDiag.message}
                >
                  L{topDiag.line}: {topDiag.message}
                </span>
                {onQuickFixDiagnostic && (
                  <button
                    type="button"
                    className="tk-btn-secondary"
                    style={{ height: 20, padding: '0 7px', fontSize: 10.5 }}
                    onClick={() => onQuickFixDiagnostic(topDiag)}
                  >
                    Quick-Fix →
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {richKind && loadedFile && effectiveView === 'preview' ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: richKind === 'markdown' ? 'auto' : 'hidden',
            padding: richKind === 'markdown' ? '18px 24px' : '12px 14px',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <RichPreviewSurface
            kind={richKind}
            content={activeCodeText}
            path={loadedFile.path}
            themeMode={themeMode}
            onAddToChat={onAddToChat}
          />
        </div>
      ) : richKind && loadedFile && effectiveView === 'split' ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              minHeight: 0,
              overflow: 'auto',
              padding: '12px 14px',
              borderRight: '1px solid var(--line)',
            }}
            data-tk-code-surface tabIndex={0} role="region" aria-label="Source code"
            onKeyDownCapture={onCodeSurfaceKeyDown}
            onClick={onCodeSurfaceClick}
          >
            <CodeSurface
              path={loadedFile.path}
              content={activeCodeText}
              language={loadedFile.language}
              editable={editingFile}
              onChange={onChangeDraftContent}
              annotations={activeFileAnnotations}
              onAddToChat={onAddToChat}
            />
          </div>
          <div
            style={{
              minHeight: 0,
              overflow: richKind === 'markdown' ? 'auto' : 'hidden',
              padding: richKind === 'markdown' ? '16px 20px' : '12px 14px',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <RichPreviewSurface
              kind={richKind}
              content={activeCodeText}
              path={loadedFile.path}
              themeMode={themeMode}
              onAddToChat={onAddToChat}
            />
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '14px 16px' }}>
          {blameOpen && (
            <BlameGutterPanel
              lines={blameLines}
              loading={blameLoading}
              onClose={onCloseBlame}
            />
          )}
          <div style={{ marginBottom: 8, borderRadius: 'var(--radius)', border: '1px solid var(--line)', overflow: 'hidden' }}>
            <CodeOutlineStrip
              content={activeCodeText}
              onInspectSymbol={onInspectSymbol}
              inspectedSymbol={inspectedSymbol}
              inspectLoading={inspectSymbolLoading}
              onClearInspected={onClearInspectedSymbol}
              onJumpToDefinition={onJumpToDefinition}
              renamePreview={renamePreview}
              onPreviewRename={onPreviewRename}
              onApplyRename={onApplyRename}
              editing={editingFile}
              autoInlineSuggest={autoInlineSuggest}
              onToggleAutoInlineSuggest={onToggleAutoInlineSuggest}
              inlineCompletion={inlineCompletion}
              onRequestInlineComplete={onRequestInlineComplete}
              onAcceptInlineComplete={onAcceptInlineComplete}
              onDismissInlineComplete={onDismissInlineComplete}
              fileDiagnostics={activeFileDiagnostics}
              onFixFileDiagnostics={onFixFileDiagnostics}
              onQuickFixDiagnostic={onQuickFixDiagnostic}
              onFindReferences={onFindReferences}
            />
          </div>
          {loadedFile && inlineEditState && (
            <InlineCodeEditBar
              key={`${loadedFile.path}:${inlineEditState.startLine}:${inlineEditState.instruction ?? ''}`}
              path={loadedFile.path}
              content={activeCodeText}
              initialStartLine={inlineEditState.startLine}
              initialEndLine={inlineEditState.endLine}
              initialInstruction={inlineEditState.instruction}
              busy={busy}
              onApplyInlineContent={onApplyInlineContent}
              onDispatchScopedEdit={onDispatchScopedEdit}
              onClose={() => onSetInlineEditState(null)}
            />
          )}
          <div
            style={
              pinnedRef
                ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(240px, 40%)', gap: 10, alignItems: 'start' }
                : undefined
            }
          >
            <div data-tk-code-surface tabIndex={0} role="region" aria-label="Source code" onKeyDownCapture={onCodeSurfaceKeyDown} onClick={onCodeSurfaceClick}>
              <CodeSurface
                path={loadedFile?.path ?? 'server/worktree.ts'}
                content={activeCodeText}
                language={loadedFile?.language}
                editable={editingFile}
                onChange={onChangeDraftContent}
                annotations={activeFileAnnotations}
                onAddToChat={onAddToChat}
              />
            </div>
            {pinnedRef && (
              <aside
                aria-label={`Pinned reference: ${pinnedRef.path}`}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--raised)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: 560,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '6px 9px',
                    borderBottom: '1px solid var(--line)',
                    background: 'var(--surface)',
                    fontSize: 11,
                    fontFamily: 'var(--mono)',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--ink)' }}>
                    PINNED · {pinnedRef.path}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      onClick={() => {
                        try {
                          void navigator.clipboard?.writeText(pinnedRef.content);
                          setCopiedPinnedRef(true);
                          window.setTimeout(() => setCopiedPinnedRef(false), 1500);
                        } catch {
                          // ignore
                        }
                      }}
                    >
                      {copiedPinnedRef ? 'Copied ✓' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-xs"
                      onClick={() => setPinnedRef(null)}
                      aria-label="Unpin reference file"
                    >
                      ×
                    </button>
                  </div>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '8px 10px',
                    overflow: 'auto',
                    fontFamily: 'var(--mono)',
                    fontSize: 11,
                    lineHeight: 1.5,
                    color: 'var(--ink)',
                    whiteSpace: 'pre',
                    flex: 1,
                  }}
                >
                  {pinnedRef.content.slice(0, 18_000)}
                </pre>
              </aside>
            )}
          </div>
        </div>
      )}
    </>
  );
});
