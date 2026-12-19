/**
 * Wave 102: Extracted Workbench Preview, GitHub Inspection, Doctor, Terminal & Bulk Ops Hook
 * (`pages/workbench/useWorkbenchPreviewAndOps.ts`).
 *
 * Encapsulates prompt/PR/Actions inspection, service discovery, interactive preview actions,
 * Environment Doctor & CLI sign-in, git worktree ops, terminal execution, bulk archive/stage,
 * edit-and-fork, and merge conflict inspection out of `pages/workbench.page.tsx`.
 */
import type { Dispatch, SetStateAction } from 'react';
import type { MultiRepoFilePatch } from './uiPrimitives.tsx';
import { preferredPreview } from './previewServices.ts';
import type { ActionRunDetailViewData, PrDetailViewData, WorkflowRunViewItem } from './GithubCockpitView.tsx';
import type { ConflictedFileView } from './ConflictResolverPanel.tsx';
import type { EnvironmentDoctorViewReport } from './EnvironmentDoctorModal.tsx';
import type { ParsedTerminalLocation } from './TerminalPanel.tsx';
import type { PromptInspectorViewData } from './ContextSkillsModal.tsx';

export interface WorkbenchPreviewAndOpsArgs {
  readonly activeSession: {
    readonly id: number;
    readonly title: string;
    readonly runtime_kind?: string | null;
    readonly permission_mode?: string | null;
    readonly provider_account_id?: number | null;
  } | null | undefined;
  readonly focusedWorkspace: { readonly id: number; readonly branch: string } | null | undefined;
  readonly focusedRepo: { readonly id: number } | null | undefined;
  readonly repoList: readonly { readonly id: number }[];
  readonly loadedFile: { readonly workspaceId: number; readonly path: string } | null;
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly sessionProcessList: readonly any[];
  readonly selectedProcessId: number | null | undefined;
  readonly previewPath: string;
  readonly pendingComment: { readonly workspaceId: number; readonly file: string; readonly line: number; readonly code: string } | null;
  readonly commentBody: string;
  readonly termCwdByWs: Readonly<Record<number, string>>;
  readonly selectedSessionIds: readonly number[];
  readonly selectedFileKeys: readonly string[];
  readonly setPromptInspector: Dispatch<SetStateAction<PromptInspectorViewData | null>>;
  readonly setQuickOpenFiles: Dispatch<SetStateAction<any>>;
  readonly setQuickOpenSymbols: Dispatch<SetStateAction<any>>;
  readonly setPrDetailById: Dispatch<SetStateAction<Record<number, PrDetailViewData>>>;
  readonly setActionsRuns: Dispatch<SetStateAction<readonly WorkflowRunViewItem[]>>;
  readonly setWorkflowDispatches: Dispatch<SetStateAction<any>>;
  readonly setActiveActionDetail: Dispatch<SetStateAction<ActionRunDetailViewData | null>>;
  readonly setActiveActionArtifacts: Dispatch<SetStateAction<any>>;
  readonly setServicePresets: Dispatch<SetStateAction<any>>;
  readonly setDiscoveredDbHooks: Dispatch<SetStateAction<any>>;
  readonly setDiscoveredPorts: Dispatch<SetStateAction<any>>;
  readonly setProcTelemetry: Dispatch<SetStateAction<any>>;
  readonly setPreviewLoading: Dispatch<SetStateAction<boolean>>;
  readonly setPreviewSnapshot: Dispatch<SetStateAction<any>>;
  readonly setDoctorLoading: Dispatch<SetStateAction<boolean>>;
  readonly setDoctorReport: Dispatch<SetStateAction<EnvironmentDoctorViewReport | null>>;
  readonly setSetupAccount: Dispatch<SetStateAction<number | null>>;
  readonly setSigningInTarget: Dispatch<SetStateAction<any>>;
  readonly setStagedFilesByWs: Dispatch<SetStateAction<Record<number, readonly string[]>>>;
  readonly setStashCountByWs: Dispatch<SetStateAction<Record<number, number>>>;
  readonly setPendingComment: Dispatch<SetStateAction<any>>;
  readonly setCommentBody: Dispatch<SetStateAction<string>>;
  readonly setTermCommand: Dispatch<SetStateAction<string>>;
  readonly setTerminalRunning: Dispatch<SetStateAction<boolean>>;
  readonly setTermCwdByWs: Dispatch<SetStateAction<Record<number, string>>>;
  readonly setTermLocationsByWs: Dispatch<SetStateAction<Record<number, readonly ParsedTerminalLocation[]>>>;
  readonly setSelectedSessionIds: Dispatch<SetStateAction<number[]>>;
  readonly setBulkSessionMode: Dispatch<SetStateAction<boolean>>;
  readonly setSelectedFileKeys: Dispatch<SetStateAction<string[]>>;
  readonly setBulkFileMode: Dispatch<SetStateAction<boolean>>;
  readonly setWorktreeConflicts: Dispatch<SetStateAction<readonly ConflictedFileView[]>>;
  readonly setSessionParam: (id: number) => void;
  readonly loadWorkspaceFile: (workspaceId: number, filePath?: string) => Promise<void>;
  readonly notify: (tone: 'good' | 'bad' | 'info', message: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string, turnId?: number) => Promise<T | undefined>;
  readonly commands: {
    readonly cmdInspectSessionPrompt: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdSearchSymbolsAndFiles: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdInspectGithubPr: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdListGithubActionsRuns: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdInspectGithubActionJob: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdDiscoverSessionServices: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly cmdInteractPreviewApp: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdRevertFile: { readonly run: (t: { id: number }, i: { file_path: string }) => Promise<any> };
    readonly cmdInspectEnvironmentDoctor: { readonly run: (t: { id: number }, i: { test_codex: boolean }) => Promise<any> };
    readonly cmdLaunchSignIn: { readonly run: (t: { id: number }, i: { target: 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'tool_gh' }) => Promise<any> };
    readonly cmdRunGitOp: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdAddDiffComment: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdRunTerminal: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdCancelTerminal: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
    readonly bulkArchiveSession: { readonly run: (rows: readonly { id: number }[], fn: () => Record<string, never>) => Promise<{ succeeded: number; failed: number; total: number }> };
    readonly bulkGitOp: { readonly run: (rows: readonly { id: number; path: string }[], fn: (r: { id: number; path: string }) => Record<string, unknown>) => Promise<{ succeeded: number; failed: number; total: number }> };
    readonly cmdForkSession: { readonly run: (t: { id: number }, i: Record<string, unknown>) => Promise<any> };
    readonly cmdSendPrompt: { readonly run: (t: { id: number }, i: { prompt: string }) => Promise<any> };
    readonly cmdInspectConflicts: { readonly run: (t: { id: number }, i: Record<string, never>) => Promise<any> };
  };
}

export function useWorkbenchPreviewAndOps(args: WorkbenchPreviewAndOpsArgs) {
  const {
    activeSession,
    focusedWorkspace,
    focusedRepo,
    repoList,
    loadedFile,
    multiRepoFilePatches,
    sessionProcessList,
    selectedProcessId,
    previewPath,
    pendingComment,
    commentBody,
    termCwdByWs,
    selectedSessionIds,
    selectedFileKeys,
    setPromptInspector,
    setQuickOpenFiles,
    setQuickOpenSymbols,
    setPrDetailById,
    setActionsRuns,
    setWorkflowDispatches,
    setActiveActionDetail,
    setActiveActionArtifacts,
    setServicePresets,
    setDiscoveredDbHooks,
    setDiscoveredPorts,
    setProcTelemetry,
    setPreviewLoading,
    setPreviewSnapshot,
    setDoctorLoading,
    setDoctorReport,
    setSetupAccount,
    setSigningInTarget,
    setStagedFilesByWs,
    setStashCountByWs,
    setPendingComment,
    setCommentBody,
    setTermCommand,
    setTerminalRunning,
    setTermCwdByWs,
    setTermLocationsByWs,
    setSelectedSessionIds,
    setBulkSessionMode,
    setSelectedFileKeys,
    setBulkFileMode,
    setWorktreeConflicts,
    setSessionParam,
    loadWorkspaceFile,
    notify,
    runAction,
    commands,
  } = args;

  async function handleInspectPrompt() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await commands.cmdInspectSessionPrompt.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output?.report_json) {
        try {
          setPromptInspector(JSON.parse(out.output.report_json) as PromptInspectorViewData);
        } catch {
          // ignore malformed json
        }
      }
      return out;
    });
  }

  async function handleOpenQuickOpen(queryText: string) {
    if (!activeSession) return;
    const trimmed = queryText.trim();
    const cleaned = trimmed.startsWith('@') ? trimmed.slice(1).trim() : trimmed;
    const outcome = await commands.cmdSearchSymbolsAndFiles.run(
      { id: activeSession.id },
      cleaned ? { query: cleaned } : {},
    );
    if (outcome.status === 'applied' && outcome.output) {
      try {
        setQuickOpenFiles(JSON.parse(outcome.output.files_json));
        setQuickOpenSymbols(JSON.parse(outcome.output.symbols_json));
      } catch {
        // ignore malformed json
      }
    }
  }

  async function handleInspectPr(prId: number) {
    await runAction(async () => {
      const out = await commands.cmdInspectGithubPr.run({ id: prId }, {});
      if (out.status === 'applied' && out.output?.detail_json) {
        try {
          const detail = JSON.parse(out.output.detail_json) as PrDetailViewData;
          setPrDetailById((prev) => ({ ...prev, [prId]: detail }));
        } catch {
          // ignore malformed detail
        }
      }
      return out;
    });
  }

  async function handleInspectActionJob(repoId: number, repoSlug: string, runId: number, jobId?: number) {
    await runAction(async () => {
      const input: { repo_slug: string; run_id: number; job_id?: number } = {
        repo_slug: repoSlug,
        run_id: runId,
      };
      if (jobId != null) input.job_id = jobId;
      const out = await commands.cmdInspectGithubActionJob.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output?.detail_json) {
        try {
          const detail = JSON.parse(out.output.detail_json) as ActionRunDetailViewData;
          setActiveActionDetail(detail);
          if (out.output.artifacts_json) {
            setActiveActionArtifacts(JSON.parse(out.output.artifacts_json));
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleListActionsRuns(repoId: number, repoSlug?: string, branch?: string) {
    await runAction(async () => {
      const input: { repo_slug?: string; branch?: string; limit?: number } = { limit: 15 };
      if (repoSlug) input.repo_slug = repoSlug;
      if (branch) input.branch = branch;
      const out = await commands.cmdListGithubActionsRuns.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output?.runs_json) {
        try {
          const runs = JSON.parse(out.output.runs_json) as WorkflowRunViewItem[];
          setActionsRuns(runs);
          if (out.output.workflows_json) {
            setWorkflowDispatches(JSON.parse(out.output.workflows_json));
          }
          if (runs[0] && repoSlug) {
            void handleInspectActionJob(repoId, repoSlug, runs[0].runId);
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleDiscoverServices() {
    if (!activeSession) return;
    await runAction(async () => {
      const out = await commands.cmdDiscoverSessionServices.run({ id: activeSession.id }, {});
      if (out.status === 'applied' && out.output?.presets_json) {
        try {
          setServicePresets(JSON.parse(out.output.presets_json));
          if (out.output.db_hooks_json) {
            setDiscoveredDbHooks(JSON.parse(out.output.db_hooks_json));
          }
          if (out.output.discovered_ports_json) {
            setDiscoveredPorts(JSON.parse(out.output.discovered_ports_json));
          }
          if (out.output.telemetry_json) {
            setProcTelemetry(JSON.parse(out.output.telemetry_json));
          }
        } catch {
          // ignore
        }
      }
      return out;
    });
  }

  async function handleInteractPreview(opts: {
    action: 'navigate' | 'click' | 'fill' | 'scroll' | 'reload';
    x?: number;
    y?: number;
    selector?: string;
    value?: string;
    viewportWidth?: number;
  }) {
    if (!activeSession) return;
    const activeProc = preferredPreview(sessionProcessList, selectedProcessId);
    const url = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : undefined);
    setPreviewLoading(true);
    try {
      const payload: {
        url?: string;
        path?: string;
        action: string;
        x?: number;
        y?: number;
        selector?: string;
        value?: string;
        viewport_width?: number;
      } = { action: opts.action };
      if (url) payload.url = url;
      if (previewPath.trim()) payload.path = previewPath.trim();
      if (typeof opts.x === 'number') payload.x = opts.x;
      if (typeof opts.y === 'number') payload.y = opts.y;
      if (opts.selector) payload.selector = opts.selector;
      if (opts.value !== undefined) payload.value = opts.value;
      if (opts.viewportWidth) payload.viewport_width = opts.viewportWidth;

      const out = await commands.cmdInteractPreviewApp.run({ id: activeSession.id }, payload);
      if (out.status === 'applied' && out.output) {
        let consoleEntries: { level: string; text: string }[] = [];
        let networkEntries: { method: string; url: string; status: number; failed: boolean }[] = [];
        try {
          consoleEntries = JSON.parse(out.output.console_json) as typeof consoleEntries;
        } catch {
          consoleEntries = [];
        }
        try {
          networkEntries = JSON.parse(out.output.network_json) as typeof networkEntries;
        } catch {
          networkEntries = [];
        }
        setPreviewSnapshot((prev: any) => ({
          url: out.output.url,
          ok: out.output.ok,
          statusCode: out.output.status_code,
          title: out.output.title,
          html: prev?.html ?? '',
          elapsedMs: out.output.elapsed_ms,
          consoleErrors: out.output.console_errors,
          failedRequests: out.output.failed_requests,
          consoleEntries,
          networkEntries,
          screenshotDataUrl: out.output.screenshot_data_url || prev?.screenshotDataUrl || null,
        }));
      } else if (out.status === 'refused') {
        notify('bad', out.message);
      }
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleRevertFile(workspaceId: number, filePath: string) {
    await runAction(async () => {
      const outcome = await commands.cmdRevertFile.run({ id: workspaceId }, { file_path: filePath });
      if (outcome.status === 'applied' && loadedFile?.workspaceId === workspaceId && loadedFile.path === filePath) {
        void loadWorkspaceFile(workspaceId, filePath);
      }
      return outcome;
    });
  }

  async function handleCopyPatch() {
    const combined = multiRepoFilePatches.map((f) => f.patch).join('\n');
    if (!combined.trim()) {
      notify('info', 'No uncommitted diff lines to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(combined);
      notify('good', `Copied unified patch (${multiRepoFilePatches.length} file(s)) to clipboard.`);
    } catch {
      notify('info', `Patch ready (${combined.length} bytes).`);
    }
  }

  async function handleRunDoctor(silent = false, testCodex = false) {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setDoctorLoading(true);
    try {
      const out = await commands.cmdInspectEnvironmentDoctor.run({ id: targetRepoId }, { test_codex: testCodex });
      if (out.status === 'applied' && out.output?.report_json) {
        try {
          const report = JSON.parse(out.output.report_json) as EnvironmentDoctorViewReport;
          setDoctorReport(report);
          if (testCodex && activeSession?.runtime_kind === 'acp_codex') {
            setSetupAccount(report.items.some((item) => item.connection === 'verified') ? null : (activeSession.provider_account_id ?? null));
          }
          if (!silent && out.output.message) notify('info', out.output.message);
        } catch {
          // ignore malformed JSON
        }
      }
    } finally {
      setDoctorLoading(false);
    }
  }

  async function handleLaunchCliSignIn(target: 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'tool_gh') {
    const targetRepoId = focusedRepo?.id ?? repoList[0]?.id;
    if (!targetRepoId) return;
    setSigningInTarget(target);
    try {
      const out = await commands.cmdLaunchSignIn.run({ id: targetRepoId }, { target });
      if (out.status === 'applied' && out.output) {
        if (!out.output.launched && out.output.command) {
          void navigator.clipboard?.writeText(out.output.command);
        }
        notify('info', out.output.message);
      }
    } finally {
      setSigningInTarget(null);
    }
  }

  async function handleGitWorktreeOp(
    workspaceId: number,
    op: 'inspect' | 'stage' | 'unstage' | 'stash' | 'stash_pop' | 'amend' | 'rebase',
    opts?: { readonly filePath?: string; readonly message?: string; readonly baseBranch?: string; readonly silent?: boolean },
  ) {
    const out = await commands.cmdRunGitOp.run(
      { id: workspaceId },
      {
        op,
        ...(opts?.filePath ? { file_path: opts.filePath } : {}),
        ...(opts?.message ? { message: opts.message } : {}),
        ...(opts?.baseBranch ? { base_branch: opts.baseBranch } : {}),
      },
    );
    if (out.status === 'applied' && out.output) {
      try {
        const parsedStaged = JSON.parse(out.output.staged_json) as string[];
        if (Array.isArray(parsedStaged)) {
          setStagedFilesByWs((prev) => ({ ...prev, [workspaceId]: parsedStaged }));
        }
      } catch {
        // ignore malformed staged_json
      }
      setStashCountByWs((prev) => ({ ...prev, [workspaceId]: out.output?.stash_count ?? 0 }));
      if (!opts?.silent && out.output.message) {
        notify(out.output.ok ? 'good' : 'bad', out.output.message);
      }
    }
  }

  async function handleSubmitLineComment(sendImmediately: boolean) {
    if (!pendingComment || !commentBody.trim()) return;
    const target = pendingComment;
    const body = commentBody.trim();
    setPendingComment(null);
    setCommentBody('');
    await runAction(async () => {
      const outcome = await commands.cmdAddDiffComment.run(
        { id: target.workspaceId },
        {
          file_path: target.file,
          line_number: target.line,
          body,
          session_id: activeSession?.id,
          dispatch_immediately: sendImmediately,
        },
      );
      return outcome;
    });
  }

  async function handleRunTerminal(commandText: string) {
    if (!focusedWorkspace || !commandText.trim()) return;
    const wsId = focusedWorkspace.id;
    const currentCwd = termCwdByWs[wsId] ?? '';
    setTermCommand('');
    setTerminalRunning(true);
    try {
      await runAction(async () => {
        const outcome = await commands.cmdRunTerminal.run(
          { id: wsId },
          { command: commandText.trim(), session_id: activeSession?.id, cwd_rel: currentCwd || undefined },
        );
        if (outcome.status === 'applied' && outcome.output) {
          setTermCwdByWs((prev) => ({ ...prev, [wsId]: outcome.output!.cwd_rel ?? '' }));
          try {
            const locs = JSON.parse(outcome.output.locations_json || '[]') as ParsedTerminalLocation[];
            setTermLocationsByWs((prev) => ({ ...prev, [wsId]: Array.isArray(locs) ? locs : [] }));
          } catch {
            setTermLocationsByWs((prev) => ({ ...prev, [wsId]: [] }));
          }
        }
        return outcome;
      });
    } finally {
      setTerminalRunning(false);
    }
  }

  async function handleStopTerminal() {
    if (!focusedWorkspace) return;
    const res = await commands.cmdCancelTerminal.run({ id: focusedWorkspace.id }, {});
    if (res.status === 'applied' && res.output) {
      notify(res.output.cancelled ? 'info' : 'bad', res.output.message);
    }
  }

  async function handleBulkArchiveSessions() {
    if (selectedSessionIds.length === 0) return;
    const rows = selectedSessionIds.map((id) => ({ id }));
    const summary = await commands.bulkArchiveSession.run(rows, () => ({}));
    setSelectedSessionIds([]);
    setBulkSessionMode(false);
    notify(
      summary.failed === 0 ? 'good' : 'info',
      `Archived ${summary.succeeded}/${summary.total} selected session(s).`,
    );
  }

  async function handleBulkGitStageOp(op: 'stage' | 'unstage') {
    if (selectedFileKeys.length === 0) return;
    const selectedFiles = multiRepoFilePatches.filter((f) => selectedFileKeys.includes(f.key));
    if (selectedFiles.length === 0) return;
    const rows = selectedFiles.map((f) => ({ id: f.workspaceId, path: f.path }));
    const summary = await commands.bulkGitOp.run(rows, (row) => ({ op, file_path: row.path }));
    setSelectedFileKeys([]);
    setBulkFileMode(false);
    notify(
      summary.failed === 0 ? 'good' : 'info',
      `${op === 'stage' ? 'Staged' : 'Unstaged'} ${summary.succeeded}/${summary.total} file(s).`,
    );
  }

  async function handleEditAndForkMessage(
    messageId: number,
    editedPrompt: string,
    createWorktree: boolean,
  ) {
    if (!activeSession || !editedPrompt.trim()) return;
    await runAction(async () => {
      const outcome = await commands.cmdForkSession.run(
        { id: activeSession.id },
        {
          title: `${activeSession.title} (fork)`.slice(0, 120),
          create_worktree: createWorktree,
          before_message_id: messageId,
          runtime_kind: (activeSession.runtime_kind || 'native') as 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'acp_custom',
          permission_mode: (activeSession.permission_mode || 'ask') as 'plan' | 'ask' | 'auto',
        },
      );
      if (outcome.status === 'applied' && outcome.output?.session_id) {
        const forkedSessionId = outcome.output.session_id;
        setSessionParam(forkedSessionId);
        notify('good', `Forked session #${forkedSessionId} — running edited prompt…`);
        await commands.cmdSendPrompt.run(
          { id: forkedSessionId },
          {
            prompt: editedPrompt.trim(),
          },
        );
      }
      return outcome;
    });
  }

  async function handleInspectConflicts() {
    if (!focusedWorkspace) return;
    const out = await commands.cmdInspectConflicts.run({ id: focusedWorkspace.id }, {});
    if (out.status === 'applied') {
      try {
        setWorktreeConflicts(JSON.parse(out.output.conflicts_json) as ConflictedFileView[]);
      } catch {
        // ignore parse error
      }
      notify(
        out.output.hunk_count > 0 ? 'info' : 'good',
        out.output.hunk_count > 0
          ? `Found ${out.output.hunk_count} conflict hunk(s) across ${out.output.file_count} file(s).`
          : 'No merge conflict markers found in this worktree.',
      );
    }
  }

  return {
    handleInspectPrompt,
    handleOpenQuickOpen,
    handleInspectPr,
    handleListActionsRuns,
    handleInspectActionJob,
    handleDiscoverServices,
    handleInteractPreview,
    handleRevertFile,
    handleCopyPatch,
    handleRunDoctor,
    handleLaunchCliSignIn,
    handleGitWorktreeOp,
    handleSubmitLineComment,
    handleRunTerminal,
    handleStopTerminal,
    handleBulkArchiveSessions,
    handleBulkGitStageOp,
    handleEditAndForkMessage,
    handleInspectConflicts,
  };
}
