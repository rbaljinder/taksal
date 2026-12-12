/**
 * Wave 63 Modular Command (`server/commands/wave63Commands.ts`):
 * - `manageLspIntelligence`: unified command for LSP server detection, hover intelligence,
 *   safe cross-file symbol rename preview/apply, and fast-tier inline Tab completion.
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
import { suggestInlineTabCompletion } from '../inlineComplete.ts';
import {
  computeSafeSymbolRenamePreview,
  detectInstalledLspServers,
  resolveHoverIntelligence,
} from '../lspClient.ts';
import { home } from './shared.ts';

export const manageLspIntelligence = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice([
      'status',
      'hover',
      'rename_preview',
      'rename_apply',
      'inline_complete',
    ] as const),
    symbol_name: field.text({ max: 140, optional: true }),
    new_name: field.text({ max: 140, optional: true }),
    file_path: field.text({ max: 260, optional: true }),
    content: field.text({ max: 32_000, optional: true }),
    cursor_offset: field.int({ optional: true }),
  },
  output: shape({
    ok: bool(),
    servers_json: text({ max: 8_000 }),
    hover_json: text({ max: 8_000 }),
    rename_json: text({ max: 32_000 }),
    completion_json: text({ max: 4_000 }),
    count: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;

    if (input.action === 'hover') {
      const sym = (input.symbol_name ?? '').trim();
      if (!sym) refuse('symbol_name is required for hover.');
      const hover = resolveHoverIntelligence(repoPath, sym, input.file_path?.trim() || undefined);
      return {
        ok: hover.ok,
        servers_json: '[]',
        hover_json: JSON.stringify(hover),
        rename_json: 'null',
        completion_json: 'null',
        count: hover.ok ? 1 : 0,
        message: hover.ok
          ? `Hover resolved for ${hover.symbol} (${hover.source}).`
          : `No symbol hover info found for "${sym}".`,
      };
    }

    if (input.action === 'rename_preview' || input.action === 'rename_apply') {
      const oldName = (input.symbol_name ?? '').trim();
      const newName = (input.new_name ?? '').trim();
      if (!oldName || !newName) refuse('symbol_name and new_name are required for rename.');
      try {
        const preview = computeSafeSymbolRenamePreview(repoPath, oldName, newName, {
          apply: input.action === 'rename_apply',
        });
        return {
          ok: true,
          servers_json: '[]',
          hover_json: 'null',
          rename_json: JSON.stringify(preview),
          completion_json: 'null',
          count: preview.totalOccurrences,
          message: preview.applied
            ? `Renamed ${oldName} → ${newName} across ${preview.filesAffected} file(s) (${preview.totalOccurrences} occurrence(s)).`
            : `Preview: ${oldName} → ${newName} touches ${preview.filesAffected} file(s) (${preview.totalOccurrences} occurrence(s)).`,
        };
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    }

    if (input.action === 'inline_complete') {
      const fp = (input.file_path ?? 'index.ts').trim();
      const content = input.content ?? '';
      const cursor = Number(input.cursor_offset ?? content.length);
      const suggestion = suggestInlineTabCompletion({
        repoRoot: repoPath,
        filePath: fp,
        content,
        cursorOffset: cursor,
      });
      return {
        ok: suggestion.ok,
        servers_json: '[]',
        hover_json: 'null',
        rename_json: 'null',
        completion_json: JSON.stringify(suggestion),
        count: suggestion.ok ? 1 : 0,
        message: suggestion.label,
      };
    }

    // Default: status
    const servers = detectInstalledLspServers(repoPath);
    const installedCount = servers.filter((s) => s.installed).length;
    return {
      ok: true,
      servers_json: JSON.stringify(servers),
      hover_json: 'null',
      rename_json: 'null',
      completion_json: 'null',
      count: installedCount,
      message:
        installedCount > 0
          ? `Detected ${installedCount} installed LSP server(s): ${servers.filter((s) => s.installed).map((s) => s.command).join(', ')}.`
          : 'No host LSP binaries on PATH; active hybrid code-index fallback ready.',
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});
