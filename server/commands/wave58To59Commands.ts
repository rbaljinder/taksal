/**
 * Waves 58–59 Modular Commands (`server/commands/wave58To59Commands.ts`):
 * - Wave 59.1: `manageRepoHooks` (`.taksal/hooks.json` programmable lifecycle hooks + presets + dry-run test)
 * - Wave 59.2: `importExternalSetup` (1-click `.cursor/rules`, `CLAUDE.md`, `AGENTS.md` & `~/.claude`/`~/.codex` CLI session importer)
 */
import { existsSync } from 'node:fs';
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
  AGENT_HOOK_EVENTS,
  HOOK_PRESETS,
  loadRepoHooksConfig,
  runRepoLifecycleHooks,
  saveRepoHooksConfig,
  type AgentHookEventName,
  type RepoHookEntry,
} from '../hooks.ts';
import { saveKnowledgeDoc } from '../knowledgeBase.ts';
import {
  discoverExternalRepoRules,
  discoverLocalCliSessions,
  importExternalRepoRules,
  readLocalCliSessionTranscript,
} from '../onboardingImport.ts';
import { home } from './shared.ts';

/** Wave 59.1: Read, save, install presets, remove, or dry-run test `.taksal/hooks.json` lifecycle hooks. */
export const manageRepoHooks = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice(['get', 'save', 'install_preset', 'remove', 'test'] as const),
    hooks_json: field.text({ max: 32_000, optional: true }),
    preset_id: field.text({ max: 80, optional: true }),
    hook_id: field.text({ max: 80, optional: true }),
    event: field.choice(['SessionStart', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop'] as const, { optional: true }),
    tool_name: field.text({ max: 80, optional: true }),
    tool_input_json: field.text({ max: 4000, optional: true }),
  },
  output: shape({
    hooks_json: text({ max: 32_000 }),
    presets_json: text({ max: 16_000 }),
    test_result_json: text({ max: 16_000 }),
    exists_on_disk: bool(),
    file_path: text({ max: 120 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const presetSummaries = HOOK_PRESETS.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      event: p.entry.event,
      matcher: p.entry.matcher ?? '*',
    }));

    if (input.action === 'save') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(input.hooks_json ?? '[]');
      } catch {
        refuse('Invalid hooks JSON payload.');
      }
      const list = Array.isArray(parsed)
        ? (parsed as Partial<RepoHookEntry>[])
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { hooks?: unknown }).hooks)
          ? ((parsed as { hooks: Partial<RepoHookEntry>[] }).hooks)
          : null;
      if (!list) {
        refuse('hooks_json must be a JSON array or { hooks: [...] } object.');
      }
      const saved = saveRepoHooksConfig(repoPath, list);
      return {
        config: saved,
        presets: presetSummaries,
        testResult: null,
        existsOnDisk: true,
        filePath: '.taksal/hooks.json',
        message: `Saved ${saved.hooks.length} lifecycle hook(s) to .taksal/hooks.json.`,
      };
    }

    if (input.action === 'install_preset') {
      const preset = HOOK_PRESETS.find((p) => p.id === input.preset_id);
      if (!preset) {
        refuse(`Unknown hook preset "${input.preset_id ?? ''}".`);
      }
      const current = loadRepoHooksConfig(repoPath).config;
      const filtered = current.hooks.filter((h) => h.id !== preset.entry.id);
      const saved = saveRepoHooksConfig(repoPath, [...filtered, preset.entry]);
      return {
        config: saved,
        presets: presetSummaries,
        testResult: null,
        existsOnDisk: true,
        filePath: '.taksal/hooks.json',
        message: `Installed lifecycle hook preset "${preset.title}" into .taksal/hooks.json.`,
      };
    }

    if (input.action === 'remove') {
      const id = (input.hook_id ?? '').trim();
      if (!id) refuse('hook_id is required.');
      const current = loadRepoHooksConfig(repoPath).config;
      const next = current.hooks.filter((h) => h.id !== id);
      const saved = saveRepoHooksConfig(repoPath, next);
      return {
        config: saved,
        presets: presetSummaries,
        testResult: null,
        existsOnDisk: true,
        filePath: '.taksal/hooks.json',
        message: `Removed hook "${id}" from .taksal/hooks.json.`,
      };
    }

    if (input.action === 'test') {
      const ev: AgentHookEventName = input.event && (AGENT_HOOK_EVENTS as readonly string[]).includes(input.event)
        ? input.event
        : 'PreToolUse';
      let toolInput: Record<string, unknown> = { path: 'package-lock.json', command: 'git status' };
      if (input.tool_input_json?.trim()) {
        try {
          const parsed = JSON.parse(input.tool_input_json) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') toolInput = parsed;
        } catch {
          // keep default sample payload
        }
      }
      const loaded = loadRepoHooksConfig(repoPath);
      const outcome = await runRepoLifecycleHooks(repoPath, {
        event: ev,
        worktreePath: repoPath,
        branch: record.default_branch,
        toolName: input.tool_name?.trim() || 'write_file',
        toolInput,
        dryRun: true,
      });
      return {
        config: loaded.config,
        presets: presetSummaries,
        testResult: outcome,
        existsOnDisk: loaded.existsOnDisk,
        filePath: loaded.filePath,
        message:
          outcome.results.length === 0
            ? `No enabled ${ev} hooks matched "${input.tool_name?.trim() || 'write_file'}".`
            : `Tested ${outcome.results.length} ${ev} hook(s) -> decision: ${outcome.decision}${outcome.reason ? ` (${outcome.reason})` : ''}.`,
      };
    }

    const loaded = loadRepoHooksConfig(repoPath);
    return {
      config: loaded.config,
      presets: presetSummaries,
      testResult: null,
      existsOnDisk: loaded.existsOnDisk,
      filePath: loaded.filePath,
      message: loaded.existsOnDisk
        ? `Loaded ${loaded.config.hooks.length} lifecycle hook(s) from .taksal/hooks.json.`
        : 'No .taksal/hooks.json configured yet — install a preset or add a custom hook.',
    };
  },
  async handle({ prepared }) {
    return {
      hooks_json: JSON.stringify(prepared.config.hooks),
      presets_json: JSON.stringify(prepared.presets),
      test_result_json: JSON.stringify(prepared.testResult ?? {}),
      exists_on_disk: prepared.existsOnDisk,
      file_path: prepared.filePath,
      message: prepared.message,
    };
  },
});

/** Wave 59.2: Scan & import external rules (.cursor/rules, CLAUDE.md, AGENTS.md) and local CLI sessions (~/.claude, ~/.codex). */
export const importExternalSetup = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice(['scan', 'import_rules', 'import_cli_session'] as const),
    target_store: field.choice(['knowledge', 'memory', 'both'] as const, { optional: true }),
    cli_session_path: field.text({ max: 1000, optional: true }),
  },
  output: shape({
    rules_json: text({ max: 16_000 }),
    cli_sessions_json: text({ max: 24_000 }),
    imported_count: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;

    if (input.action === 'import_rules') {
      const res = importExternalRepoRules(repoPath, {
        target: input.target_store ?? 'both',
      });
      return {
        rules: discoverExternalRepoRules(repoPath),
        cliSessions: discoverLocalCliSessions({ limit: 10 }),
        importedCount: res.importedCount,
        message:
          res.importedCount > 0
            ? `Imported ${res.importedCount} rule file(s) (${res.importedPaths.join(', ')}) into Taksal ${res.target}.`
            : 'No external rule files (.cursor/rules, CLAUDE.md, AGENTS.md) found in this repository.',
      };
    }

    if (input.action === 'import_cli_session') {
      const targetFile = (input.cli_session_path ?? '').trim();
      if (!targetFile) {
        refuse('cli_session_path is required.');
      }
      // Security: only allow importing files explicitly discovered under ~/.claude or ~/.codex.
      const discovered = discoverLocalCliSessions({ limit: 25 });
      const matched = discovered.find((s) => s.filePath === targetFile);
      if (!matched || !existsSync(matched.filePath)) {
        refuse('Selected CLI session file was not found in discovered ~/.claude or ~/.codex sessions.');
      }
      const parsed = readLocalCliSessionTranscript(matched.filePath, 24);
      const docName = `cli-session-${matched.tool}-${Date.now().toString(36)}.md`;
      saveKnowledgeDoc(repoPath, {
        filename: docName,
        textContent: parsed.markdownSummary,
      });
      return {
        rules: discoverExternalRepoRules(repoPath),
        cliSessions: discovered,
        importedCount: 1,
        message: `Imported ${matched.tool} session "${parsed.title}" (${parsed.messages.length} turns) into Workspace Knowledge Base (.taksal/knowledge/${docName}).`,
      };
    }

    const rules = discoverExternalRepoRules(repoPath);
    const cliSessions = discoverLocalCliSessions({ limit: 10 });
    return {
      rules,
      cliSessions,
      importedCount: 0,
      message: `Discovered ${rules.length} external rule file(s) and ${cliSessions.length} local CLI session(s).`,
    };
  },
  async handle({ prepared }) {
    return {
      rules_json: JSON.stringify(prepared.rules),
      cli_sessions_json: JSON.stringify(prepared.cliSessions),
      imported_count: prepared.importedCount,
      message: prepared.message,
    };
  },
});
