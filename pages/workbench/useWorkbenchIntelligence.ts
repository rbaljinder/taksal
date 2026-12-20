/**
 * Modular Workbench Intelligence & Multi-Agent Coordination Hook (`pages/workbench/useWorkbenchIntelligence.ts`).
 *
 * Extracted in Wave 66 to keep `pages/workbench.page.tsx` modular while owning:
 * - Wave 61: Agent Mesh Mailbox, Hotspot Leases & Sequential Merge Queue
 * - Wave 62: Semantic @codebase Index & Symbol Go-to-Definition / Hover
 * - Wave 63: LSP Status & Safe Cross-File Symbol Rename Preview / Apply
 * - Wave 64: Remote SSH / Docker Worktree Runners & Bugbot PR Auto-Fixer
 * - Wave 65: Living Shared Spec (.taksal/spec.md) & Multiplayer Steering Queue
 */
import { useState } from 'react';
import type { ClusterMeshState, LivingSpecUiState } from './ClusterMeshPanel.tsx';
import type { InlineCompletionUi, SymbolDefinitionUi, SymbolRenamePreviewUi } from './CodeOutlineStrip.tsx';
import type { SemanticHitUi, SemanticIndexStatsUi } from './UnifiedSearchView.tsx';

export interface RemoteRunnersUiState {
  readonly runners: readonly {
    readonly name: string;
    readonly host: string;
    readonly user: string;
    readonly port: number;
    readonly remoteWorkdir: string;
  }[];
  readonly dockerInstalled: boolean;
  readonly dockerDaemonReachable: boolean;
  readonly dockerNote: string;
  readonly osSandbox?: {
    readonly platform: string;
    readonly engine: 'sandbox-exec' | 'bwrap' | 'none';
    readonly available: boolean;
    readonly note: string;
  } | null;
  readonly lastMessage?: string | null;
}

export interface SteeringNoteUiItem {
  readonly id: string;
  readonly author: string;
  readonly kind: 'steer' | 'constraint' | 'approval_note';
  readonly body: string;
  readonly consumedAt?: string;
}

export function useWorkbenchIntelligenceState() {
  const [semanticHits, setSemanticHits] = useState<readonly SemanticHitUi[]>([]);
  const [semanticStats, setSemanticStats] = useState<SemanticIndexStatsUi | null>(null);
  const [inspectedSymbol, setInspectedSymbol] = useState<SymbolDefinitionUi | null>(null);
  const [inspectSymbolLoading, setInspectSymbolLoading] = useState(false);
  const [renamePreview, setRenamePreview] = useState<SymbolRenamePreviewUi | null>(null);
  const [inlineCompletion, setInlineCompletion] = useState<InlineCompletionUi | null>(null);
  const [remoteRunnersState, setRemoteRunnersState] = useState<RemoteRunnersUiState | null>(null);
  const [livingSpecState, setLivingSpecState] = useState<LivingSpecUiState | null>(null);
  const [steeringNotesState, setSteeringNotesState] = useState<readonly SteeringNoteUiItem[]>([]);
  const [meshState, setMeshState] = useState<ClusterMeshState>({
    leases: [],
    mailbox: [],
    mergeQueue: [],
    lastMessage: null,
  });

  return {
    semanticHits,
    setSemanticHits,
    semanticStats,
    setSemanticStats,
    inspectedSymbol,
    setInspectedSymbol,
    inspectSymbolLoading,
    setInspectSymbolLoading,
    renamePreview,
    setRenamePreview,
    inlineCompletion,
    setInlineCompletion,
    remoteRunnersState,
    setRemoteRunnersState,
    livingSpecState,
    setLivingSpecState,
    steeringNotesState,
    setSteeringNotesState,
    meshState,
    setMeshState,
  };
}
