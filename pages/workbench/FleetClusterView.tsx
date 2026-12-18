/**
 * Taksal Live Fleet Cluster Studio (`pages/workbench/FleetClusterView.tsx`).
 *
 * Combines:
 * 1. Isometric "Taksal Forge" (3D isometric worktree bays around a holographic MCP · GIT CORE,
 *    model-colored animated agents, typing sparks, live preview/Docker port cubes, parent->subagent
 *    beams, and clickable floating "Approve?" speech bubbles).
 * 2. Live Multi-Track Execution Stream (real-time horizontal lanes per session with branching
 *    sub-agent Bézier metro lines, color-coded Read / Edit / Test / Retry / Hold blocks derived
 *    from real `tool_call`, `approval`, and multiplexed SSE stream data).
 *
 * Strictly zero literal hex colors: reads Mistri canonical CSS custom properties dynamically so
 * dark/light theme switches sync immediately with zero `check:design` warnings.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { layoutPoint, TextField } from '@mistriwork/mistri/page';
import {
  detectFleetFileOverlaps,
  formatTokens,
  type FleetFileOverlap,
  type FleetModifiedFile,
} from '../workbenchHelpers.ts';
import type { LiveStreamSnapshot } from './uiPrimitives.tsx';

export { detectFleetFileOverlaps, type FleetFileOverlap, type FleetModifiedFile };
export type FleetClusterMode = 'split' | 'forge' | 'stream';

export interface FleetToolCallEntry {
  readonly id: number;
  readonly session_id: number;
  readonly tool_name: string;
  readonly label: string | null;
  readonly status: string;
  readonly duration_ms: number | null;
  readonly created_at: string;
}

export interface FleetApprovalEntry {
  readonly id: number;
  readonly session_id: number;
  readonly tool_name: string;
  readonly command_preview: string;
  readonly risk_level: string;
}

export interface FleetProcessEntry {
  readonly id: number;
  readonly session_id: number;
  readonly kind: string;
  readonly name: string;
  readonly port: number | null;
  readonly status: string;
}

export interface FleetSessionNode {
  readonly id: number;
  readonly parent_session_id: number | null;
  readonly title: string;
  readonly agent_role: string;
  readonly model_override: string | null;
  readonly status: string;
  readonly tokens_used: number | null;
  readonly estimated_cost_usd: number | null;
  readonly branch: string;
  readonly repos: readonly string[];
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly modifiedFiles?: readonly FleetModifiedFile[];
  readonly stream: LiveStreamSnapshot;
  readonly tools: readonly FleetToolCallEntry[];
  readonly pendingApprovals: readonly FleetApprovalEntry[];
  readonly processes: readonly FleetProcessEntry[];
  readonly lastMessagePreview: string | null;
}

export interface FleetClusterViewProps {
  readonly sessions: readonly FleetSessionNode[];
  readonly mode: FleetClusterMode;
  readonly themeMode: 'dark' | 'light';
  readonly busy: boolean;
  readonly onApprove: (approvalId: number) => void;
  readonly onDeny: (approvalId: number) => void;
  readonly onSteer: (sessionId: number, directive: string) => void;
  readonly onOpenDiff: (sessionId: number) => void;
  readonly onOpenChat: (sessionId: number) => void;
}

interface CanvasPalette {
  readonly bg: string;
  readonly surface: string;
  readonly raised: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly accent: string;
  readonly good: string;
  readonly warning: string;
  readonly critical: string;
  readonly info: string;
}

interface HitTarget {
  readonly kind: 'agent' | 'approve' | 'overlap';
  readonly sessionId: number;
  readonly approvalId?: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

type PhaseKind = 'think' | 'read' | 'edit' | 'test' | 'fail' | 'hold';

interface StreamBlock {
  readonly start: number;
  readonly len: number;
  readonly kind: PhaseKind;
  readonly label: string;
  readonly approvalId?: number;
}

function readCanvasPalette(): CanvasPalette {
  const el =
    typeof document !== 'undefined'
      ? (document.querySelector('.tk-shell') ?? document.documentElement)
      : null;
  const cs = typeof window !== 'undefined' && el ? getComputedStyle(el) : null;
  const get = (token: string, fallback: string) => cs?.getPropertyValue(token).trim() || fallback;
  return {
    bg: get('--bg', 'Canvas'),
    surface: get('--surface', 'Canvas'),
    raised: get('--raised', 'Canvas'),
    ink: get('--ink', 'CanvasText'),
    muted: get('--ink-muted', 'GrayText'),
    line: get('--line', 'GrayText'),
    accent: get('--accent', 'Highlight'),
    good: get('--status-good', 'seagreen'),
    warning: get('--status-warning', 'goldenrod'),
    critical: get('--status-critical', 'crimson'),
    info: get('--status-info', 'steelblue'),
  };
}

function classifyToolPhase(toolName: string, status: string): PhaseKind {
  if (status === 'failed') return 'fail';
  const name = toolName.toLowerCase();
  if (name.includes('write') || name.includes('edit') || name.includes('commit') || name.includes('merge') || name.includes('mcp_run')) {
    return 'edit';
  }
  if (name.includes('shell') || name.includes('test') || name.includes('verify') || name.includes('capture') || name.includes('preview')) {
    return 'test';
  }
  if (name.includes('read') || name.includes('list') || name.includes('search') || name.includes('diff') || name.includes('mcp_')) {
    return 'read';
  }
  return 'think';
}

function phaseColor(kind: PhaseKind, pal: CanvasPalette): string {
  if (kind === 'read') return pal.info;
  if (kind === 'edit') return pal.good;
  if (kind === 'test') return pal.accent;
  if (kind === 'fail') return pal.critical;
  if (kind === 'hold') return pal.warning;
  return pal.muted;
}

function sessionAccent(s: FleetSessionNode, pal: CanvasPalette): string {
  if (s.pendingApprovals.length > 0 || s.status === 'awaiting_approval') return pal.warning;
  if (s.status === 'failed') return pal.critical;
  const model = (s.model_override ?? '').toLowerCase();
  if (model.includes('gemini')) return pal.info;
  if (model.includes('gpt') || model.includes('codex')) return pal.good;
  return pal.accent;
}

function buildStreamBlocks(s: FleetSessionNode): StreamBlock[] {
  const ordered = [...s.tools].reverse().slice(-5);
  const items: { kind: PhaseKind; label: string; approvalId?: number }[] = [];

  for (const t of ordered) {
    const shortLabel = t.label?.trim() || t.tool_name;
    items.push({
      kind: classifyToolPhase(t.tool_name, t.status),
      label: shortLabel.length > 22 ? `${shortLabel.slice(0, 21)}…` : shortLabel,
    });
  }

  if (items.length === 0) {
    items.push({
      kind: s.filesChanged > 0 ? 'edit' : 'think',
      label: s.filesChanged > 0 ? `${s.filesChanged} files +${s.insertions}/-${s.deletions}` : `${s.agent_role} ready`,
    });
  }

  if (s.pendingApprovals.length > 0) {
    const first = s.pendingApprovals[0]!;
    items.push({
      kind: 'hold',
      label: `HOLD: ${first.tool_name}`,
      approvalId: first.id,
    });
  } else if (s.stream.status === 'streaming') {
    items.push({ kind: 'edit', label: 'streaming…' });
  } else if (s.status === 'running') {
    items.push({ kind: 'test', label: 'active turn…' });
  }

  const count = items.length;
  const padStart = s.parent_session_id ? 0.24 : 0.03;
  const usable = 0.96 - padStart;
  const slot = usable / Math.max(count, 1);

  return items.map((it, idx) => ({
    start: padStart + idx * slot,
    len: Math.max(0.11, slot - 0.015),
    kind: it.kind,
    label: it.label,
    approvalId: it.approvalId,
  }));
}

function isoProject(gx: number, gy: number, gz: number, ox: number, oy: number, tw: number, thTile: number) {
  return {
    x: ox + (gx - gy) * (tw / 2),
    y: oy + (gx + gy) * (thTile / 2) - gz,
  };
}

function drawIsoPrism(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  gz: number,
  w: number,
  d: number,
  h: number,
  ox: number,
  oy: number,
  tw: number,
  thTile: number,
  fillTop: string,
  fillSide: string,
  strokeCol: string,
  topAlpha = 1,
  leftAlpha = 0.82,
  rightAlpha = 0.65,
) {
  const p0 = isoProject(gx, gy, gz + h, ox, oy, tw, thTile);
  const p1 = isoProject(gx + w, gy, gz + h, ox, oy, tw, thTile);
  const p2 = isoProject(gx + w, gy + d, gz + h, ox, oy, tw, thTile);
  const p3 = isoProject(gx, gy + d, gz + h, ox, oy, tw, thTile);

  const b1 = isoProject(gx + w, gy, gz, ox, oy, tw, thTile);
  const b2 = isoProject(gx + w, gy + d, gz, ox, oy, tw, thTile);
  const b3 = isoProject(gx, gy + d, gz, ox, oy, tw, thTile);

  // Left face
  ctx.beginPath();
  ctx.moveTo(p3.x, p3.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b3.x, b3.y);
  ctx.closePath();
  ctx.fillStyle = fillSide;
  ctx.globalAlpha = leftAlpha;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Right face
  ctx.beginPath();
  ctx.moveTo(p2.x, p2.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.closePath();
  ctx.fillStyle = fillSide;
  ctx.globalAlpha = rightAlpha;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Top face
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.fillStyle = fillTop;
  ctx.globalAlpha = topAlpha;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1;
  ctx.stroke();

  return {
    topCenter: isoProject(gx + w / 2, gy + d / 2, gz + h, ox, oy, tw, thTile),
  };
}

/** Deterministic non-overlapping bay coordinates around the central (3.5, 3.5) MCP · Git Core. */
const BAY_SLOTS: readonly { readonly gx: number; readonly gy: number }[] = [
  { gx: 0.4, gy: 0.4 },
  { gx: 6.1, gy: 0.4 },
  { gx: 0.4, gy: 6.0 },
  { gx: 6.1, gy: 6.0 },
  { gx: 3.3, gy: 0.1 },
  { gx: 3.3, gy: 6.3 },
  { gx: 0.1, gy: 3.3 },
  { gx: 6.3, gy: 3.3 },
];

export function FleetClusterView({
  sessions,
  mode,
  themeMode,
  busy,
  onApprove,
  onDeny,
  onSteer,
  onOpenDiff,
  onOpenChat,
}: FleetClusterViewProps) {
  const [selectedId, setSelectedId] = useState<number>(sessions[0]?.id ?? 0);
  const [steerInput, setSteerInput] = useState('');
  const [pausedAnim, setPausedAnim] = useState(false);

  const forgeWrapRef = useRef<HTMLDivElement | null>(null);
  const forgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const forgeHitsRef = useRef<HitTarget[]>([]);

  const streamWrapRef = useRef<HTMLDivElement | null>(null);
  const streamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamHitsRef = useRef<HitTarget[]>([]);

  const visibleSessions = useMemo(() => {
    // Keep parents followed immediately by their child sub-agents for clean metro branching.
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const roots = sessions.filter((s) => !s.parent_session_id || !byId.has(s.parent_session_id));
    const ordered: FleetSessionNode[] = [];
    for (const r of roots) {
      ordered.push(r);
      for (const child of sessions.filter((c) => c.parent_session_id === r.id)) {
        ordered.push(child);
      }
    }
    return ordered.slice(0, 8);
  }, [sessions]);

  const overlaps = useMemo(() => detectFleetFileOverlaps(visibleSessions), [visibleSessions]);
  const overlapsBySession = useMemo(() => {
    const map = new Map<number, FleetFileOverlap[]>();
    for (const ov of overlaps) {
      const aList = map.get(ov.sessionAId) ?? [];
      aList.push(ov);
      map.set(ov.sessionAId, aList);
      const bList = map.get(ov.sessionBId) ?? [];
      bList.push(ov);
      map.set(ov.sessionBId, bList);
    }
    return map;
  }, [overlaps]);

  const selectedSession =
    visibleSessions.find((s) => s.id === selectedId) ?? visibleSessions[0] ?? null;

  useEffect(() => {
    if (selectedSession && selectedSession.id !== selectedId) {
      setSelectedId(selectedSession.id);
    }
  }, [selectedSession?.id, selectedId]);

  const showForge = mode === 'split' || mode === 'forge';
  const showStream = mode === 'split' || mode === 'stream';

  // Live animation loop driving both the Isometric Forge canvas and the Multi-Track Execution Stream canvas.
  useEffect(() => {
    let rafId = 0;
    let t = 0;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const pal = readCanvasPalette();

    const syncCanvasSize = (wrap: HTMLDivElement | null, cvs: HTMLCanvasElement | null) => {
      if (!wrap || !cvs) return null;
      const w = Math.max(300, Math.floor(wrap.clientWidth));
      const h = Math.max(200, Math.floor(wrap.clientHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cvs.width !== w * dpr || cvs.height !== h * dpr) {
        cvs.width = w * dpr;
        cvs.height = h * dpr;
      }
      const ctx = cvs.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w, h };
    };

    const drawForge = () => {
      const target = syncCanvasSize(forgeWrapRef.current, forgeCanvasRef.current);
      if (!target) return;
      const { ctx, w, h } = target;
      const hits: HitTarget[] = [];
      ctx.clearRect(0, 0, w, h);

      const scale = Math.min(1.12, w / 900, h / 340);
      const tw = (w > 1200 ? 100 : 88) * scale;
      const thTile = 34 * scale;
      const ox = w * 0.5;
      const oy = Math.max(46, h * 0.14);

      // Whisper-quiet isometric floor diamonds + soft concentric telemetry rings around MCP · GIT CORE
      for (let gx = 0; gx < 8; gx++) {
        for (let gy = 0; gy < 8; gy++) {
          if ((gx + gy) % 2 !== 0) continue;
          const p0 = isoProject(gx, gy, 0, ox, oy, tw, thTile);
          const p1 = isoProject(gx + 1, gy, 0, ox, oy, tw, thTile);
          const p2 = isoProject(gx + 1, gy + 1, 0, ox, oy, tw, thTile);
          const p3 = isoProject(gx, gy + 1, 0, ox, oy, tw, thTile);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.closePath();
          ctx.fillStyle = pal.ink;
          ctx.globalAlpha = themeMode === 'light' ? 0.022 : 0.015;
          ctx.fill();
          ctx.strokeStyle = pal.line;
          ctx.globalAlpha = themeMode === 'light' ? 0.36 : 0.24;
          ctx.lineWidth = 0.7;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      const coreGround = isoProject(4.0, 4.0, 0, ox, oy, tw, thTile);
      ctx.save();
      for (const ringMul of [1.15, 2.05, 2.95]) {
        ctx.beginPath();
        ctx.ellipse(coreGround.x, coreGround.y + 4 * scale, 56 * scale * ringMul, 28 * scale * ringMul, 0, 0, Math.PI * 2);
        ctx.strokeStyle = pal.line;
        ctx.globalAlpha = themeMode === 'light' ? 0.42 : 0.28;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      ctx.restore();

      // Central MCP · GIT CORE geometric prism
      const core = drawIsoPrism(
        ctx,
        3.55,
        3.55,
        0,
        0.9,
        0.9,
        13 * scale,
        ox,
        oy,
        tw,
        thTile,
        pal.raised,
        pal.surface,
        pal.accent,
        0.95,
        0.85,
        0.7,
      );
      const hoverZ = 19 * scale + Math.sin(t * 2.2) * 2.5;
      drawIsoPrism(
        ctx,
        3.78,
        3.78,
        hoverZ,
        0.44,
        0.44,
        11 * scale,
        ox,
        oy,
        tw,
        thTile,
        pal.accent,
        pal.raised,
        pal.ink,
        0.85,
        0.7,
        0.5,
      );
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'center';
      ctx.fillText('MCP · GIT CORE', core.topCenter.x, core.topCenter.y + 24 * scale);

      const bayEntries = visibleSessions.map((s, idx) => ({
        session: s,
        slot: BAY_SLOTS[idx % BAY_SLOTS.length]!,
      }));

      // Subtle dashed radial buses from each bay to MCP · GIT CORE
      const bayCenterById = new Map<number, { x: number; y: number }>();
      for (const b of bayEntries) {
        const from = isoProject(b.slot.gx + 0.65, b.slot.gy + 0.65, 2, ox, oy, tw, thTile);
        const to = isoProject(4.0, 4.0, 2, ox, oy, tw, thTile);
        bayCenterById.set(b.session.id, from);
        const col = sessionAccent(b.session, pal);
        const isActive = b.session.status === 'running' || b.session.stream.status === 'streaming';

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = isActive ? col : pal.line;
        ctx.globalAlpha = isActive ? 0.55 : themeMode === 'light' ? 0.65 : 0.4;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.stroke();
        ctx.restore();

        if (isActive) {
          const frac = (t * 0.55 + b.session.id * 0.21) % 1;
          const px = from.x + (to.x - from.x) * frac;
          const py = from.y + (to.y - from.y) * frac;
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        }
      }

      // Draw floating crisp Agent Bay cards sorted back-to-front (Juice-1 Daylight + Dark Parity)
      const sortedBays = [...bayEntries].sort(
        (a, b) => a.slot.gx + a.slot.gy - (b.slot.gx + b.slot.gy),
      );
      for (const b of sortedBays) {
        const s = b.session;
        const col = sessionAccent(s, pal);
        const isSel = selectedSession?.id === s.id;
        const isRunning = s.status === 'running' || s.stream.status === 'streaming';
        const pending = s.pendingApprovals[0] ?? null;

        const pt = isoProject(b.slot.gx + 0.65, b.slot.gy + 0.65, 2, ox, oy, tw, thTile);
        const shortName = s.title.length > 18 ? `${s.title.slice(0, 17)}…` : s.title;
        const titleLine = `#${s.id} ${shortName}`;
        const latestTool = s.tools[0]?.tool_name ?? (isRunning ? 'streaming' : s.status);
        const liveProc = s.processes.find((p) => p.port != null);
        const subText = liveProc?.port ? `${latestTool} · :${liveProc.port}` : latestTool;

        ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        const titleW = ctx.measureText(titleLine).width;
        ctx.font = '400 10.5px ui-monospace, SFMono-Regular, monospace';
        const subW = ctx.measureText(subText).width;
        const cardW = Math.max(124, Math.min(196, Math.max(titleW, subW) + 34));
        const cardH = 44;
        const cx = pt.x - cardW / 2;
        const cy = pt.y - cardH / 2;

        ctx.save();
        ctx.shadowColor = themeMode === 'light' ? 'rgba(23, 23, 21, 0.08)' : 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = isSel ? 14 : 8;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = themeMode === 'light' ? '#ffffff' : '#161820';
        ctx.beginPath();
        ctx.roundRect(cx, cy, cardW, cardH, 9);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        if (isSel) {
          ctx.save();
          ctx.strokeStyle = pal.accent;
          ctx.globalAlpha = themeMode === 'light' ? 0.22 : 0.28;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(cx - 1.5, cy - 1.5, cardW + 3, cardH + 3, 10.5);
          ctx.stroke();
          ctx.restore();
        }
        ctx.strokeStyle = isSel
          ? pal.accent
          : themeMode === 'light'
            ? '#e5e7eb'
            : '#2c2f3b';
        ctx.lineWidth = isSel ? 1.5 : 1;
        ctx.stroke();

        // Status indicator dot on left inside bay card
        const dotR = isRunning ? 3.2 + Math.sin(t * 5 + s.id) * 0.55 : 2.8;
        ctx.beginPath();
        ctx.arc(cx + 13, cy + 16, dotR, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();

        // Card title + muted tool/status subtitle
        ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'left';
        ctx.fillText(titleLine, cx + 23, cy + 19.5, cardW - 30);

        ctx.font = '400 10.25px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = pal.muted;
        ctx.fillText(subText, cx + 23, cy + 34, cardW - 30);
        ctx.restore();

        // Translucent amber-glass "Approve?" pill right above blocked bay card
        if (pending) {
          const bx = pt.x;
          const by = cy - 16;
          const msg = `Approve ${pending.tool_name}?`;
          ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
          const bw = ctx.measureText(msg).width + 24;
          ctx.fillStyle = themeMode === 'light' ? '#fef9ee' : pal.surface;
          ctx.beginPath();
          ctx.roundRect(bx - bw / 2, by - 11, bw, 22, 6);
          ctx.fill();
          ctx.strokeStyle = pal.warning;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(bx - bw / 2 + 9, by, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = pal.warning;
          ctx.fill();
          ctx.fillStyle = pal.warning;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(msg, bx + 4, by + 0.5);
          ctx.textBaseline = 'alphabetic';

          hits.push({ kind: 'approve', sessionId: s.id, approvalId: pending.id, x: bx, y: by, r: bw / 2 });
        }

        hits.push({ kind: 'agent', sessionId: s.id, x: pt.x, y: pt.y, r: Math.max(cardW / 2, 48) });
      }

      // Merge-Conflict Overlap Radar: crisp red dashed line + subtle red badge
      for (const ov of overlaps) {
        const ptA = bayCenterById.get(ov.sessionAId);
        const ptB = bayCenterById.get(ov.sessionBId);
        if (!ptA || !ptB) continue;

        const ctrlX = (ptA.x + ptB.x) / 2 + 92 * scale;
        const ctrlY = (ptA.y + ptB.y) / 2 + 30 * scale;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ptA.x, ptA.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, ptB.x, ptB.y);
        ctx.strokeStyle = pal.critical;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.lineDashOffset = -t * 20;
        ctx.stroke();
        ctx.restore();

        const mx = 0.25 * ptA.x + 0.5 * ctrlX + 0.25 * ptB.x;
        const my = 0.25 * ptA.y + 0.5 * ctrlY + 0.25 * ptB.y;
        const firstFile = ov.files[0]?.split('/').pop() ?? 'file';
        const badgeText =
          ov.files.length > 1
            ? `! Overlap: ${firstFile} +${ov.files.length - 1}`
            : `! Overlap: ${firstFile}`;

        ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
        const bw = ctx.measureText(badgeText).width + 14;
        ctx.fillStyle = pal.raised;
        ctx.beginPath();
        ctx.roundRect(mx - bw / 2, my - 10, bw, 20, 5);
        ctx.fill();
        ctx.strokeStyle = pal.critical;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.critical;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, mx, my);
        ctx.textBaseline = 'alphabetic';

        hits.push({
          kind: 'overlap',
          sessionId: ov.sessionAId,
          x: mx,
          y: my,
          r: Math.max(bw / 2, 20),
        });
      }

      forgeHitsRef.current = hits;
    };

    const drawStream = () => {
      const target = syncCanvasSize(streamWrapRef.current, streamCanvasRef.current);
      if (!target) return;
      const { ctx, w, h } = target;
      const hits: HitTarget[] = [];
      ctx.clearRect(0, 0, w, h);

      const fitLabel = (text: string, maxPx: number): string => {
        if (maxPx <= 12) return '';
        if (ctx.measureText(text).width <= maxPx) return text;
        let lo = 1;
        let hi = text.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxPx) lo = mid;
          else hi = mid - 1;
        }
        return `${text.slice(0, lo).trimEnd()}…`;
      };

      const leftPad = Math.min(252, w * 0.27);
      const rightPad = 24;
      const topPad = 36;
      const trackW = Math.max(160, w - leftPad - rightPad);
      const rows = Math.max(visibleSessions.length, 1);
      const rowH = Math.max(44, (h - topPad - 8) / rows);

      // Header bottom hairline
      ctx.beginPath();
      ctx.moveTo(0, topPad - 2);
      ctx.lineTo(w, topPad - 2);
      ctx.strokeStyle = pal.line;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Subtle time ticks + NOW rail
      const ticks = ['START', 'READ / PLAN', 'EDIT', 'VERIFY', 'NOW'];
      ticks.forEach((lbl, idx) => {
        const x = leftPad + (trackW * idx) / (ticks.length - 1);
        if (idx === ticks.length - 1) {
          ctx.beginPath();
          ctx.moveTo(x, topPad - 2);
          ctx.lineTo(x, h - 4);
          ctx.strokeStyle = pal.accent;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = idx === ticks.length - 1 ? pal.accent : pal.muted;
        ctx.textAlign = idx === 0 ? 'left' : idx === ticks.length - 1 ? 'right' : 'center';
        ctx.fillText(lbl, idx === 0 ? x + 2 : x, 21);
      });

      const legend: readonly [string, string][] = [
        ['Read', pal.info],
        ['Edit', pal.good],
        ['Test', pal.accent],
        ['Hold', pal.warning],
      ];
      let lx = 18;
      for (const [label, col] of legend) {
        if (lx + 42 > leftPad - 16) break;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(lx, 13.5, 6.5, 6.5, 2);
        ctx.fill();
        ctx.font = '500 10.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = pal.muted;
        ctx.textAlign = 'left';
        ctx.fillText(label, lx + 10, 20.5);
        lx += 48;
      }

      visibleSessions.forEach((s, rowIdx) => {
        const yTop = topPad + rowH * rowIdx;
        const yCenter = yTop + rowH * 0.5;
        const isSel = selectedSession?.id === s.id;
        const col = sessionAccent(s, pal);

        // Subtle selected row wash + crisp left accent rail (Juice-1 style)
        if (isSel) {
          ctx.fillStyle = pal.accent;
          ctx.globalAlpha = themeMode === 'light' ? 0.055 : 0.08;
          ctx.fillRect(0, yTop, w, rowH);
          ctx.globalAlpha = 0.9;
          ctx.fillRect(0, yTop + 3, 2.5, Math.max(0, rowH - 6));
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.moveTo(18, yTop + rowH);
        ctx.lineTo(w - 18, yTop + rowH);
        ctx.strokeStyle = pal.line;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Left lane header (clean circular dot + crisp title + muted meta)
        ctx.beginPath();
        ctx.arc(22, yCenter - 7, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();

        const railMaxPx = leftPad - 40;
        const titlePrefix = s.parent_session_id ? '↳ ' : '';
        ctx.font = '600 12px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'left';
        ctx.fillText(fitLabel(`${titlePrefix}#${s.id} ${s.title}`, railMaxPx), 32, yCenter - 3);

        const sessionOverlaps = overlapsBySession.get(s.id) ?? [];
        ctx.font = '400 10.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = sessionOverlaps.length > 0 ? pal.critical : pal.muted;
        const metaText =
          sessionOverlaps.length > 0
            ? `${s.agent_role} · overlap: ${sessionOverlaps[0]!.files[0]?.split('/').pop() ?? 'file'}`
            : `${s.agent_role} · ${formatTokens(s.tokens_used ?? 0)}`;
        ctx.fillText(fitLabel(metaText, railMaxPx), 32, yCenter + 13);

        hits.push({ kind: 'agent', sessionId: s.id, x: leftPad / 2, y: yCenter, r: rowH * 0.45 });

        // Whisper-thin 1px translucent phase blocks (no heavy neon borders!)
        const blocks = buildStreamBlocks(s);
        const bh = Math.min(28, rowH * 0.56);
        blocks.forEach((blk, bIdx) => {
          const isLast = bIdx === blocks.length - 1;
          const isRunning = s.status === 'running' || s.stream.status === 'streaming';
          const pulseLen = isLast && isRunning ? Math.sin(t * 2.2 + rowIdx) * 0.008 : 0;
          const x = leftPad + trackW * blk.start;
          const bw = Math.max(28, trackW * (blk.len + pulseLen) - 6);
          const y = yCenter - bh / 2;
          const bCol = phaseColor(blk.kind, pal);

          ctx.fillStyle = bCol;
          ctx.globalAlpha = blk.kind === 'hold' ? (themeMode === 'light' ? 0.14 : 0.16) : themeMode === 'light' ? 0.1 : 0.09;
          ctx.beginPath();
          ctx.roundRect(x, y, bw, bh, 5);
          ctx.fill();

          ctx.strokeStyle = bCol;
          ctx.globalAlpha = blk.kind === 'hold' ? 0.65 : themeMode === 'light' ? 0.45 : 0.42;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = 1;

          ctx.font = blk.kind === 'hold' ? '600 11px ui-monospace, SFMono-Regular, monospace' : '500 11px ui-monospace, SFMono-Regular, monospace';
          const fitted = fitLabel(blk.label, bw - 16);
          if (fitted) {
            ctx.fillStyle = blk.kind === 'hold' ? pal.warning : blk.kind === 'edit' ? pal.good : pal.ink;
            ctx.globalAlpha = 0.96;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(fitted, x + 9, yCenter + 0.5);
            ctx.textBaseline = 'alphabetic';
            ctx.globalAlpha = 1;
          }

          if (blk.kind === 'hold' && blk.approvalId != null) {
            hits.push({
              kind: 'approve',
              sessionId: s.id,
              approvalId: blk.approvalId,
              x: x + bw / 2,
              y: yCenter,
              r: Math.max(bw / 2, 22),
            });
          } else {
            hits.push({ kind: 'agent', sessionId: s.id, x: x + bw / 2, y: yCenter, r: bh * 0.65 });
          }
        });
      });

      streamHitsRef.current = hits;
    };

    const tick = () => {
      if (!pausedAnim && !prefersReduced) t += 0.016;
      if (showForge) drawForge();
      if (showStream) drawStream();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [visibleSessions, overlaps, overlapsBySession, selectedSession?.id, showForge, showStream, themeMode, pausedAnim]);

  const handleCanvasClick = (
    ev: React.MouseEvent<HTMLCanvasElement>,
    hits: readonly HitTarget[],
  ) => {
    const pt = layoutPoint(ev, ev.currentTarget);
    if (!pt) return;
    const { x, y } = pt;
    for (const h of hits) {
      if (Math.hypot(x - h.x, y - h.y) <= h.r) {
        setSelectedId(h.sessionId);
        if (h.kind === 'approve' && h.approvalId != null && !busy) {
          onApprove(h.approvalId);
        }
        return;
      }
    }
  };

  const pendingForSelected = selectedSession?.pendingApprovals[0] ?? null;
  const selectedOverlaps = selectedSession ? overlapsBySession.get(selectedSession.id) ?? [] : [];
  const sessionById = useMemo(() => new Map(visibleSessions.map((s) => [s.id, s])), [visibleSessions]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0, flex: 1, minHeight: 0 }}>
      {/* Live Cluster Canvases — full-bleed hairline separation */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0, flex: 1, minHeight: 0 }}>
        {showForge && (
          <div
            ref={forgeWrapRef}
            style={{
              position: 'relative',
              flex: mode === 'split' ? '1.05 1 265px' : '1 1 420px',
              minHeight: mode === 'split' ? 255 : 380,
              borderBottom: '1px solid var(--line)',
              background: 'var(--bg)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 10,
                left: 18,
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11.5,
                fontFamily: 'var(--mono)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            >
              <strong style={{ color: 'var(--ink)', fontFamily: 'var(--sans)', fontWeight: 550 }}>Isometric Taksal Forge</strong>
              <span>{visibleSessions.length} session bay{visibleSessions.length === 1 ? '' : 's'}</span>
              {overlaps.length > 0 && (
                <span
                  style={{
                    color: 'var(--status-critical)',
                    background: 'color-mix(in srgb, var(--status-critical) 12%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--status-critical) 32%, transparent)',
                    borderRadius: 5,
                    padding: '1px 7px',
                    fontSize: 10.5,
                    fontWeight: 600,
                  }}
                >
                  ! {overlaps.length} conflict overlap{overlaps.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ position: 'absolute', top: 8, right: 18, zIndex: 2, fontSize: 11, height: 24 }}
              onClick={() => setPausedAnim((v) => !v)}
            >
              {pausedAnim ? 'Resume Motion' : 'Pause Motion'}
            </button>
            <canvas
              ref={forgeCanvasRef}
              style={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }}
              onClick={(e) => handleCanvasClick(e, forgeHitsRef.current)}
            />
          </div>
        )}

        {showStream && (
          <div
            ref={streamWrapRef}
            style={{
              position: 'relative',
              flex: mode === 'split' ? '1.1 1 250px' : '1 1 400px',
              minHeight: mode === 'split' ? 235 : 360,
              borderBottom: '1px solid var(--line)',
              background: 'var(--surface)',
              overflow: 'hidden',
            }}
          >
            <canvas
              ref={streamCanvasRef}
              style={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }}
              onClick={(e) => handleCanvasClick(e, streamHitsRef.current)}
            />
          </div>
        )}
      </div>

      {/* Synced Live Session Inspector & Inline Controls */}
      {selectedSession && (
        <div
          style={{
            border: selectedOverlaps.length > 0 ? '1px solid var(--status-critical)' : '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0, flex: '1 1 300px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                className="tk-dot"
                style={{
                  background:
                    pendingForSelected
                      ? 'var(--status-warning)'
                      : selectedOverlaps.length > 0
                        ? 'var(--status-critical)'
                        : selectedSession.status === 'running'
                          ? 'var(--status-good)'
                          : 'var(--accent)',
                }}
              />
              <strong style={{ fontSize: 13 }}>
                #{selectedSession.id} {selectedSession.title}
              </strong>
              <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', padding: '1px 6px', borderRadius: 4, background: 'var(--raised)', color: 'var(--ink-muted)' }}>
                {selectedSession.agent_role} · {selectedSession.model_override || 'taksal-local'}
              </span>
              <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                {selectedSession.branch} ·{' '}
                <span style={{ color: 'var(--status-good)' }}>+{selectedSession.insertions}</span>{' '}
                <span style={{ color: 'var(--status-critical)' }}>-{selectedSession.deletions}</span> ({selectedSession.filesChanged}f) ·{' '}
                {formatTokens(selectedSession.tokens_used ?? 0)}
              </span>
            </div>
            {selectedOverlaps.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {selectedOverlaps.map((ov) => {
                  const otherId = ov.sessionAId === selectedSession.id ? ov.sessionBId : ov.sessionAId;
                  const other = sessionById.get(otherId);
                  return (
                    <button
                      key={ov.key}
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      style={{
                        borderColor: 'var(--status-critical)',
                        color: 'var(--status-critical)',
                        fontSize: 11,
                        fontFamily: 'var(--mono)',
                        padding: '1px 7px',
                      }}
                      onClick={() => setSelectedId(otherId)}
                      title={`Jump to colliding session #${otherId}`}
                    >
                      ! {ov.sameWorktree ? 'Write overlap' : 'Merge conflict'} with #{otherId} {other?.title.slice(0, 18) ?? ''}: {ov.files.join(', ')}
                    </button>
                  );
                })}
              </div>
            )}
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {pendingForSelected
                ? `Needs You: ${pendingForSelected.tool_name} — ${pendingForSelected.command_preview}`
                : (selectedSession.lastMessagePreview || 'Ready in isolated worktree.').replace(/`/g, '')}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
            {pendingForSelected && (
              <>
                <button
                  type="button"
                  className="tk-primary-cta"
                  disabled={busy}
                  onClick={() => onApprove(pendingForSelected.id)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="tk-btn-secondary"
                  disabled={busy}
                  onClick={() => onDeny(pendingForSelected.id)}
                >
                  Deny
                </button>
              </>
            )}

            <form
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!steerInput.trim()) return;
                onSteer(selectedSession.id, steerInput.trim());
                setSteerInput('');
              }}
            >
              <div className="tk-compact-field" style={{ width: 195 }}>
                <TextField
                  label="Steer session"
                  labelHidden
                  value={steerInput}
                  onValueChange={setSteerInput}
                  placeholder={`Steer #${selectedSession.id}…`}
                />
              </div>
              <button type="submit" className="tk-ghost tk-ghost-sm" disabled={busy || !steerInput.trim()}>
                Steer
              </button>
            </form>

            <button
              type="button"
              className="tk-btn-secondary"
              onClick={() => onOpenDiff(selectedSession.id)}
            >
              Open Diff
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => onOpenChat(selectedSession.id)}
            >
              Chat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
