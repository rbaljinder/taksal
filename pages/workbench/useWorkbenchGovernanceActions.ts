/**
 * Modular Governance, Mesh, Runners, Spec & Worklist Actions Hook (`pages/workbench/useWorkbenchGovernanceActions.ts`).
 *
 * Extracted in Wave 68 out of `pages/workbench.page.tsx` to trim main-page surface area while owning:
 * - Repo permissions (`.taksal/permissions.json`), lifecycle hooks (`.taksal/hooks.json`), and external setup import
 * - Remote SSH / Docker execution runners and PR review auto-fixer ("Bugbot") plan generation
 * - Multi-agent coordination mesh (hotspot leases, mailbox, merge queue)
 * - Living shared spec (`.taksal/spec.md`) & multiplayer thread steering
 * - Background Worklist Kanban board state & CRUD handlers
 */
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { ClusterMeshState, LivingSpecUiState } from './ClusterMeshPanel.tsx';
import type { WorklistTaskUiItem } from './WorklistModal.tsx';
import type { RemoteRunnersUiState, SteeringNoteUiItem } from './useWorkbenchIntelligence.ts';
import type { MainTab } from './uiPrimitives.tsx';

export interface RepoHooksUiState {
  readonly hooks: readonly {
    readonly id: string;
    readonly event: string;
    readonly matcher?: string;
    readonly command: string;
    readonly description?: string;
    readonly enabled: boolean;
  }[];
  readonly presets: readonly {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly event: string;
  }[];
  readonly existsOnDisk: boolean;
  readonly lastTestMessage?: string | null;
}

export interface ExternalSetupUiState {
  readonly rules: readonly {
    readonly source: string;
    readonly relativePath: string;
    readonly title: string;
    readonly preview: string;
  }[];
  readonly cliSessions: readonly {
    readonly id: string;
    readonly tool: string;
    readonly filePath: string;
    readonly title: string;
    readonly messageCount: number;
  }[];
  readonly lastMessage?: string | null;
}

export interface RepoPermissionsUiState {
  readonly allowCommands: readonly string[];
  readonly askCommands: readonly string[];
  readonly denyCommands: readonly string[];
  readonly denyPaths: readonly string[];
  readonly sandboxShell?: 'host' | 'os';
  readonly sandboxNetwork?: 'none' | 'host';
  readonly existsOnDisk: boolean;
}

interface CommandRunner<TTarget, TInput, TOutput> {
  run: (
    target: TTarget,
    input: TInput,
  ) => Promise<{
    readonly status: string;
    readonly output?: TOutput;
    readonly message?: string;
  }>;
}

export interface UseWorkbenchGovernanceActionsOptions {
  readonly focusedRepoId: number | undefined;
  readonly fallbackRepoId: number | undefined;
  readonly activeSessionId: number | undefined;
  readonly mainTab: MainTab;
  readonly observeViewMode: string;
  readonly settingsOpen: boolean;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly runAction: <T>(fn: () => Promise<T>, fallbackOk?: string) => Promise<T | undefined>;
  readonly setComposerText: Dispatch<SetStateAction<string>>;
  readonly setMainTab: (tab: MainTab) => void;
  readonly setShowChatPane: Dispatch<SetStateAction<boolean>>;
  readonly setRemoteRunnersState: Dispatch<SetStateAction<RemoteRunnersUiState | null>>;
  readonly setMeshState: Dispatch<SetStateAction<ClusterMeshState>>;
  readonly setLivingSpecState: Dispatch<SetStateAction<LivingSpecUiState | null>>;
  readonly setSteeringNotesState: Dispatch<SetStateAction<readonly SteeringNoteUiItem[]>>;
  readonly cmdManageRepoPermissions: CommandRunner<
    { id: number },
    {
      action: string;
      allow_csv?: string;
      ask_csv?: string;
      deny_csv?: string;
      deny_paths_csv?: string;
      sandbox_shell?: 'host' | 'os';
      sandbox_network?: 'none' | 'host';
    },
    { readonly policy_json: string; readonly exists_on_disk: boolean; readonly message: string }
  >;
  readonly cmdManageRepoHooks: CommandRunner<
    { id: number },
    {
      action: string;
      preset_id?: string;
      hook_id?: string;
      event?: string;
      tool_name?: string;
    },
    {
      readonly hooks_json: string;
      readonly presets_json: string;
      readonly exists_on_disk: boolean;
      readonly message: string;
    }
  >;
  readonly cmdImportExternalSetup: CommandRunner<
    { id: number },
    { action: string; target_store?: string; cli_session_path?: string },
    { readonly rules_json: string; readonly cli_sessions_json: string; readonly message: string }
  >;
  readonly cmdManageAutoFixAndRunners: CommandRunner<
    { id: number },
    {
      action: string;
      runner_name?: string;
      host?: string;
      ssh_user?: string;
      port?: number;
      remote_workdir?: string;
      pr_number?: number;
      repo_slug?: string;
      threads_json?: string;
    },
    {
      readonly ok: boolean;
      readonly message: string;
      readonly runners_json: string;
      readonly docker_json: string;
      readonly autofix_plan_json: string;
    }
  >;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly cmdManageAgentMesh: CommandRunner<{ id: number }, any, {
    readonly leases_json: string;
    readonly mailbox_json: string;
    readonly merge_queue_json: string;
    readonly conflict: boolean;
    readonly message: string;
  }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly cmdManageLivingSpec: CommandRunner<{ id: number }, any, {
    readonly spec_json: string;
    readonly steering_json: string;
    readonly message: string;
  }>;
  readonly cmdManageWorklistTasks: CommandRunner<
    { id: number },
    {
      action: string;
      title?: string;
      prompt?: string;
      branch?: string;
      task_id?: string;
      status?: string;
    },
    { readonly tasks_json: string; readonly digest_markdown: string; readonly message: string }
  >;
}

export function useWorkbenchGovernanceActions(opts: UseWorkbenchGovernanceActionsOptions) {
  const [repoHooks, setRepoHooks] = useState<RepoHooksUiState | null>(null);
  const [externalSetup, setExternalSetup] = useState<ExternalSetupUiState | null>(null);
  const [repoPermissions, setRepoPermissions] = useState<RepoPermissionsUiState | null>(null);
  const [worklistOpen, setWorklistOpen] = useState(false);
  const [worklistTasks, setWorklistTasks] = useState<readonly WorklistTaskUiItem[]>([]);
  const [worklistDigest, setWorklistDigest] = useState('');

  const resolveRepoId = () => opts.focusedRepoId ?? opts.fallbackRepoId;

  async function handleLoadRepoPermissions() {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const out = await opts.cmdManageRepoPermissions.run({ id: repoId }, { action: 'get' });
    if (out.status === 'applied' && out.output) {
      try {
        const parsed = JSON.parse(out.output.policy_json) as {
          allowCommands?: string[];
          askCommands?: string[];
          denyCommands?: string[];
          denyPaths?: string[];
          sandboxShell?: 'host' | 'os';
          sandboxNetwork?: 'none' | 'host';
        };
        setRepoPermissions({
          allowCommands: parsed.allowCommands ?? [],
          askCommands: parsed.askCommands ?? [],
          denyCommands: parsed.denyCommands ?? [],
          denyPaths: parsed.denyPaths ?? [],
          sandboxShell: parsed.sandboxShell === 'os' ? 'os' : 'host',
          sandboxNetwork: parsed.sandboxNetwork === 'host' ? 'host' : 'none',
          existsOnDisk: out.output.exists_on_disk,
        });
      } catch {
        // ignore malformed policy json
      }
    }
  }

  async function handleSaveRepoPermissions(patch: {
    readonly allowCsv?: string;
    readonly askCsv?: string;
    readonly denyCsv?: string;
    readonly denyPathsCsv?: string;
    readonly sandboxShell?: 'host' | 'os';
    readonly sandboxNetwork?: 'none' | 'host';
  }) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageRepoPermissions.run(
        { id: repoId },
        {
          action: 'save',
          ...(patch.allowCsv !== undefined ? { allow_csv: patch.allowCsv } : {}),
          ...(patch.askCsv !== undefined ? { ask_csv: patch.askCsv } : {}),
          ...(patch.denyCsv !== undefined ? { deny_csv: patch.denyCsv } : {}),
          ...(patch.denyPathsCsv !== undefined ? { deny_paths_csv: patch.denyPathsCsv } : {}),
          ...(patch.sandboxShell !== undefined ? { sandbox_shell: patch.sandboxShell } : {}),
          ...(patch.sandboxNetwork !== undefined ? { sandbox_network: patch.sandboxNetwork } : {}),
        },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify('good', out.output.message);
        void handleLoadRepoPermissions();
      }
      return out;
    });
  }

  async function handleLoadRemoteRunners(lastMessage?: string | null) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const out = await opts.cmdManageAutoFixAndRunners.run({ id: repoId }, { action: 'snapshot' });
    if (out.status === 'applied' && out.output) {
      try {
        const runners = JSON.parse(out.output.runners_json) as RemoteRunnersUiState['runners'];
        const docker = JSON.parse(out.output.docker_json) as {
          dockerInstalled?: boolean;
          daemonReachable?: boolean;
          note?: string;
          osSandbox?: {
            platform: string;
            engine: 'sandbox-exec' | 'bwrap' | 'none';
            available: boolean;
            note: string;
          } | null;
        };
        opts.setRemoteRunnersState({
          runners: Array.isArray(runners) ? runners : [],
          dockerInstalled: Boolean(docker?.dockerInstalled),
          dockerDaemonReachable: Boolean(docker?.daemonReachable),
          dockerNote: docker?.note ?? '',
          osSandbox: docker?.osSandbox ?? null,
          lastMessage: lastMessage ?? null,
        });
      } catch {
        // ignore malformed json
      }
    }
  }

  async function handleLoadRepoHooks(lastTestMessage?: string | null) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const out = await opts.cmdManageRepoHooks.run({ id: repoId }, { action: 'get' });
    if (out.status === 'applied' && out.output) {
      try {
        const hooks = JSON.parse(out.output.hooks_json) as RepoHooksUiState['hooks'];
        const presets = JSON.parse(out.output.presets_json) as RepoHooksUiState['presets'];
        setRepoHooks({
          hooks: Array.isArray(hooks) ? hooks : [],
          presets: Array.isArray(presets) ? presets : [],
          existsOnDisk: out.output.exists_on_disk,
          lastTestMessage: lastTestMessage ?? null,
        });
      } catch {
        // ignore parse error
      }
    }
    void handleLoadRemoteRunners();
  }

  async function handleSaveRemoteRunner(input: {
    name: string;
    host: string;
    user: string;
    port: number;
    remoteWorkdir: string;
  }) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageAutoFixAndRunners.run(
        { id: repoId },
        {
          action: 'save_runner',
          runner_name: input.name,
          host: input.host,
          ssh_user: input.user,
          port: input.port,
          remote_workdir: input.remoteWorkdir,
        },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify('good', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveRemoteRunner(name: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageAutoFixAndRunners.run(
        { id: repoId },
        { action: 'remove_runner', runner_name: name },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify('info', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handleProbeRemoteRunner(name: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageAutoFixAndRunners.run(
        { id: repoId },
        { action: 'probe_runner', runner_name: name },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify(out.output.ok ? 'good' : 'info', out.output.message);
        void handleLoadRemoteRunners(out.output.message);
      }
      return out;
    });
  }

  async function handlePlanPrAutoFix(pr: {
    readonly id: number;
    readonly repository_id?: number | null;
    readonly repo_slug: string;
    readonly pr_number: number;
    readonly threads_json: string | null;
  }) {
    const repoId = pr.repository_id ?? resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageAutoFixAndRunners.run(
        { id: repoId },
        {
          action: 'plan_pr_autofix',
          pr_number: pr.pr_number,
          repo_slug: pr.repo_slug,
          threads_json: pr.threads_json ?? '[]',
        },
      );
      if (out.status === 'applied' && out.output) {
        try {
          const plan = JSON.parse(out.output.autofix_plan_json) as { scopedPrompt?: string };
          if (plan?.scopedPrompt) {
            opts.setComposerText(plan.scopedPrompt);
            opts.setMainTab('workspace');
            opts.setShowChatPane(true);
          }
        } catch {
          // ignore
        }
        opts.notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleInstallHookPreset(presetId: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageRepoHooks.run({ id: repoId }, { action: 'install_preset', preset_id: presetId });
      if (out.status === 'applied' && out.output) {
        opts.notify('good', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveHook(hookId: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageRepoHooks.run({ id: repoId }, { action: 'remove', hook_id: hookId });
      if (out.status === 'applied' && out.output) {
        opts.notify('info', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleTestHooks(event: 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop' | 'SubagentStop') {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageRepoHooks.run({ id: repoId }, { action: 'test', event, tool_name: 'write_file' });
      if (out.status === 'applied' && out.output) {
        opts.notify('info', out.output.message);
        void handleLoadRepoHooks(out.output.message);
      }
      return out;
    });
  }

  async function handleScanExternalSetup(lastMessage?: string | null) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const out = await opts.cmdImportExternalSetup.run({ id: repoId }, { action: 'scan' });
    if (out.status === 'applied' && out.output) {
      try {
        const rules = JSON.parse(out.output.rules_json) as ExternalSetupUiState['rules'];
        const cliSessions = JSON.parse(out.output.cli_sessions_json) as ExternalSetupUiState['cliSessions'];
        setExternalSetup({
          rules: Array.isArray(rules) ? rules : [],
          cliSessions: Array.isArray(cliSessions) ? cliSessions : [],
          lastMessage: lastMessage ?? null,
        });
      } catch {
        // ignore parse error
      }
    }
  }

  async function handleImportExternalRules() {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdImportExternalSetup.run(
        { id: repoId },
        { action: 'import_rules', target_store: 'both' },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify('good', out.output.message);
        void handleScanExternalSetup(out.output.message);
      }
      return out;
    });
  }

  async function handleImportCliSession(filePath: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdImportExternalSetup.run(
        { id: repoId },
        { action: 'import_cli_session', cli_session_path: filePath },
      );
      if (out.status === 'applied' && out.output) {
        opts.notify('good', out.output.message);
        void handleScanExternalSetup(out.output.message);
      }
      return out;
    });
  }

  async function handleLivingSpecSteering(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    input: Record<string, any>,
    options?: { readonly silent?: boolean },
  ) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const payload = {
      ...input,
      ...(opts.activeSessionId && !input.session_id ? { session_id: opts.activeSessionId } : {}),
    };
    const exec = async () => {
      const out = await opts.cmdManageLivingSpec.run({ id: repoId }, payload);
      if (out.status === 'applied' && out.output) {
        try {
          opts.setLivingSpecState(JSON.parse(out.output.spec_json) as LivingSpecUiState);
        } catch {
          // ignore
        }
        try {
          opts.setSteeringNotesState(JSON.parse(out.output.steering_json) as readonly SteeringNoteUiItem[]);
        } catch {
          // ignore
        }
        if (!options?.silent) opts.notify('good', out.output.message);
      }
      return out;
    };
    if (options?.silent) {
      await exec();
    } else {
      await opts.runAction(exec);
    }
  }

  async function handleRunAgentMesh(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    input: Record<string, any> | undefined,
    options?: { readonly silent?: boolean },
  ) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const exec = async () => {
      const out = await opts.cmdManageAgentMesh.run({ id: repoId }, input);
      if (out.status === 'applied' && out.output) {
        try {
          const leases = JSON.parse(out.output.leases_json) as ClusterMeshState['leases'];
          const mailbox = JSON.parse(out.output.mailbox_json) as ClusterMeshState['mailbox'];
          const mergeQueue = JSON.parse(out.output.merge_queue_json) as ClusterMeshState['mergeQueue'];
          opts.setMeshState({
            leases: Array.isArray(leases) ? leases : [],
            mailbox: Array.isArray(mailbox) ? mailbox : [],
            mergeQueue: Array.isArray(mergeQueue) ? mergeQueue : [],
            lastMessage: out.output.message,
          });
          if (!options?.silent) {
            opts.notify(out.output.conflict ? 'bad' : 'good', out.output.message);
          }
        } catch {
          // ignore malformed json
        }
      }
      return out;
    };
    if (options?.silent) {
      await exec();
      if (input?.action === 'snapshot') {
        void handleLivingSpecSteering({ action: 'snapshot' }, { silent: true });
      }
    } else {
      await opts.runAction(exec);
    }
  }

  useEffect(() => {
    if (opts.mainTab !== 'observe') return;
    void handleRunAgentMesh({ action: 'snapshot' }, { silent: true });
  }, [opts.mainTab, opts.observeViewMode, opts.focusedRepoId]);

  useEffect(() => {
    if (!opts.settingsOpen) return;
    void handleLoadRepoPermissions();
    void handleLoadRepoHooks();
    void handleScanExternalSetup();
  }, [opts.settingsOpen, opts.focusedRepoId]);

  async function handleOpenWorklist() {
    const repoId = resolveRepoId();
    if (!repoId) return;
    setWorklistOpen(true);
    const out = await opts.cmdManageWorklistTasks.run({ id: repoId }, { action: 'list' });
    if (out.status === 'applied' && out.output) {
      try {
        setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
      } catch {
        setWorklistTasks([]);
      }
      setWorklistDigest(out.output.digest_markdown || '');
    }
  }

  async function handleAddWorklistTask(input: {
    readonly title: string;
    readonly prompt: string;
    readonly branch?: string;
  }) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageWorklistTasks.run(
        { id: repoId },
        { action: 'add', title: input.title, prompt: input.prompt, ...(input.branch ? { branch: input.branch } : {}) },
      );
      if (out.status === 'applied' && out.output) {
        try {
          setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
        } catch {
          // keep current
        }
        setWorklistDigest(out.output.digest_markdown || '');
        opts.notify('good', out.output.message);
      }
      return out;
    });
  }

  async function handleRemoveWorklistTask(taskId: string) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    await opts.runAction(async () => {
      const out = await opts.cmdManageWorklistTasks.run({ id: repoId }, { action: 'remove', task_id: taskId });
      if (out.status === 'applied' && out.output) {
        try {
          setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
        } catch {
          // keep current
        }
        setWorklistDigest(out.output.digest_markdown || '');
      }
      return out;
    });
  }

  async function handleUpdateWorklistStatus(taskId: string, status: WorklistTaskUiItem['status']) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    const out = await opts.cmdManageWorklistTasks.run(
      { id: repoId },
      { action: 'update_status', task_id: taskId, status },
    );
    if (out.status === 'applied' && out.output) {
      try {
        setWorklistTasks(JSON.parse(out.output.tasks_json) as WorklistTaskUiItem[]);
      } catch {
        // ignore
      }
      setWorklistDigest(out.output.digest_markdown || '');
    }
  }

  return {
    repoHooks,
    externalSetup,
    repoPermissions,
    worklistOpen,
    setWorklistOpen,
    worklistTasks,
    setWorklistTasks,
    worklistDigest,
    setWorklistDigest,
    handleLoadRepoPermissions,
    handleSaveRepoPermissions,
    handleLoadRepoHooks,
    handleLoadRemoteRunners,
    handleSaveRemoteRunner,
    handleRemoveRemoteRunner,
    handleProbeRemoteRunner,
    handlePlanPrAutoFix,
    handleInstallHookPreset,
    handleRemoveHook,
    handleTestHooks,
    handleScanExternalSetup,
    handleImportExternalRules,
    handleImportCliSession,
    handleRunAgentMesh,
    handleLivingSpecSteering,
    handleOpenWorklist,
    handleAddWorklistTask,
    handleRemoveWorklistTask,
    handleUpdateWorklistStatus,
  };
}
