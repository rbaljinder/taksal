/**
 * Wave 62 Modular Command (`server/commands/wave62Commands.ts`):
 * - `queryCodeIntelligence`: unified command for Hybrid BM25 + Import-Graph Semantic
 *   Codebase Search (`@codebase`), Go-to-Definition / Hover Symbol Intelligence,
 *   incremental `.taksal/code-index.json` stats, and Optional Docker Worktree Sandbox
 *   probe / execution.
 */
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import {
  buildOrRefreshCodeIndex,
  resolveSymbolDefinition,
  searchCodebaseSemantic,
} from '../codeIndex.ts';
import { probeDockerSandbox, runInDockerSandbox } from '../dockerSandbox.ts';
import { home } from './shared.ts';

export const queryCodeIntelligence = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice([
      'semantic_search',
      'resolve_symbol',
      'index_stats',
      'probe_docker_sandbox',
      'run_docker_sandbox',
    ] as const),
    query: field.text({ max: 320, optional: true }),
    symbol_name: field.text({ max: 140, optional: true }),
    from_file: field.text({ max: 260, optional: true }),
    limit: field.int({ optional: true }),
    command: field.text({ max: 400, optional: true }),
    docker_image: field.text({ max: 128, optional: true }),
    network_mode: field.choice(['none', 'bridge'] as const, { optional: true }),
    dry_run: field.bool({ optional: true }),
  },
  output: shape({
    ok: bool(),
    results_json: text({ max: 40_000 }),
    definitions_json: text({ max: 24_000 }),
    stats_json: text({ max: 4_000 }),
    sandbox_json: text({ max: 16_000 }),
    total: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;

    if (input.action === 'semantic_search') {
      const q = (input.query ?? '').trim();
      if (!q) refuse('query is required for semantic_search.');
      const res = searchCodebaseSemantic(repoPath, q, { limit: input.limit ?? 12 });
      return {
        ok: true,
        results_json: JSON.stringify(res.results),
        definitions_json: '[]',
        stats_json: JSON.stringify(res.stats),
        sandbox_json: 'null',
        total: res.results.length,
        message: `Found ${res.results.length} semantic match(es) across ${res.stats.filesIndexed} indexed files (${res.stats.totalSymbols} symbols, ${res.stats.cachedHits} cached).`,
      };
    }

    if (input.action === 'resolve_symbol') {
      const sym = (input.symbol_name ?? '').trim();
      if (!sym) refuse('symbol_name is required for resolve_symbol.');
      const res = resolveSymbolDefinition(repoPath, sym, input.from_file?.trim() || undefined);
      return {
        ok: true,
        results_json: '[]',
        definitions_json: JSON.stringify(res.definitions),
        stats_json: JSON.stringify(res.stats),
        sandbox_json: 'null',
        total: res.definitions.length,
        message:
          res.definitions.length > 0
            ? `Resolved ${res.definitions.length} definition(s) for ${sym}.`
            : `No symbol definition found for "${sym}".`,
      };
    }

    if (input.action === 'probe_docker_sandbox') {
      const probe = probeDockerSandbox();
      return {
        ok: probe.daemonReachable,
        results_json: '[]',
        definitions_json: '[]',
        stats_json: 'null',
        sandbox_json: JSON.stringify(probe),
        total: probe.daemonReachable ? 1 : 0,
        message: probe.note,
      };
    }

    if (input.action === 'run_docker_sandbox') {
      const cmd = (input.command ?? '').trim();
      if (!cmd) refuse('command is required for run_docker_sandbox.');
      const run = await runInDockerSandbox({
        worktreePath: repoPath,
        command: cmd,
        image: input.docker_image?.trim() || undefined,
        networkMode: input.network_mode ?? 'none',
        dryRun: input.dry_run !== false,
      });
      return {
        ok: run.ok,
        results_json: '[]',
        definitions_json: '[]',
        stats_json: 'null',
        sandbox_json: JSON.stringify(run),
        total: run.ok ? 1 : 0,
        message: run.dryRun
          ? `Prepared Docker sandbox command (${run.image}).`
          : run.ok
            ? `Docker sandbox exited 0 in ${run.durationMs}ms.`
            : `Docker sandbox failed (exit ${run.exitCode}): ${run.stderr.slice(0, 180)}`,
      };
    }

    // Default: index_stats
    const built = buildOrRefreshCodeIndex(repoPath);
    return {
      ok: true,
      results_json: '[]',
      definitions_json: '[]',
      stats_json: JSON.stringify(built.stats),
      sandbox_json: 'null',
      total: built.stats.filesIndexed,
      message: `Indexed ${built.stats.filesIndexed} files, ${built.stats.totalSymbols} symbols, ${built.stats.totalEdges} import edges (${built.stats.durationMs}ms).`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});
