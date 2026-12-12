/**
 * Modular Code Intelligence & Search Actions Hook (`pages/workbench/useWorkbenchCodeIntelActions.ts`).
 *
 * Extracted in Wave 68 out of `pages/workbench.page.tsx`:
 * - Multi-repo Ripgrep search, Unified History search, and Semantic BM25 + Import-Graph search
 * - Inline Go-to-Definition / Symbol Hover resolution
 * - Cross-file Word-Boundary-Safe Symbol Rename Preview & Apply
 * - Fast-Tier Inline Tab Completion suggestions
 */
import type { Dispatch, SetStateAction } from 'react';
import { shortRepoLabel } from '../workbenchHelpers.ts';
import type { InlineCompletionUi, SymbolDefinitionUi, SymbolRenamePreviewUi } from './CodeOutlineStrip.tsx';
import type { SearchScopeMode, SemanticHitUi, SemanticIndexStatsUi } from './UnifiedSearchView.tsx';
import type { LoadedFileState, SearchHit } from './uiPrimitives.tsx';

export interface HistorySearchHitUi {
  readonly kind: string;
  readonly id: number;
  readonly sessionId: number | null;
  readonly title: string;
  readonly snippet: string;
  readonly createdAt: string;
}

export interface SearchMetaUi {
  readonly total: number;
  readonly truncated: boolean;
  readonly label: string;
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

export interface UseWorkbenchCodeIntelActionsOptions {
  readonly activeSessionId: number | undefined;
  readonly focusedRepoId: number | undefined;
  readonly fallbackRepoId: number | undefined;
  readonly focusedWorkspaceId: number | undefined;
  readonly loadedFile: LoadedFileState | null;
  readonly draftFileContent: string;
  readonly searchScope: SearchScopeMode;
  readonly searchRegex: boolean;
  readonly searchCaseSensitive: boolean;
  readonly searchGlob: string;
  readonly notify: (tone: 'good' | 'bad' | 'info', text: string) => void;
  readonly loadWorkspaceFile: (workspaceId: number, filePath: string) => Promise<void>;
  readonly setSearchLoading: Dispatch<SetStateAction<boolean>>;
  readonly setSearchHits: Dispatch<SetStateAction<readonly SearchHit[]>>;
  readonly setHistoryHits: Dispatch<SetStateAction<readonly HistorySearchHitUi[]>>;
  readonly setSemanticHits: Dispatch<SetStateAction<readonly SemanticHitUi[]>>;
  readonly setSemanticStats: Dispatch<SetStateAction<SemanticIndexStatsUi | null>>;
  readonly setSearchMeta: Dispatch<SetStateAction<SearchMetaUi | null>>;
  readonly setInspectedSymbol: Dispatch<SetStateAction<SymbolDefinitionUi | null>>;
  readonly setInspectSymbolLoading: Dispatch<SetStateAction<boolean>>;
  readonly setRenamePreview: Dispatch<SetStateAction<SymbolRenamePreviewUi | null>>;
  readonly setInlineCompletion: Dispatch<SetStateAction<InlineCompletionUi | null>>;
  readonly cmdQueryCodeIntelligence: CommandRunner<
    { id: number },
    {
      action: string;
      query?: string;
      limit?: number;
      symbol_name?: string;
      from_file?: string;
    },
    {
      readonly results_json: string;
      readonly stats_json: string;
      readonly definitions_json: string;
      readonly total: number;
    }
  >;
  readonly cmdSearchUnifiedHistory: CommandRunner<
    { id: number },
    { query: string; limit: number },
    { readonly hits_json: string; readonly total: number }
  >;
  readonly cmdSearchSessionWorkspaces: CommandRunner<
    { id: number },
    {
      query: string;
      max_hits: number;
      regex?: boolean;
      case_sensitive?: boolean;
      glob?: string;
      scope?: string;
    },
    {
      readonly hits: readonly {
        readonly workspace_id: number;
        readonly repository_id: number;
        readonly repo_alias: string;
        readonly attached: boolean;
        readonly path: string;
        readonly line: number;
        readonly column: number;
        readonly preview: string;
      }[];
      readonly total_matches: number;
      readonly truncated: boolean;
      readonly repos_searched: number;
      readonly engine: string;
    }
  >;
  readonly cmdManageLspIntelligence: CommandRunner<
    { id: number },
    {
      action: string;
      symbol_name?: string;
      new_name?: string;
      file_path?: string;
      content?: string;
      cursor_offset?: number;
    },
    {
      readonly rename_json: string;
      readonly completion_json: string;
      readonly message: string;
    }
  >;
}

export function useWorkbenchCodeIntelActions(opts: UseWorkbenchCodeIntelActionsOptions) {
  const resolveRepoId = () => opts.focusedRepoId ?? opts.fallbackRepoId;

  async function handleSearchCode(rawQuery: string, overrideScope?: SearchScopeMode) {
    const q = rawQuery.trim();
    if (!q || !opts.activeSessionId) return;
    const effectiveScope = overrideScope ?? opts.searchScope;
    opts.setSearchLoading(true);
    try {
      if (effectiveScope === 'semantic') {
        const repoId = resolveRepoId();
        if (!repoId) {
          opts.notify('bad', 'No repository selected for semantic codebase search.');
          return;
        }
        const outcome = await opts.cmdQueryCodeIntelligence.run(
          { id: repoId },
          { action: 'semantic_search', query: q, limit: 15 },
        );
        if (outcome.status === 'applied' && outcome.output) {
          try {
            opts.setSemanticHits(JSON.parse(outcome.output.results_json) as readonly SemanticHitUi[]);
          } catch {
            opts.setSemanticHits([]);
          }
          try {
            opts.setSemanticStats(JSON.parse(outcome.output.stats_json) as SemanticIndexStatsUi);
          } catch {
            opts.setSemanticStats(null);
          }
          opts.setSearchMeta({
            total: outcome.output.total,
            truncated: false,
            label: 'semantic index (BM25 + symbols + import graph)',
          });
        } else if (outcome.status === 'refused') {
          opts.notify('bad', outcome.message || 'Semantic search refused.');
        }
        return;
      }

      if (effectiveScope === 'history') {
        const outcome = await opts.cmdSearchUnifiedHistory.run(
          { id: opts.activeSessionId },
          { query: q, limit: 40 },
        );
        if (outcome.status === 'applied' && outcome.output) {
          try {
            opts.setHistoryHits(JSON.parse(outcome.output.hits_json) as readonly HistorySearchHitUi[]);
          } catch {
            opts.setHistoryHits([]);
          }
          opts.setSearchMeta({
            total: outcome.output.total,
            truncated: outcome.output.total > 40,
            label: 'unified history (sessions, transcripts, comments, terminals, connectors)',
          });
        } else if (outcome.status === 'refused') {
          opts.notify('bad', outcome.message || 'History search refused.');
        }
        return;
      }

      const inputPayload: {
        query: string;
        max_hits: number;
        regex?: boolean;
        case_sensitive?: boolean;
        glob?: string;
        scope?: string;
      } = {
        query: q,
        max_hits: 90,
        scope: effectiveScope,
      };
      if (opts.searchRegex) inputPayload.regex = true;
      if (opts.searchCaseSensitive) inputPayload.case_sensitive = true;
      if (opts.searchGlob.trim()) inputPayload.glob = opts.searchGlob.trim();

      const outcome = await opts.cmdSearchSessionWorkspaces.run({ id: opts.activeSessionId }, inputPayload);
      if (outcome.status === 'applied' && outcome.output) {
        opts.setSearchHits(
          outcome.output.hits.map((h) => ({
            workspaceId: h.workspace_id,
            repositoryId: h.repository_id,
            repoAlias: shortRepoLabel(h.repo_alias),
            attached: h.attached,
            path: h.path,
            line: h.line,
            column: h.column,
            preview: h.preview,
          })),
        );
        opts.setSearchMeta({
          total: outcome.output.total_matches,
          truncated: outcome.output.truncated,
          label: `${outcome.output.repos_searched} ${effectiveScope === 'all_registered' ? 'registered' : 'attached'} repo(s) via ${outcome.output.engine}`,
        });
      } else if (outcome.status === 'refused') {
        opts.notify('bad', outcome.message || 'Search refused.');
      }
    } catch (err) {
      opts.notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      opts.setSearchLoading(false);
    }
  }

  async function handleInspectSymbolDefinition(symbolName: string) {
    const repoId = resolveRepoId();
    if (!repoId || !symbolName.trim()) return;
    opts.setInspectSymbolLoading(true);
    try {
      const outcome = await opts.cmdQueryCodeIntelligence.run(
        { id: repoId },
        {
          action: 'resolve_symbol',
          symbol_name: symbolName.trim(),
          ...(opts.loadedFile?.path ? { from_file: opts.loadedFile.path } : {}),
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const defs = JSON.parse(outcome.output.definitions_json) as readonly SymbolDefinitionUi[];
        if (defs.length > 0) {
          opts.setInspectedSymbol(defs[0]!);
        } else {
          opts.setInspectedSymbol(null);
          opts.notify('info', `No indexed definition found for ${symbolName}; try Find Refs.`);
        }
      }
    } catch (err) {
      opts.notify('bad', err instanceof Error ? err.message : String(err));
    } finally {
      opts.setInspectSymbolLoading(false);
    }
  }

  async function handleSymbolRename(oldName: string, newName: string, apply: boolean) {
    const repoId = resolveRepoId();
    if (!repoId) return;
    try {
      const outcome = await opts.cmdManageLspIntelligence.run(
        { id: repoId },
        {
          action: apply ? 'rename_apply' : 'rename_preview',
          symbol_name: oldName,
          new_name: newName,
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const parsed = JSON.parse(outcome.output.rename_json) as SymbolRenamePreviewUi;
        opts.setRenamePreview(apply ? null : parsed);
        opts.notify('good', outcome.output.message);
        if (apply && opts.focusedWorkspaceId && opts.loadedFile?.path) {
          opts.setInspectedSymbol(null);
          void opts.loadWorkspaceFile(opts.focusedWorkspaceId, opts.loadedFile.path);
        }
      } else if (outcome.status === 'refused') {
        opts.notify('bad', outcome.message || 'Symbol rename refused.');
      }
    } catch (err) {
      opts.notify('bad', err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRequestInlineComplete(callOpts?: { readonly silent?: boolean }) {
    const repoId = resolveRepoId();
    if (!repoId || !opts.loadedFile) return;
    const text = opts.draftFileContent;
    if (!text.trim()) {
      opts.setInlineCompletion(null);
      return;
    }
    try {
      const outcome = await opts.cmdManageLspIntelligence.run(
        { id: repoId },
        {
          action: 'inline_complete',
          file_path: opts.loadedFile.path,
          content: text.slice(-30_000),
          cursor_offset: Math.min(text.length, 30_000),
        },
      );
      if (outcome.status === 'applied' && outcome.output) {
        const parsed = JSON.parse(outcome.output.completion_json) as InlineCompletionUi & { ok?: boolean };
        if (parsed?.ok && parsed.insertText) {
          opts.setInlineCompletion({ insertText: parsed.insertText, label: parsed.label, source: parsed.source });
        } else {
          opts.setInlineCompletion(null);
          if (!callOpts?.silent) {
            opts.notify('info', 'No inline completion available at the end of the current draft.');
          }
        }
      }
    } catch (err) {
      if (!callOpts?.silent) {
        opts.notify('bad', err instanceof Error ? err.message : String(err));
      }
    }
  }

  return {
    handleSearchCode,
    handleInspectSymbolDefinition,
    handleSymbolRename,
    handleRequestInlineComplete,
  };
}
