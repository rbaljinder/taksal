/**
 * Taksal CLI Local Developer, Sandbox, Autonomy & ACP Subcommands (`bin/cli/devToolsCommands.mjs`).
 *
 * Extracted cleanly in Wave 117 from `bin/taksal.mjs` to keep the CLI entrypoint modular
 * while preserving 100% flag and `--json` contract parity.
 */
import { basename, join, resolve } from 'node:path';

export async function handleDevToolsCommand(ctx) {
  const { cmd, positionals, rawArgs, asJson, getFlagValue, print, taksalRoot, baseUrl, dbPath } = ctx;

  if (cmd === 'worklist') {
    const sub = (positionals[1] || 'list').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { loadWorklistTasks, enqueueWorklistTask, buildWorklistDigestMarkdown } = await import(
      new URL('../../server/worklist.ts', import.meta.url).href
    );
    if (sub === 'add') {
      const prompt = positionals.slice(2).join(' ').trim();
      if (!prompt) {
        console.error('Usage: taksal worklist add "<prompt>" [--title "..."] [--branch "..."] [--json]');
        process.exit(2);
      }
      const res = enqueueWorklistTask(repoDir, {
        title: getFlagValue('--title') || prompt.slice(0, 64),
        prompt,
        branch: getFlagValue('--branch') || undefined,
        source: 'manual',
      });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(`Queued task ${res.created.id}: "${res.created.title}" (${res.all.length} total)`);
      process.exit(0);
    }
    if (sub === 'run') {
      const { runAutonomousWorklistBatch } = await import(new URL('../../server/worklistRunner.ts', import.meta.url).href);
      const maxTasks = Math.max(1, Math.min(20, Number(getFlagValue('--max-tasks') ?? 3) || 3));
      const maxRetries = Math.max(0, Math.min(3, Number(getFlagValue('--max-retries') ?? 1) || 1));
      const autoRunTests = !rawArgs.includes('--no-tests');
      const report = await runAutonomousWorklistBatch(repoDir, basename(repoDir), {
        maxTasks,
        autoRunTests,
        maxTestRetries: maxRetries,
      });
      if (asJson) console.log(JSON.stringify(report, null, 2));
      else {
        console.log(report.message);
        for (const o of report.outcomes) {
          console.log(`  [${o.status}] ${o.title} (${o.branch ?? '—'}) — ${o.summary}`);
        }
      }
      process.exit(report.failedCount > 0 ? 1 : 0);
    }
    const tasks = loadWorklistTasks(repoDir);
    const digest = buildWorklistDigestMarkdown(basename(repoDir), tasks);
    if (asJson) console.log(JSON.stringify({ tasks, digest }, null, 2));
    else if (tasks.length === 0) console.log('No tasks in .taksal/worklist.json. Add one with: taksal worklist add "<prompt>"');
    else {
      for (const t of tasks) {
        console.log(`[${t.status}] ${t.id} ${t.title}${t.branch ? ` (${t.branch})` : ''}`);
      }
    }
    process.exit(0);
  }

  if (cmd === 'hooks') {
    const sub = (positionals[1] || 'list').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { HOOK_PRESETS, loadRepoHooksConfig, runRepoLifecycleHooks, saveRepoHooksConfig } = await import(
      new URL('../../server/hooks.ts', import.meta.url).href
    );
    if (sub === 'install') {
      const presetId = (positionals[2] || '').trim();
      const preset = HOOK_PRESETS.find((p) => p.id === presetId);
      if (!preset) {
        console.error(`Unknown preset "${presetId}". Available: ${HOOK_PRESETS.map((p) => p.id).join(', ')}`);
        process.exit(2);
      }
      const cur = loadRepoHooksConfig(repoDir).config;
      const saved = saveRepoHooksConfig(repoDir, [...cur.hooks.filter((h) => h.id !== preset.entry.id), preset.entry]);
      if (asJson) console.log(JSON.stringify({ ok: true, preset: preset.id, hooks: saved.hooks }, null, 2));
      else console.log(`Installed hook preset "${preset.title}" into .taksal/hooks.json (${saved.hooks.length} total).`);
      process.exit(0);
    }
    if (sub === 'test') {
      const event = getFlagValue('--event') || 'PreToolUse';
      const toolName = getFlagValue('--tool') || 'write_file';
      const samplePath = getFlagValue('--path') || 'package-lock.json';
      const out = await runRepoLifecycleHooks(repoDir, {
        event,
        worktreePath: repoDir,
        toolName,
        toolInput: { path: samplePath },
        dryRun: true,
      });
      if (asJson) console.log(JSON.stringify(out, null, 2));
      else console.log(`Lifecycle hook dry-run (${event}/${toolName}) -> decision=${out.decision}${out.reason ? ` · ${out.reason}` : ''}`);
      process.exit(0);
    }
    const loaded = loadRepoHooksConfig(repoDir);
    if (asJson) console.log(JSON.stringify({ ...loaded, presets: HOOK_PRESETS.map((p) => ({ id: p.id, title: p.title, event: p.entry.event })) }, null, 2));
    else if (loaded.config.hooks.length === 0) {
      console.log(`No hooks in .taksal/hooks.json. Install a preset with: taksal hooks install <${HOOK_PRESETS.map((p) => p.id).join('|')}>`);
    } else {
      for (const h of loaded.config.hooks) {
        console.log(`[${h.event}] ${h.id} (match: ${h.matcher ?? '*'}) — ${h.description ?? h.command.slice(0, 80)}`);
      }
    }
    process.exit(0);
  }

  if (cmd === 'import') {
    const sub = (positionals[1] || 'scan').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { discoverExternalRepoRules, discoverLocalCliSessions, importExternalRepoRules } = await import(
      new URL('../../server/onboardingImport.ts', import.meta.url).href
    );
    if (sub === 'rules') {
      const target = getFlagValue('--target') || 'both';
      const res = importExternalRepoRules(repoDir, { target });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(`Imported ${res.importedCount} external rule file(s) into Taksal ${res.target}: ${res.importedPaths.join(', ') || 'none'}`);
      process.exit(0);
    }
    const rules = discoverExternalRepoRules(repoDir);
    const sessions = discoverLocalCliSessions({ limit: 12 });
    if (asJson) console.log(JSON.stringify({ rules, sessions }, null, 2));
    else {
      console.log(`Discovered ${rules.length} external rule file(s) and ${sessions.length} local CLI session(s).`);
      for (const r of rules) console.log(`  [rule:${r.source}] ${r.relativePath}`);
      for (const s of sessions) console.log(`  [${s.tool}] ${s.title} (${s.messageCount} msgs)`);
    }
    process.exit(0);
  }

  if (cmd === 'mesh') {
    const sub = (positionals[1] || 'status').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { listActiveFileLeases, listMergeQueue, readAgentMailbox, runSequentialMergeQueue } = await import(
      new URL('../../server/agentMesh.ts', import.meta.url).href
    );
    if (sub === 'probe' || sub === 'merge-run') {
      const dryRun = sub === 'probe' || rawArgs.includes('--dry-run');
      const out = await runSequentialMergeQueue(repoDir, { dryRun });
      if (asJson) console.log(JSON.stringify(out, null, 2));
      else console.log(out.message);
      process.exit(out.conflictCount > 0 ? 1 : 0);
    }
    const leases = listActiveFileLeases(repoDir);
    const mailbox = readAgentMailbox(repoDir, { limit: 20 });
    const mergeQueue = listMergeQueue(repoDir);
    if (asJson) console.log(JSON.stringify({ leases, mailbox, mergeQueue }, null, 2));
    else {
      console.log(`Taksal Agent Mesh (${basename(repoDir)}): ${leases.length} active lease(s), ${mailbox.length} mailbox msg(s), ${mergeQueue.length} queued merge(s)`);
      for (const l of leases) console.log(`  [lease] ${l.filePath} -> #${l.sessionId} (${l.branch})`);
      for (const m of mailbox.slice(0, 6)) console.log(`  [mail:${m.kind}] ${m.fromLabel} -> ${m.toSessionId}: ${m.subject}`);
      for (const q of mergeQueue) console.log(`  [merge:${q.status}] ${q.branch} -> ${q.baseBranch}`);
    }
    process.exit(0);
  }

  if (cmd === 'index') {
    const sub = (positionals[1] || 'stats').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { buildOrRefreshCodeIndex, resolveSymbolDefinition, searchCodebaseSemantic } = await import(
      new URL('../../server/codeIndex.ts', import.meta.url).href
    );
    if (sub === 'search') {
      const query = positionals.slice(2).join(' ').trim();
      if (!query) {
        console.error('Usage: taksal index search "<conceptual query>" [--limit 10] [--json]');
        process.exit(2);
      }
      const limit = Math.max(1, Math.min(30, Number(getFlagValue('--limit') ?? 10) || 10));
      const out = searchCodebaseSemantic(repoDir, query, { limit });
      if (asJson) console.log(JSON.stringify(out, null, 2));
      else {
        console.log(`Semantic search "${query}" -> ${out.results.length} file(s) (${out.stats.filesIndexed} indexed, ${out.stats.durationMs}ms)`);
        for (const r of out.results) {
          console.log(`  [${r.score.toFixed(2)}] ${r.path}:${r.line} (importedBy=${r.importedBy.length}) — ${r.snippet}`);
        }
      }
      process.exit(0);
    }
    if (sub === 'def' || sub === 'definition') {
      const symbolName = (positionals[2] || '').trim();
      if (!symbolName) {
        console.error('Usage: taksal index def <SymbolName> [--from <file>] [--json]');
        process.exit(2);
      }
      const fromFile = getFlagValue('--from') || undefined;
      const out = resolveSymbolDefinition(repoDir, symbolName, fromFile);
      if (asJson) console.log(JSON.stringify(out, null, 2));
      else if (out.definitions.length === 0) {
        console.log(`No symbol definitions found for "${symbolName}".`);
      } else {
        for (const d of out.definitions) {
          console.log(`  [${d.priority}] ${d.kind} ${d.name} @ ${d.path}:${d.line} (importedBy=${d.importedBy.length})`);
          console.log(`    ${d.signature}`);
          if (d.doc) console.log(`    // ${d.doc}`);
        }
      }
      process.exit(0);
    }
    const built = buildOrRefreshCodeIndex(repoDir);
    if (asJson) console.log(JSON.stringify(built.stats, null, 2));
    else {
      console.log(
        `Taksal Code Index (${basename(repoDir)}): ${built.stats.filesIndexed} files, ${built.stats.totalSymbols} symbols, ${built.stats.totalEdges} import edges (${built.stats.cachedHits} cached, ${built.stats.reparsed} reparsed in ${built.stats.durationMs}ms)`,
      );
    }
    process.exit(0);
  }

  if (cmd === 'sandbox') {
    const sub = (positionals[1] || 'probe').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { probeDockerSandbox, runInDockerSandbox } = await import(
      new URL('../../server/dockerSandbox.ts', import.meta.url).href
    );
    const { probeOsSandbox, runInOsSandbox } = await import(
      new URL('../../server/osSandbox.ts', import.meta.url).href
    );
    if (sub === 'run') {
      const command = positionals.slice(2).join(' ').trim();
      if (!command) {
        console.error('Usage: taksal sandbox run "<command>" [--engine docker|os] [--image node:22-alpine] [--network none|bridge|host] [--dry-run] [--json]');
        process.exit(2);
      }
      const engine = (getFlagValue('--engine') || 'docker').toLowerCase();
      const dryRun = rawArgs.includes('--dry-run');
      if (engine === 'os') {
        const network = getFlagValue('--network') === 'host' ? 'host' : 'none';
        const res = await runInOsSandbox({
          worktreePath: repoDir,
          command,
          networkMode: network,
          dryRun,
        });
        if (asJson) console.log(JSON.stringify(res, null, 2));
        else {
          if (res.stdout) console.log(res.stdout);
          if (res.stderr) console.error(res.stderr);
        }
        process.exit(res.ok ? 0 : res.exitCode || 1);
      }
      const image = getFlagValue('--image') || undefined;
      const network = getFlagValue('--network') === 'bridge' ? 'bridge' : 'none';
      const res = await runInDockerSandbox({
        worktreePath: repoDir,
        command,
        image,
        networkMode: network,
        dryRun,
      });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else {
        if (res.stdout) console.log(res.stdout);
        if (res.stderr) console.error(res.stderr);
      }
      process.exit(res.ok ? 0 : res.exitCode || 1);
    }
    const dockerProbe = probeDockerSandbox();
    const osProbe = probeOsSandbox();
    if (asJson) console.log(JSON.stringify({ ...dockerProbe, osSandbox: osProbe }, null, 2));
    else {
      console.log(`Docker sandbox: installed=${dockerProbe.dockerInstalled} daemon=${dockerProbe.daemonReachable} (${dockerProbe.note})`);
      console.log(`Native OS sandbox: engine=${osProbe.engine} available=${osProbe.available} (${osProbe.note})`);
    }
    process.exit(0);
  }

  if (cmd === 'lsp') {
    const sub = (positionals[1] || 'status').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { computeSafeSymbolRenamePreview, detectInstalledLspServers } = await import(
      new URL('../../server/lspClient.ts', import.meta.url).href
    );
    if (sub === 'rename') {
      const oldName = (positionals[2] || '').trim();
      const newName = (positionals[3] || '').trim();
      if (!oldName || !newName) {
        console.error('Usage: taksal lsp rename <OldSymbol> <NewSymbol> [--apply] [--json]');
        process.exit(2);
      }
      const apply = rawArgs.includes('--apply');
      const res = computeSafeSymbolRenamePreview(repoDir, oldName, newName, { apply });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else {
        console.log(
          `${res.applied ? 'Applied' : 'Preview'} rename ${res.oldName} -> ${res.newName}: ${res.totalOccurrences} hit(s) in ${res.filesAffected} file(s)`,
        );
        for (const h of res.hunks.slice(0, 12)) {
          console.log(`  ${h.path}:${h.line}  ${h.before}  ==>  ${h.after}`);
        }
      }
      process.exit(0);
    }
    const servers = detectInstalledLspServers(repoDir);
    if (asJson) console.log(JSON.stringify({ servers }, null, 2));
    else {
      for (const s of servers) {
        console.log(`  [${s.installed ? 'installed' : 'missing'}] ${s.language}: ${s.command}${s.projectDetected ? ' (project match)' : ''}`);
      }
    }
    process.exit(0);
  }

  if (cmd === 'runner') {
    const sub = (positionals[1] || 'list').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const { loadRemoteRunners, probeRemoteRunner, removeRemoteRunner, runOnRemoteRunner, upsertRemoteRunner } =
      await import(new URL('../../server/remoteRunner.ts', import.meta.url).href);
    if (sub === 'add') {
      const name = (positionals[2] || '').trim();
      const target = (positionals[3] || '').trim();
      const remoteWorkdir = (positionals[4] || '').trim();
      if (!name || !target || !remoteWorkdir) {
        console.error('Usage: taksal runner add <name> <user@host> <remoteWorkdir> [--port 22] [--json]');
        process.exit(2);
      }
      const [userPart, hostPart] = target.includes('@') ? target.split('@', 2) : ['ubuntu', target];
      const port = Number(getFlagValue('--port') ?? 22) || 22;
      const res = upsertRemoteRunner(repoDir, {
        name,
        user: userPart,
        host: hostPart,
        port,
        remoteWorkdir,
        identityFile: getFlagValue('--identity') || undefined,
      });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(`Saved remote runner "${res.saved.name}" (${res.saved.user}@${res.saved.host}:${res.saved.port} -> ${res.saved.remoteWorkdir})`);
      process.exit(0);
    }
    if (sub === 'remove') {
      const name = (positionals[2] || '').trim();
      const res = removeRemoteRunner(repoDir, name);
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(res.removed ? `Removed runner "${name}".` : `Runner "${name}" not found.`);
      process.exit(0);
    }
    if (sub === 'probe' || sub === 'run') {
      const name = (positionals[2] || '').trim();
      const runner = loadRemoteRunners(repoDir).find((r) => r.name === name);
      if (!runner) {
        console.error(`Runner "${name}" not found in .taksal/runners.json`);
        process.exit(2);
      }
      if (sub === 'probe') {
        const probe = probeRemoteRunner(runner);
        if (asJson) console.log(JSON.stringify(probe, null, 2));
        else console.log(`[${probe.reachable ? 'ok' : 'unreachable'}] ${probe.target} — ${probe.note}`);
        process.exit(probe.reachable ? 0 : 1);
      }
      const remoteCmd = positionals.slice(3).join(' ').trim();
      if (!remoteCmd) {
        console.error('Usage: taksal runner run <name> "<cmd>" [--dry-run] [--json]');
        process.exit(2);
      }
      const out = await runOnRemoteRunner(runner, remoteCmd, { dryRun: rawArgs.includes('--dry-run') });
      if (asJson) console.log(JSON.stringify(out, null, 2));
      else {
        if (out.stdout) console.log(out.stdout);
        if (out.stderr) console.error(out.stderr);
      }
      process.exit(out.ok ? 0 : out.exitCode || 1);
    }
    const runners = loadRemoteRunners(repoDir);
    if (asJson) console.log(JSON.stringify({ runners }, null, 2));
    else if (runners.length === 0) console.log('No remote runners configured in .taksal/runners.json. Add one with: taksal runner add <name> <user@host> <dir>');
    else {
      for (const r of runners) console.log(`  ${r.name}: ${r.user}@${r.host}:${r.port} (${r.remoteWorkdir})`);
    }
    process.exit(0);
  }

  if (cmd === 'autofix') {
    const repoDir = resolve(process.cwd());
    const { loadPrAutoFixHistory } = await import(new URL('../../server/prAutoFixer.ts', import.meta.url).href);
    const history = loadPrAutoFixHistory(repoDir);
    if (asJson) console.log(JSON.stringify({ history }, null, 2));
    else if (history.length === 0) console.log('No PR Bugbot auto-fix runs recorded yet in .taksal/pr-autofix.json.');
    else {
      for (const h of history) {
        console.log(`  [PR #${h.prNumber}] ${h.testsPassed ? 'PASS' : 'FAIL'} (${h.threadsAddressed} threads) — ${h.summary}`);
      }
    }
    process.exit(0);
  }

  if (cmd === 'spec') {
    const sub = (positionals[1] || 'show').trim().toLowerCase();
    const repoDir = resolve(process.cwd());
    const {
      addLivingSpecChecklistItem,
      appendLivingSpecContract,
      loadLivingSpec,
      saveLivingSpec,
      toggleLivingSpecChecklistItem,
    } = await import(new URL('../../server/livingSpec.ts', import.meta.url).href);
    if (sub === 'init') {
      const goal = positionals.slice(2).join(' ').trim() || 'Coordinate parallel worktree agents against one shared spec.';
      const res = saveLivingSpec(repoDir, {
        title: getFlagValue('--title') || `${basename(repoDir)} Living Spec`,
        goal,
        updatedBy: 'cli',
      });
      if (asJson) console.log(JSON.stringify(res.spec, null, 2));
      else console.log(`Initialized .taksal/spec.md ("${res.spec.title}").`);
      process.exit(0);
    }
    if (sub === 'add-check') {
      const txt = positionals.slice(2).join(' ').trim();
      if (!txt) {
        console.error('Usage: taksal spec add-check "<acceptance item>" [--json]');
        process.exit(2);
      }
      const res = addLivingSpecChecklistItem(repoDir, txt, 'cli');
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(`Added checklist item ${res.added.id}: ${res.added.text}`);
      process.exit(0);
    }
    if (sub === 'check') {
      const id = (positionals[2] || '').trim();
      if (!id) {
        console.error('Usage: taksal spec check <itemId> [--json]');
        process.exit(2);
      }
      const res = toggleLivingSpecChecklistItem(repoDir, id, true, 'cli');
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else console.log(res.found ? `Checked off ${id} in .taksal/spec.md.` : `Checklist item "${id}" not found.`);
      process.exit(res.found ? 0 : 1);
    }
    if (sub === 'contract') {
      const txt = positionals.slice(2).join(' ').trim();
      if (!txt) {
        console.error('Usage: taksal spec contract "<shared interface/API contract>" [--json]');
        process.exit(2);
      }
      const res = appendLivingSpecContract(repoDir, txt, 'cli');
      if (asJson) console.log(JSON.stringify(res.spec, null, 2));
      else console.log(`Added contract to .taksal/spec.md (${res.spec.contracts.length} total).`);
      process.exit(0);
    }
    const loaded = loadLivingSpec(repoDir);
    if (asJson) console.log(JSON.stringify(loaded, null, 2));
    else if (!loaded.exists) console.log('No .taksal/spec.md yet. Create one with: taksal spec init "<goal>"');
    else {
      const done = loaded.spec.checklist.filter((c) => c.done).length;
      console.log(`${loaded.spec.title} (${done}/${loaded.spec.checklist.length} done)`);
      if (loaded.spec.goal) console.log(`Goal: ${loaded.spec.goal}`);
      for (const c of loaded.spec.contracts) console.log(`  [contract] ${c}`);
      for (const it of loaded.spec.checklist) console.log(`  [${it.done ? 'x' : ' '}] ${it.id} ${it.text}`);
    }
    process.exit(0);
  }

  if (cmd === 'review') {
    const targetDir = resolve(positionals[1] || process.cwd());
    const failOnHigh = rawArgs.includes('--fail-on-high');
    const { reviewWorktreeDiff } = await import(new URL('../../server/diffReview.ts', import.meta.url).href);
    const report = await reviewWorktreeDiff(targetDir, null, { mode: 'fast' });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`${report.summary} [verdict: ${report.verdict}]`);
      for (const f of report.findings) {
        console.log(`  [${f.severity.toUpperCase()}/${f.category}] ${f.file}:${f.line} — ${f.title}`);
      }
    }
    process.exit(failOnHigh && report.highCount > 0 ? 2 : 0);
  }

  if (cmd === 'eval') {
    const targetDir = resolve(positionals[1] || process.cwd());
    const trials = Math.max(1, Math.min(3, Number(flagValue('--trials') || 1)));
    const saveBaseline = rawArgs.includes('--save-baseline');
    const gate = rawArgs.includes('--gate');
    const { runSessionEvalSuite } = await import(new URL('../../server/evals.ts', import.meta.url).href);
    const report = await runSessionEvalSuite({ trials, repoPath: targetDir, saveBaseline });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const cmp = report.baselineComparison
        ? ` · baseline=${report.baselineComparison.ok ? 'PASS' : 'REGRESSED'}`
        : report.baselineSaved
          ? ' · baseline saved'
          : '';
      console.log(`Taksal Eval: ${report.passed}/${report.total} passed · pass@${report.trials}=${Math.round(report.passAtK * 100)}% · mean $${report.meanCostUsd.toFixed(4)}${cmp}`);
    }
    const failedGate = gate && (report.failed > 0 || !report.pausedAndResumed || (report.baselineComparison && !report.baselineComparison.ok));
    process.exit(failedGate ? 2 : 0);
  }

  if (cmd === 'acp-sessions') {
    const sub = (positionals[1] || 'list').toLowerCase();
    const {
      forkAcpSessionAtTurn,
      listDurableAcpSessions,
      replayAcpSessionHistory,
    } = await import(new URL('../../server/acpSessionStore.ts', import.meta.url).href);

    if (sub === 'list') {
      const limit = Number(getFlagValue('--limit') || 30);
      const sessions = await listDurableAcpSessions({ limit: Number.isFinite(limit) ? limit : 30 });
      print({ count: sessions.length, sessions }, (r) => {
        if (r.sessions.length === 0) {
          console.log('No durable ACP sessions recorded yet (.taksal/acp-sessions.db).');
          return;
        }
        for (const s of r.sessions) {
          const parent = s.parentSessionId ? ` (forked from ${s.parentSessionId} @ turn ${s.forkedFromTurnIndex ?? 0})` : '';
          console.log(`- ${s.id} [${s.agentId}] ${s.status} · ${s.title}${parent}`);
        }
      });
      process.exit(0);
    }

    if (sub === 'replay') {
      const id = positionals[2];
      if (!id) {
        console.error('Usage: taksal acp-sessions replay <sessionId> [--turn <n>] [--json]');
        process.exit(1);
      }
      const rawTurn = getFlagValue('--turn');
      const upToTurnIndex = rawTurn != null ? Number(rawTurn) : undefined;
      const replayed = await replayAcpSessionHistory(id, {
        ...(upToTurnIndex != null && Number.isInteger(upToTurnIndex) ? { upToTurnIndex } : {}),
      });
      if (!replayed.bundle) {
        console.error(`ACP session "${id}" not found in durable store.`);
        process.exit(1);
      }
      print(replayed.bundle, (b) => {
        console.log(`ACP Session ${b.session.id} (${b.session.agentId}) · ${b.turns.length} turn(s) · ${b.totalTokensIn} in / ${b.totalTokensOut} out`);
        for (const t of b.turns) {
          console.log(`  [#${t.turnIndex}] User: ${t.prompt.slice(0, 120)}`);
          console.log(`       Assistant: ${t.assistantText.slice(0, 140)}`);
        }
      });
      process.exit(0);
    }

    if (sub === 'fork') {
      const id = positionals[2];
      if (!id) {
        console.error('Usage: taksal acp-sessions fork <sessionId> [--turn <n>] [--title <title>] [--branch <branch>] [--json]');
        process.exit(1);
      }
      const rawTurn = getFlagValue('--turn');
      const upToTurnIndex = rawTurn != null ? Number(rawTurn) : undefined;
      const forked = await forkAcpSessionAtTurn(id, {
        ...(upToTurnIndex != null && Number.isInteger(upToTurnIndex) ? { upToTurnIndex } : {}),
        ...(getFlagValue('--title') ? { title: getFlagValue('--title') } : {}),
        ...(getFlagValue('--branch') ? { branch: getFlagValue('--branch') } : {}),
      });
      if (!forked) {
        console.error(`ACP session "${id}" not found in durable store.`);
        process.exit(1);
      }
      print(forked, (f) => {
        console.log(`Forked ${f.session.parentSessionId} -> ${f.session.id} (${f.turns.length} turns, upToTurnIndex=${f.session.forkedFromTurnIndex ?? 'latest'})`);
      });
      process.exit(0);
    }

    console.error('Usage: taksal acp-sessions [list | replay <id> | fork <id> --turn <n>] [--json]');
    process.exit(1);
  }

  if (cmd === 'workflows') {
    const targetDir = resolve(positionals[1] || process.cwd());
    const { discoverRepoWorkflowTemplates } = await import(new URL('../../server/workflows.ts', import.meta.url).href);
    const templates = await discoverRepoWorkflowTemplates(targetDir);
    if (asJson) {
      console.log(JSON.stringify(templates, null, 2));
    } else {
      for (const wf of templates) {
        console.log(`- ${wf.slug} [${wf.source}] (${wf.nodes.length} tasks): ${wf.name} — ${wf.description}`);
      }
    }
    process.exit(0);
  }

  if (cmd === 'workflow') {
    const sub = (positionals[1] || '').toLowerCase();
    if (sub !== 'run' || !positionals[2]) {
      console.error('Usage: taksal workflow run <slug> [repoDir] [--dry-run] [--json]');
      process.exit(1);
    }
    const slug = positionals[2];
    const targetDir = resolve(positionals[3] || process.cwd());
    const dryRun = rawArgs.includes('--dry-run');
    const { buildTaskDagPlan, discoverRepoWorkflowTemplates, executeTaskDag } = await import(
      new URL('../../server/workflows.ts', import.meta.url).href,
    );
    const templates = await discoverRepoWorkflowTemplates(targetDir);
    const chosen = templates.find((t) => t.slug === slug);
    if (!chosen) {
      console.error(`Workflow template "${slug}" not found. Run \`taksal workflows\` to list available templates.`);
      process.exit(1);
    }
    const plan = buildTaskDagPlan(chosen.nodes);
    if (dryRun) {
      print({ slug: chosen.slug, name: chosen.name, dryRun: true, plan }, (r) => {
        console.log(`Dry-run DAG "${r.name}" (${r.plan.waves.length} waves, ${r.plan.collisions.length} collisions)`);
        r.plan.waves.forEach((wave, idx) => {
          console.log(`  Wave ${idx + 1}: ${wave.map((n) => `${n.id}(${n.role})`).join(', ')}`);
        });
      });
      process.exit(plan.ok ? 0 : 2);
    }
    const result = await executeTaskDag({
      nodes: chosen.nodes,
      async runTask(node, upstream) {
        const up = Object.keys(upstream);
        return {
          ok: true,
          summary: `[${node.role}] ${node.title}${up.length ? ` (from ${up.join(', ')})` : ''}`,
          tokensUsed: Math.max(100, node.prompt.length),
        };
      },
    });
    print({ slug: chosen.slug, name: chosen.name, dryRun: false, result }, (r) => {
      console.log(r.result.summary);
      for (const o of r.result.outcomes) {
        console.log(`  Wave ${o.waveIndex + 1} [${o.status}] ${o.role}/${o.id}: ${o.summary}`);
      }
    });
    process.exit(result.ok ? 0 : 1);
  }

  if (cmd === 'daemon') {
    const sub = (positionals[1] || 'status').toLowerCase();
    const stateDir = getFlagValue('--state-dir');
    const { startDaemon, stopDaemon, getDaemonStatus, readDaemonLogs } = await import(
      new URL('../../server/daemon.ts', import.meta.url).href,
    );

    if (sub === 'start') {
      const portNum = Number.parseInt(String(port), 10) || 4111;
      const scheduler = rawArgs.includes('--scheduler') || process.env.TAKSAL_SCHEDULER === '1';
      const syncGithub = rawArgs.includes('--sync-github') || process.env.TAKSAL_SCHEDULER_SYNC_GITHUB === '1';
      const intervalSec = Math.max(10, Number(getFlagValue('--interval') ?? '60') || 60);
      const desktopNotify = !rawArgs.includes('--no-notify');
      const result = await startDaemon({
        taksalRoot,
        port: portNum,
        dbPath,
        scheduler,
        syncGithub,
        intervalSec,
        desktopNotify,
        stateDir,
      });
      print(result, (r) => {
        console.log(r.message);
        console.log(`  url: ${r.state.url} · log: ${r.state.logPath}`);
      });
      process.exit(result.ok ? 0 : 1);
    }

    if (sub === 'stop') {
      const result = await stopDaemon({ stateDir });
      print(result, (r) => console.log(r.message));
      process.exit(result.ok ? 0 : 1);
    }

    if (sub === 'logs') {
      const lineCount = Math.max(1, Number(getFlagValue('--lines') ?? '50') || 50);
      const result = readDaemonLogs({ stateDir, lines: lineCount });
      print(result, (r) => {
        if (!r.exists || r.lines.length === 0) {
          console.log(`No daemon logs yet (${r.logPath}).`);
          return;
        }
        console.log(r.lines.join('\n'));
      });
      process.exit(0);
    }

    // Default: status
    const status = await getDaemonStatus({ stateDir, probeHttp: true });
    print(status, (s) => {
      if (!s.running) {
        console.log(
          s.stale
            ? `Taksal daemon is not running (stale pid ${s.state?.pid ?? '?'} — run \`taksal daemon stop\` or \`start\`).`
            : 'Taksal daemon is stopped.',
        );
        return;
      }
      console.log(
        `Taksal daemon running (pid ${s.state?.pid}) on ${s.state?.url} [${s.healthy ? 'healthy' : 'unhealthy'}] · uptime ${s.uptimeSec}s · scheduler=${s.state?.scheduler ? 'on' : 'off'}`,
      );
      console.log(`  log: ${s.logPath}`);
    });
    process.exit(0);
  }

  if (cmd === 'memory') {
    const { loadRepoMemory, addRepoMemoryEntry, removeRepoMemoryEntry } = await import(
      new URL('../../server/memory.ts', import.meta.url).href,
    );
    const sub = (positionals[1] || 'list').toLowerCase();
    const repoDir = process.cwd();
    if (sub === 'add') {
      const title = getFlagValue('--title') || positionals[2] || '';
      const content = positionals.slice(getFlagValue('--title') ? 2 : 3).join(' ').trim();
      const category = getFlagValue('--category') || 'architecture';
      if (!title || !content) {
        console.error('Usage: taksal memory add "<title>" "<content>" [--category architecture|testing|pitfall|style|decision]');
        process.exit(1);
      }
      const res = addRepoMemoryEntry(repoDir, { category, title, content, source: 'cli' });
      print(res, (r) => console.log(`Saved memory ${r.entry.id} [${r.entry.category}]: ${r.entry.title}`));
      process.exit(0);
    }
    if (sub === 'remove' || sub === 'rm') {
      const entryId = positionals[2] || '';
      if (!entryId) {
        console.error('Usage: taksal memory remove <entryId>');
        process.exit(1);
      }
      const res = removeRepoMemoryEntry(repoDir, entryId);
      print(res, (r) => console.log(r.removed ? `Removed ${entryId}.` : `Entry ${entryId} not found.`));
      process.exit(0);
    }
    const entries = loadRepoMemory(repoDir);
    print(entries, (list) => {
      if (!list.length) return console.log('No repo memory entries in .taksal/memory.json.');
      for (const e of list) {
        console.log(`- ${e.id} [${e.category}] ${e.title}: ${e.content}`);
      }
    });
    process.exit(0);
  }

  if (cmd === 'personas') {
    const { discoverRepoPersonas } = await import(new URL('../../server/memory.ts', import.meta.url).href);
    const targetDir = resolve(positionals[1] || process.cwd());
    const personas = discoverRepoPersonas(targetDir);
    print(personas, (list) => {
      for (const p of list) {
        console.log(`- ${p.slug} [${p.source}/${p.role}/${p.recommendedTier}]: ${p.name} — ${p.summary}`);
      }
    });
    process.exit(0);
  }

  if (cmd === 'mcp-config') {
    const mcpUrl = `${baseUrl}/api/apps/taksal/v1/$mcp`;
    const config = {
      mcpServers: {
        taksal: { type: 'http', url: mcpUrl },
        'taksal-stdio': { command: 'npx', args: ['taksal', 'mcp', '--url', baseUrl] },
      },
    };
    if (asJson) {
      console.log(JSON.stringify(config, null, 2));
    } else {
      console.log('# Add Taksal MCP directly to Claude Code:');
      console.log(`claude mcp add --transport http taksal ${mcpUrl}\n`);
      console.log('# Or paste into .mcp.json (Claude Code / Cursor / Codex / Gemini CLI):');
      console.log(JSON.stringify(config, null, 2));
    }
    process.exit(0);
  }


  return false;
}
