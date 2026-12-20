/**
 * Modular Services, Preview, Visual QA, Context/Skills, Routines, Connectors, Doctor & Eval Commands (`server/commands/opsAndConnectorCommands.ts`).
 * Extracted in Wave 47.2 from `commands.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  bool,
  defineCommand,
  field,
  int,
  list,
  number as num,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import { redactSecrets } from '../agent.ts';
import { replayAcpSessionHistory } from '../acpSessionStore.ts';
import {
  captureWorktreeCheckpoint,
  listWorktreeCheckpoints,
  loadInterruptedStepSnapshot,
  restoreWorktreeCheckpoint,
} from '../checkpoints.ts';
import {
  resolveConnectorCredentialStatus,
  sendConnectorAlert,
  slugifyTicketBranch,
  syncExternalConnector,
  type ConnectorProvider,
} from '../connectors.ts';
import { launchDesktopAppWindow } from '../desktopApp.ts';
import { reviewWorktreeDiff } from '../diffReview.ts';
import { launchCliSignInFlow, runEnvironmentDoctor, type CliSignInTarget } from '../doctor.ts';
import { runSessionEvalSuite } from '../evals.ts';
import { parseGithubSlug } from '../github.ts';
import { probeWorktreeMcpServers } from '../mcpClient.ts';
import {
  composeProjectName,
  discoverLoopbackListeningPorts,
  discoverSessionDockerContainers,
  discoverWorkspaceServices,
  discoverWorktreeDbHooks,
  inspectLocalPreviewUrl,
  interactLocalPreviewUrl,
  reconcileManagedProcessRow,
  runWorktreeDbHookCommand,
  sampleLocalProcessTelemetry,
  startManagedService,
  stopManagedService,
  type SessionProcessStatus,
} from '../processes.ts';
import { resolveProviderChain, type ProviderAccountRecord } from '../providers.ts';
import {
  executeRoutineRun,
  type RoutineKind,
  type RoutineTriggerKind,
} from '../routines.ts';
import { writeTaksalMcpJsonToRepo } from '../selfMcp.ts';
import {
  buildCompactionSummary,
  buildPromptInspectorBreakdown,
  discoverContextPacks,
  discoverRepoPlugins,
  discoverRepoSkills,
  estimateContextBudget,
  estimateTokens,
  hydrateContextPackItems,
  readLivePinnedContent,
  saveContextPack,
} from '../skills.ts';
import {
  captureViewportMatrix,
  parseSpecContract,
  runVerificationContract,
  type ViewportName,
} from '../verify.ts';
import {
  defaultWorktreePath,
  inspectWorktreeDiff,
  openWorktreeSandbox,
  provisionWorktree,
} from '../worktree.ts';
import { home, isoNow } from './shared.ts';

/** 36. Start a session-scoped background process, test app, or Docker container with deterministic port allocation. */
export const startSessionService = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace'],
  sources: { taksal: ['workspace', 'session_process', 'session_workspace'] } as const,
  write: ['session_process'],
  input: {
    workspace_id: field.int({ label: 'Workspace ID', optional: true }),
    name: field.text({ label: 'Service name', min: 1, max: 60, placeholder: 'web-preview' }),
    command: field.text({ min: 1, max: 500, placeholder: 'npm run dev' }),
    port: field.int({ label: 'Port (optional)', optional: true }),
    process_id: field.int({ label: 'Existing process ID to restart', optional: true }),
  },
  output: shape({
    process_id: int(),
    port: int(),
    preview_url: text({ max: 240 }),
    status: text({ max: 32 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const wsId = input.workspace_id ?? record.workspace_id;
    const ws = await sources.taksal.workspace.get(wsId);
    if (!ws) refuse(`Workspace #${wsId} not found.`);
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const slot = existing.length % 10;
    const prevRow = input.process_id ? existing.find((p) => p.id === input.process_id) : undefined;
    if (prevRow && prevRow.status !== 'stopped') {
      await stopManagedService({
        pid: prevRow.pid,
        pgid: prevRow.pgid,
        containerId: prevRow.container_id,
        composeProject: prevRow.compose_project,
        kind: prevRow.kind,
      });
    }
    const siblingBindings = await sources.taksal.session_workspace.where({ session_id: record.id });
    const aliasByWs = new Map(siblingBindings.map((b) => [b.workspace_id, b.alias]));
    const siblingServices = existing
      .filter((p) => p.id !== prevRow?.id && ['healthy', 'running', 'starting'].includes(p.status) && (p.port || p.preview_url))
      .map((p) => ({
        alias: aliasByWs.get(p.workspace_id) || p.name,
        name: p.name,
        port: p.port,
        previewUrl: p.preview_url,
      }));
    const snap = await startManagedService({
      sessionId: record.id,
      workspaceId: ws.id,
      cwd: ws.worktree_path,
      name: input.name.trim(),
      command: input.command.trim(),
      port: input.port ?? prevRow?.port ?? null,
      slot,
      siblingServices,
    });
    return { workspaceId: ws.id, prevRow: prevRow ?? null, snap };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const { snap } = prepared;
    let processId: number;
    if (prepared.prevRow) {
      await db.session_process.update(prepared.prevRow, {
        kind: snap.kind,
        name: input.name.trim(),
        command: input.command.trim(),
        pid: snap.pid,
        pgid: snap.pgid,
        container_id: snap.containerId,
        compose_project: snap.composeProject,
        port: snap.port,
        preview_url: snap.previewUrl,
        status: snap.status,
        log_tail: snap.logTail,
        started_at: stamp,
        stopped_at: null,
      });
      processId = prepared.prevRow.id;
    } else {
      const inserted = await db.session_process.insert({
        session_id: record.id,
        workspace_id: prepared.workspaceId,
        kind: snap.kind,
        name: input.name.trim(),
        command: input.command.trim(),
        pid: snap.pid,
        pgid: snap.pgid,
        container_id: snap.containerId,
        compose_project: snap.composeProject,
        port: snap.port,
        preview_url: snap.previewUrl,
        status: snap.status,
        log_tail: snap.logTail,
        started_at: stamp,
        stopped_at: null,
      });
      processId = Number(inserted.id);
    }
    return {
      process_id: processId,
      port: snap.port ?? 0,
      preview_url: snap.previewUrl ?? '',
      status: snap.status,
      message: `Started ${input.name.trim()} (${snap.status}${snap.port ? ` on :${snap.port}` : ''}).`,
    };
  },
});

/** 37. Cleanly stop a session process tree, Docker container, or Compose stack. */
export const stopSessionService = defineCommand({
  source: home,
  target: 'session_process',
  write: ['session_process'],
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record }) {
    return stopManagedService({
      pid: record.pid,
      pgid: record.pgid,
      containerId: record.container_id,
      composeProject: record.compose_project,
      kind: record.kind,
    });
  },
  async handle({ db, record, prepared, now }) {
    await db.session_process.update(record, {
      status: 'stopped',
      stopped_at: isoNow(now),
    });
    return { message: `Stopped ${record.name} (${prepared.note}).` };
  },
});

/** 38. Reconcile live managed processes, port health, and session-labeled Docker containers. */
export const syncSessionServices = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace'],
  sources: { taksal: ['session_process'] } as const,
  write: ['session_process'],
  output: shape({
    updated_count: int(),
    discovered_containers: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const updates: Array<{ row: (typeof existing)[number]; status: SessionProcessStatus; port: number | null; logTail: string }> = [];
    for (const row of existing) {
      const next = await reconcileManagedProcessRow(row);
      if (next.status !== row.status || next.port !== row.port || next.logTail !== (row.log_tail ?? '')) {
        updates.push({ row, status: next.status, port: next.port, logTail: next.logTail });
      }
    }
    const project = composeProjectName(record.id, record.workspace_id);
    const containers = await discoverSessionDockerContainers(record.id, project);
    return { existing, updates, containers };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    for (const u of prepared.updates) {
      await db.session_process.update(u.row, {
        status: u.status,
        port: u.port,
        preview_url: u.port ? `http://127.0.0.1:${u.port}` : null,
        log_tail: u.logTail,
        stopped_at: u.status === 'stopped' ? stamp : null,
      });
    }
    let discovered = 0;
    const byContainerId = new Map(
      prepared.existing.filter((r) => Boolean(r.container_id)).map((r) => [r.container_id!, r]),
    );
    for (const c of prepared.containers) {
      const status =
        c.state === 'running'
          ? c.statusText.toLowerCase().includes('unhealthy')
            ? 'unhealthy'
            : 'healthy'
          : c.state === 'exited' || c.state === 'dead'
            ? 'stopped'
            : 'starting';
      const match = byContainerId.get(c.containerId);
      if (match) {
        await db.session_process.update(match, {
          status,
          port: c.port,
          preview_url: c.previewUrl,
          log_tail: c.logTail || match.log_tail,
        });
      } else {
        await db.session_process.insert({
          session_id: record.id,
          workspace_id: record.workspace_id,
          kind: 'docker',
          name: c.name,
          command: `docker (${c.image})`,
          pid: null,
          pgid: null,
          container_id: c.containerId,
          compose_project: c.composeProject,
          port: c.port,
          preview_url: c.previewUrl,
          status,
          log_tail: c.logTail || c.statusText,
          started_at: stamp,
          stopped_at: status === 'stopped' ? stamp : null,
        });
        discovered += 1;
      }
    }
    return {
      updated_count: prepared.updates.length,
      discovered_containers: discovered,
      message: `Synced ${prepared.existing.length} service(s) (${prepared.updates.length} updated, ${discovered} Docker container(s) discovered).`,
    };
  },
});

/** 39. Server-side loopback preview & headless Chromium console/network verification for Built-In Browser. */
export const inspectPreviewApp = defineCommand({
  source: home,
  target: 'session',
  input: {
    url: field.text({ label: 'Loopback URL', min: 1, max: 240 }),
    path: field.text({ optional: true, max: 200 }),
    capture_screenshot: field.bool({ optional: true }),
    viewport_width: field.int({ optional: true }),
  },
  output: shape({
    url: text({ max: 280 }),
    ok: bool(),
    status_code: int(),
    title: text({ max: 160 }),
    html: text({ max: 200_000 }),
    elapsed_ms: int(),
    console_errors: list(text({ max: 400 })),
    failed_requests: list(text({ max: 400 })),
    screenshot_data_url: text({ max: 2_000_000 }),
    error: text({ max: 500 }),
  }),
  async prepare(_ctx, input) {
    try {
      return await inspectLocalPreviewUrl({
        url: input.url,
        path: input.path,
        captureScreenshot: Boolean(input.capture_screenshot),
        viewportWidth: input.viewport_width,
      });
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
  },
  async handle({ prepared }) {
    return {
      url: prepared.url,
      ok: prepared.ok,
      status_code: prepared.statusCode,
      title: prepared.title,
      html: prepared.html,
      elapsed_ms: prepared.elapsedMs,
      console_errors: [...prepared.consoleErrors],
      failed_requests: [...prepared.failedRequests],
      screenshot_data_url: prepared.screenshotDataUrl ?? '',
      error: prepared.error ?? '',
    };
  },
});

/** 40. Capture a multi-viewport screenshot matrix (Desktop 1280 / Tablet 768 / Mobile 390) + runtime diagnostics. */
export const captureSessionViewports = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace', 'session_process'],
  sources: { taksal: ['session_process'] } as const,
  write: ['visual_snapshot'],
  input: {
    url: field.text({ label: 'Loopback URL', optional: true, max: 240 }),
    path: field.text({ optional: true, max: 200 }),
    label: field.text({ optional: true, max: 100 }),
    viewports: field.text({ optional: true, max: 60, placeholder: 'desktop,tablet,mobile' }),
    color_scheme: field.text({ optional: true, max: 16 }),
    process_id: field.int({ optional: true }),
  },
  output: shape({
    captured_count: int(),
    console_errors: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const procs = await sources.taksal.session_process.where({ session_id: record.id });
    const chosenProc =
      (input.process_id ? procs.find((p) => p.id === input.process_id) : undefined) ??
      procs.find((p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port)) ??
      procs.find((p) => Boolean(p.preview_url || p.port));

    const baseUrl =
      input.url?.trim() ||
      chosenProc?.preview_url ||
      (chosenProc?.port ? `http://127.0.0.1:${chosenProc.port}` : '');
    if (!baseUrl) {
      refuse('No session service URL available. Start a test app in Processes first.');
    }

    const rawVps = (input.viewports?.trim() || 'desktop,tablet,mobile')
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter((v): v is ViewportName => v === 'desktop' || v === 'tablet' || v === 'mobile');
    const scheme = input.color_scheme === 'light' ? 'light' : 'dark';

    const captures = await captureViewportMatrix({
      url: baseUrl,
      path: input.path?.trim() || '/',
      viewports: rawVps.length > 0 ? rawVps : ['desktop', 'tablet', 'mobile'],
      colorScheme: scheme,
    });
    return { captures, processId: chosenProc?.id ?? null };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    let totalErrs = 0;
    for (const c of prepared.captures) {
      totalErrs += c.consoleErrors.length + c.failedRequests.length;
      await db.visual_snapshot.insert({
        session_id: record.id,
        workspace_id: record.workspace_id,
        process_id: prepared.processId,
        label: (input.label?.trim() || `${c.viewport} · ${c.title}`).slice(0, 120),
        url: c.url,
        viewport: c.viewport,
        width: c.width,
        height: c.height,
        color_scheme: c.colorScheme,
        http_status: c.httpStatus,
        console_errors_count: c.consoleErrors.length,
        failed_requests_count: c.failedRequests.length,
        diagnostics_json: JSON.stringify({
          consoleErrors: c.consoleErrors,
          failedRequests: c.failedRequests,
          error: c.error ?? null,
        }),
        image_data_url: c.screenshotDataUrl,
        created_by: 'user',
        created_at: stamp,
      });
    }
    return {
      captured_count: prepared.captures.length,
      console_errors: totalErrs,
      message: `Captured ${prepared.captures.length} viewport(s) (${totalErrs} runtime error${totalErrs === 1 ? '' : 's'}).`,
    };
  },
});

/** 41. Run a repo-native SPEC.md verification contract (code diff hygiene + shell checks + multi-viewport visual proof). */
export const runSessionVerification = defineCommand({
  source: home,
  target: 'session',
  read: ['workspace', 'session_process'],
  sources: { taksal: ['workspace', 'repository', 'session_process', 'plan_step'] } as const,
  write: ['verification_run', 'visual_snapshot', 'plan_step'],
  input: {
    spec_path: field.text({ optional: true, max: 200, placeholder: 'SPEC.md' }),
    seed_plan: field.bool({ optional: true }),
    color_scheme: field.text({ optional: true, max: 16 }),
  },
  output: shape({
    status: text({ max: 24 }),
    passed_checks: int(),
    total_checks: int(),
    console_errors: int(),
    viewports_captured: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const procs = await sources.taksal.session_process.where({ session_id: record.id });
    const activeProc = procs.find(
      (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
    );
    const previewUrl = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

    const specPath = input.spec_path?.trim() || 'SPEC.md';
    const report = await runVerificationContract({
      worktreePath: rootDir,
      specPath,
      previewUrl,
      colorScheme: input.color_scheme === 'light' ? 'light' : 'dark',
    });

    let checklistToSeed: string[] = [];
    if (input.seed_plan) {
      const fullSpec = join(rootDir, specPath);
      if (existsSync(fullSpec)) {
        const parsed = parseSpecContract(readFileSync(fullSpec, 'utf8').slice(0, 48_000), specPath);
        const existingSteps = await sources.taksal.plan_step.where({ session_id: record.id });
        const existingTitles = new Set(existingSteps.map((s) => s.title.toLowerCase()));
        checklistToSeed = parsed.checklist.filter((item) => !existingTitles.has(item.toLowerCase())).slice(0, 8);
      }
    }

    return { report, processId: activeProc?.id ?? null, checklistToSeed };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { report } = prepared;

    await db.verification_run.insert({
      session_id: record.id,
      workspace_id: record.workspace_id,
      spec_path: report.specPath,
      status: report.status,
      passed_checks: report.passedChecks,
      total_checks: report.totalChecks,
      console_errors: report.consoleErrors,
      viewports_captured: report.viewportsCaptured,
      duration_ms: report.durationMs,
      checks_json: JSON.stringify(report.checks),
      summary: report.summary,
      created_at: stamp,
    });

    for (const snap of report.snapshots) {
      await db.visual_snapshot.insert({
        session_id: record.id,
        workspace_id: record.workspace_id,
        process_id: prepared.processId,
        label: `Verify ${snap.viewport} (${report.specPath})`.slice(0, 120),
        url: snap.url,
        viewport: snap.viewport,
        width: snap.width,
        height: snap.height,
        color_scheme: snap.colorScheme,
        http_status: snap.httpStatus,
        console_errors_count: snap.consoleErrors.length,
        failed_requests_count: snap.failedRequests.length,
        diagnostics_json: JSON.stringify({
          consoleErrors: snap.consoleErrors,
          failedRequests: snap.failedRequests,
          error: snap.error ?? null,
        }),
        image_data_url: snap.screenshotDataUrl,
        created_by: 'verify',
        created_at: stamp,
      });
    }

    if (prepared.checklistToSeed.length > 0) {
      const currentSteps = await db.plan_step.where({ session_id: record.id });
      let pos = currentSteps.length + 1;
      for (const item of prepared.checklistToSeed) {
        await db.plan_step.insert({
          session_id: record.id,
          position: pos++,
          title: item.slice(0, 180),
          status: 'pending',
          detail: `Seeded from ${report.specPath}`,
          updated_at: stamp,
        });
      }
    }

    return {
      status: report.status,
      passed_checks: report.passedChecks,
      total_checks: report.totalChecks,
      console_errors: report.consoleErrors,
      viewports_captured: report.viewportsCaptured,
      message: report.summary.slice(0, 240),
    };
  },
});

/** 42. Discover repo-native skills (.taksal/.claude/.agents) and plugins (.mcp.json) for the active session. */
export const syncSessionSkills = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  output: shape({
    skills_json: text({ max: 60_000 }),
    plugins_json: text({ max: 20_000 }),
    packs_json: text({ max: 24_000 }),
    skill_count: int(),
    plugin_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const skills = discoverRepoSkills(rootDir).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      source: s.source,
      path: s.path,
      tokensEst: s.tokensEst,
    }));
    const plugins = discoverRepoPlugins(rootDir);
    const packs = discoverContextPacks(rootDir);
    return { skills, plugins, packs };
  },
  async handle({ prepared }) {
    return {
      skills_json: JSON.stringify(prepared.skills),
      plugins_json: JSON.stringify(prepared.plugins),
      packs_json: JSON.stringify(prepared.packs).slice(0, 24_000),
      skill_count: prepared.skills.length,
      plugin_count: prepared.plugins.length,
      message: `Discovered ${prepared.skills.length} skill(s), ${prepared.plugins.length} plugin(s), and ${prepared.packs.length} context pack(s).`,
    };
  },
});

/** 43. Pin, toggle, or unpin a file, spec, skill, plugin, or note in the session's active context window. */
export const upsertSessionContext = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  write: ['session_context_item'],
  input: {
    kind: field.text({ min: 1, max: 24 }),
    ref: field.text({ min: 1, max: 240 }),
    title: field.text({ min: 1, max: 140 }),
    content: field.textarea({ optional: true, max: 24_000 }),
    enabled: field.bool({ optional: true }),
    remove: field.bool({ optional: true }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async prepare({ record, sources }, input) {
    const allowed = new Set(['file', 'spec', 'skill', 'plugin', 'note', 'compaction']);
    const kind = allowed.has(input.kind) ? (input.kind as 'file' | 'spec' | 'skill' | 'plugin' | 'note' | 'compaction') : 'note';
    const ref = input.ref.trim();
    const existing = (await sources.taksal.session_context_item.where({ session_id: record.id })).find(
      (item) => item.kind === kind && item.ref === ref,
    );

    let resolvedContent: string = input.content?.trim() ?? String(existing?.content ?? '');
    if (!input.remove && !resolvedContent && (kind === 'file' || kind === 'spec')) {
      const ws = await sources.taksal.workspace.get(record.workspace_id);
      const repo = await sources.taksal.repository.get(ws.repository_id);
      const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
      if (existsSync(rootDir)) {
        try {
          const sandbox = openWorktreeSandbox(rootDir);
          resolvedContent = redactSecrets(await sandbox.readFile(ref)).slice(0, 16_000);
        } catch {
          resolvedContent = `// Referenced ${ref}`;
        }
      }
    }

    return {
      kind,
      ref,
      existing: existing ?? null,
      content: resolvedContent,
      tokensEst: kind === 'skill' || kind === 'plugin' ? 68 : estimateTokens(resolvedContent || input.title),
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const nextEnabled = input.remove ? false : input.enabled !== false;

    if (prepared.existing) {
      await db.session_context_item.update(prepared.existing, {
        title: input.title.trim(),
        content: prepared.content || prepared.existing.content,
        tokens_est: prepared.tokensEst,
        pinned: !input.remove,
        enabled: nextEnabled,
      });
      return {
        message: input.remove
          ? `Unpinned "${input.title.trim()}" from session context.`
          : `${nextEnabled ? 'Enabled' : 'Disabled'} ${prepared.kind} "${input.title.trim()}" in session context.`,
      };
    }

    await db.session_context_item.insert({
      session_id: record.id,
      kind: prepared.kind,
      ref: prepared.ref,
      title: input.title.trim(),
      content: prepared.content || null,
      tokens_est: prepared.tokensEst,
      pinned: true,
      enabled: nextEnabled,
      created_at: stamp,
    });
    return {
      message: `Pinned ${prepared.kind} "${input.title.trim()}" (~${prepared.tokensEst} tok) to session context.`,
    };
  },
});

/** 44. Compact older session turns into a dense summary checkpoint to reclaim context window budget. */
export const compactSessionContext = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['message', 'session_context_item'] } as const,
  write: ['session_context_item', 'message'],
  output: shape({
    compacted_turns: int(),
    tokens_saved: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const messages = await sources.taksal.message.where({ session_id: record.id }).orderBy('created_at', 'asc');
    const result = buildCompactionSummary(messages);
    const existing = (await sources.taksal.session_context_item.where({ session_id: record.id })).find(
      (c) => c.kind === 'compaction' && c.ref === 'history-compaction',
    );
    return { result, existing: existing ?? null };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { result, existing } = prepared;
    if (result.compactedCount === 0) {
      return {
        compacted_turns: 0,
        tokens_saved: 0,
        message: result.summary,
      };
    }

    const tokEst = estimateTokens(result.summary);
    if (existing) {
      await db.session_context_item.update(existing, {
        title: `Compacted ${result.compactedCount} earlier turns`,
        content: result.summary,
        tokens_est: tokEst,
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
    } else {
      await db.session_context_item.insert({
        session_id: record.id,
        kind: 'compaction',
        ref: 'history-compaction',
        title: `Compacted ${result.compactedCount} earlier turns`,
        content: result.summary,
        tokens_est: tokEst,
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
    }

    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `Context compacted: summarized ${result.compactedCount} older turn(s), keeping latest ${result.keptCount} verbatim (~${result.tokensSaved} tokens reclaimed).`,
      reasoning: null,
      tool_name: 'compact_context',
      model_used: null,
      tokens: 0,
      created_at: stamp,
    });

    return {
      compacted_turns: result.compactedCount,
      tokens_saved: result.tokensSaved,
      message: `Compacted ${result.compactedCount} turns (~${result.tokensSaved} tokens saved).`,
    };
  },
});

/** 45. Update per-session token budget cap and auto-compaction threshold. */
export const updateSessionBudget = defineCommand({
  source: home,
  target: 'session',
  write: ['session'],
  input: {
    token_budget: field.int({ min: 10_000, max: 5_000_000 }),
    auto_compact_pct: field.int({ label: 'Auto-compact threshold %', min: 30, max: 95 }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    await db.session.update(record, {
      token_budget: Number(input.token_budget),
      auto_compact_pct: Number(input.auto_compact_pct),
      updated_at: isoNow(now),
    });
    return {
      message: `Updated budget cap to ${Number(input.token_budget).toLocaleString()} tok (auto-compact at ${Number(input.auto_compact_pct)}%).`,
    };
  },
});

/** 46. Create a scheduled or event-driven worktree routine on a repository. */
export const createRoutine = defineCommand({
  source: home,
  target: 'repository',
  write: ['routine'],
  input: {
    name: field.text({ min: 2, max: 100, placeholder: 'Nightly Visual QA & SPEC Sweep' }),
    kind: field.choice(['visual_qa', 'ci_triage', 'security_audit', 'cleanup', 'custom'] as const),
    trigger_kind: field.choice(['schedule', 'on_ci_fail', 'on_pr_comment', 'manual'] as const, { label: 'Trigger' }),
    cron_expr: field.text({ label: 'Schedule / event', optional: true, max: 60, placeholder: '0 2 * * *' }),
    prompt: field.textarea({ label: 'Instructions', min: 4, max: 1000 }),
    permission_mode: field.choice(['plan', 'ask'] as const),
    token_budget: field.int({ optional: true, min: 5_000, max: 1_000_000 }),
    description: field.text({ optional: true, max: 240 }),
  },
  output: shape({ routine_id: int(), message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    const inserted = await db.routine.insert({
      repository_id: record.id,
      name: input.name.trim(),
      description: input.description?.trim() || `${input.kind} routine on ${record.name}`,
      kind: input.kind as RoutineKind,
      trigger_kind: input.trigger_kind as RoutineTriggerKind,
      cron_expr: input.cron_expr?.trim() || (input.trigger_kind === 'schedule' ? '0 2 * * *' : `on:${input.trigger_kind}`),
      prompt: input.prompt.trim(),
      permission_mode: input.permission_mode,
      token_budget: input.token_budget ? Number(input.token_budget) : 100_000,
      enabled: true,
      last_status: 'idle',
      last_run_at: null,
      created_at: isoNow(now),
    });
    return {
      routine_id: Number(inserted.id),
      message: `Created routine "${input.name.trim()}" (${input.trigger_kind}).`,
    };
  },
});

/** 47. Enable or pause a scheduled/event routine. */
export const toggleRoutine = defineCommand({
  source: home,
  target: 'routine',
  write: ['routine'],
  output: shape({ enabled: bool(), message: text({ max: 240 }) }),
  async handle({ db, record }) {
    const nextEnabled = !record.enabled;
    await db.routine.update(record, { enabled: nextEnabled });
    return {
      enabled: nextEnabled,
      message: `${nextEnabled ? 'Enabled' : 'Paused'} routine "${record.name}".`,
    };
  },
});

/** 48. Execute a worktree routine immediately with hard token budget and full run telemetry. */
export const runRoutineNow = defineCommand({
  source: home,
  target: 'routine',
  read: ['repository', 'workspace', 'session'],
  sources: { taksal: ['repository', 'workspace', 'session', 'session_process', 'connector'] } as const,
  write: ['routine', 'routine_run'],
  input: {
    trigger_source: field.text({ optional: true, max: 24 }),
  },
  output: shape({
    status: text({ max: 24 }),
    findings_count: int(),
    tokens_used: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const repoWorkspaces = await sources.taksal.workspace
      .where({ repository_id: repo.id })
      .orderBy('created_at', 'desc');
    const activeWs = repoWorkspaces.find((w) => w.status !== 'archived') ?? repoWorkspaces[0];
    const wsSessions = activeWs
      ? await sources.taksal.session.where({ workspace_id: activeWs.id }).orderBy('updated_at', 'desc')
      : [];
    const targetSession = wsSessions[0] ?? null;
    const procs = targetSession
      ? await sources.taksal.session_process.where({ session_id: targetSession.id })
      : [];
    const activeProc = procs.find(
      (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
    );
    const previewUrl = activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

    const exec = await executeRoutineRun({
      kind: record.kind as RoutineKind,
      name: record.name,
      repoPath: repo.local_path,
      worktreePath: activeWs?.worktree_path ?? repo.local_path,
      branch: activeWs?.branch ?? repo.default_branch,
      previewUrl,
      tokenBudget: record.token_budget ?? 100_000,
      activeProcesses: procs,
    });

    if (exec.status === 'failed' || exec.status === 'warning') {
      const connectors = await sources.taksal.connector.where({ enabled: true });
      for (const conn of connectors) {
        if ((conn.provider === 'slack' || conn.provider === 'teams') && Boolean(conn.notify_routines)) {
          await sendConnectorAlert(
            {
              id: conn.id,
              provider: conn.provider as ConnectorProvider,
              name: conn.name,
              base_url: conn.base_url,
              credential_env: conn.credential_env,
              channel_or_project: conn.channel_or_project,
              enabled: conn.enabled,
            },
            {
              eventKind: 'routine',
              title: `Routine ${exec.status.toUpperCase()}: ${record.name}`,
              body: `${exec.summary} (${exec.findingsCount} finding(s), ${exec.tokensUsed} tok)`,
            },
          ).catch(() => undefined);
        }
      }
    }

    return {
      exec,
      sessionId: targetSession?.id ?? null,
      workspaceId: activeWs?.id ?? null,
    };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const triggerSource =
      input.trigger_source === 'schedule' || input.trigger_source === 'event' ? input.trigger_source : 'manual';
    const { exec } = prepared;

    await db.routine_run.insert({
      routine_id: record.id,
      session_id: prepared.sessionId,
      workspace_id: prepared.workspaceId,
      status: exec.status,
      trigger_source: triggerSource,
      tokens_used: exec.tokensUsed,
      estimated_cost_usd: exec.estimatedCostUsd,
      duration_ms: exec.durationMs,
      findings_count: exec.findingsCount,
      summary: exec.summary.slice(0, 600),
      created_at: stamp,
    });

    await db.routine.update(record, {
      last_status: exec.status,
      last_run_at: stamp,
    });

    return {
      status: exec.status,
      findings_count: exec.findingsCount,
      tokens_used: exec.tokensUsed,
      message: `${record.name}: ${exec.status} (${exec.findingsCount} finding(s), ${exec.tokensUsed} tok, $${exec.estimatedCostUsd.toFixed(4)}).`,
    };
  },
});

/** 57. Configure or update an external connector (Jira, Confluence, Slack, Teams, GitHub) using env-var secret references only. */
export const upsertConnector = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['connector'] } as const,
  write: ['connector'],
  input: {
    provider: field.choice(['github', 'jira', 'confluence', 'slack', 'teams'] as const),
    name: field.text({ min: 2, max: 100, placeholder: 'Engineering Jira' }),
    base_url: field.text({ optional: true, max: 240, placeholder: 'https://acme.atlassian.net' }),
    credential_env: field.text({ min: 2, max: 80, placeholder: 'JIRA_API_TOKEN' }),
    channel_or_project: field.text({ optional: true, max: 100, placeholder: 'PROJ or #eng-alerts' }),
    notify_approvals: field.bool({ optional: true }),
    notify_routines: field.bool({ optional: true }),
    notify_prs: field.bool({ optional: true }),
    enabled: field.bool({ optional: true }),
  },
  output: shape({ connector_id: int(), message: text({ max: 240 }) }),
  async prepare({ sources }, input) {
    const all = await sources.taksal.connector.where({ provider: input.provider });
    const match = all.find((c) => c.name.toLowerCase() === input.name.trim().toLowerCase()) ?? all[0] ?? null;
    const status = resolveConnectorCredentialStatus(input.credential_env);
    return { existing: match, status };
  },
  async handle({ db, prepared, now }, input) {
    const stamp = isoNow(now);
    if (prepared.existing) {
      await db.connector.update(prepared.existing, {
        name: input.name.trim(),
        base_url: input.base_url?.trim() || prepared.existing.base_url,
        credential_env: input.credential_env.trim(),
        channel_or_project: input.channel_or_project?.trim() || prepared.existing.channel_or_project,
        status: prepared.status,
        notify_approvals: input.notify_approvals ?? Boolean(prepared.existing.notify_approvals),
        notify_routines: input.notify_routines ?? Boolean(prepared.existing.notify_routines),
        notify_prs: input.notify_prs ?? Boolean(prepared.existing.notify_prs),
        enabled: input.enabled ?? true,
      });
      return {
        connector_id: prepared.existing.id,
        message: `Updated ${input.provider} connector "${input.name.trim()}" (${prepared.status}).`,
      };
    }
    const inserted = await db.connector.insert({
      provider: input.provider as ConnectorProvider,
      name: input.name.trim(),
      base_url: input.base_url?.trim() || null,
      credential_env: input.credential_env.trim(),
      channel_or_project: input.channel_or_project?.trim() || null,
      status: prepared.status,
      notify_approvals: input.notify_approvals ?? true,
      notify_routines: input.notify_routines ?? true,
      notify_prs: input.notify_prs ?? true,
      enabled: input.enabled ?? true,
      last_sync_at: null,
      created_at: stamp,
    });
    return {
      connector_id: Number(inserted.id),
      message: `Added ${input.provider} connector "${input.name.trim()}" (reads ${input.credential_env.trim()}).`,
    };
  },
});

/** 58. Sync tickets, RFC docs, or incident threads from a configured Jira, Confluence, Slack, or Teams connector. */
export const syncConnector = defineCommand({
  source: home,
  target: 'connector',
  read: ['session'],
  sources: { taksal: ['external_item'] } as const,
  write: ['connector', 'external_item'],
  output: shape({ synced_count: int(), message: text({ max: 240 }) }),
  async prepare({ record, sources }) {
    const synced = await syncExternalConnector({
      id: record.id,
      provider: record.provider as ConnectorProvider,
      name: record.name,
      base_url: record.base_url,
      credential_env: record.credential_env,
      channel_or_project: record.channel_or_project,
      enabled: record.enabled,
    });
    const existing = await sources.taksal.external_item.where({ provider: record.provider });
    return { synced, existing };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const byKey = new Map(prepared.existing.map((i) => [i.external_key, i]));
    for (const item of prepared.synced.items) {
      const match = byKey.get(item.externalKey);
      if (match) {
        await db.external_item.update(match, {
          title: item.title,
          subtitle: item.subtitle,
          url: item.url,
          priority: item.priority,
          body_markdown: item.bodyMarkdown,
          updated_at: stamp,
        });
      } else {
        await db.external_item.insert({
          connector_id: record.id,
          provider: item.provider,
          kind: item.kind,
          external_key: item.externalKey,
          title: item.title,
          subtitle: item.subtitle,
          url: item.url,
          status: item.status,
          priority: item.priority,
          body_markdown: item.bodyMarkdown,
          repo_slug: item.repoSlug,
          session_id: null,
          updated_at: stamp,
        });
      }
    }
    await db.connector.update(record, {
      status: prepared.synced.status,
      ...(prepared.synced.status === 'connected' ? { last_sync_at: stamp } : {}),
    });
    return {
      synced_count: prepared.synced.items.length,
      message: prepared.synced.summary.slice(0, 240),
    };
  },
});

/** 59. Send an alert to a Slack or Microsoft Teams connector webhook (or verify dry-run payload). */
export const sendConnectorTestAlert = defineCommand({
  source: home,
  target: 'connector',
  input: {
    event_kind: field.choice(['approval', 'routine', 'pr', 'test'] as const, { optional: true }),
    title: field.text({ optional: true, max: 140 }),
    body: field.text({ optional: true, max: 500 }),
  },
  output: shape({ delivered: bool(), message: text({ max: 240 }) }),
  async prepare({ record }, input) {
    return sendConnectorAlert(
      {
        id: record.id,
        provider: record.provider as ConnectorProvider,
        name: record.name,
        base_url: record.base_url,
        credential_env: record.credential_env,
        channel_or_project: record.channel_or_project,
        enabled: record.enabled,
      },
      {
        eventKind: input.event_kind ?? 'test',
        title: input.title?.trim() || 'Taksal Workbench Connected',
        body:
          input.body?.trim() ||
          `Notifications active for Needs You approvals, Routine findings, and GitHub PR events (${record.channel_or_project || record.name}).`,
      },
    );
  },
  async handle({ prepared }) {
    return {
      delivered: prepared.delivered,
      message: prepared.summary.slice(0, 240),
    };
  },
});

/** 60. Start a new isolated worktree coding session directly from a Jira ticket, Slack/Teams thread, or GitHub notification. */
export const startSessionFromExternalItem = defineCommand({
  source: home,
  target: 'external_item',
  read: ['repository', 'provider_account'],
  sources: { taksal: ['repository', 'provider_account'] } as const,
  write: ['workspace', 'session', 'session_workspace', 'session_context_item', 'plan_step', 'message', 'external_item'],
  input: {
    repository_id: field.int({ optional: true }),
  },
  output: shape({
    session_id: int(),
    workspace_id: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const repos = await sources.taksal.repository.where({ active: true });
    const repo =
      (input.repository_id != null ? repos.find((r) => r.id === input.repository_id) : undefined) ??
      (record.repo_slug ? repos.find((r) => r.slug.toLowerCase() === record.repo_slug!.toLowerCase()) : undefined) ??
      (record.repo_slug
        ? repos.find((r) => parseGithubSlug(r.remote_url)?.toLowerCase() === record.repo_slug!.toLowerCase())
        : undefined) ??
      repos[0];
    if (!repo) refuse('No active repository registered in Taksal.');
    const accounts = await sources.taksal.provider_account.where({ status: 'ready' }).orderBy('priority', 'asc');
    const branch = `${slugifyTicketBranch(record.external_key, record.title)}-${Date.now().toString(36).slice(-4)}`;
    let worktreePath = defaultWorktreePath(repo.slug, branch);
    try {
      const wt = await provisionWorktree({
        repoPath: repo.local_path,
        repoSlug: repo.slug,
        branch,
        baseBranch: repo.default_branch,
        worktreePath,
      });
      worktreePath = wt.worktreePath;
    } catch {
      // Keep deterministic path if repo is not cloned locally yet.
    }
    return { repo, defaultAccount: accounts[0] ?? null, branch, worktreePath };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const ws = await db.workspace.insert({
      repository_id: prepared.repo.id,
      name: `${record.external_key}: ${record.title}`.slice(0, 80),
      branch: prepared.branch,
      base_branch: prepared.repo.default_branch,
      worktree_path: prepared.worktreePath,
      status: 'ready',
      files_changed: 0,
      insertions: 0,
      deletions: 0,
      diff_summary: `Provisioned from ${record.provider.toUpperCase()} ${record.external_key}`,
      pr_url: null,
      is_race_winner: false,
      created_at: stamp,
    });
    const wsId = Number(ws.id);

    const sess = await db.session.insert({
      workspace_id: wsId,
      parent_session_id: null,
      title: `${record.external_key}: ${record.title}`.slice(0, 110),
      agent_role: 'lead',
      runtime_kind: 'native',
      permission_mode: 'ask',
      provider_account_id: prepared.defaultAccount?.id ?? null,
      model_override: prepared.defaultAccount?.model_id ?? 'claude-sonnet-4-6',
      race_group: null,
      acp_session_id: null,
      checkpoint_json: null,
      status: 'idle',
      turns_count: 0,
      tokens_used: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      tokens_saved: 0,
      estimated_cost_usd: 0,
      token_budget: 250_000,
      auto_compact_pct: 70,
      last_error: null,
      pinned: false,
      archived: false,
      full_access: false,
      created_at: stamp,
      updated_at: stamp,
    });
    const sessId = Number(sess.id);

    await db.session_workspace.insert({
      session_id: sessId,
      workspace_id: wsId,
      role: 'primary',
      alias: prepared.repo.slug.split('/').pop() || prepared.repo.slug,
      added_by: 'auto',
      created_at: stamp,
    });

    const content = record.body_markdown || `# ${record.external_key}: ${record.title}\n\n${record.subtitle || ''}`;
    await db.session_context_item.insert({
      session_id: sessId,
      kind: 'spec',
      ref: `${record.provider}:${record.external_key}`,
      title: `${record.external_key} (${record.provider})`,
      content,
      tokens_est: estimateTokens(content),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });

    const parsed = parseSpecContract(content, record.external_key);
    const steps =
      parsed.checklist.length > 0
        ? parsed.checklist.slice(0, 5)
        : [
            `Inspect code relevant to ${record.external_key} (${record.title})`,
            'Implement minimal fix in isolated worktree with tests',
            'Run SPEC verification and open linked GitHub PR',
          ];
    let pos = 1;
    for (const title of steps) {
      await db.plan_step.insert({
        session_id: sessId,
        position: pos++,
        title: title.slice(0, 180),
        status: 'pending',
        detail: `Seeded from ${record.provider}:${record.external_key}`,
        updated_at: stamp,
      });
    }

    await db.message.insert({
      session_id: sessId,
      role: 'system',
      content: `Started worktree session from ${record.provider.toUpperCase()} ${record.external_key} ("${record.title}"). Pinned source context and seeded ${steps.length} plan step(s).`,
      reasoning: null,
      tool_name: `connector:${record.provider}`,
      model_used: null,
      tokens: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: stamp,
    });

    await db.external_item.update(record, {
      status: 'in_progress',
      session_id: sessId,
      updated_at: stamp,
    });

    return {
      session_id: sessId,
      workspace_id: wsId,
      message: `Started session from ${record.external_key} on branch ${prepared.branch}.`,
    };
  },
});

/** 61. Pin a Confluence RFC, Jira ticket, or Slack/Teams thread directly into an active Taksal session's context window. */
export const pinExternalItemToSession = defineCommand({
  source: home,
  target: 'external_item',
  read: ['session'],
  write: ['session_context_item', 'external_item'],
  input: {
    session_id: field.int({ label: 'Target session' }),
  },
  output: shape({ message: text({ max: 240 }) }),
  async handle({ db, record, now }, input) {
    const stamp = isoNow(now);
    const sess = await db.session.get(Number(input.session_id));
    if (!sess) refuse(`Session #${input.session_id} not found.`);
    const content = record.body_markdown || `# ${record.external_key}: ${record.title}\n\n${record.subtitle || ''}`;
    await db.session_context_item.insert({
      session_id: sess.id,
      kind: record.kind === 'doc' ? 'spec' : 'note',
      ref: `${record.provider}:${record.external_key}`,
      title: `${record.external_key} · ${record.title}`.slice(0, 120),
      content,
      tokens_est: estimateTokens(content),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });
    await db.external_item.update(record, {
      status: 'pinned',
      session_id: sess.id,
      updated_at: stamp,
    });
    return {
      message: `Pinned ${record.provider.toUpperCase()} "${record.external_key}" into "${sess.title}".`,
    };
  },
});

/** 61. Write or merge Taksal's loopback MCP config into the workspace/repository `.mcp.json`. */
export const writeMcpConfigToRepo = defineCommand({
  source: home,
  target: 'workspace',
  read: ['repository'],
  sources: { taksal: ['repository'] } as const,
  write: [],
  input: {
    base_url: field.text({ optional: true, max: 240 }),
  },
  output: shape({
    path: text({ max: 400 }),
    created: bool(),
    server_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const repo = await sources.taksal.repository.get(record.repository_id);
    const targetDir = existsSync(record.worktree_path) ? record.worktree_path : repo.local_path;
    if (!existsSync(targetDir)) {
      throw new Error(`Worktree directory does not exist: ${targetDir}`);
    }
    const res = await writeTaksalMcpJsonToRepo({
      repoPath: targetDir,
      ...(input.base_url ? { baseUrl: input.base_url } : {}),
    });
    return {
      path: res.path,
      created: res.created,
      serverCount: res.serverCount,
      httpUrl: res.httpUrl,
    };
  },
  async handle({ prepared }) {
    return {
      path: prepared.path,
      created: prepared.created,
      server_count: prepared.serverCount,
      message: `${prepared.created ? 'Created' : 'Updated'} .mcp.json (${prepared.serverCount} server(s)) — Claude Code & Cursor can now auto-discover Taksal MCP.`,
    };
  },
});

/** 69. Auto-discover runnable local app presets, DB seed/reset hooks, live process telemetry, and adoptable listening ports. */
export const discoverSessionServices = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository', 'session_process'] } as const,
  output: shape({
    presets_json: text({ max: 24000 }),
    db_hooks_json: text({ max: 12000 }),
    discovered_ports_json: text({ max: 12000 }),
    telemetry_json: text({ max: 12000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const [bindings, allRepos, allProcs] = await Promise.all([
      sources.taksal.session_workspace.where({ session_id: record.id }),
      sources.taksal.repository.where(),
      sources.taksal.session_process.where(),
    ]);
    const repoById = new Map(allRepos.map((r) => [r.id, r]));
    const wsIds = Array.from(new Set<number>([record.workspace_id, ...bindings.map((b) => b.workspace_id)]));

    const allPresets: Array<{
      workspaceId: number;
      repoAlias: string;
      name: string;
      command: string;
      kind: string;
      source: string;
    }> = [];
    const allDbHooks: Array<{
      workspaceId: number;
      repoAlias: string;
      name: string;
      kind: string;
      command: string;
      source: string;
    }> = [];

    for (const wsId of wsIds) {
      const ws = await sources.taksal.workspace.find({ id: wsId });
      if (!ws || ws.status === 'archived') continue;
      const repo = repoById.get(ws.repository_id);
      const rootPath = existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? '');
      if (!rootPath || !existsSync(rootPath)) continue;
      const alias = bindings.find((b) => b.workspace_id === wsId)?.alias ?? repo?.slug ?? ws.name;
      for (const p of discoverWorkspaceServices(rootPath)) {
        allPresets.push({ workspaceId: wsId, repoAlias: alias, ...p });
      }
      for (const h of discoverWorktreeDbHooks(rootPath)) {
        allDbHooks.push({ workspaceId: wsId, repoAlias: alias, ...h });
      }
    }

    const trackedPorts = allProcs.map((p) => p.port).filter((p): p is number => typeof p === 'number');
    const activePids = allProcs
      .filter((p) => p.session_id === record.id && p.pid && ['running', 'healthy', 'starting'].includes(p.status))
      .map((p) => p.pid as number);

    const [discoveredPorts, telemetry] = await Promise.all([
      discoverLoopbackListeningPorts(trackedPorts),
      sampleLocalProcessTelemetry(activePids),
    ]);

    return { allPresets, allDbHooks, discoveredPorts, telemetry };
  },
  async handle({ prepared }) {
    return {
      presets_json: JSON.stringify(prepared.allPresets).slice(0, 24_000),
      db_hooks_json: JSON.stringify(prepared.allDbHooks).slice(0, 12_000),
      discovered_ports_json: JSON.stringify(prepared.discoveredPorts).slice(0, 12_000),
      telemetry_json: JSON.stringify(prepared.telemetry).slice(0, 12_000),
      message: `Discovered ${prepared.allPresets.length} service preset(s), ${prepared.allDbHooks.length} DB hook(s), and ${prepared.discoveredPorts.length} adoptable port(s).`,
    };
  },
});

/** 70. Interactive headless Playwright browser action (`navigate`, `click`, `fill`, `scroll`, `reload`) with live Console & Network inspector. */
export const interactPreviewApp = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_process'] } as const,
  input: {
    url: field.text({ optional: true, max: 300 }),
    path: field.text({ optional: true, max: 200 }),
    action: field.text({ max: 24 }),
    x: field.number({ optional: true }),
    y: field.number({ optional: true }),
    selector: field.text({ optional: true, max: 200 }),
    value: field.text({ optional: true, max: 400 }),
    viewport_width: field.number({ optional: true, integer: true }),
    viewport_height: field.number({ optional: true, integer: true }),
  },
  output: shape({
    ok: bool(),
    url: text({ max: 300 }),
    title: text({ max: 140 }),
    status_code: int(),
    elapsed_ms: int(),
    screenshot_data_url: text({ max: 2000000 }),
    console_json: text({ max: 24000 }),
    network_json: text({ max: 24000 }),
    console_errors: list(text({ max: 400 }), { max: 20 }),
    failed_requests: list(text({ max: 400 }), { max: 20 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    let baseUrl = input.url?.trim() ?? '';
    if (!baseUrl) {
      const procs = await sources.taksal.session_process.where({ session_id: record.id });
      const running = procs.find(
        (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
      );
      baseUrl = running?.preview_url || (running?.port ? `http://127.0.0.1:${running.port}` : '');
    }
    if (!baseUrl) refuse('No active loopback preview URL found for this session.');

    const actionRaw = input.action.trim().toLowerCase();
    const action =
      actionRaw === 'click' || actionRaw === 'fill' || actionRaw === 'scroll' || actionRaw === 'reload'
        ? actionRaw
        : 'navigate';

    const res = await interactLocalPreviewUrl({
      url: baseUrl,
      ...(input.path ? { path: input.path } : {}),
      action,
      ...(typeof input.x === 'number' ? { x: input.x } : {}),
      ...(typeof input.y === 'number' ? { y: input.y } : {}),
      ...(input.selector ? { selector: input.selector } : {}),
      ...(input.value !== undefined ? { value: input.value } : {}),
      ...(input.viewport_width ? { viewportWidth: input.viewport_width } : {}),
      ...(input.viewport_height ? { viewportHeight: input.viewport_height } : {}),
    });
    return { res };
  },
  async handle({ prepared }) {
    const { res } = prepared;
    return {
      ok: res.ok,
      url: res.url.slice(0, 300),
      title: res.title.slice(0, 140),
      status_code: res.statusCode,
      elapsed_ms: res.elapsedMs,
      screenshot_data_url: res.screenshotDataUrl ?? '',
      console_json: JSON.stringify(res.consoleEntries).slice(0, 24_000),
      network_json: JSON.stringify(res.networkEntries).slice(0, 24_000),
      console_errors: [...res.consoleErrors],
      failed_requests: [...res.failedRequests],
      message: res.note.slice(0, 240),
    };
  },
});

/** 71. Launch Taksal in a standalone frameless Chrome/Brave/Edge `--app=` desktop window (loopback-only). */
export const openDesktopAppWindow = defineCommand({
  source: home,
  target: 'repository',
  input: {
    url: field.text({ optional: true, max: 240 }),
  },
  output: shape({
    ok: bool(),
    mode: text({ max: 32 }),
    browser: text({ max: 64 }),
    message: text({ max: 320 }),
  }),
  async prepare(_ctx, input) {
    const rawUrl = input.url?.trim() || 'http://localhost:4111/';
    try {
      return launchDesktopAppWindow(rawUrl, { fallbackToTab: false });
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
  },
  async handle({ prepared }) {
    return {
      ok: prepared.ok,
      mode: prepared.mode,
      browser: prepared.browser,
      message: prepared.message.slice(0, 320),
    };
  },
});

/** 76. Live Prompt & Cache Inspector: assemble exact system, Compact Repo Map, rules, skills, pinned context, and history token breakdown. */
export const inspectSessionPrompt = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item', 'message'] } as const,
  output: shape({
    report_json: text({ max: 32000 }),
    total_tokens: int(),
    cacheable_pct: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.find({ id: record.workspace_id });
    const repo = ws ? await sources.taksal.repository.find({ id: ws.repository_id }) : null;
    const rootPath = ws && existsSync(ws.worktree_path) ? ws.worktree_path : (repo?.local_path ?? process.cwd());
    const [contextItems, messages] = await Promise.all([
      sources.taksal.session_context_item.where({ session_id: record.id }),
      sources.taksal.message.where({ session_id: record.id }),
    ]);
    const discoveredSkills = discoverRepoSkills(rootPath);
    const modifiedFiles = ws?.diff_summary
      ? Array.from(ws.diff_summary.matchAll(/^diff --git a\/(.+?) b\//gm), (m) => m[1]!).slice(0, 24)
      : [];
    const report = buildPromptInspectorBreakdown({
      worktreePath: rootPath,
      modelId: record.model_override,
      modifiedFiles,
      contextItems,
      discoveredSkills,
      messages,
    });
    return { report };
  },
  async handle({ prepared }) {
    return {
      report_json: JSON.stringify(prepared.report).slice(0, 32_000),
      total_tokens: prepared.report.totalTokens,
      cacheable_pct: prepared.report.cacheablePct,
      message: `Assembled prompt breakdown: ${prepared.report.totalTokens.toLocaleString()} tok (${prepared.report.cacheablePct}% cacheable prefix, ${prepared.report.repoMapFiles} repo-map files).`,
    };
  },
});

/** 77. Unified ranked history search across sessions, messages, diff comments, terminal logs, and external items. */
export const searchUnifiedHistory = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'message', 'diff_comment', 'terminal_log', 'external_item'] } as const,
  input: {
    query: field.text({ min: 1, max: 160 }),
    limit: field.number({ optional: true, integer: true }),
  },
  output: shape({
    hits_json: text({ max: 32000 }),
    total: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ sources }, input) {
    const q = input.query.trim().toLowerCase();
    const limit = Math.min(60, Math.max(5, input.limit ?? 30));
    const [sessions, messages, comments, terminals, externalItems] = await Promise.all([
      sources.taksal.session.where(),
      sources.taksal.message.where(),
      sources.taksal.diff_comment.where(),
      sources.taksal.terminal_log.where(),
      sources.taksal.external_item.where(),
    ]);
    const titleBySession = new Map(sessions.map((s) => [s.id, s.title]));
    const hits: Array<{
      kind: 'session' | 'message' | 'comment' | 'terminal' | 'external';
      id: number;
      sessionId: number | null;
      title: string;
      snippet: string;
      createdAt: string;
      score: number;
    }> = [];

    const makeSnippet = (raw: string): string => {
      const clean = raw.replace(/\s+/g, ' ').trim();
      const idx = clean.toLowerCase().indexOf(q);
      if (idx < 0) return clean.slice(0, 160);
      const start = Math.max(0, idx - 48);
      return `${start > 0 ? '…' : ''}${clean.slice(start, idx + q.length + 96)}${idx + q.length + 96 < clean.length ? '…' : ''}`;
    };

    for (const s of sessions) {
      if (s.title.toLowerCase().includes(q) || (s.model_override ?? '').toLowerCase().includes(q)) {
        hits.push({
          kind: 'session',
          id: s.id,
          sessionId: s.id,
          title: s.title,
          snippet: `${s.agent_role} · ${s.status}${s.model_override ? ` · ${s.model_override}` : ''}`,
          createdAt: String(s.updated_at),
          score: 100,
        });
      }
    }
    for (const m of messages) {
      if (m.content.toLowerCase().includes(q) || (m.tool_name ?? '').toLowerCase().includes(q)) {
        hits.push({
          kind: 'message',
          id: m.id,
          sessionId: m.session_id,
          title: `${titleBySession.get(m.session_id) ?? `Session #${m.session_id}`} (${m.role})`,
          snippet: makeSnippet(m.content),
          createdAt: String(m.created_at),
          score: 80,
        });
      }
    }
    for (const c of comments) {
      if (c.body.toLowerCase().includes(q) || c.file_path.toLowerCase().includes(q)) {
        hits.push({
          kind: 'comment',
          id: c.id,
          sessionId: c.session_id,
          title: `${c.file_path}:${c.line_number} (${c.status})`,
          snippet: makeSnippet(c.body),
          createdAt: String(c.created_at),
          score: 75,
        });
      }
    }
    for (const t of terminals) {
      if (t.command.toLowerCase().includes(q) || t.output.toLowerCase().includes(q)) {
        hits.push({
          kind: 'terminal',
          id: t.id,
          sessionId: t.session_id,
          title: `$ ${t.command.slice(0, 72)}`,
          snippet: makeSnippet(t.output || t.command),
          createdAt: String(t.created_at),
          score: 65,
        });
      }
    }
    for (const e of externalItems) {
      const hay = `${e.external_key} ${e.title} ${e.subtitle ?? ''} ${e.body_markdown ?? ''}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          kind: 'external',
          id: e.id,
          sessionId: e.session_id,
          title: `[${e.provider}] ${e.external_key}: ${e.title}`,
          snippet: makeSnippet(e.body_markdown || e.subtitle || e.title),
          createdAt: String(e.updated_at),
          score: 70,
        });
      }
    }

    hits.sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    return { hits: hits.slice(0, limit), total: hits.length };
  },
  async handle({ prepared }) {
    return {
      hits_json: JSON.stringify(prepared.hits).slice(0, 32_000),
      total: prepared.total,
      message: `Found ${prepared.total} unified history match(es) across sessions, transcripts, comments, terminals, and connectors.`,
    };
  },
});

/** 80. Save current session's pinned files, notes, and skills as a reusable `.taksal/packs/<slug>.json` Context Pack. */
export const saveSessionContextPack = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  input: {
    name: field.text({ min: 2, max: 80 }),
    description: field.text({ optional: true, max: 200 }),
  },
  output: shape({
    pack_json: text({ max: 12000 }),
    file_path: text({ max: 160 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const items = await sources.taksal.session_context_item.where({ session_id: record.id });
    const enabled = items.filter((i) => Boolean(i.enabled));

    const files = enabled
      .filter((i) => i.kind === 'file' || i.kind === 'spec')
      .map((i) => i.ref);
    const notes = enabled
      .filter((i) => i.kind === 'note' && Boolean(i.content))
      .map((i) => ({ title: i.title, content: i.content ?? '' }));
    const skills = enabled
      .filter((i) => i.kind === 'skill')
      .map((i) => i.ref);

    const pack = saveContextPack(rootDir, {
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      files,
      notes,
      skills,
    });
    return { pack };
  },
  async handle({ prepared }) {
    return {
      pack_json: JSON.stringify(prepared.pack).slice(0, 12_000),
      file_path: prepared.pack.filePath,
      message: `Saved Context Pack "${prepared.pack.name}" to ${prepared.pack.filePath} (${prepared.pack.files.length} file(s), ${prepared.pack.notes.length} note(s)).`,
    };
  },
});

/** 81. Apply a `.taksal/packs/<slug>.json` Context Pack into the current session as live-synced pinned context items. */
export const applySessionContextPack = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'session_context_item'] } as const,
  write: ['session_context_item'],
  input: {
    slug: field.text({ min: 1, max: 80 }),
  },
  output: shape({
    applied_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const packs = discoverContextPacks(rootDir);
    const pack = packs.find((p) => p.slug === input.slug.trim());
    if (!pack) refuse(`Context pack "${input.slug}" was not found in .taksal/packs/.`);
    const hydrated = hydrateContextPackItems(rootDir, pack);
    return { pack, hydrated };
  },
  async handle({ db, record, prepared, now }) {
    const existing = await db.session_context_item.where({ session_id: record.id });
    const byKey = new Map(existing.map((e) => [`${e.kind}::${e.ref}`, e]));
    let applied = 0;
    for (const item of prepared.hydrated) {
      const match = byKey.get(`${item.kind}::${item.ref}`);
      if (match) {
        await db.session_context_item.update(match, {
          title: item.title,
          content: item.content,
          tokens_est: item.tokensEst,
          pinned: true,
          enabled: true,
        });
      } else {
        await db.session_context_item.insert({
          session_id: record.id,
          kind: item.kind,
          ref: item.ref,
          title: item.title,
          content: item.content,
          tokens_est: item.tokensEst,
          pinned: true,
          enabled: true,
          created_at: isoNow(now),
        });
      }
      applied++;
    }
    return {
      applied_count: applied,
      message: `Applied Context Pack "${prepared.pack.name}" (${applied} live-synced item(s) pinned).`,
    };
  },
});

/** 82. Run an ephemeral worktree DB seed/reset/migrate hook with cross-repo sibling service env vars injected. */
export const runWorktreeDbHook = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_workspace', 'workspace', 'repository', 'session_process'] } as const,
  read: ['workspace'],
  write: ['terminal_log'],
  input: {
    command: field.text({ min: 2, max: 300 }),
    name: field.text({ optional: true, max: 80 }),
  },
  output: shape({
    ok: bool(),
    exit_code: int(),
    elapsed_ms: int(),
    output: text({ max: 3000 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const [ws, bindings, procs] = await Promise.all([
      sources.taksal.workspace.get(record.workspace_id),
      sources.taksal.session_workspace.where({ session_id: record.id }),
      sources.taksal.session_process.where({ session_id: record.id }),
    ]);
    const repo = await sources.taksal.repository.get(ws.repository_id);
    const rootDir = existsSync(ws.worktree_path) ? ws.worktree_path : repo.local_path;
    const aliasByWs = new Map(bindings.map((b) => [b.workspace_id, b.alias]));
    const siblingServices = procs
      .filter((p) => p.port && ['running', 'healthy', 'starting'].includes(p.status))
      .map((p) => ({
        name: p.name,
        alias: aliasByWs.get(p.workspace_id) ?? repo.slug,
        port: p.port as number,
        previewUrl: p.preview_url || `http://127.0.0.1:${p.port}`,
      }));
    const res = await runWorktreeDbHookCommand({
      worktreePath: rootDir,
      command: input.command.trim(),
      siblingServices,
    });
    return { res, label: input.name?.trim() || 'DB Hook', command: input.command.trim() };
  },
  async handle({ db, record, prepared, now }) {
    await db.terminal_log.insert({
      workspace_id: record.workspace_id,
      session_id: record.id,
      command: `[${prepared.label}] ${prepared.command}`,
      output: prepared.res.output.slice(0, 2400),
      exit_code: prepared.res.exitCode,
      created_at: isoNow(now),
    });
    return {
      ok: prepared.res.ok,
      exit_code: prepared.res.exitCode,
      elapsed_ms: prepared.res.elapsedMs,
      output: prepared.res.output.slice(0, 3000),
      message: prepared.res.ok
        ? `${prepared.label} completed in ${prepared.res.elapsedMs}ms.`
        : `${prepared.label} failed (exit ${prepared.res.exitCode}).`,
    };
  },
});

/** 83. Adopt an untracked loopback listening port (e.g., started by an agent shell command) into Taksal's process tracker. */
export const adoptDiscoveredPort = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session_process'] } as const,
  read: ['workspace'],
  write: ['session_process'],
  input: {
    port: field.number({ integer: true, min: 1024, max: 65535 }),
    name: field.text({ optional: true, max: 80 }),
    pid: field.number({ optional: true, integer: true }),
  },
  output: shape({
    process_id: int(),
    preview_url: text({ max: 200 }),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const existing = await sources.taksal.session_process.where({ session_id: record.id });
    const dup = existing.find((p) => p.port === input.port && p.status !== 'stopped');
    return { existingId: dup?.id ?? null };
  },
  async handle({ db, record, prepared, now }, input) {
    const previewUrl = `http://127.0.0.1:${input.port}`;
    const label = (input.name?.trim() || `port-${input.port}`).slice(0, 64);
    if (prepared.existingId) {
      return {
        process_id: prepared.existingId,
        preview_url: previewUrl,
        message: `Port :${input.port} is already tracked in this session.`,
      };
    }
    const created = await db.session_process.insert({
      session_id: record.id,
      workspace_id: record.workspace_id,
      name: label,
      kind: 'discovered',
      command: `adopted loopback listener :${input.port}`,
      pid: input.pid ?? null,
      pgid: null,
      container_id: null,
      compose_project: composeProjectName(record.id, record.workspace_id),
      port: input.port,
      preview_url: previewUrl,
      status: 'healthy',
      log_tail: `Adopted active local listener on ${previewUrl}`,
      started_at: isoNow(now),
      stopped_at: null,
    });
    return {
      process_id: created.id,
      preview_url: previewUrl,
      message: `Adopted ${label} (${previewUrl}) into session processes.`,
    };
  },
});

/** 84. Environment & Provider Doctor: zero-secret readiness check of LLM keys, ACP CLIs, and local toolchain. */
export const inspectEnvironmentDoctor = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['provider_account'] } as const,
  input: { test_codex: field.bool({ optional: true }) },
  output: shape({
    report_json: text({ max: 24000 }),
    ready_count: int(),
    total_count: int(),
    can_run_live_ai: bool(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const accounts = await sources.taksal.provider_account.where();
    const extraEnvVars = accounts
      .map((a) => a.api_key_env)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    const report = await runEnvironmentDoctor({ testCodex: input.test_codex, extraEnvVars, cwd: record.local_path || process.cwd() });
    return { report };
  },
  async handle({ prepared }) {
    return {
      report_json: JSON.stringify(prepared.report).slice(0, 24_000),
      ready_count: prepared.report.readyCount,
      total_count: prepared.report.totalCount,
      can_run_live_ai: prepared.report.canRunLiveAi,
      message: prepared.report.summary.slice(0, 240),
    };
  },
});

/** 86. Launch an allowlisted interactive CLI sign-in flow (`claude login`, `codex login`, `npx gemini`, `gh auth login --web`). */
export const launchCliSignIn = defineCommand({
  source: home,
  target: 'repository',
  input: {
    target: field.choice(['acp_claude', 'acp_codex', 'acp_gemini', 'tool_gh'] as const),
  },
  output: shape({
    launched: bool(),
    command: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    const res = await launchCliSignInFlow(input.target as CliSignInTarget, { cwd: record.local_path });
    return { res };
  },
  async handle({ prepared }) {
    return {
      launched: prepared.res.launched,
      command: prepared.res.command.slice(0, 120),
      message: prepared.res.message.slice(0, 280),
    };
  },
});

/** 88. Probe live external `.mcp.json` / `.taksal/mcp.json` servers in the session worktree and return tool catalogs. */
export const probeExternalMcpServers = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  output: shape({
    probes_json: text({ max: 24000 }),
    connected_count: int(),
    total_count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const probes = await probeWorktreeMcpServers(ws.worktree_path, 4500);
    return { probes, wsName: ws.name };
  },
  async handle({ prepared }) {
    const connectedCount = prepared.probes.filter((p) => p.status === 'connected').length;
    const totalCount = prepared.probes.length;
    const totalTools = prepared.probes.reduce((sum, p) => sum + p.tools.length, 0);
    const msg =
      totalCount === 0
        ? `No external MCP servers configured in .mcp.json for ${prepared.wsName}.`
        : `Probed ${totalCount} external MCP server(s): ${connectedCount} connected (${totalTools} tool(s) discovered).`;
    return {
      probes_json: JSON.stringify(prepared.probes).slice(0, 24_000),
      connected_count: connectedCount,
      total_count: totalCount,
      message: msg.slice(0, 240),
    };
  },
});

/** 89. Run Mistri 1.6.0 sandboxed multi-trial pass@k & USD spend-cap evaluation benchmark for Taksal's coding harness. */
export const runSessionEvalBenchmark = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  input: {
    trials: field.number({ optional: true, integer: true, min: 1, max: 3 }),
    max_cost_usd: field.number({ optional: true, min: 0.05, max: 25 }),
    save_baseline: field.bool({ optional: true }),
  },
  output: shape({
    report_json: text({ max: 24000 }),
    passed: int(),
    total: int(),
    pass_at_k: num(),
    mean_cost_usd: num(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    let repoPath: string | undefined;
    if (record.workspace_id) {
      const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
      if (ws?.repository_id) {
        const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
        if (repo?.local_path && existsSync(repo.local_path)) {
          repoPath = repo.local_path;
        }
      }
    }
    const summary = await runSessionEvalSuite({
      trials: input.trials ?? 1,
      maxCostUsd: input.max_cost_usd ?? 1.0,
      repoPath,
      saveBaseline: Boolean(input.save_baseline),
    });
    return { summary };
  },
  async handle({ prepared }) {
    const s = prepared.summary;
    const cmpTag = s.baselineComparison
      ? ` · baseline ${s.baselineComparison.ok ? 'OK' : `REGRESSED (${s.baselineComparison.regressedCases.length})`}`
      : s.baselineSaved
        ? ' · baseline saved'
        : '';
    const msg = `Eval benchmark: ${s.passed}/${s.total} passed · pass@${s.trials}=${Math.round(s.passAtK * 100)}% · mean $${s.meanCostUsd.toFixed(4)} (${s.meanTokens} tok, pause/resume ${s.pausedAndResumed ? 'OK' : 'FAIL'}${cmpTag}).`;
    return {
      report_json: JSON.stringify(s).slice(0, 24_000),
      passed: s.passed,
      total: s.total,
      pass_at_k: s.passAtK,
      mean_cost_usd: s.meanCostUsd,
      message: msg.slice(0, 240),
    };
  },
});

/** 90. List per-turn Git tree checkpoints captured for this session's worktree (newest first). */
export const listSessionCheckpoints = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  output: shape({
    checkpoints_json: text({ max: 24000 }),
    acp_turns_json: text({ max: 16000 }),
    interrupted_step_json: text({ max: 4000 }),
    count: int(),
    message: text({ max: 240 }),
  }),
  async prepare({ record, sources }) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    const checkpoints = existsSync(ws.worktree_path)
      ? await listWorktreeCheckpoints(ws.worktree_path, record.id)
      : [];
    const interruptedStep = existsSync(ws.worktree_path)
      ? await loadInterruptedStepSnapshot(ws.worktree_path, record.id)
      : null;
    const acpReplay = await replayAcpSessionHistory(record.id).catch(() => ({ bundle: null, history: [] }));
    const acpTurns = (acpReplay.bundle?.turns ?? []).map((t) => ({
      turnIndex: t.turnIndex,
      prompt: String(t.prompt || '').slice(0, 180),
      assistantPreview: String(t.assistantText || '').slice(0, 180),
      stopReason: t.stopReason || 'end_turn',
      tokensIn: t.usage?.tokensIn ?? 0,
      tokensOut: t.usage?.tokensOut ?? 0,
      costUsd: t.usage?.costUsd ?? 0,
      completedAt: t.completedAt || '',
      toolCount: Array.isArray(t.toolCalls) ? t.toolCalls.length : 0,
    }));
    return { checkpoints, acpTurns, interruptedStep, wsName: ws.name };
  },
  async handle({ prepared }) {
    const count = prepared.checkpoints.length;
    return {
      checkpoints_json: JSON.stringify(prepared.checkpoints).slice(0, 24_000),
      acp_turns_json: JSON.stringify(prepared.acpTurns).slice(0, 16_000),
      interrupted_step_json: prepared.interruptedStep
        ? JSON.stringify(prepared.interruptedStep).slice(0, 4000)
        : '',
      count,
      message:
        count === 0 && prepared.acpTurns.length === 0
          ? `No turn checkpoints captured yet for ${prepared.wsName}.`
          : `Loaded ${count} worktree checkpoint(s) and ${prepared.acpTurns.length} durable ACP turn(s) for ${prepared.wsName}.`,
    };
  },
});

/** 91. Rewind the session's worktree back to a per-turn Git tree checkpoint (automatically saving a pre-rewind safety backup). */
export const rewindWorktreeCheckpoint = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  read: ['workspace'],
  write: ['workspace', 'message'],
  input: {
    checkpoint_id: field.text({ min: 3, max: 120 }),
  },
  output: shape({
    ok: bool(),
    restored_files: int(),
    removed_files: int(),
    safety_checkpoint_id: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (!existsSync(ws.worktree_path)) {
      refuse('Worktree directory does not exist on disk.');
    }
    const res = await restoreWorktreeCheckpoint({
      worktreePath: ws.worktree_path,
      sessionId: record.id,
      checkpointId: input.checkpoint_id.trim(),
    });
    if (!res.ok) {
      refuse(res.message);
    }
    const diff = await inspectWorktreeDiff(ws.worktree_path);
    return { res, diff };
  },
  async handle({ db, record, prepared, now }) {
    const ws = await db.workspace.get(record.workspace_id);
    await db.workspace.update(ws, {
      files_changed: prepared.diff.filesChanged,
      insertions: prepared.diff.insertions,
      deletions: prepared.diff.deletions,
      diff_summary: prepared.diff.diffSummary.slice(0, 24_000),
    });
    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `${prepared.res.message}${prepared.res.safetyCheckpointId ? ` Safety backup: ${prepared.res.safetyCheckpointId}.` : ''}`,
      reasoning: null,
      tool_name: 'rewind_checkpoint',
      model_used: null,
      tokens: 0,
      created_at: isoNow(now),
    });
    return {
      ok: prepared.res.ok,
      restored_files: prepared.res.restoredFiles,
      removed_files: prepared.res.removedFiles,
      safety_checkpoint_id: (prepared.res.safetyCheckpointId ?? '').slice(0, 120),
      message: prepared.res.message.slice(0, 280),
    };
  },
});

/** 92. Run AI pre-PR diff review over the worktree patch and pin structured findings as open Pierre gutter diff_comments. */
export const runAiDiffReview = defineCommand({
  source: home,
  target: 'workspace',
  sources: { taksal: ['diff_comment', 'provider_account'] } as const,
  read: ['workspace', 'session'],
  write: ['diff_comment'],
  input: {
    session_id: field.number({ optional: true, integer: true }),
    pin_comments: field.bool({ optional: true }),
    mode: field.choice(['fast', 'deep'] as const, { optional: true }),
  },
  output: shape({
    report_json: text({ max: 24000 }),
    findings_count: int(),
    inserted_count: int(),
    high_count: int(),
    message: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const mode = input.mode === 'deep' ? 'deep' : 'fast';
    let liveModel: ReturnType<typeof resolveProviderChain>['model'] | undefined;
    let liveModelId: string | undefined;
    if (mode === 'deep') {
      const accounts = (await sources.taksal.provider_account.where()) as unknown as ProviderAccountRecord[];
      const chain = resolveProviderChain({ accounts });
      if (!chain.isOfflineFallback) {
        liveModel = chain.model;
        liveModelId = chain.modelId;
      }
    }
    const report = await reviewWorktreeDiff(record.worktree_path, record.diff_summary, {
      mode,
      liveModel,
      liveModelId,
    });
    const existing = await sources.taksal.diff_comment.where({ workspace_id: record.id });
    const openKeys = existing
      .filter((c) => c.status !== 'resolved')
      .map((c) => `${c.file_path}:${c.line_number}:${c.body.slice(0, 48)}`);
    return { report, openKeys };
  },
  async handle({ db, record, prepared, now }, input) {
    const stamp = isoNow(now);
    const shouldPin = input.pin_comments !== false;
    const openKeySet = new Set(prepared.openKeys);
    let insertedCount = 0;

    if (shouldPin && prepared.report.findings.length > 0) {
      for (const f of prepared.report.findings.slice(0, 10)) {
        const body = `[Pre-PR Review · ${f.severity.toUpperCase()} · ${f.category}] ${f.title}: ${f.detail} Suggested fix: ${f.suggestedFix}`;
        const key = `${f.file}:${f.line}:${body.slice(0, 48)}`;
        if (openKeySet.has(key)) continue;
        await db.diff_comment.insert({
          workspace_id: record.id,
          session_id: input.session_id != null ? Number(input.session_id) : null,
          file_path: f.file,
          line_number: f.line,
          body: body.slice(0, 600),
          status: 'open',
          created_at: stamp,
        });
        insertedCount += 1;
      }
    }

    return {
      report_json: JSON.stringify(prepared.report).slice(0, 24_000),
      findings_count: prepared.report.findings.length,
      inserted_count: insertedCount,
      high_count: prepared.report.highCount,
      message: prepared.report.summary.slice(0, 280),
    };
  },
});
