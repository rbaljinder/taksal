/**
 * Modular Workbench Bottom Drawer (`pages/workbench/WorkbenchBottomDrawer.tsx`).
 *
 * Extracted in Wave 68 out of `pages/workbench.page.tsx`:
 * - Wraps `BottomDrawerShell` with tab badges, contextual header actions, and
 *   body panels for `Needs You` (Approvals), `Processes`, `Verify`, `Tests`, and `Terminal`.
 */
import { lazy, Suspense, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { type ApprovalQueueItem } from '@mistriwork/agent-ui';
import { shortRepoLabel } from '../workbenchHelpers.ts';
import { BottomDrawerShell } from './BottomDrawerShell.tsx';

const LazyDataExplorerPanel = lazy(() =>
  import('./DataExplorerPanel.tsx').then((m) => ({ default: m.DataExplorerPanel })),
);
import {
  ProcessesDrawerPanel,
  type DiscoveredDbHookView,
  type DiscoveredPortView,
  type ProcessItemView,
  type ServicePresetView,
} from './ProcessesDrawerPanel.tsx';
import { TerminalPanel, type ParsedTerminalLocation } from './TerminalPanel.tsx';
import { TestRunnerPanel, type TestRunReportView } from './TestRunnerPanel.tsx';
import {
  VerifyDrawerPanel,
  type VerificationRunView,
  type VisualDiffStatusView,
} from './VerifyDrawerPanel.tsx';
import {
  TERMINAL_PRESETS,
  UiIcon,
  type AttachedWorkspaceItem,
  type BottomTab,
  type MainTab,
  type ReviewPane,
} from './uiPrimitives.tsx';

export interface TerminalLogRowView {
  readonly id: number;
  readonly command: string;
  readonly output: string;
  readonly exit_code: number | null;
  readonly created_at: string | number;
}

export interface WorkbenchBottomDrawerProps {
  readonly open: boolean;
  readonly height: number;
  readonly dragging: boolean;
  readonly activeTab: BottomTab;
  readonly busy: boolean;
  readonly resolvedTheme: 'dark' | 'light';
  readonly activeSessionId: number | undefined;
  readonly focusedWorkspace: { readonly id: number; readonly branch: string } | undefined;
  readonly focusedRepoSlug: string | null | undefined;
  readonly activeAttached: readonly AttachedWorkspaceItem[];
  readonly approvalItems: readonly ApprovalQueueItem[];
  readonly activeProcessCount: number;
  readonly sessionProcessList: readonly ProcessItemView[];
  readonly fleetProcessList: readonly ProcessItemView[];
  readonly processScope: 'session' | 'fleet';
  readonly serviceNameInput: string;
  readonly serviceCmdInput: string;
  readonly servicePresets: readonly ServicePresetView[];
  readonly discoveredDbHooks: readonly DiscoveredDbHookView[];
  readonly discoveredPorts: readonly DiscoveredPortView[];
  readonly selectedLogProcId: number | undefined;
  readonly procTelemetry: Record<number, { readonly cpuPct: number; readonly memMb: number }>;
  readonly latestVerification: VerificationRunView | null;
  readonly visualDiffStatus: VisualDiffStatusView | null;
  readonly testRunReport: TestRunReportView | null;
  readonly testTargetFile: string;
  readonly testRunning: boolean;
  readonly terminalLogList: readonly TerminalLogRowView[];
  readonly termCwdRel: string;
  readonly termLocations: readonly ParsedTerminalLocation[];
  readonly termCommand: string;
  readonly terminalRunning: boolean;
  readonly onStartResize: (e: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onResizeHeight: (height: number) => void;
  readonly onResetHeight: () => void;
  readonly onSelectTab: (tab: BottomTab) => void;
  readonly onHide: () => void;
  readonly onSetProcessScope: (scope: 'session' | 'fleet') => void;
  readonly onSyncServices: () => void;
  readonly onOpenPreviewPane: () => void;
  readonly onRunVerification: (seedPlan: boolean) => void;
  readonly onCaptureViewports: () => void;
  readonly onCompareVisualBaseline: (updateBaseline: boolean) => void;
  readonly onCopyPrProof: (markdown: string) => void;
  readonly onApproveOne: (id: number) => void;
  readonly onDenyOne: (id: number) => void;
  readonly onAlwaysAllow: (approval: ApprovalQueueItem) => void;
  readonly onApproveAll: (ids: readonly string[]) => void;
  readonly onDenyAll: (ids: readonly string[]) => void;
  readonly onOpenCodeFile: (filePath: string, line?: number) => void;
  readonly onServiceNameChange: (val: string) => void;
  readonly onServiceCmdChange: (val: string) => void;
  readonly onStartService: (opts: { name: string; command: string; port?: number; kind?: string }) => void;
  readonly onStopService: (id: number) => void;
  readonly onDiscoverServices: () => void;
  readonly onRunDbHook: (hk: { readonly name: string; readonly command: string }) => void;
  readonly onAdoptPort: (dp: DiscoveredPortView) => void;
  readonly onOpenProcessPreview: (proc: ProcessItemView, active: boolean) => void;
  readonly onToggleLogProc: (procId: number | undefined) => void;
  readonly onSendPromptToAgent: (prompt: string, toastMessage: string, switchToWorkspace?: boolean) => void;
  readonly onTestTargetFileChange: (val: string) => void;
  readonly onRunTestSuite: (targetFile?: string) => void;
  readonly onRunAutoRepairLoop?: (targetFile?: string) => void;
  readonly autoRepairRunning?: boolean;
  readonly autoRepairDigest?: string | null;
  readonly onStopTerminal: () => void;
  readonly onSwitchWorkspace: (wsId: number) => void;
  readonly onTermCommandChange: (val: string) => void;
  readonly onRunTerminal: (cmd: string) => void;
  // Navigation helpers preserved for readability
  readonly setMainTab?: (tab: MainTab) => void;
  readonly setReviewPane?: (pane: ReviewPane) => void;
}

export function WorkbenchBottomDrawer(props: WorkbenchBottomDrawerProps) {
  const {
    open,
    height,
    dragging,
    activeTab,
    busy,
    resolvedTheme,
    activeSessionId,
    focusedWorkspace,
    focusedRepoSlug,
    activeAttached,
    approvalItems,
    activeProcessCount,
    sessionProcessList,
    fleetProcessList,
    processScope,
    serviceNameInput,
    serviceCmdInput,
    servicePresets,
    discoveredDbHooks,
    discoveredPorts,
    selectedLogProcId,
    procTelemetry,
    latestVerification,
    visualDiffStatus,
    testRunReport,
    testTargetFile,
    testRunning,
    terminalLogList,
    termCwdRel,
    termLocations,
    termCommand,
    terminalRunning,
  } = props;

  return (
    <BottomDrawerShell
      open={open}
      height={height}
      dragging={dragging}
      activeTab={activeTab}
      onStartResize={props.onStartResize}
      onResetHeight={props.onResetHeight}
      onResizeHeight={props.onResizeHeight}
      onSelectTab={(id) => props.onSelectTab(id as BottomTab)}
      onHide={props.onHide}
      tabs={[
        {
          id: 'approvals',
          label: 'Needs You',
          badge: String(approvalItems.length),
          tone: approvalItems.length > 0 ? 'warning' : 'good',
        },
        {
          id: 'processes',
          label: 'Processes',
          badge:
            activeProcessCount > 0
              ? `${activeProcessCount}/${sessionProcessList.length}`
              : String(sessionProcessList.length),
          tone: activeProcessCount > 0 ? 'good' : undefined,
        },
        {
          id: 'verify',
          label: 'Verify',
          badge: latestVerification
            ? `${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0}`
            : '0',
          tone:
            latestVerification?.status === 'passed'
              ? 'good'
              : latestVerification?.status === 'failed'
                ? 'critical'
                : latestVerification?.status === 'warning'
                  ? 'warning'
                  : undefined,
        },
        {
          id: 'tests',
          label: 'Tests',
          badge: testRunReport ? `${testRunReport.passedCount}/${testRunReport.passedCount + testRunReport.failedCount}` : '0',
          tone: testRunReport ? (testRunReport.ok ? 'good' : 'critical') : undefined,
        },
        { id: 'terminal', label: 'Terminal', badge: String(terminalLogList.length) },
        { id: 'data', label: 'Data' },
      ]}
      headerActions={
        <>
          {activeTab === 'processes' && Boolean(activeSessionId) && (
            <>
              <div className="tk-seg-track">
                <button
                  type="button"
                  className="tk-seg"
                  data-active={processScope === 'session' ? 'true' : undefined}
                  onClick={() => props.onSetProcessScope('session')}
                >
                  Session ({sessionProcessList.length})
                </button>
                <button
                  type="button"
                  className="tk-seg"
                  data-active={processScope === 'fleet' ? 'true' : undefined}
                  onClick={() => props.onSetProcessScope('fleet')}
                >
                  All Worktrees ({fleetProcessList.length})
                </button>
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                onClick={props.onSyncServices}
                title="Reconcile running PIDs, listening ports, and session-labeled Docker containers"
              >
                <UiIcon name="refresh" size={11.5} />
                <span>Sync PIDs & Docker</span>
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                onClick={props.onOpenPreviewPane}
              >
                Open Preview
              </button>
            </>
          )}
          {activeTab === 'verify' && Boolean(activeSessionId) && (
            <>
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '2px 9px', fontSize: 11 }}
                disabled={busy}
                onClick={() => props.onRunVerification(false)}
              >
                Run Verify (SPEC.md)
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                onClick={() => props.onRunVerification(true)}
                title="Run verification and seed unchecked SPEC.md acceptance items into the session Plan"
              >
                Seed Plan
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                onClick={props.onCaptureViewports}
              >
                Capture 3 Viewports
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                title="Save latest viewport PNG as repo visual baseline (.taksal/baselines/*.png)"
                onClick={() => props.onCompareVisualBaseline(true)}
              >
                Save Baseline
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                title="Compare latest viewport PNG pixel-by-pixel against saved baseline"
                onClick={() => props.onCompareVisualBaseline(false)}
              >
                Diff Baseline
              </button>
              {latestVerification && (
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  onClick={() => {
                    let rows: Array<{ kind: string; name: string; status: string; detail: string }> = [];
                    try {
                      rows = JSON.parse(latestVerification.checks_json || '[]') as typeof rows;
                    } catch {
                      rows = [];
                    }
                    const statusGlyph =
                      latestVerification.status === 'passed'
                        ? '✅'
                        : latestVerification.status === 'warning'
                          ? '⚠️'
                          : '❌';
                    const md = [
                      `### ${statusGlyph} Taksal Verification Proof (\`${latestVerification.spec_path}\`)`,
                      '',
                      `- **Checks:** ${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0} passed · **Console Errors:** ${latestVerification.console_errors ?? 0} · **Viewports:** ${latestVerification.viewports_captured ?? 0}`,
                      '',
                      '| Status | Kind | Check | Detail |',
                      '| --- | --- | --- | --- |',
                      ...rows.map(
                        (r) =>
                          `| ${r.status === 'passed' ? '✅' : r.status === 'warning' ? '⚠️' : '❌'} | \`${r.kind}\` | ${r.name} | ${r.detail.replace(/\|/g, '\\|')} |`,
                      ),
                    ].join('\n');
                    props.onCopyPrProof(md);
                  }}
                  title="Copy formatted Verification Proof Markdown table to paste into your GitHub PR"
                >
                  Copy PR Proof
                </button>
              )}
            </>
          )}
          {activeTab === 'terminal' && focusedWorkspace && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {TERMINAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ fontFamily: 'var(--mono)', fontSize: 10.5, padding: '0 7px', whiteSpace: 'nowrap' }}
                  disabled={busy}
                  onClick={() => props.onRunTerminal(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}
        </>
      }
    >
      {activeTab === 'approvals' ? (
        <DecisionList {...props} />
      ) : activeTab === 'verify' ? (
        <VerifyDrawerPanel
          visualDiffStatus={visualDiffStatus}
          latestVerification={latestVerification}
          hasFocusedWorkspace={Boolean(focusedWorkspace)}
          onOpenFile={(fp) => props.onOpenCodeFile(fp)}
        />
      ) : activeTab === 'processes' ? (
        <ProcessesDrawerPanel
          hasActiveSession={Boolean(activeSessionId)}
          busy={busy}
          processScope={processScope}
          sessionProcesses={sessionProcessList}
          allFleetProcesses={fleetProcessList}
          serviceNameInput={serviceNameInput}
          serviceCmdInput={serviceCmdInput}
          servicePresets={servicePresets}
          discoveredDbHooks={discoveredDbHooks}
          discoveredPorts={discoveredPorts}
          selectedLogProcId={selectedLogProcId}
          procTelemetry={procTelemetry}
          onServiceNameChange={props.onServiceNameChange}
          onServiceCmdChange={props.onServiceCmdChange}
          onStartService={props.onStartService}
          onStopService={props.onStopService}
          onDiscoverServices={props.onDiscoverServices}
          onRunDbHook={props.onRunDbHook}
          onAdoptPort={props.onAdoptPort}
          onOpenPreview={props.onOpenProcessPreview}
          onToggleLogProc={props.onToggleLogProc}
          onSendLogsToAgent={(targetProc) => {
            const tail = (targetProc.log_tail || '').slice(-2200);
            props.onSendPromptToAgent(
              `Investigate ${targetProc.status} service \`${targetProc.name}\` (\`${targetProc.command}\`):\n\`\`\`\n${tail}\n\`\`\`\nIdentify the root cause and fix it.`,
              `Loaded ${targetProc.name} logs into chat composer.`,
              true,
            );
          }}
        />
      ) : activeTab === 'tests' ? (
        <TestRunnerPanel
          workspaceId={focusedWorkspace?.id}
          report={testRunReport}
          targetFile={testTargetFile}
          running={testRunning}
          disabled={!focusedWorkspace}
          onTargetFileChange={props.onTestTargetFileChange}
          onRunTests={props.onRunTestSuite}
          onStopTests={props.onStopTerminal}
          onRunAutoRepairLoop={props.onRunAutoRepairLoop}
          autoRepairRunning={props.autoRepairRunning}
          autoRepairDigest={props.autoRepairDigest}
          onSendFailureToAgent={(prompt) =>
            props.onSendPromptToAgent(
              prompt,
              'Loaded failing test report into chat composer — press Enter to fix.',
              true,
            )
          }
          onOpenSourceFile={(fp, line) => props.onOpenCodeFile(fp, line)}
        />
      ) : activeTab === 'data' ? (
        <Suspense
          fallback={
            <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--ink-muted)' }}>
              Loading Data Explorer…
            </div>
          }
        >
          <LazyDataExplorerPanel
            workspaceId={focusedWorkspace?.id}
            branchLabel={focusedWorkspace?.branch ?? 'worktree'}
            onSendToAgent={(prompt, toastMessage) => props.onSendPromptToAgent(prompt, toastMessage, true)}
          />
        </Suspense>
      ) : (
        <TerminalPanel
          workspaceId={focusedWorkspace?.id}
          attachedWorkspaces={activeAttached.map((a) => ({
            workspaceId: a.workspaceId,
            shortLabel: a.shortLabel,
            branch: a.branch,
          }))}
          onSwitchWorkspace={props.onSwitchWorkspace}
          title={
            focusedWorkspace ? `${shortRepoLabel(focusedRepoSlug)} (${focusedWorkspace.branch})` : 'Worktree Terminal'
          }
          branchLabel={focusedWorkspace?.branch ?? 'worktree'}
          cwdRel={termCwdRel}
          resolvedTheme={resolvedTheme}
          logs={terminalLogList.map((l) => ({
            id: l.id,
            command: l.command,
            output: l.output,
            exit_code: l.exit_code ?? 0,
            created_at: String(l.created_at),
          }))}
          parsedLocations={termLocations}
          commandText={termCommand}
          busy={busy}
          running={terminalRunning}
          disabled={!focusedWorkspace}
          onCommandTextChange={props.onTermCommandChange}
          onRunCommand={props.onRunTerminal}
          onStopCommand={props.onStopTerminal}
          onJumpToFileLine={(file, line) => props.onOpenCodeFile(file, line)}
          onSendFailureToAgent={(prompt) =>
            props.onSendPromptToAgent(prompt, 'Loaded terminal failure into chat composer — press Enter to fix.')
          }
        />
      )}
    </BottomDrawerShell>
  );
}

// Keep session-wide changes distinct from individual decisions. Only persisted
// numeric request IDs may be submitted to a command (stream items can be provisional).
function DecisionList(props: WorkbenchBottomDrawerProps) {
  const { approvalItems: items, busy } = props;
  const [selected, setSelected] = useState<string[]>([]);
  if (!items.length) return <span>No pending requests.</span>;
  const chosen = items.filter(a => selected.includes(a.id));
  const apply = (approve: boolean) => {
    const summary = chosen.map(a => `${a.agentLabel ?? a.tool} · ${a.risk} · ${a.summary}`).join('\n');
    if (!window.confirm(`${approve ? 'Approve once' : 'Deny'} for ${chosen.length} selected requests?\n\n${summary}`)) return;
    (approve ? props.onApproveAll : props.onDenyAll)(chosen.map(a => a.id));
    setSelected([]);
  };
  return (
    <div className="tk-decisions">
      {items.length > 1 && <div className="tk-decision-actions">
        <button type="button" className="tk-btn-secondary" disabled={busy}
          onClick={() => setSelected(items.filter(a => a.risk === 'low' && /^\d+$/.test(a.id)).map(a => a.id))}>
          Select low risk
        </button>
        <button type="button" className="tk-btn-secondary" disabled={busy || !chosen.length} onClick={() => apply(false)}>Deny selected</button>
        <button type="button" className="tk-primary-cta" disabled={busy || !chosen.length} onClick={() => apply(true)}>Approve selected ({chosen.length})</button>
      </div>}
      {items.map(a => {
        const id = Number(a.id);
        const disabled = busy || !Number.isSafeInteger(id) || id <= 0;
        return <section key={a.id} className="tk-decision">
          <div>
            <div className="tk-decision-actions">
              {items.length > 1 && <button type="button" className="tk-btn-secondary" disabled={disabled}
                aria-pressed={selected.includes(a.id)} onClick={() => setSelected(prev => prev.includes(a.id)
                  ? prev.filter(x => x !== a.id) : [...prev, a.id])}>{selected.includes(a.id) ? 'Selected' : 'Select'}</button>}
              <strong>{a.agentLabel || 'Pending session'}</strong>
              <span>{a.tool} · {a.risk} risk</span>
            </div>
            <code>{a.summary}</code>
            {a.input != null && <details><summary>All arguments</summary><pre>{JSON.stringify(a.input, null, 2)}</pre></details>}
          </div>
          <div className="tk-decision-actions">
            <button type="button" className="tk-btn-secondary" disabled={disabled} onClick={() => props.onDenyOne(id)}>Deny</button>
            <button type="button" className="tk-primary-cta" disabled={disabled} onClick={() => props.onApproveOne(id)}>Approve once</button>
            <button type="button" className="tk-ghost" disabled={disabled} onClick={() => props.onAlwaysAllow(a)}>Approve and switch session to Auto…</button>
          </div>
        </section>;
      })}
    </div>
  );
}
