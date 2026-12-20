/**
 * Workbench Panel, Inspection & Telemetry UI State (`pages/workbench/useWorkbenchPanelState.ts`).
 *
 * Extracted cleanly in Wave 117 from `pages/workbench.page.tsx` so complex multi-line
 * TypeScript state declarations for commit history, blame, AI diff review, checkpoints,
 * doctor, GitHub workflow dispatches, context packs, DB hooks, and discovered ports stay
 * cleanly organized outside the main page shell.
 */
import { useState } from 'react';
import type { AcpTurnSummaryView, WorktreeCheckpointView } from './CheckpointsModal.tsx';
import type { EnvironmentDoctorViewReport } from './EnvironmentDoctorModal.tsx';
import type { ExternalMcpProbeView, SessionEvalReportView } from './ContextSkillsModal.tsx';
import type { ParsedTerminalLocation } from './TerminalPanel.tsx';
import type { VisualDiffStatusView } from './VerifyDrawerPanel.tsx';

export interface WorkflowTemplateSummary {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'builtin' | 'repo';
  readonly nodes: readonly { readonly id: string; readonly title: string; readonly role: string }[];
}

export const DEFAULT_WORKFLOW_TEMPLATES: readonly WorkflowTemplateSummary[] = [
  {
    slug: 'fix-ci-and-pr',
    name: 'Fix CI & Open PR',
    description: 'Diagnose failing CI logs, apply minimal fix in worktree, run tests, and review diff.',
    source: 'builtin',
    nodes: [
      { id: 'triage', title: 'Triage CI logs', role: 'researcher' },
      { id: 'patch', title: 'Implement minimal fix', role: 'coder' },
      { id: 'audit', title: 'Grounded Pre-PR Review', role: 'reviewer' },
    ],
  },
  {
    slug: 'feature-parallel-swarm',
    name: 'Feature Spec → Parallel Code & Review',
    description: 'Research first, run parallel backend + UI coders on disjoint files, then run unified review.',
    source: 'builtin',
    nodes: [
      { id: 'spec', title: 'Map architecture', role: 'researcher' },
      { id: 'backend', title: 'Server logic & tests', role: 'coder' },
      { id: 'frontend', title: 'UI & E2E polish', role: 'coder' },
      { id: 'review', title: 'Cross-cutting review', role: 'reviewer' },
    ],
  },
];

export interface AiDiffReviewSnapshot {
  readonly summary: string;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly lowCount: number;
  readonly findings: readonly {
    readonly file: string;
    readonly line: number;
    readonly severity: 'high' | 'medium' | 'low';
    readonly category: string;
    readonly title: string;
    readonly detail: string;
    readonly suggestedFix: string;
  }[];
}

export function useWorkbenchPanelState() {
  const [visualDiffStatus, setVisualDiffStatus] = useState<VisualDiffStatusView | null>(null);
  const [workflowTemplates, setWorkflowTemplates] = useState<readonly WorkflowTemplateSummary[]>(
    DEFAULT_WORKFLOW_TEMPLATES,
  );
  const [bulkSessionMode, setBulkSessionMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<number[]>([]);
  const [bulkFileMode, setBulkFileMode] = useState(false);
  const [selectedFileKeys, setSelectedFileKeys] = useState<string[]>([]);
  const [commitHistoryOpen, setCommitHistoryOpen] = useState(false);
  const [commitHistoryLoading, setCommitHistoryLoading] = useState(false);
  const [commitHistoryList, setCommitHistoryList] = useState<
    readonly {
      readonly sha: string;
      readonly shortSha: string;
      readonly subject: string;
      readonly author: string;
      readonly relativeDate: string;
    }[]
  >([]);
  const [selectedCommitDiff, setSelectedCommitDiff] = useState<{
    readonly sha: string;
    readonly subject: string;
    readonly stat: string;
    readonly patch: string;
  } | null>(null);
  const [blameOpen, setBlameOpen] = useState(false);
  const [blameLoading, setBlameLoading] = useState(false);
  const [blameLines, setBlameLines] = useState<
    readonly { readonly line: number; readonly shortSha: string; readonly author: string; readonly date: string; readonly summary: string }[]
  >([]);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [expandedHunksByFile, setExpandedHunksByFile] = useState<Record<string, boolean>>({});
  const [patchPasteText, setPatchPasteText] = useState('');
  const [patchCheckNote, setPatchCheckNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [interruptedStepBySession, setInterruptedStepBySession] = useState<
    Record<
      number,
      {
        readonly prompt: string;
        readonly stepNumber: number;
        readonly lastTool: string | null;
        readonly reason: string;
      } | null
    >
  >({});
  const [aiReviewByWs, setAiReviewByWs] = useState<Record<number, AiDiffReviewSnapshot>>({});
  const [runningAiReview, setRunningAiReview] = useState(false);
  const [externalMcpProbes, setExternalMcpProbes] = useState<readonly ExternalMcpProbeView[] | null>(null);
  const [probingMcp, setProbingMcp] = useState(false);
  const [evalReport, setEvalReport] = useState<SessionEvalReportView | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const [checkpointsList, setCheckpointsList] = useState<readonly WorktreeCheckpointView[]>([]);
  const [acpTurnsList, setAcpTurnsList] = useState<readonly AcpTurnSummaryView[]>([]);
  const [checkpointsLoading, setCheckpointsLoading] = useState(false);
  const [rewindingCheckpointId, setRewindingCheckpointId] = useState<string | null>(null);
  const [termCwdByWs, setTermCwdByWs] = useState<Record<number, string>>({});
  const [termLocationsByWs, setTermLocationsByWs] = useState<Record<number, readonly ParsedTerminalLocation[]>>({});
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [doctorLoading, setDoctorLoading] = useState(false);
  const [signingInTarget, setSigningInTarget] = useState<string | null>(null);
  const [doctorReport, setDoctorReport] = useState<EnvironmentDoctorViewReport | null>(null);
  const [stagedFilesByWs, setStagedFilesByWs] = useState<Record<number, readonly string[]>>({});
  const [stashCountByWs, setStashCountByWs] = useState<Record<number, number>>({});
  const [autoWatchDiff, setAutoWatchDiff] = useState(false);
  const [externalDiskChangePending, setExternalDiskChangePending] = useState(false);
  const [chatMoreOpen, setChatMoreOpen] = useState(false);
  const [diffMoreOpen, setDiffMoreOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [workflowDispatches, setWorkflowDispatches] = useState<
    readonly {
      readonly file: string;
      readonly name: string;
      readonly source: string;
      readonly inputs: readonly {
        readonly name: string;
        readonly description: string;
        readonly defaultValue: string;
        readonly type: string;
      }[];
    }[]
  >([]);
  const [activeActionArtifacts, setActiveActionArtifacts] = useState<
    readonly {
      readonly id: number;
      readonly name: string;
      readonly sizeBytes: number;
      readonly expired: boolean;
      readonly downloadUrl: string;
    }[]
  >([]);
  const [discoveredContextPacks, setDiscoveredContextPacks] = useState<
    readonly {
      readonly slug: string;
      readonly name: string;
      readonly description: string;
      readonly files: readonly string[];
      readonly filePath: string;
    }[]
  >([]);
  const [discoveredDbHooks, setDiscoveredDbHooks] = useState<
    readonly {
      readonly workspaceId: number;
      readonly repoAlias: string;
      readonly name: string;
      readonly kind: string;
      readonly command: string;
      readonly source: string;
    }[]
  >([]);
  const [discoveredPorts, setDiscoveredPorts] = useState<
    readonly {
      readonly port: number;
      readonly pid: number | null;
      readonly processName: string;
      readonly previewUrl: string;
    }[]
  >([]);
  const [procTelemetry, setProcTelemetry] = useState<
    Record<number, { readonly pid: number; readonly cpuPct: number; readonly memMb: number }>
  >({});
  const [zenMode, setZenMode] = useState(false);
  const [zenSavedLayout, setZenSavedLayout] = useState<{
    readonly sidebarMode: 'wide' | 'thin' | 'hidden';
    readonly filesRailOpen: boolean;
    readonly bottomCollapsed: boolean;
  } | null>(null);

  return {
    visualDiffStatus, setVisualDiffStatus,
    workflowTemplates, setWorkflowTemplates,
    bulkSessionMode, setBulkSessionMode,
    selectedSessionIds, setSelectedSessionIds,
    bulkFileMode, setBulkFileMode,
    selectedFileKeys, setSelectedFileKeys,
    commitHistoryOpen, setCommitHistoryOpen,
    commitHistoryLoading, setCommitHistoryLoading,
    commitHistoryList, setCommitHistoryList,
    selectedCommitDiff, setSelectedCommitDiff,
    blameOpen, setBlameOpen,
    blameLoading, setBlameLoading,
    blameLines, setBlameLines,
    terminalRunning, setTerminalRunning,
    expandedHunksByFile, setExpandedHunksByFile,
    patchPasteText, setPatchPasteText,
    patchCheckNote, setPatchCheckNote,
    interruptedStepBySession, setInterruptedStepBySession,
    aiReviewByWs, setAiReviewByWs,
    runningAiReview, setRunningAiReview,
    externalMcpProbes, setExternalMcpProbes,
    probingMcp, setProbingMcp,
    evalReport, setEvalReport,
    runningEval, setRunningEval,
    checkpointsOpen, setCheckpointsOpen,
    checkpointsList, setCheckpointsList,
    acpTurnsList, setAcpTurnsList,
    checkpointsLoading, setCheckpointsLoading,
    rewindingCheckpointId, setRewindingCheckpointId,
    termCwdByWs, setTermCwdByWs,
    termLocationsByWs, setTermLocationsByWs,
    doctorOpen, setDoctorOpen,
    doctorLoading, setDoctorLoading,
    signingInTarget, setSigningInTarget,
    doctorReport, setDoctorReport,
    stagedFilesByWs, setStagedFilesByWs,
    stashCountByWs, setStashCountByWs,
    autoWatchDiff, setAutoWatchDiff,
    externalDiskChangePending, setExternalDiskChangePending,
    chatMoreOpen, setChatMoreOpen,
    diffMoreOpen, setDiffMoreOpen,
    shortcutsOpen, setShortcutsOpen,
    workflowDispatches, setWorkflowDispatches,
    activeActionArtifacts, setActiveActionArtifacts,
    discoveredContextPacks, setDiscoveredContextPacks,
    discoveredDbHooks, setDiscoveredDbHooks,
    discoveredPorts, setDiscoveredPorts,
    procTelemetry, setProcTelemetry,
    zenMode, setZenMode,
    zenSavedLayout, setZenSavedLayout,
  };
}
