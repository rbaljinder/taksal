/**
 * Overlays, Modal Host, Command Palette, Task Finder & Mobile Nav
 * (`pages/workbench/WorkbenchOverlaysHost.tsx`).
 *
 * Wave 128A: Extracted from `pages/workbench.page.tsx` to preserve strict
 * modularity and keep the main workbench orchestrator well under budget.
 */
import { lazy, memo, Suspense } from 'react';
import { CommandPalette } from '@mistriwork/agent-ui';
import { runtimeForProvider } from '../../shared/providerRuntime.ts';
import { MobileWorkspaceNav } from './MobileWorkspaceNav.tsx';
import { TaskFinder } from './TaskFinder.tsx';
import { saveNotifyChimePref } from './audioChime.ts';
import { saveSpendCapPolicy } from './dailyWorkflowHelpers.ts';

export const loadWorkbenchModalHost = () => import('./WorkbenchModalHost.tsx');
const LazyWorkbenchModalHost = lazy(() =>
  loadWorkbenchModalHost().then((m) => ({ default: m.WorkbenchModalHost })),
);

export interface WorkbenchOverlaysHostProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly ctx: Record<string, any>;
}

export const WorkbenchOverlaysHost = memo(function WorkbenchOverlaysHost({ ctx }: WorkbenchOverlaysHostProps) {
  const {
    taskQuery, setTaskQuery, searchTasks, resumeSession,
    paletteOpen, setPaletteOpen, paletteItems, handlePaletteSelect,
    quickOpenOpen, doctorOpen, analyticsOpen, settingsOpen, shortcutsOpen,
    branchDrawerOpen, checkpointsOpen, worklistOpen, modal,
    busy, activeSession, focusedWorkspace, focusedRepo, isMultiRepoSession,
    activeAttached, repoList, workspaceList, sessionList, providerList,
    modelOptions, externalItemList, githubPrList, spendCapPolicy, spendBudget,
    notify, runAction, showCreatedSession, canOpenFolder, cmdBrowseFolders,
    cmdFolderSession, sessTitle, sessRole, sessMode, sessProviderId, setModal,
    setMainTab, setShowChatPane, setComposerText, setScopedWorkspaceId,
    setShowDiffPane, setFilesRailOpen, setReviewPane, loadWorkspaceFile,
    handleUpsertContext, setQuickOpenOpen, quickOpenQuery, setQuickOpenQuery,
    quickOpenSymbols, quickOpenFiles, handleOpenQuickOpen, setDoctorOpen,
    cmdSwitchModel, setSetupAccount, focusSession, doctorReport, doctorLoading,
    signingInTarget, handleRunDoctor, handleLaunchCliSignIn, worktreeHygiene,
    hygieneLoading, hygieneSweeping, handleScanWorktrees, handleSweepSafeWorktrees,
    setAnalyticsOpen, analyticsReport, routingPolicy, analyticsDays, setAnalyticsDays,
    analyticsLoading, savingRoutingPolicy, loadWorkspaceAnalytics,
    handleSaveRoutingPolicy, handleDownloadDigest, setSettingsOpen, themePref,
    setThemePref, resolvedTheme, accentPalette, setAccentPalette, densityPref,
    setDensityPref, diffStyle, setDiffStyle, chatPosition, setChatPosition,
    autoWatchDiff, setAutoWatchDiff, compactChatMeta, setCompactChatMeta,
    expandReasoningByDefault, setExpandReasoningByDefault, reasoningEffort,
    setReasoningEffort, setSpendCapPolicy, notifyChimePref, setNotifyChimePref,
    repoPermissions, handleSaveRepoPermissions, repoHooks, handleInstallHookPreset,
    handleRemoveHook, handleTestHooks, externalSetup, handleImportExternalRules,
    handleImportCliSession, remoteRunnersState, handleSaveRemoteRunner,
    handleRemoveRemoteRunner, handleProbeRemoteRunner, isStandaloneApp,
    deferredInstallPrompt, handleOpenContextSkills, handleOpenAsApp,
    remoteCompanionInfo, remoteCompanionLoading, handleRefreshRemoteCompanion,
    setShortcutsOpen, setBranchDrawerOpen, activeBranchSnapshot, branchDrawerLoading,
    branchBusyOp, previewStashRef, previewStashDiff, handleMultiRepoGitSync,
    handleRunBranchStashOp, setCheckpointsOpen, checkpointsList, acpTurnsList,
    checkpointsLoading, rewindingCheckpointId, selectedCheckpointId, checkpointDiff,
    loadingCheckpointDiff, handleInspectCheckpointDiff, handleOpenCheckpoints,
    handleRewindCheckpoint, sessWsId, setWtRepoId, setSessWsId, setSessMode,
    loadedFile, selectedDiffFile, contextBudget, sessionContextList,
    discoveredSkills, discoveredPlugins, discoveredContextPacks, promptInspector,
    externalMcpProbes, probingMcp, handleProbeExternalMcp, evalReport, runningEval,
    handleRunEvalBenchmark, repoMemoryEntries, setRepoMemoryEntries, repoPersonas,
    setRepoPersonas, knowledgeDocs, setKnowledgeDocs, knowledgeCitations,
    setKnowledgeCitations, contextModalTab, handleSyncSkills, handleInspectPrompt,
    handleCompactHistory, handleCompactAndContinue, renameTargetId, renameTitle,
    renameRole, setRenameTitle, setRenameRole, attachRepoId, attachWorkspaceId,
    attachBranch, attachAlias, setAttachRepoId, setAttachWorkspaceId,
    setAttachBranch, setAttachAlias, prMultiRepo, prTitle, prBaseBranch, prBody,
    prDraft, prAutoCommit, setPrMultiRepo, setPrTitle, setPrBaseBranch, setPrBody,
    setPrDraft, setPrAutoCommit, sessExtraRepoIds, setSessTitle, setSessExtraRepoIds,
    setSessRole, setSessProviderId, wtRepoId, wtName, wtBranch, setWtName,
    setWtBranch, subTitle, subRole, subPrompt, setSubTitle, setSubRole, setSubPrompt,
    forkTitle, forkCreateWorktree, forkBranch, forkRuntime, forkMode, forkProviderId,
    setForkTitle, setForkCreateWorktree, setForkBranch, setForkRuntime, setForkMode,
    setForkProviderId, commitMsg, setCommitMsg, stashCountByWs, handleGitWorktreeOp,
    mergeWorkspaceId, mergeTargetBranch, mergeCommitMsg, setMergeTargetBranch,
    setMergeCommitMsg, raceTitle, racePrompt, setRaceTitle, setRacePrompt,
    patchPasteText, setPatchPasteText, patchCheckNote, setPatchCheckNote,
    handleGitHunkOp, setWorklistOpen, worklistTasks, setWorklistTasks,
    worklistDigest, setWorklistDigest, handleAddWorklistTask,
    handleRemoveWorklistTask, handleUpdateWorklistStatus, handleComposerSubmit,
    commands,
    sidebarMode, setSidebarMode, mainTab, showChatPane, showDiffPane,
    bottomCollapsed, setBottomCollapsed, bottomTab, setBottomTab,
    multiRepoFilePatches, approvalItems, zenMode, toggleZenMode, toast,
    feedbackSummary,
  } = ctx;

  return (
    <>
      {taskQuery !== undefined && (
        <TaskFinder
          initial={taskQuery}
          search={searchTasks}
          close={() => setTaskQuery(undefined)}
          open={(id) => {
            setTaskQuery(undefined);
            resumeSession(id, true);
          }}
        />
      )}
      {paletteOpen && (
        <CommandPalette
          open
          bindHotkey={false}
          onOpenChange={setPaletteOpen}
          emptyTitle="No quick match. Press Ctrl/⌘ + Enter to search all tasks."
          items={[
            ...paletteItems,
            { id: 'history:all', label: 'Search all tasks and transcripts', shortcut: 'Ctrl/⌘ ↵', group: 'History' },
          ]}
          onSelect={(item) => {
            if (item.id !== 'history:all') return handlePaletteSelect(item);
            setPaletteOpen(false);
            setTaskQuery('');
          }}
        />
      )}

      {/* === LAZILY-MOUNTED WORKBENCH MODAL HOST === */}
      {(quickOpenOpen ||
        doctorOpen ||
        analyticsOpen ||
        settingsOpen ||
        shortcutsOpen ||
        branchDrawerOpen ||
        checkpointsOpen ||
        worklistOpen ||
        modal !== null) && (
        <Suspense fallback={null}>
          <LazyWorkbenchModalHost
            busy={busy}
            activeSession={activeSession}
            focusedWorkspace={focusedWorkspace}
            focusedRepo={focusedRepo}
            isMultiRepoSession={isMultiRepoSession}
            activeAttached={activeAttached}
            repoList={repoList}
            workspaceList={workspaceList}
            sessionList={sessionList}
            providerList={providerList.map((p: { id: number }) => ({
              ...p,
              tier: modelOptions.find((m: { id: string; tier?: string }) => m.id === String(p.id))?.tier,
            }))}
            externalItemList={externalItemList}
            githubPrList={githubPrList}
            spendCapPolicy={spendCapPolicy}
            spendBudget={spendBudget}
            notify={notify}
            runAction={runAction}
            setSessionParam={showCreatedSession}
            folderSession={
              canOpenFolder
                ? {
                    browse: async (path: string) => {
                      const result = await cmdBrowseFolders.run({}, { path }, { quiet: true });
                      if (result.status === 'applied' && result.output) return result.output;
                      throw new Error(result.status === 'refused' ? result.message : 'Could not read this folder.');
                    },
                    start: async (path: string) => {
                      const result = await cmdFolderSession.run(
                        {},
                        {
                          path,
                          title: sessTitle.trim() || undefined,
                          agent_role: sessRole,
                          permission_mode: sessMode,
                          runtime_kind: runtimeForProvider(
                            providerList.find((p: { id: number; provider?: string }) => String(p.id) === sessProviderId)
                              ?.provider,
                          ),
                          provider_account_id: Number(sessProviderId),
                        },
                        { quiet: true },
                      );
                      if (result.status !== 'applied' || !result.output?.session_id) {
                        throw new Error(
                          result.status === 'refused' ? result.message : 'Check the session list before retrying.',
                        );
                      }
                      showCreatedSession(result.output.session_id);
                      setModal(null);
                    },
                  }
                : undefined
            }
            setMainTab={setMainTab}
            setShowChatPane={setShowChatPane}
            setComposerText={setComposerText}
            onOpenWorkspaceFile={(workspaceId: number, path: string) => {
              setScopedWorkspaceId(workspaceId);
              setMainTab('workspace');
              setShowDiffPane(true);
              setFilesRailOpen(true);
              setReviewPane('code');
              void loadWorkspaceFile(workspaceId, path);
            }}
            onUpsertContext={handleUpsertContext}
            onSetScopedWorkspaceAll={() => setScopedWorkspaceId('all')}
            quickOpenOpen={quickOpenOpen}
            setQuickOpenOpen={setQuickOpenOpen}
            quickOpenQuery={quickOpenQuery}
            setQuickOpenQuery={setQuickOpenQuery}
            quickOpenSymbols={quickOpenSymbols}
            quickOpenFiles={quickOpenFiles}
            onOpenQuickOpen={handleOpenQuickOpen}
            doctorOpen={doctorOpen}
            setDoctorOpen={setDoctorOpen}
            onUseAgent={async (accountId: number) => {
              if (!activeSession || busy) return;
              const result = await runAction(() =>
                cmdSwitchModel.run({ id: activeSession.id }, { provider_account_id: accountId }),
              );
              if (result?.status === 'applied') {
                setSetupAccount(null);
                setDoctorOpen(false);
                focusSession(activeSession.id, { openChat: true, compose: true });
              }
            }}
            doctorReport={doctorReport}
            doctorLoading={doctorLoading}
            signingInTarget={signingInTarget}
            onRunDoctor={handleRunDoctor}
            onLaunchCliSignIn={handleLaunchCliSignIn}
            worktreeHygiene={worktreeHygiene}
            hygieneLoading={hygieneLoading}
            hygieneSweeping={hygieneSweeping}
            onScanWorktrees={handleScanWorktrees}
            onSweepSafeWorktrees={handleSweepSafeWorktrees}
            analyticsOpen={analyticsOpen}
            setAnalyticsOpen={setAnalyticsOpen}
            analyticsReport={analyticsReport}
            routingPolicy={routingPolicy}
            analyticsDays={analyticsDays}
            setAnalyticsDays={setAnalyticsDays}
            analyticsLoading={analyticsLoading}
            savingRoutingPolicy={savingRoutingPolicy}
            onLoadWorkspaceAnalytics={loadWorkspaceAnalytics}
            onSaveRoutingPolicy={handleSaveRoutingPolicy}
            onDownloadDigest={handleDownloadDigest}
            feedbackSummary={feedbackSummary}
            settingsOpen={settingsOpen}
            setSettingsOpen={setSettingsOpen}
            themePref={themePref}
            setThemePref={setThemePref}
            resolvedTheme={resolvedTheme}
            accentPalette={accentPalette}
            setAccentPalette={setAccentPalette}
            densityPref={densityPref}
            setDensityPref={setDensityPref}
            diffStyle={diffStyle}
            setDiffStyle={setDiffStyle}
            chatPosition={chatPosition}
            setChatPosition={setChatPosition}
            autoWatchDiff={autoWatchDiff}
            setAutoWatchDiff={setAutoWatchDiff}
            compactChatMeta={compactChatMeta}
            setCompactChatMeta={setCompactChatMeta}
            expandReasoningByDefault={expandReasoningByDefault}
            setExpandReasoningByDefault={setExpandReasoningByDefault}
            reasoningEffort={reasoningEffort}
            setReasoningEffort={setReasoningEffort}
            onChangeSpendCapPolicy={(next) => {
              setSpendCapPolicy(next);
              saveSpendCapPolicy(next);
            }}
            notifyChimePref={notifyChimePref}
            onChangeNotifyChimePref={(next) => {
              setNotifyChimePref(next);
              saveNotifyChimePref(next);
            }}
            repoPermissions={repoPermissions}
            onSaveRepoPermissions={handleSaveRepoPermissions}
            repoHooks={repoHooks}
            onInstallHookPreset={handleInstallHookPreset}
            onRemoveHook={handleRemoveHook}
            onTestHooks={handleTestHooks}
            externalSetup={externalSetup}
            onImportExternalRules={handleImportExternalRules}
            onImportCliSession={handleImportCliSession}
            remoteRunnersState={remoteRunnersState}
            onSaveRemoteRunner={(input) => void handleSaveRemoteRunner(input)}
            onRemoveRemoteRunner={(name) => void handleRemoveRemoteRunner(name)}
            onProbeRemoteRunner={(name) => void handleProbeRemoteRunner(name)}
            isStandaloneApp={isStandaloneApp}
            hasDeferredInstallPrompt={Boolean(deferredInstallPrompt)}
            onOpenContextSkills={handleOpenContextSkills}
            onOpenAsApp={handleOpenAsApp}
            remoteCompanionInfo={remoteCompanionInfo}
            remoteCompanionLoading={remoteCompanionLoading}
            onRefreshRemoteCompanion={handleRefreshRemoteCompanion}
            shortcutsOpen={shortcutsOpen}
            setShortcutsOpen={setShortcutsOpen}
            branchDrawerOpen={branchDrawerOpen}
            setBranchDrawerOpen={setBranchDrawerOpen}
            activeBranchSnapshot={activeBranchSnapshot}
            branchDrawerLoading={branchDrawerLoading}
            branchBusyOp={branchBusyOp}
            previewStashRef={previewStashRef}
            previewStashDiff={previewStashDiff}
            onMultiRepoGitSync={handleMultiRepoGitSync}
            onRunBranchStashOp={handleRunBranchStashOp}
            checkpointsOpen={checkpointsOpen}
            setCheckpointsOpen={setCheckpointsOpen}
            checkpointsList={checkpointsList}
            acpTurnsList={acpTurnsList}
            checkpointsLoading={checkpointsLoading}
            rewindingCheckpointId={rewindingCheckpointId}
            selectedCheckpointId={selectedCheckpointId}
            checkpointDiff={checkpointDiff}
            loadingCheckpointDiff={loadingCheckpointDiff}
            onInspectCheckpointDiff={handleInspectCheckpointDiff}
            onOpenCheckpoints={handleOpenCheckpoints}
            onRewindCheckpoint={handleRewindCheckpoint}
            modal={modal}
            onCloseModal={() => setModal(null)}
            onProvisionWorkspace={() => {
              const ws = workspaceList.find((w: { id: number; repository_id: number }) => w.id === Number(sessWsId));
              if (ws) setWtRepoId(String(ws.repository_id));
              setModal('worktree');
            }}
            onCreatedWorktree={(id: number) => {
              setSessWsId(String(id));
              setSessMode('ask');
              setModal('session');
            }}
            activeFilePath={loadedFile?.path ?? selectedDiffFile ?? 'SPEC.md'}
            contextBudget={contextBudget}
            sessionContextList={sessionContextList}
            discoveredSkills={discoveredSkills}
            discoveredPlugins={discoveredPlugins}
            discoveredContextPacks={discoveredContextPacks}
            promptInspector={promptInspector}
            externalMcpProbes={externalMcpProbes}
            probingMcp={probingMcp}
            onProbeExternalMcp={handleProbeExternalMcp}
            evalReport={evalReport}
            runningEval={runningEval}
            onRunEvalBenchmark={handleRunEvalBenchmark}
            repoMemoryEntries={repoMemoryEntries}
            setRepoMemoryEntries={setRepoMemoryEntries}
            repoPersonas={repoPersonas}
            setRepoPersonas={setRepoPersonas}
            knowledgeDocs={knowledgeDocs}
            setKnowledgeDocs={setKnowledgeDocs}
            knowledgeCitations={knowledgeCitations}
            setKnowledgeCitations={setKnowledgeCitations}
            contextModalTab={contextModalTab}
            onSyncSkills={handleSyncSkills}
            onInspectPrompt={handleInspectPrompt}
            onCompactHistory={handleCompactHistory}
            onCompactAndContinue={handleCompactAndContinue}
            renameTargetId={renameTargetId}
            renameTitle={renameTitle}
            renameRole={renameRole}
            setRenameTitle={setRenameTitle}
            setRenameRole={setRenameRole}
            attachRepoId={attachRepoId}
            attachWorkspaceId={attachWorkspaceId}
            attachBranch={attachBranch}
            attachAlias={attachAlias}
            setAttachRepoId={setAttachRepoId}
            setAttachWorkspaceId={setAttachWorkspaceId}
            setAttachBranch={setAttachBranch}
            setAttachAlias={setAttachAlias}
            prMultiRepo={prMultiRepo}
            prTitle={prTitle}
            prBaseBranch={prBaseBranch}
            prBody={prBody}
            prDraft={prDraft}
            prAutoCommit={prAutoCommit}
            setPrMultiRepo={setPrMultiRepo}
            setPrTitle={setPrTitle}
            setPrBaseBranch={setPrBaseBranch}
            setPrBody={setPrBody}
            setPrDraft={setPrDraft}
            setPrAutoCommit={setPrAutoCommit}
            sessTitle={sessTitle}
            sessWsId={sessWsId}
            sessExtraRepoIds={sessExtraRepoIds}
            sessRole={sessRole}
            sessMode={sessMode}
            sessRuntime={runtimeForProvider(
              providerList.find((p: { id: number; provider?: string }) => String(p.id) === sessProviderId)?.provider,
            )}
            sessProviderId={sessProviderId}
            setSessTitle={setSessTitle}
            setSessWsId={setSessWsId}
            setSessExtraRepoIds={setSessExtraRepoIds}
            setSessRole={setSessRole}
            setSessMode={setSessMode}
            setSessProviderId={setSessProviderId}
            wtRepoId={wtRepoId}
            wtName={wtName}
            wtBranch={wtBranch}
            setWtRepoId={setWtRepoId}
            setWtName={setWtName}
            setWtBranch={setWtBranch}
            subTitle={subTitle}
            subRole={subRole}
            subPrompt={subPrompt}
            setSubTitle={setSubTitle}
            setSubRole={setSubRole}
            setSubPrompt={setSubPrompt}
            forkTitle={forkTitle}
            forkCreateWorktree={forkCreateWorktree}
            forkBranch={forkBranch}
            forkRuntime={forkRuntime}
            forkMode={forkMode}
            forkProviderId={forkProviderId}
            setForkTitle={setForkTitle}
            setForkCreateWorktree={setForkCreateWorktree}
            setForkBranch={setForkBranch}
            setForkRuntime={setForkRuntime}
            setForkMode={setForkMode}
            setForkProviderId={setForkProviderId}
            commitMsg={commitMsg}
            setCommitMsg={setCommitMsg}
            stashCountByWs={stashCountByWs}
            onGitWorktreeOp={handleGitWorktreeOp}
            mergeWorkspaceId={mergeWorkspaceId}
            mergeTargetBranch={mergeTargetBranch}
            mergeCommitMsg={mergeCommitMsg}
            setMergeTargetBranch={setMergeTargetBranch}
            setMergeCommitMsg={setMergeCommitMsg}
            raceTitle={raceTitle}
            racePrompt={racePrompt}
            setRaceTitle={setRaceTitle}
            setRacePrompt={setRacePrompt}
            patchPasteText={patchPasteText}
            setPatchPasteText={setPatchPasteText}
            patchCheckNote={patchCheckNote}
            setPatchCheckNote={setPatchCheckNote}
            onGitHunkOp={handleGitHunkOp}
            worklistOpen={worklistOpen}
            setWorklistOpen={setWorklistOpen}
            worklistTasks={worklistTasks}
            setWorklistTasks={setWorklistTasks}
            worklistDigest={worklistDigest}
            setWorklistDigest={setWorklistDigest}
            onAddWorklistTask={handleAddWorklistTask}
            onRemoveWorklistTask={handleRemoveWorklistTask}
            onUpdateWorklistStatus={handleUpdateWorklistStatus}
            onComposerSubmit={handleComposerSubmit}
            commands={commands}
          />
        </Suspense>
      )}

      {/* === MOBILE / TABLET PWA BOTTOM NAV BAR (<= 900px) === */}
      <MobileWorkspaceNav
        sidebarOpen={sidebarMode !== 'hidden'}
        chatFocused={mainTab === 'workspace' && showChatPane && !showDiffPane}
        diffFocused={mainTab === 'workspace' && showDiffPane && !showChatPane}
        approvalsOpen={!bottomCollapsed && bottomTab === 'approvals'}
        diffCount={multiRepoFilePatches.length}
        approvalCount={approvalItems.length}
        onToggleSessions={() => {
          setMainTab('workspace');
          setSidebarMode((m: string) => (m === 'hidden' ? 'wide' : 'hidden'));
        }}
        onFocusChat={() => {
          setMainTab('workspace');
          setSidebarMode('hidden');
          setShowChatPane(true);
          setShowDiffPane(false);
        }}
        onFocusDiff={() => {
          setMainTab('workspace');
          setSidebarMode('hidden');
          setShowChatPane(false);
          setShowDiffPane(true);
        }}
        onOpenApprovals={() => {
          setBottomTab('approvals');
          setBottomCollapsed(false);
        }}
      />

      {zenMode && (
        <button
          type="button"
          className="tk-btn-secondary"
          onClick={toggleZenMode}
          style={{
            position: 'fixed',
            right: 16,
            bottom: 16,
            zIndex: 60,
            fontSize: 11,
            fontFamily: 'var(--mono)',
            boxShadow: 'var(--tk-shadow-md)',
          }}
          title="Exit Zen Focus Mode (⌘\)"
        >
          Exit Zen · ⌘\
        </button>
      )}

      {/* Screen-reader ARIA live announcements for status & approvals */}
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clipPath: 'inset(50%)',
          whiteSpace: 'nowrap',
        }}
      >
        {toast?.text ?? ''}
      </div>
    </>
  );
});
