/**
 * Secondary Views (Tabs 2–7) & Bottom Drawer Host (`pages/workbench/WorkbenchSecondaryAndDrawerHost.tsx`).
 *
 * Wave 128A: Extracted from `pages/workbench.page.tsx` to trim the monolith
 * below 3,900 lines and keep secondary tab & drawer orchestration isolated.
 */
import { lazy, memo, Suspense } from 'react';
import { WorkbenchBottomDrawer } from './WorkbenchBottomDrawer.tsx';

export const loadWorkbenchSecondaryViews = () => import('./WorkbenchSecondaryViews.tsx');
const LazyWorkbenchSecondaryViews = lazy(() =>
  loadWorkbenchSecondaryViews().then((m) => ({ default: m.WorkbenchSecondaryViews })),
);

export interface WorkbenchSecondaryViewsHostProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly ctx: Record<string, any>;
}

export const WorkbenchSecondaryViewsHost = memo(function WorkbenchSecondaryViewsHost({
  ctx,
}: WorkbenchSecondaryViewsHostProps) {
  const {
    mainTab, resolvedTheme, busy, activeSession, focusedWorkspace, focusedRepo,
    repoList, workspaceList, workspaceById, sessionList, activeAttached,
    isMultiRepoSession, scopedWorkspaceId, spendBudget, latestVerificationBySession,
    latestVerification, notify, runAction, focusSession, setMainTab,
    setScopedWorkspaceId, setShowDiffPane, setFilesRailOpen, setReviewPane,
    loadWorkspaceFile, setComposerText, setShowChatPane, setSettingsOpen,
    setDoctorOpen, handleRunDoctor, openMergeModal, setModal, openRenameModal,
    handleAddToChat, handleUpsertContext, observeViewMode, setObserveViewMode,
    observedSessions, observedStreams, attachedBySession, messagesBySession,
    toolsBySession, latestToolBySession, pendingApprovalList, processesBySession,
    toggleWatchSession, meshState, handleRunAgentMesh, livingSpecState,
    handleLivingSpecSteering, searchQuery, searchGlob, searchRegex,
    searchCaseSensitive, searchScope, searchLoading, searchMeta, cmdReadFile,
    searchHits, historyHits, semanticHits, semanticStats, setSearchQuery,
    setSearchGlob, setSearchRegex, setSearchCaseSensitive, setSearchScope,
    handleSearchCode, raceGroupName, raceWinnerId, raceCandidates, routineList,
    routineRunList, workflowTemplates, setWorkflowTemplates, dagRunning,
    setDagRunning, latestDagRun, setLatestDagRun, githubPrList,
    githubNotifications, discoveredGithubRepos, setDiscoveredGithubRepos,
    prDetailById, actionsRuns, activeActionDetail, workflowDispatches,
    activeActionArtifacts, syncingCockpit, setSyncingCockpit, handleInspectPr,
    handleSyncPrProof, handlePlanPrAutoFix, handleListActionsRuns,
    handleInspectActionJob, connectorList, externalItemList, providerList,
    commands,
  } = ctx;

  if (mainTab === 'workspace') return null;

  return (
    <Suspense
      fallback={
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            placeItems: 'center',
            fontSize: 12.5,
            color: 'var(--ink-muted)',
          }}
        >
          Loading view…
        </div>
      }
    >
      <LazyWorkbenchSecondaryViews
        mainTab={mainTab}
        themeMode={resolvedTheme}
        busy={busy}
        activeSessionId={activeSession?.id}
        focusedWorkspace={focusedWorkspace}
        focusedRepo={focusedRepo}
        repoList={repoList}
        workspaceList={workspaceList}
        workspaceById={workspaceById}
        sessionList={sessionList}
        activeAttachedCount={activeAttached.length}
        isMultiRepoAllScope={isMultiRepoSession && scopedWorkspaceId === 'all'}
        spendBudget={spendBudget}
        latestVerificationBySession={latestVerificationBySession}
        latestVerificationStatus={latestVerification?.status ?? null}
        notify={notify}
        runAction={runAction}
        onFocusSession={focusSession}
        onBackToWorkspace={() => setMainTab('workspace')}
        onOpenWorkspaceFile={(workspaceId: number, filePath: string) => {
          setScopedWorkspaceId(workspaceId);
          setMainTab('workspace');
          setShowDiffPane(true);
          setFilesRailOpen(true);
          setReviewPane('code');
          void loadWorkspaceFile(workspaceId, filePath);
        }}
        onLoadComposerAndFocusChat={(text: string, toastMessage?: string, tone?: 'good' | 'bad' | 'info') => {
          setComposerText(text);
          setMainTab('workspace');
          setShowChatPane(true);
          if (toastMessage) notify(tone ?? 'info', toastMessage);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenDoctor={() => {
          setDoctorOpen(true);
          void handleRunDoctor(true);
        }}
        onOpenMergeWorkspaceId={(wsId?: number) => {
          const targetWs = wsId != null ? workspaceList.find((w: { id: number }) => w.id === wsId) : undefined;
          openMergeModal(targetWs ?? focusedWorkspace);
        }}
        onLaunchRaceModal={() => setModal('race')}
        onOpenRenameModal={openRenameModal}
        onAddToChat={handleAddToChat}
        onUpsertContext={handleUpsertContext}
        observeViewMode={observeViewMode}
        onChangeObserveViewMode={setObserveViewMode}
        observedSessions={observedSessions}
        observedStreamsStatus={observedStreams.status}
        observedStreamsMap={observedStreams.streams}
        attachedBySession={attachedBySession}
        messagesBySession={messagesBySession}
        toolsBySession={toolsBySession}
        latestToolBySession={latestToolBySession}
        pendingApprovalList={pendingApprovalList}
        processesBySession={processesBySession}
        onToggleWatchSession={toggleWatchSession}
        meshState={meshState}
        onRunAgentMesh={handleRunAgentMesh}
        livingSpecState={livingSpecState}
        onLivingSpecSteering={handleLivingSpecSteering}
        searchQuery={searchQuery}
        searchGlob={searchGlob}
        searchRegex={searchRegex}
        searchCaseSensitive={searchCaseSensitive}
        searchScope={searchScope}
        searchLoading={searchLoading}
        searchMeta={searchMeta}
        readPreview={async (hit: { workspaceId: number; path: string }) => {
          const result = await cmdReadFile.run({ id: hit.workspaceId }, { file_path: hit.path });
          if (result.status === 'applied' && result.output?.path === hit.path) return result.output.content;
        }}
        searchHits={searchHits}
        historyHits={historyHits}
        semanticHits={semanticHits}
        semanticStats={semanticStats}
        onSearchQueryChange={setSearchQuery}
        onSearchGlobChange={setSearchGlob}
        onToggleRegex={() => setSearchRegex((v: boolean) => !v)}
        onToggleCaseSensitive={() => setSearchCaseSensitive((v: boolean) => !v)}
        onSelectScope={setSearchScope}
        onSubmitSearch={(q: string, scopeOverride?: string) => void handleSearchCode(q, scopeOverride)}
        raceGroupName={raceGroupName}
        raceWinnerId={raceWinnerId}
        raceCandidates={raceCandidates}
        routineList={routineList}
        routineRunList={routineRunList}
        workflowTemplates={workflowTemplates}
        setWorkflowTemplates={setWorkflowTemplates}
        dagRunning={dagRunning}
        setDagRunning={setDagRunning}
        latestDagRun={latestDagRun}
        setLatestDagRun={setLatestDagRun}
        githubPrList={githubPrList}
        githubNotifications={githubNotifications}
        discoveredGithubRepos={discoveredGithubRepos}
        setDiscoveredGithubRepos={setDiscoveredGithubRepos}
        prDetailById={prDetailById}
        actionsRuns={actionsRuns}
        activeActionDetail={activeActionDetail}
        workflowDispatches={workflowDispatches}
        activeActionArtifacts={activeActionArtifacts}
        syncingCockpit={syncingCockpit}
        setSyncingCockpit={setSyncingCockpit}
        onInspectPr={handleInspectPr}
        onSyncPrProof={handleSyncPrProof}
        onPlanPrAutoFix={handlePlanPrAutoFix}
        onListActionsRuns={handleListActionsRuns}
        onInspectActionJob={handleInspectActionJob}
        connectorList={connectorList}
        externalItemList={externalItemList}
        providerModels={providerList.map((p: { id: number; name: string; provider: string; model_id: string }) => ({
          id: p.id,
          name: p.name,
          provider: p.provider,
          modelId: p.model_id,
        }))}
        commands={commands}
      />
    </Suspense>
  );
});

export interface WorkbenchDrawerHostProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly ctx: Record<string, any>;
}

export const WorkbenchDrawerHost = memo(function WorkbenchDrawerHost({ ctx }: WorkbenchDrawerHostProps) {
  const {
    bottomCollapsed, setBottomCollapsed, bottomHeight, setBottomHeight,
    draggingPane, bottomTab, setBottomTab, busy, resolvedTheme, activeSession,
    focusedWorkspace, focusedRepo, activeAttached, approvalItems,
    activeProcessCount, sessionProcessList, fleetProcesses, processScope,
    setProcessScope, serviceNameInput, setServiceNameInput, serviceCmdInput,
    setServiceCmdInput, servicePresets, discoveredDbHooks, discoveredPorts,
    selectedLogProcId, setSelectedLogProcId, procTelemetry, latestVerification,
    visualDiffStatus, setVisualDiffStatus, testRunReport, testTargetFile,
    setTestTargetFile, testRunning, terminalLogList, termCwdByWs,
    termLocationsByWs, termCommand, setTermCommand, terminalRunning,
    startResizeDrag, handleSyncServices, setMainTab, setShowDiffPane,
    setReviewPane, handleRunVerification, handleCaptureViewports, runAction,
    cmdCompareVisualBaseline, notify, cmdApprove, cmdDeny, bulkApproveRequest,
    bulkDenyRequest, loadWorkspaceFile, handleStartService, handleStopService,
    handleDiscoverServices, cmdRunWorktreeDbHook, cmdAdoptDiscoveredPort,
    setSelectedProcessId, handleInspectPreview, setComposerText, setShowChatPane,
    handleRunTestSuite, handleRunAutoRepairLoop, autoRepairRunning,
    autoRepairDigest, handleStopTerminal, setScopedWorkspaceId, handleRunTerminal,
  } = ctx;

  return (
    <WorkbenchBottomDrawer
      open={!bottomCollapsed}
      height={bottomHeight}
      onResizeHeight={setBottomHeight}
      dragging={draggingPane === 'bottom'}
      activeTab={bottomTab}
      busy={busy}
      resolvedTheme={resolvedTheme}
      activeSessionId={activeSession?.id}
      focusedWorkspace={focusedWorkspace}
      focusedRepoSlug={focusedRepo?.slug}
      activeAttached={activeAttached}
      approvalItems={approvalItems}
      activeProcessCount={activeProcessCount}
      sessionProcessList={sessionProcessList}
      fleetProcessList={(fleetProcesses.data ?? []) as typeof sessionProcessList}
      processScope={processScope}
      serviceNameInput={serviceNameInput}
      serviceCmdInput={serviceCmdInput}
      servicePresets={servicePresets}
      discoveredDbHooks={discoveredDbHooks}
      discoveredPorts={discoveredPorts}
      selectedLogProcId={selectedLogProcId}
      procTelemetry={procTelemetry}
      latestVerification={latestVerification ?? null}
      visualDiffStatus={visualDiffStatus}
      testRunReport={testRunReport}
      testTargetFile={testTargetFile}
      testRunning={testRunning}
      terminalLogList={terminalLogList}
      termCwdRel={focusedWorkspace ? termCwdByWs[focusedWorkspace.id] ?? '' : ''}
      termLocations={focusedWorkspace ? termLocationsByWs[focusedWorkspace.id] ?? [] : []}
      termCommand={termCommand}
      terminalRunning={terminalRunning}
      onStartResize={startResizeDrag('bottom')}
      onResetHeight={() => setBottomHeight(240)}
      onSelectTab={setBottomTab}
      onHide={() => setBottomCollapsed(true)}
      onSetProcessScope={setProcessScope}
      onSyncServices={() => void handleSyncServices()}
      onOpenPreviewPane={() => {
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('preview');
      }}
      onRunVerification={(seedPlan) => void handleRunVerification(seedPlan)}
      onCaptureViewports={() => {
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('preview');
        void handleCaptureViewports();
      }}
      onCompareVisualBaseline={(updateBaseline) => {
        if (!activeSession) return;
        void runAction(async () => {
          const out = await cmdCompareVisualBaseline.run(
            { id: activeSession.id },
            { update_baseline: updateBaseline },
          );
          if (out.status === 'applied' && out.output) {
            setVisualDiffStatus({
              matched: out.output.matched,
              baselineSaved: out.output.baseline_saved,
              diffPct: out.output.diff_pct,
              baselinePath: out.output.baseline_path,
              summary: out.output.summary,
              baselineDataUrl: out.output.baseline_data_url || undefined,
              currentDataUrl: out.output.current_data_url || undefined,
              diffOverlayDataUrl: out.output.diff_overlay_data_url || undefined,
            });
            notify(updateBaseline || out.output.matched ? 'good' : 'bad', out.output.summary);
          }
          return out;
        });
      }}
      onCopyPrProof={(md) => {
        void navigator.clipboard?.writeText(md);
        notify('good', 'Copied Verification Proof Markdown table for your GitHub PR!');
      }}
      onApproveOne={(id) =>
        void runAction(() => cmdApprove.run({ id }, { decision_note: 'Approved in Needs You queue' }))
      }
      onDenyOne={(id) =>
        void runAction(() => cmdDeny.run({ id }, { decision_note: 'Denied in Needs You queue' }))
      }
      onAlwaysAllow={(approval) => {
        if (
          !window.confirm(
            `Approve this request and switch “${approval.agentLabel ?? 'this session'}” to Auto for future tools? This applies to the entire session. Return to Ask in the composer.`,
          )
        )
          return;
        void runAction(() =>
          cmdApprove.run(
            { id: Number(approval.id) },
            {
              decision_note: 'Approved and switched this session to Auto',
              always_allow: true,
            },
          ),
        );
      }}
      onApproveAll={(ids) => {
        void runAction(async () => {
          const summary = await bulkApproveRequest.run(
            ids.map((id) => ({ id: Number(id) })),
            () => ({ decision_note: 'Batch approved in Needs You queue' }),
          );
          return { message: `Approved ${summary.succeeded}/${summary.total} pending request(s).` };
        });
      }}
      onDenyAll={(ids) => {
        void runAction(async () => {
          const summary = await bulkDenyRequest.run(
            ids.map((id) => ({ id: Number(id) })),
            () => ({ decision_note: 'Batch denied in Needs You queue' }),
          );
          return { message: `Denied ${summary.succeeded}/${summary.total} pending request(s).` };
        });
      }}
      onOpenCodeFile={(fp, line) => {
        if (!focusedWorkspace) return;
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('code');
        void loadWorkspaceFile(focusedWorkspace.id, fp);
        if (typeof line === 'number') {
          notify('info', `Opened ${fp}:${line} in code viewer.`);
        }
      }}
      onServiceNameChange={setServiceNameInput}
      onServiceCmdChange={setServiceCmdInput}
      onStartService={(opts) => void handleStartService(opts)}
      onStopService={(id) => void handleStopService(id)}
      onDiscoverServices={() => void handleDiscoverServices()}
      onRunDbHook={(hk) => {
        if (!activeSession) return;
        void runAction(() =>
          cmdRunWorktreeDbHook.run({ id: activeSession.id }, { name: hk.name, command: hk.command }),
        );
      }}
      onAdoptPort={(dp) => {
        if (!activeSession) return;
        void runAction(() =>
          cmdAdoptDiscoveredPort.run(
            { id: activeSession.id },
            {
              port: dp.port,
              name: dp.processName,
              ...(dp.pid ? { pid: dp.pid } : {}),
            },
          ),
        );
      }}
      onOpenProcessPreview={(proc, active) => {
        setSelectedProcessId(proc.id);
        setMainTab('workspace');
        setShowDiffPane(true);
        setReviewPane('preview');
        if (active) {
          void handleInspectPreview(proc.preview_url || `http://127.0.0.1:${proc.port}`);
        }
      }}
      onToggleLogProc={setSelectedLogProcId}
      onSendPromptToAgent={(prompt, toastMessage, switchToWorkspace) => {
        setComposerText(prompt);
        if (switchToWorkspace) setMainTab('workspace');
        setShowChatPane(true);
        notify('info', toastMessage);
      }}
      onTestTargetFileChange={setTestTargetFile}
      onRunTestSuite={(tf) => void handleRunTestSuite(tf)}
      onRunAutoRepairLoop={activeSession ? (tf) => void handleRunAutoRepairLoop(tf) : undefined}
      autoRepairRunning={autoRepairRunning}
      autoRepairDigest={autoRepairDigest}
      onStopTerminal={() => void handleStopTerminal()}
      onSwitchWorkspace={(wsId) => setScopedWorkspaceId(wsId)}
      onTermCommandChange={setTermCommand}
      onRunTerminal={(cmd) => void handleRunTerminal(cmd)}
    />
  );
});
