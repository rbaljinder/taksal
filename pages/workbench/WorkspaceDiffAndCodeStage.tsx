/**
 * Co-Primary Code, Diff, Preview, Commit History & Conflict Resolver Stage
 * (`pages/workbench/WorkspaceDiffAndCodeStage.tsx`).
 *
 * Extracted cleanly in Wave 117 from `pages/workbench.page.tsx` (-660 lines)
 * while keeping all ReviewFileTree, DiffReviewHeaderBar, PierreDiffReviewList,
 * AppPreviewPane, and WorkspaceCodeEditorPane wiring intact.
 */
import { memo } from 'react';
import { AppPreviewPane } from './AppPreviewPane.tsx';
import { CommitHistoryPanel } from './CommitHistoryPanel.tsx';
import { ConflictResolverPanel, type ConflictedFileView } from './ConflictResolverPanel.tsx';
import { DiagnosticsStrip } from './DiagnosticsStrip.tsx';
import { DiffReviewHeaderBar } from './DiffReviewHeaderBar.tsx';
import { PierreDiffReviewList } from './PierreDiffReviewList.tsx';
import { PrePrReviewCard } from './PrePrReviewCard.tsx';
import { ReviewFileTree } from './ReviewFileTree.tsx';
import { WorkspaceCodeEditorPane } from './WorkspaceCodeEditorPane.tsx';
import { closeOpenEditorTab } from './editorTabsHelpers.ts';
import { preferredPreview } from './previewServices.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface WorkspaceDiffAndCodeStageProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly ctx: Record<string, any>;
}

export const WorkspaceDiffAndCodeStage = memo(function WorkspaceDiffAndCodeStage({ ctx }: WorkspaceDiffAndCodeStageProps) {
  const {
    showChatPane, fit, chatPosition, floatingTree, treeVisible, setPickerOpen,
    viewedFileCount, multiRepoFilePatches, reviewProgress, activeAttached,
    isMultiRepoSession, scopedWorkspaceId, activeSession, focusedWorkspace,
    focusedRepo, focusedPrUrl, focusedPrNumber, focusedPrState, checksExpanded,
    activeBranchSnapshot, overlapCount, reviewPane, activeProcessCount, diffStyle,
    busy, runningAiReview, shippingPr, syncingPr, commitHistoryOpen, diffMoreOpen,
    autoWatchDiff, watchConnected, watchPaused, lastWatchChangeAt, toggleWatchPaused,
    externalDiskChangePending, setExternalDiskChangePending,
    toggleFileTreeBrowser, setScopedWorkspaceId, runAction,
    cmdDetachWorkspace, setChecksExpanded, handleOpenBranchDrawer,
    setConflictsPanelOpen, handleInspectConflicts, setReviewPane,
    sessionProcessList, selectedProcessId, setSelectedProcessId, handleInspectPreview,
    setDiffStyle, handleAskAgentToFixCi, setCommitHistoryOpen, setSelectedCommitDiff,
    handleLoadCommitHistory, handleRunAiDiffReview, setModal, openPrModal,
    setChatMoreOpen, setDiffMoreOpen, handleRunDiagnostics, handleShipPr,
    handleOpenInExternalEditor, loadedFile, openAttachRepoModal, openMergeModal,
    handleDownloadPatch, setPatchPasteText, setPatchCheckNote, setAutoWatchDiff,
    handleGitWorktreeOp, handleSyncGithubPr, branchBusyOp, spendBudget,
    prDraftComments, matchingOpenPrForBranch, prDraftEvent, prDraftSummary,
    submittingPrDraft, pendingComment, commentBody, diffShowAllStacked,
    activeDiffSelection, viewedFiles, collapsedDiffFiles, selectedDiffFile,
    expandedHunksByFile, stagedFilesByWs, fileOverlapsByKey, activeHunkCursor,
    diffCommentList, scopedComments, lineTarget, handleOpenThreadFileRef,
    messageOrigin, setMessageOrigin, annotationsForPatchFile,
    handleRunBranchStashOp, setSettingsOpen, setPrDraftComments, setPrDraftEvent,
    setPrDraftSummary, handleSubmitLocalPrReviewDraft, setPendingComment,
    setCommentBody, notify, setComposerText, handleSubmitLineComment, setMainTab,
    setShowDiffPane, setFilesRailOpen, loadWorkspaceFile, cmdWriteMcpConfigToRepo,
    handleSyncSkills, setShowChatPane, cmdSendPrompt, cmdSyncGithubCockpit,
    cmdSpawnSubagent, toggleCollapsedDiffFile, setExpandedHunksByFile,
    toggleViewedFile, handleRevertFile, setSelectedDiffFile, setActiveHunkCursor,
    handleGitHunkOp, handleComposerSubmit, handleAddToChat, cmdSendComment,
    setFilesRailWidth, draggingPane, fileBrowserTab, reviewFileTree,
    collapsedReviewDirs, fileTreeEntries, fileTreeRoots, diffScope,
    handleSwitchDiffScope, setFileBrowserTab, setDiffShowAllStacked,
    toggleReviewDir, handleCopyPatch, startResizeDrag, bulkFileMode,
    selectedFileKeys, bulkGitOp, setBulkFileMode, setSelectedFileKeys,
    handleBulkGitStageOp, commitHistoryList, commitHistoryLoading,
    selectedCommitDiff, handleInspectCommit, handleRunCommitOp,
    conflictsPanelOpen, worktreeConflicts, cmdResolveConflict, setWorktreeConflicts,
    cmdRefreshDiff, cmdInspectConflicts, diagnosticsByWs, setDiagnosticsByWs,
    aiReviewByWs, setAiReviewByWs, visualSnapshotList, previewPath,
    previewSnapshot, previewLoading, setPreviewPath, handleInteractPreview,
    handleCaptureViewports, handleRunVerification, handleStartService,
    handleStopService, setBottomTab, setBottomCollapsed, setSearchQuery,
    openEditorTabs, fileLoading, editingFile, draftFileContent, codeViewMode,
    resolvedTheme, blameOpen, blameLoading, blameLines, inspectedSymbol,
    inspectSymbolLoading, renamePreview, autoInlineSuggest, inlineCompletion,
    activeFileDiagnostics, activeFileAnnotations, inlineEditState,
    setOpenEditorTabs, setLoadedFile, setCodeViewMode, handleToggleBlame,
    setBlameOpen, setInlineEditState, setDraftFileContent, setEditingFile,
    setInlineCompletion, cmdSaveFile, handleCodeSurfaceKeyDown,
    handleCodeSurfaceClick, setInspectedSymbol, setRenamePreview, handleInspectSymbolDefinition,
    handleSymbolRename, setAutoInlineSuggest, handleRequestInlineComplete,
    handleSearchCode,
    sessionArtifacts, selectedArtifactId, selectedArtifactVersionId, onSelectArtifact,
    handleApplyPrSuggestion,
  } = ctx;

  const renderMultiRepoAndGithubBar = () => (
    <DiffReviewHeaderBar
      floatingTree={floatingTree}
      filesRailOpen={treeVisible}
      viewedFileCount={viewedFileCount}
      totalFilePatchCount={multiRepoFilePatches.length}
      reviewProgress={reviewProgress}
      activeAttached={activeAttached}
      isMultiRepoSession={isMultiRepoSession}
      scopedWorkspaceId={scopedWorkspaceId}
      hasActiveSession={Boolean(activeSession)}
      focusedWorkspace={focusedWorkspace}
      focusedPrUrl={focusedPrUrl}
      focusedPrNumber={focusedPrNumber}
      focusedPrState={focusedPrState}
      checksExpanded={checksExpanded}
      activeBranchSnapshot={activeBranchSnapshot}
      overlapCount={overlapCount}
      reviewPane={reviewPane}
      activeProcessCount={activeProcessCount}
      diffStyle={diffStyle}
      busy={busy}
      runningAiReview={runningAiReview}
      shippingPr={shippingPr}
      syncingPr={syncingPr}
      commitHistoryOpen={commitHistoryOpen}
      diffMoreOpen={diffMoreOpen}
      autoWatchDiff={autoWatchDiff}
      watchConnected={watchConnected}
      watchPaused={watchPaused}
      lastWatchChangeAt={lastWatchChangeAt}
      onToggleWatchPaused={toggleWatchPaused}
      onOpenFilesRail={toggleFileTreeBrowser}
      onSelectScopeWorkspace={setScopedWorkspaceId}
      onDetachWorkspace={(workspaceId) => {
        if (!activeSession) return;
        void runAction(() => cmdDetachWorkspace.run({ id: activeSession.id }, { workspace_id: workspaceId }));
      }}
      onToggleChecksExpanded={() => setChecksExpanded((v: boolean) => !v)}
      onOpenBranchDrawer={() => void handleOpenBranchDrawer()}
      onOpenConflicts={() => {
        setConflictsPanelOpen(true);
        void handleInspectConflicts();
      }}
      onTogglePreviewPane={() => {
        if (reviewPane === 'preview') {
          setReviewPane('diff');
        } else {
          setReviewPane('preview');
          const runningWeb = preferredPreview(sessionProcessList, selectedProcessId);
          if (runningWeb && ['healthy', 'running'].includes(runningWeb.status)) {
            setSelectedProcessId(runningWeb.id);
            void handleInspectPreview(runningWeb.preview_url || `http://127.0.0.1:${runningWeb.port}`);
          }
        }
      }}
      onToggleDiffStyle={() => {
        setReviewPane('diff');
        setDiffStyle((m: string) => (m === 'unified' ? 'split' : 'unified'));
      }}
      onAskAgentFixCi={() => void handleAskAgentToFixCi()}
      onToggleCommitHistory={() => {
        if (commitHistoryOpen) {
          setCommitHistoryOpen(false);
          setSelectedCommitDiff(null);
        } else {
          void handleLoadCommitHistory();
        }
      }}
      onRunAiDiffReview={(mode) => void handleRunAiDiffReview(mode)}
      onOpenCommitModal={() => setModal('commit')}
      onOpenPrModal={() => openPrModal(isMultiRepoSession)}
      onToggleDiffMore={() => {
        setChatMoreOpen(false);
        setDiffMoreOpen((v: boolean) => !v);
      }}
      onCloseDiffMore={() => setDiffMoreOpen(false)}
      onRunDiagnostics={(workspaceId) => void handleRunDiagnostics(workspaceId)}
      onShipPr={() => void handleShipPr()}
      onOpenExternalEditor={(ed) => void handleOpenInExternalEditor(ed, loadedFile?.path)}
      onOpenAttachRepoModal={() => openAttachRepoModal()}
      onOpenMergeModal={() => openMergeModal(focusedWorkspace)}
      onDownloadPatch={handleDownloadPatch}
      onOpenApplyPatchModal={() => {
        setPatchPasteText('');
        setPatchCheckNote(null);
        setModal('apply_patch');
      }}
      onToggleAutoWatchDiff={() => {
        const next = !autoWatchDiff;
        setAutoWatchDiff(next);
        if (next && focusedWorkspace) void handleGitWorktreeOp(focusedWorkspace.id, 'inspect', { silent: true });
      }}
      onSyncGithubPr={(workspaceId) => void handleSyncGithubPr(workspaceId)}
    />
  );

  // Reusable memoized Pierre Diff list + inline review comments panel (extracted Wave 75).
  const renderPierreDiffContent = () => (
    <PierreDiffReviewList
      focusedWorkspace={focusedWorkspace}
      focusedRepo={focusedRepo}
      activeSessionId={activeSession?.id}
      scopedWorkspaceId={scopedWorkspaceId}
      isMultiRepoSession={isMultiRepoSession}
      activeBranchSnapshot={activeBranchSnapshot}
      branchBusyOp={branchBusyOp}
      spendBudget={spendBudget}
      prDraftComments={prDraftComments}
      matchingOpenPrForBranch={matchingOpenPrForBranch}
      prDraftEvent={prDraftEvent}
      prDraftSummary={prDraftSummary}
      submittingPrDraft={submittingPrDraft}
      pendingComment={pendingComment}
      commentBody={commentBody}
      busy={busy}
      multiRepoFilePatches={multiRepoFilePatches}
      diffShowAllStacked={diffShowAllStacked}
      activeDiffSelection={activeDiffSelection}
      viewedFiles={viewedFiles}
      collapsedDiffFiles={collapsedDiffFiles}
      selectedDiffFile={selectedDiffFile}
      expandedHunksByFile={expandedHunksByFile}
      stagedFilesByWs={stagedFilesByWs}
      fileOverlapsByKey={fileOverlapsByKey}
      activeHunkCursor={activeHunkCursor}
      diffStyle={diffStyle}
      diffCommentList={diffCommentList}
      scopedComments={scopedComments}
      lineTarget={lineTarget}
      onRevealComment={c => handleOpenThreadFileRef(c.file_path, c.line_number, c.workspace_id)}
      onBackToMessage={messageOrigin ? () => {
        messageOrigin.focus({ preventScroll: true });
        messageOrigin.scrollIntoView({ block: 'center' });
        setMessageOrigin(null);
      } : undefined}
      annotationsForPatchFile={annotationsForPatchFile}
      onOpenBranchDrawer={() => void handleOpenBranchDrawer()}
      onRebaseBase={() => void handleRunBranchStashOp('rebase_base')}
      onOpenSettings={() => setSettingsOpen(true)}
      onClearPrDraft={() => setPrDraftComments([])}
      onRemovePrDraftComment={(id) => setPrDraftComments((prev: readonly { id: string }[]) => prev.filter((item) => item.id !== id))}
      onChangePrDraftEvent={setPrDraftEvent}
      onChangePrDraftSummary={setPrDraftSummary}
      onSubmitLocalPrReviewDraft={() => void handleSubmitLocalPrReviewDraft()}
      onDismissPendingComment={() => {
        setPendingComment(null);
        setCommentBody('');
      }}
      onChangeCommentBody={setCommentBody}
      onAddPrDraftFromPending={(item) => {
        setPrDraftComments((prev: readonly unknown[]) => [...prev, item]);
        setPendingComment(null);
        setCommentBody('');
        notify('good', `Added ${item.file}:${item.line} to GitHub PR Review draft.`);
      }}
      onQueuePendingCommentInComposer={(snippet, file, line) => {
        setComposerText((prev: string) => (prev.trim() ? `${prev.trim()}\n${snippet}` : snippet));
        setPendingComment(null);
        setCommentBody('');
        notify('good', `Queued review note for ${file}:${line} in composer.`);
      }}
      onSubmitLineComment={(sendImmediately) => void handleSubmitLineComment(sendImmediately)}
      onBrowseCode={() => {
        setMainTab('workspace');
        setShowDiffPane(true);
        setFilesRailOpen(true);
        setReviewPane('code');
        if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id);
      }}
      onWriteMcpConfig={() => {
        if (!focusedWorkspace) return;
        const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4111';
        void runAction(async () => {
          const res = await cmdWriteMcpConfigToRepo.run({ id: focusedWorkspace.id }, { base_url: origin });
          await handleSyncSkills();
          return res;
        });
      }}
      onPromptAgent={() => {
        setMainTab('workspace');
        setShowChatPane(true);
      }}
      onScanRepoGenerateSpec={() => {
        if (!activeSession) return;
        setMainTab('workspace');
        setShowChatPane(true);
        void runAction(() =>
          cmdSendPrompt.run(
            { id: activeSession.id },
            {
              prompt:
                'Scan this repository (list_files, package.json / README / key entrypoints) and propose a concise, verification-ready SPEC.md listing core architecture invariants and runnable test/lint checks.',
            },
          ),
        );
      }}
      onSyncGithubCockpit={() => {
        if (!focusedRepo) return;
        setMainTab('github');
        void runAction(() => cmdSyncGithubCockpit.run({ id: focusedRepo.id }, {}));
      }}
      onOpenConnectors={() => setMainTab('connectors')}
      onSpawnResearcher={() => {
        if (!activeSession) return;
        void runAction(() =>
          cmdSpawnSubagent.run(
            { id: activeSession.id },
            {
              title: `Codebase Map · ${focusedRepo?.name ?? 'repo'}`,
              agent_role: 'researcher',
              prompt:
                'Explore this repository read-only using list_files and read_file, then summarize the architecture, key modules, test commands, and risky areas.',
            },
          ),
        );
      }}
      onToggleCollapsedDiffFile={toggleCollapsedDiffFile}
      onOpenConflicts={() => {
        setConflictsPanelOpen(true);
        void handleInspectConflicts();
      }}
      onToggleExpandedHunks={(fileKey) =>
        setExpandedHunksByFile((prev: Record<string, boolean>) => ({ ...prev, [fileKey]: !prev[fileKey] }))
      }
      onStageOrUnstageFile={(workspaceId, filePath, isStaged) =>
        void handleGitWorktreeOp(workspaceId, isStaged ? 'unstage' : 'stage', { filePath })
      }
      onToggleViewedFile={toggleViewedFile}
      onStartComment={(comment) => {
        setPendingComment(comment);
        setCommentBody('');
      }}
      onOpenFileInCodeEditor={(workspaceId, filePath) => {
        setScopedWorkspaceId(workspaceId);
        setMainTab('workspace');
        setShowDiffPane(true);
        setFilesRailOpen(true);
        setReviewPane('code');
        void loadWorkspaceFile(workspaceId, filePath);
      }}
      onRevertFile={(workspaceId, filePath) => void handleRevertFile(workspaceId, filePath)}
      onSelectHunk={(fileKey, hunkIndex) => {
        setSelectedDiffFile(fileKey);
        setActiveHunkCursor({ fileKey, hunkIndex });
      }}
      onStageHunk={(workspaceId, patch) => void handleGitHunkOp(workspaceId, 'stage_hunk', patch)}
      onRevertHunk={(workspaceId, patch) => void handleGitHunkOp(workspaceId, 'revert_hunk', patch)}
      onRunHunkAiPrompt={(prompt) => {
        setShowChatPane(true);
        setComposerText(prompt);
        void handleComposerSubmit(prompt);
      }}
      onAddToChat={handleAddToChat}
      onSendSavedComment={(commentId) => void runAction(() => cmdSendComment.run({ id: commentId }, {}))}
      onApplyPrSuggestion={handleApplyPrSuggestion}
    />
  );


  return (
                  <section
                    style={{
                      flex: showChatPane ? 1 - fit.ratio : 1,
                      order: chatPosition === 'center' ? 3 : 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      minHeight: 0,
                      overflow: 'hidden',
                    }}
                  >
                    {renderMultiRepoAndGithubBar()}

                    <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden', position: 'relative' }}>
                      {treeVisible && (
                        <div className={floatingTree ? 'tk-file-picker' : 'tk-docked-tree'}
                          onClick={(e) => {
                            if (floatingTree && !bulkFileMode && (e.target as Element).closest('.tk-file-row')) setPickerOpen(false);
                          }}>
                        <ReviewFileTree
                          width={fit.fileWidth}
                          onResizeWidth={setFilesRailWidth}
                          dragging={draggingPane === 'files'}
                          fileBrowserTab={fileBrowserTab}
                          reviewPane={reviewPane}
                          multiRepoFilePatches={multiRepoFilePatches}
                          reviewFileTree={reviewFileTree}
                          activeDiffKey={activeDiffSelection?.key}
                          diffShowAllStacked={diffShowAllStacked}
                          viewedFiles={viewedFiles}
                          viewedFileCount={viewedFileCount}
                          collapsedReviewDirs={collapsedReviewDirs}
                          attachedWorkspaces={activeAttached}
                          focusedWorkspaceId={focusedWorkspace?.id}
                          fileTreeEntries={fileTreeEntries}
                          fileTreeRoots={fileTreeRoots}
                          loadedFilePath={loadedFile?.path}
                          busy={busy}
                          fileOverlapsByKey={fileOverlapsByKey}
                          diffScope={diffScope}
                          onChangeDiffScope={(sc) => void handleSwitchDiffScope(sc)}
                          onOpenConflicts={() => {
                            setConflictsPanelOpen(true);
                            void handleInspectConflicts();
                          }}
                          onChangeTab={(tab) => {
                            setFileBrowserTab(tab);
                            if (tab === 'changed') {
                              setReviewPane('diff');
                            } else {
                              setReviewPane('code');
                              if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id, loadedFile?.path);
                            }
                          }}
                          onSelectAllChanged={() => {
                            setReviewPane('diff');
                            setDiffShowAllStacked(true);
                          }}
                          onSelectChangedFile={(f) => {
                            setReviewPane('diff');
                            setSelectedDiffFile(f.key);
                            setDiffShowAllStacked(false);
                          }}
                          onOpenChangedFileInEditor={(f) => {
                            setScopedWorkspaceId(f.workspaceId);
                            setFileBrowserTab('all');
                            setReviewPane('code');
                            void loadWorkspaceFile(f.workspaceId, f.path);
                          }}
                          onToggleDir={toggleReviewDir}
                          onCopyPatch={() => void handleCopyPatch()}
                          onSelectRepoRoot={(wsId) => {
                            setScopedWorkspaceId(wsId);
                            setReviewPane('code');
                            void loadWorkspaceFile(wsId);
                          }}
                          onSelectRepoFile={(path) => {
                            setReviewPane('code');
                            if (focusedWorkspace) void loadWorkspaceFile(focusedWorkspace.id, path);
                          }}
                          onSelectFileInRoot={(wsId, path) => {
                            setScopedWorkspaceId(wsId);
                            setReviewPane('code');
                            void loadWorkspaceFile(wsId, path);
                          }}
                          onStartResize={startResizeDrag('files')}
                          onResetWidth={() => setFilesRailWidth(196)}
                          bulkMode={bulkFileMode}
                          selectedFileKeys={selectedFileKeys}
                          bulkRunning={bulkGitOp.running}
                          onToggleBulkMode={() => {
                            setBulkFileMode((v: boolean) => !v);
                            setSelectedFileKeys([]);
                          }}
                          onToggleSelectFile={(key) =>
                            setSelectedFileKeys((prev: string[]) =>
                              prev.includes(key) ? prev.filter((x: string) => x !== key) : [...prev, key],
                            )
                          }
                          onBulkStageSelected={() => void handleBulkGitStageOp('stage')}
                          onBulkUnstageSelected={() => void handleBulkGitStageOp('unstage')}
                        />
                        </div>
                      )}

                      {/* Pierre Diff / Built-In Preview / Code Editor Surface */}
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        {reviewPane === 'diff' ? (
                          <div className="tk-canvas tk-diff-scroll" data-style={diffStyle} style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 0, background: 'var(--surface)' }}>
                            {commitHistoryOpen && focusedWorkspace && (
                              <CommitHistoryPanel
                                branch={focusedWorkspace.branch}
                                commits={commitHistoryList}
                                loading={commitHistoryLoading}
                                selectedCommitDiff={selectedCommitDiff}
                                diffStyle={diffStyle}
                                onInspectCommit={(sha) => void handleInspectCommit(sha)}
                                onCherryPick={(sha) => void handleRunCommitOp('cherry_pick', sha)}
                                onSquashLastTwo={() => void handleRunCommitOp('squash_last', undefined, 2)}
                                onRefresh={() => void handleLoadCommitHistory()}
                                onHideDiff={() => setSelectedCommitDiff(null)}
                                onClose={() => {
                                  setCommitHistoryOpen(false);
                                  setSelectedCommitDiff(null);
                                }}
                              />
                            )}

                            {(conflictsPanelOpen || worktreeConflicts.length > 0) && focusedWorkspace && (
                              <ConflictResolverPanel
                                conflicts={worktreeConflicts}
                                busy={busy}
                                onResolve={(filePath, blockIndex, strategy) => {
                                  void runAction(async () => {
                                    const out = await cmdResolveConflict.run(
                                      { id: focusedWorkspace.id },
                                      { file_path: filePath, block_index: blockIndex, strategy },
                                    );
                                    if (out.status === 'applied') {
                                      try {
                                        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
                                      } catch {
                                        // ignore
                                      }
                                      void cmdRefreshDiff.run({ id: focusedWorkspace.id }, {});
                                    }
                                    return out;
                                  });
                                }}
                                onAskAgentResolve={(filePath, blockIndex) => {
                                  setComposerText(
                                    `Resolve Git merge conflict hunk #${blockIndex + 1} in ${filePath} cleanly, preserving intended behavior from both sides, and verify tests pass.`,
                                  );
                                  setShowChatPane(true);
                                  notify('info', `Queued conflict resolution prompt for ${filePath} in Composer.`);
                                }}
                                onRefresh={() => {
                                  void (async () => {
                                    const out = await cmdInspectConflicts.run({ id: focusedWorkspace.id }, {});
                                    if (out.status === 'applied') {
                                      try {
                                        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
                                      } catch {
                                        // ignore
                                      }
                                    }
                                  })();
                                }}
                                onClose={() => setConflictsPanelOpen(false)}
                              />
                            )}

                            {focusedWorkspace && diagnosticsByWs[focusedWorkspace.id] && (
                              <div style={{ marginBottom: 10 }}>
                                <DiagnosticsStrip
                                  report={diagnosticsByWs[focusedWorkspace.id]!}
                                  busy={busy}
                                  onRerun={() => void handleRunDiagnostics(focusedWorkspace.id)}
                                  onOpenFileLine={(file, line) => {
                                    setReviewPane('code');
                                    void loadWorkspaceFile(focusedWorkspace.id, file);
                                    notify('info', `Opened ${file}:${line} from diagnostics.`);
                                  }}
                                  onFixAllWithAgent={(prompt) => {
                                    setComposerText(prompt);
                                    setShowChatPane(true);
                                    notify('info', 'Loaded diagnostics into chat composer — press Enter to fix.');
                                  }}
                                  onDismiss={() =>
                                    setDiagnosticsByWs((prev: Record<number, unknown>) => {
                                      const next = { ...prev };
                                      delete next[focusedWorkspace.id];
                                      return next;
                                    })
                                  }
                                />
                              </div>
                            )}

                            {focusedWorkspace && aiReviewByWs[focusedWorkspace.id] && (
                              <PrePrReviewCard
                                branch={focusedWorkspace.branch}
                                report={aiReviewByWs[focusedWorkspace.id]!}
                                changedFiles={multiRepoFilePatches.map((f: { path: string; additions: number; deletions: number }) => ({
                                  path: f.path,
                                  insertions: f.additions,
                                  deletions: f.deletions,
                                }))}
                                onCopyWalkthrough={(md) => {
                                  void navigator.clipboard?.writeText(md);
                                  notify('good', 'Copied structured PR Walkthrough Markdown to clipboard.');
                                }}
                                onFixAll={(prompt) => {
                                  setComposerText(prompt);
                                  setShowChatPane(true);
                                  notify('info', 'Loaded review findings into chat composer — press Enter to fix.');
                                }}
                                onOpenFinding={(f) => {
                                  setReviewPane('code');
                                  void loadWorkspaceFile(focusedWorkspace.id, f.file);
                                  notify('info', `${f.file}:${f.line} — ${f.title}`);
                                }}
                                onDismiss={() =>
                                  setAiReviewByWs((prev: Record<number, unknown>) => {
                                    const next = { ...prev };
                                    delete next[focusedWorkspace.id];
                                    return next;
                                  })
                                }
                              />
                            )}
                            {renderPierreDiffContent()}
                          </div>
                        ) : reviewPane === 'preview' ? (
                          <AppPreviewPane
                            processes={sessionProcessList}
                            visualSnapshots={visualSnapshotList}
                            selectedProcessId={selectedProcessId}
                            previewPath={previewPath}
                            snapshot={previewSnapshot}
                            loading={previewLoading}
                            busy={busy}
                            onBackToDiffs={() => setReviewPane('diff')}
                            onSelectProcess={(procId) => {
                              setSelectedProcessId(procId);
                              const match = sessionProcessList.find((p: { id: number }) => p.id === procId);
                              if (match && (match.preview_url || match.port)) {
                                void handleInspectPreview(match.preview_url || `http://127.0.0.1:${match.port}`);
                              }
                            }}
                            onPreviewPathChange={setPreviewPath}
                            onRefreshPreview={({ captureScreenshot, viewportWidth }) => {
                              const match = preferredPreview(sessionProcessList, selectedProcessId);
                              if (match && (match.preview_url || match.port)) {
                                void handleInspectPreview(match.preview_url || `http://127.0.0.1:${match.port}`, {
                                  path: previewPath,
                                  captureScreenshot,
                                  viewportWidth,
                                });
                              }
                            }}
                            onInteractPreview={(opts) => void handleInteractPreview(opts)}
                            onCaptureAllViewports={() => void handleCaptureViewports()}
                            onRunVerifySpec={() => void handleRunVerification()}
                            onStartService={(proc) => {
                              if (proc) {
                                void handleStartService({
                                  name: proc.name,
                                  command: proc.command,
                                  port: proc.port ?? undefined,
                                  processId: proc.id,
                                  openPreview: true,
                                });
                              } else {
                                void handleStartService({
                                  name: 'demo-app',
                                  command: 'taksal:demo-http',
                                  openPreview: true,
                                });
                              }
                            }}
                            onStopService={(procId) => void handleStopService(procId)}
                            onSendErrorsToAgent={(summary) => {
                              if (!activeSession) return;
                              setShowChatPane(true);
                              void runAction(() =>
                                cmdSendPrompt.run({ id: activeSession.id }, { prompt: summary }),
                              );
                            }}
                            onOpenProcessesDrawer={() => {
                              setBottomTab('processes');
                              setBottomCollapsed(false);
                            }}
                            onJumpToSourceQuery={(query) => {
                              setSearchQuery(query);
                              setMainTab('search');
                              notify('info', `Searching workspace source for "${query}"…`);
                            }}
                            sessionArtifacts={sessionArtifacts}
                            selectedArtifactId={selectedArtifactId}
                            selectedArtifactVersionId={selectedArtifactVersionId}
                            onSelectArtifact={onSelectArtifact}
                          />
                        ) : (
                          <WorkspaceCodeEditorPane
                            openEditorTabs={openEditorTabs}
                            loadedFile={loadedFile}
                            fileLoading={fileLoading}
                            editingFile={editingFile}
                            draftFileContent={draftFileContent}
                            codeViewMode={codeViewMode}
                            themeMode={resolvedTheme}
                            busy={busy}
                            blameOpen={blameOpen}
                            blameLoading={blameLoading}
                            blameLines={blameLines}
                            inspectedSymbol={inspectedSymbol}
                            inspectSymbolLoading={inspectSymbolLoading}
                            renamePreview={renamePreview}
                            autoInlineSuggest={autoInlineSuggest}
                            inlineCompletion={inlineCompletion}
                            activeFileDiagnostics={activeFileDiagnostics}
                            activeFileAnnotations={activeFileAnnotations}
                            inlineEditState={inlineEditState}
                            onSelectTab={(tab) => {
                              setScopedWorkspaceId(tab.workspaceId);
                              void loadWorkspaceFile(tab.workspaceId, tab.path);
                            }}
                            onCloseTab={(tab) => {
                              const { nextTabs, nextActive } = closeOpenEditorTab(
                                openEditorTabs,
                                tab.workspaceId,
                                tab.path,
                              );
                              setOpenEditorTabs(nextTabs);
                              if (loadedFile && loadedFile.workspaceId === tab.workspaceId && loadedFile.path === tab.path) {
                                if (nextActive) {
                                  void loadWorkspaceFile(nextActive.workspaceId, nextActive.path);
                                } else {
                                  setLoadedFile(null);
                                  setReviewPane('diff');
                                }
                              }
                            }}
                            onJumpToDiff={(fp) => {
                              setSelectedDiffFile(fp);
                              setReviewPane('diff');
                            }}
                            onBackToDiffs={() => {
                              setReviewPane('diff');
                              setFileBrowserTab('changed');
                            }}
                            onChangeCodeViewMode={setCodeViewMode}
                            onToggleBlame={() => void handleToggleBlame()}
                            onCloseBlame={() => setBlameOpen(false)}
                            onExplainFile={(fp) => {
                              setComposerText(`Explain \`${fp}\` concisely — key responsibilities, invariants, and edge cases.`);
                              setShowChatPane(true);
                              notify('info', `Loaded Explain prompt for ${fp}.`);
                            }}
                            onRefactorFile={(fp) => {
                              setComposerText(`Review and suggest clean, minimal refactors for \`${fp}\` without changing public behavior.`);
                              setShowChatPane(true);
                              notify('info', `Loaded Refactor prompt for ${fp}.`);
                            }}
                            onToggleInlineEdit={() => setInlineEditState((prev: unknown) => (prev ? null : { startLine: 1 }))}
                            onSetInlineEditState={setInlineEditState}
                            onToggleEditFile={(richKind) => {
                              if (!loadedFile) return;
                              const nextEditing = !editingFile;
                              setDraftFileContent(loadedFile.content);
                              setEditingFile(nextEditing);
                              if (nextEditing && richKind && codeViewMode === 'preview') {
                                setCodeViewMode('split');
                              }
                            }}
                            onSaveEditedFile={() => {
                              if (!loadedFile) return;
                              void runAction(async () => {
                                const res = await cmdSaveFile.run(
                                  { id: loadedFile.workspaceId },
                                  { file_path: loadedFile.path, content: draftFileContent },
                                );
                                if (res.status === 'applied') {
                                  setLoadedFile((prev: Record<string, unknown> | null) => (prev ? { ...prev, content: draftFileContent } : prev));
                                  setEditingFile(false);
                                  setInlineCompletion(null);
                                  void handleRunDiagnostics(loadedFile.workspaceId, { silent: true });
                                }
                                return res;
                              });
                            }}
                            onChangeDraftContent={setDraftFileContent}
                            onAddToChat={handleAddToChat}
                            onCodeSurfaceKeyDown={handleCodeSurfaceKeyDown}
                            onCodeSurfaceClick={handleCodeSurfaceClick}
                            onInspectSymbol={(sym) => {
                              setRenamePreview(null);
                              void handleInspectSymbolDefinition(sym);
                            }}
                            onClearInspectedSymbol={() => {
                              setInspectedSymbol(null);
                              setRenamePreview(null);
                            }}
                            onJumpToDefinition={(path) => {
                              if (!focusedWorkspace) return;
                              setReviewPane('code');
                              void loadWorkspaceFile(focusedWorkspace.id, path);
                            }}
                            onPreviewRename={(oldName, newName) => void handleSymbolRename(oldName, newName, false)}
                            onApplyRename={(oldName, newName) => void handleSymbolRename(oldName, newName, true)}
                            onToggleAutoInlineSuggest={() => setAutoInlineSuggest((v: boolean) => !v)}
                            onRequestInlineComplete={() => void handleRequestInlineComplete()}
                            onAcceptInlineComplete={(insertText) => {
                              setDraftFileContent((prev: string) => `${prev}${insertText}`);
                              setInlineCompletion(null);
                            }}
                            onDismissInlineComplete={() => setInlineCompletion(null)}
                            onFixFileDiagnostics={
                              loadedFile && activeFileDiagnostics.length > 0
                                ? () => {
                                    const summary = activeFileDiagnostics
                                      .slice(0, 6)
                                      .map((d: { line: number; severity: string; code?: string | null; message: string }) => `- ${loadedFile.path}:${d.line} [${d.severity}${d.code ? ` ${d.code}` : ''}] ${d.message}`)
                                      .join('\n');
                                    setComposerText(`Fix these diagnostics in \`${loadedFile.path}\`:\n${summary}`);
                                    setShowChatPane(true);
                                    notify('info', `Loaded ${activeFileDiagnostics.length} diagnostic(s) into composer.`);
                                  }
                                : undefined
                            }
                            onQuickFixDiagnostic={
                              loadedFile
                                ? (diag) => {
                                    setInlineEditState({
                                      startLine: Math.max(1, diag.line - 2),
                                      endLine: diag.line + 3,
                                      instruction: `Fix LSP ${diag.severity}${diag.code ? ` (${diag.code})` : ''} at line ${diag.line}: ${diag.message}`,
                                    });
                                  }
                                : undefined
                            }
                            onFindReferences={(sym) => {
                              setSearchQuery(sym);
                              setMainTab('search');
                              void handleSearchCode(sym, 'attached');
                            }}
                            onApplyInlineContent={(nextContent, summary) => {
                              if (!loadedFile) return;
                              void runAction(async () => {
                                const res = await cmdSaveFile.run(
                                  { id: loadedFile.workspaceId },
                                  { file_path: loadedFile.path, content: nextContent },
                                );
                                if (res.status === 'applied') {
                                  setLoadedFile((prev: Record<string, unknown> | null) => (prev ? { ...prev, content: nextContent } : prev));
                                  setDraftFileContent(nextContent);
                                  setEditingFile(false);
                                  notify('good', summary);
                                  void handleRunDiagnostics(loadedFile.workspaceId, { silent: true });
                                }
                                return res;
                              });
                            }}
                            onDispatchScopedEdit={(prompt) => {
                              setComposerText(prompt);
                              setShowChatPane(true);
                              void handleComposerSubmit(prompt);
                            }}
                            externalDiskChangePending={externalDiskChangePending}
                            onReloadFromDisk={() => {
                              if (!loadedFile) return;
                              setExternalDiskChangePending(false);
                              setEditingFile(false);
                              void loadWorkspaceFile(loadedFile.workspaceId, loadedFile.path);
                            }}
                            onKeepLocalEdits={() => setExternalDiskChangePending(false)}
                          />
                        )}
                      </div>
                    </div>
                  </section>
  );
});
