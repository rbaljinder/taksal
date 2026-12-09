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
  const cs = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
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

/** Deterministic non-overlapping bay coordinates around the central (3.4, 3.4) MCP · Git Core. */
const BAY_SLOTS: readonly { readonly gx: number; readonly gy: number }[] = [
  { gx: 0.5, gy: 0.5 },
  { gx: 5.9, gy: 0.6 },
  { gx: 0.6, gy: 5.8 },
  { gx: 5.8, gy: 5.7 },
  { gx: 3.2, gy: 0.3 },
  { gx: 3.2, gy: 6.1 },
  { gx: 0.3, gy: 3.2 },
  { gx: 6.1, gy: 3.2 },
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

      const scale = Math.min(1.02, w / 860, h / 370);
      const tw = 74 * scale;
      const thTile = 37 * scale;
      const ox = w * 0.5;
      const oy = Math.max(54, h * 0.14);

      // Isometric studio floor grid (8x8)
      for (let gx = 0; gx < 8; gx++) {
        for (let gy = 0; gy < 8; gy++) {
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
          if ((gx + gy) % 2 === 0) {
            ctx.fillStyle = pal.ink;
            ctx.globalAlpha = 0.025;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = pal.line;
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = 0.75;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Central holographic MCP · GIT CORE pedestal
      const core = drawIsoPrism(
        ctx,
        3.4,
        3.4,
        0,
        1.2,
        1.2,
        15 * scale,
        ox,
        oy,
        tw,
        thTile,
        pal.raised,
        pal.surface,
        pal.accent,
      );
      const hoverZ = 26 * scale + Math.sin(t * 2.4) * 4;
      drawIsoPrism(
        ctx,
        3.72,
        3.72,
        hoverZ,
        0.56,
        0.56,
        16 * scale,
        ox,
        oy,
        tw,
        thTile,
        pal.accent,
        pal.info,
        pal.ink,
        0.92,
        0.75,
        0.55,
      );
      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'center';
      ctx.fillText('MCP · GIT CORE', core.topCenter.x, core.topCenter.y + 30 * scale);

      const bayEntries = visibleSessions.map((s, idx) => ({
        session: s,
        slot: BAY_SLOTS[idx % BAY_SLOTS.length]!,
      }));

      // Floor data buses from each bay to MCP · GIT CORE
      const bayCenterById = new Map<number, { x: number; y: number }>();
      for (const b of bayEntries) {
        const from = isoProject(b.slot.gx + 0.75, b.slot.gy + 0.75, 2, ox, oy, tw, thTile);
        const to = isoProject(4.0, 4.0, 2, ox, oy, tw, thTile);
        bayCenterById.set(b.session.id, from);
        const col = sessionAccent(b.session, pal);
        const isActive = b.session.status === 'running' || b.session.stream.status === 'streaming';

        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = col;
        ctx.globalAlpha = isActive ? 0.55 : 0.25;
        ctx.lineWidth = isActive ? 2 : 1.25;
        ctx.stroke();
        ctx.globalAlpha = 1;

        if (isActive) {
          const frac = (t * 0.6 + b.session.id * 0.21) % 1;
          const px = from.x + (to.x - from.x) * frac;
          const py = from.y + (to.y - from.y) * frac;
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        }
      }

      // Parent -> child sub-agent delegation arc
      for (const b of bayEntries) {
        if (!b.session.parent_session_id) continue;
        const pPt = bayCenterById.get(b.session.parent_session_id);
        const cPt = bayCenterById.get(b.session.id);
        if (!pPt || !cPt) continue;
        ctx.beginPath();
        ctx.moveTo(pPt.x, pPt.y - 16);
        ctx.quadraticCurveTo((pPt.x + cPt.x) / 2, Math.min(pPt.y, cPt.y) - 52, cPt.x, cPt.y - 16);
        ctx.strokeStyle = pal.info;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Draw isometric bays sorted back-to-front
      const sortedBays = [...bayEntries].sort(
        (a, b) => a.slot.gx + a.slot.gy - (b.slot.gx + b.slot.gy),
      );
      for (const b of sortedBays) {
        const s = b.session;
        const col = sessionAccent(s, pal);
        const isSel = selectedSession?.id === s.id;
        const isRunning = s.status === 'running' || s.stream.status === 'streaming';
        const pending = s.pendingApprovals[0] ?? null;

        // Platform
        const plat = drawIsoPrism(
          ctx,
          b.slot.gx,
          b.slot.gy,
          0,
          1.45,
          1.45,
          8 * scale,
          ox,
          oy,
          tw,
          thTile,
          pal.raised,
          pal.surface,
          isSel ? col : pal.line,
        );

        // Desk
        drawIsoPrism(
          ctx,
          b.slot.gx + 0.18,
          b.slot.gy + 0.18,
          8 * scale,
          1.0,
          0.52,
          15 * scale,
          ox,
          oy,
          tw,
          thTile,
          pal.surface,
          pal.raised,
          pal.line,
        );

        // Glowing monitor
        const mon = drawIsoPrism(
          ctx,
          b.slot.gx + 0.34,
          b.slot.gy + 0.24,
          23 * scale,
          0.66,
          0.14,
          17 * scale,
          ox,
          oy,
          tw,
          thTile,
          col,
          col,
          pal.ink,
          0.95,
          0.7,
          0.5,
        );

        // Live preview / Docker container cube when session has an attached process/port
        const liveProc = s.processes.find((p) => p.port != null) ?? s.processes[0];
        if (liveProc) {
          const cube = drawIsoPrism(
            ctx,
            b.slot.gx + 0.98,
            b.slot.gy + 0.92,
            8 * scale,
            0.34,
            0.34,
            13 * scale,
            ox,
            oy,
            tw,
            thTile,
            pal.info,
            pal.accent,
            pal.ink,
            0.9,
            0.75,
            0.6,
          );
          if (liveProc.port) {
            ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
            ctx.fillStyle = pal.info;
            ctx.textAlign = 'left';
            ctx.fillText(`:${liveProc.port}`, cube.topCenter.x + 11, cube.topCenter.y + 4);
          }
        }

        // Animated agent avatar
        const bob = isRunning ? Math.abs(Math.sin(t * 6.5 + s.id)) * 3.5 : 0;
        const av = isoProject(b.slot.gx + 0.7, b.slot.gy + 1.0, 15 * scale + bob, ox, oy, tw, thTile);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(av.x - 7.5, av.y - 9, 15, 17, 5);
        ctx.fill();
        ctx.fillStyle = pal.ink;
        ctx.beginPath();
        ctx.arc(av.x, av.y - 15, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.fillRect(av.x - 4, av.y - 16.5, 8, 2.8);

        // Rising syntax sparks when actively working
        if (isRunning) {
          for (let k = 0; k < 3; k++) {
            const sp = (t * 1.8 + k * 0.33 + s.id * 0.19) % 1;
            const sx = mon.topCenter.x + (k - 1) * 9 * sp;
            const sy = mon.topCenter.y - 3 - sp * 20;
            ctx.beginPath();
            ctx.arc(sx, sy, 2, 0, Math.PI * 2);
            ctx.fillStyle = pal.good;
            ctx.globalAlpha = 1 - sp;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }

        // Bay label
        const shortName = s.title.length > 16 ? `${s.title.slice(0, 15)}…` : s.title;
        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = isSel ? col : pal.ink;
        ctx.textAlign = 'center';
        ctx.fillText(`#${s.id} ${shortName}`, plat.topCenter.x, plat.topCenter.y + 39 * scale);

        const latestTool = s.tools[0]?.tool_name ?? (isRunning ? 'streaming' : s.status);
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = pal.muted;
        ctx.fillText(latestTool, plat.topCenter.x, plat.topCenter.y + 52 * scale);

        // Clickable "Approve?" speech bubble right over blocked desks!
        if (pending) {
          const bx = av.x;
          const by = av.y - 42;
          const msg = `Approve ${pending.tool_name}?`;
          ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
          const bw = ctx.measureText(msg).width + 16;
          ctx.fillStyle = pal.warning;
          ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 5);
          ctx.beginPath();
          ctx.roundRect(bx - bw / 2, by - 13, bw, 24, 6);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = pal.bg;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(msg, bx, by - 1);
          ctx.textBaseline = 'alphabetic';

          hits.push({ kind: 'approve', sessionId: s.id, approvalId: pending.id, x: bx, y: by, r: bw / 2 });
        }

        hits.push({ kind: 'agent', sessionId: s.id, x: plat.topCenter.x, y: plat.topCenter.y, r: 44 * scale });
      }

      // Merge-Conflict Overlap Radar: pulsing red dashed arc + clickable "! Overlap: <file>" badge between colliding bays
      for (const ov of overlaps) {
        const ptA = bayCenterById.get(ov.sessionAId);
        const ptB = bayCenterById.get(ov.sessionBId);
        if (!ptA || !ptB) continue;

        const ctrlX = (ptA.x + ptB.x) / 2;
        const ctrlY = Math.max(ptA.y, ptB.y) + 44 * scale;
        const pulse = 0.68 + 0.32 * Math.sin(t * 4.5);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ptA.x, ptA.y + 8);
        ctx.quadraticCurveTo(ctrlX, ctrlY, ptB.x, ptB.y + 8);
        ctx.strokeStyle = pal.critical;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -t * 26;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Quadratic Bézier midpoint at u = 0.5 (positioned cleanly below bay titles)
        const mx = 0.25 * ptA.x + 0.5 * ctrlX + 0.25 * ptB.x;
        const my = 0.25 * (ptA.y + 8) + 0.5 * ctrlY + 0.25 * (ptB.y + 8);
        const firstFile = ov.files[0]?.split('/').pop() ?? 'file';
        const badgeText =
          ov.files.length > 1
            ? `! Overlap: ${firstFile} +${ov.files.length - 1}`
            : `! Overlap: ${firstFile}`;

        ctx.font = '700 10.5px ui-monospace, SFMono-Regular, monospace';
        const bw = ctx.measureText(badgeText).width + 14;
        ctx.fillStyle = pal.critical;
        ctx.globalAlpha = 0.85 + 0.15 * Math.sin(t * 4.5);
        ctx.beginPath();
        ctx.roundRect(mx - bw / 2, my - 11, bw, 21, 5);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.bg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, mx, my - 0.5);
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

      const leftPad = Math.min(240, w * 0.28);
      const rightPad = 20;
      const topPad = 34;
      const trackW = Math.max(160, w - leftPad - rightPad);
      const rows = Math.max(visibleSessions.length, 1);
      const rowH = Math.max(40, (h - topPad - 12) / rows);

      // Legend + time ticks
      const ticks = ['START', 'READ / PLAN', 'EDIT', 'VERIFY', 'NOW'];
      ticks.forEach((lbl, idx) => {
        const x = leftPad + (trackW * idx) / (ticks.length - 1);
        ctx.beginPath();
        ctx.moveTo(x, topPad - 6);
        ctx.lineTo(x, h - 8);
        ctx.strokeStyle = idx === ticks.length - 1 ? pal.accent : pal.line;
        ctx.lineWidth = idx === ticks.length - 1 ? 1.8 : 1;
        ctx.stroke();

        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = idx === ticks.length - 1 ? pal.accent : pal.muted;
        ctx.textAlign = idx === 0 ? 'left' : idx === ticks.length - 1 ? 'right' : 'center';
        ctx.fillText(lbl, idx === 0 ? x + 4 : x, 20);
      });

      const legend: readonly [string, string][] = [
        ['Read', pal.info],
        ['Edit', pal.good],
        ['Test', pal.accent],
        ['Hold', pal.warning],
      ];
      let lx = 12;
      for (const [label, col] of legend) {
        if (lx + 42 > leftPad - 16) break;
        ctx.fillStyle = col;
        ctx.fillRect(lx, 12, 8, 8);
        ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = pal.muted;
        ctx.textAlign = 'left';
        ctx.fillText(label, lx + 11, 20);
        lx += 46;
      }

      const rowIndexById = new Map(visibleSessions.map((s, idx) => [s.id, idx]));

      visibleSessions.forEach((s, rowIdx) => {
        const yCenter = topPad + rowH * (rowIdx + 0.5);
        const isSel = selectedSession?.id === s.id;
        const col = sessionAccent(s, pal);

        // Lane background highlight
        if (isSel || rowIdx % 2 === 0) {
          ctx.fillStyle = isSel ? pal.accent : pal.ink;
          ctx.globalAlpha = isSel ? 0.08 : 0.02;
          ctx.fillRect(6, topPad + rowH * rowIdx + 2, w - 12, rowH - 4);
          ctx.globalAlpha = 1;
        }

        // Left lane header (pixel-fitted with crisp ellipsis)
        ctx.beginPath();
        ctx.arc(16, yCenter - 7, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();

        const railMaxPx = leftPad - 34;
        const titlePrefix = s.parent_session_id ? '↳ ' : '';
        ctx.font = '700 11.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'left';
        ctx.fillText(fitLabel(`${titlePrefix}#${s.id} ${s.title}`, railMaxPx), 25, yCenter - 3);

        const sessionOverlaps = overlapsBySession.get(s.id) ?? [];
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = sessionOverlaps.length > 0 ? pal.critical : pal.muted;
        const metaText =
          sessionOverlaps.length > 0
            ? `${s.agent_role} · overlap: ${sessionOverlaps[0]!.files[0]?.split('/').pop() ?? 'file'}`
            : `${s.agent_role} · ${formatTokens(s.tokens_used ?? 0)}`;
        ctx.fillText(fitLabel(metaText, railMaxPx), 25, yCenter + 13);

        hits.push({ kind: 'agent', sessionId: s.id, x: leftPad / 2, y: yCenter, r: rowH * 0.45 });

        // Branching Bézier metro line off parent session track
        if (s.parent_session_id != null && rowIndexById.has(s.parent_session_id)) {
          const parentRow = rowIndexById.get(s.parent_session_id)!;
          const parentY = topPad + rowH * (parentRow + 0.5);
          const bx = leftPad + trackW * 0.22;
          ctx.beginPath();
          ctx.moveTo(bx - 16, parentY + 10);
          ctx.bezierCurveTo(bx - 4, parentY + 12, bx - 10, yCenter, bx + 8, yCenter);
          ctx.strokeStyle = pal.info;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        // Phase blocks
        const blocks = buildStreamBlocks(s);
        const bh = Math.min(30, rowH * 0.54);
        blocks.forEach((blk, bIdx) => {
          const isLast = bIdx === blocks.length - 1;
          const isRunning = s.status === 'running' || s.stream.status === 'streaming';
          const pulseLen = isLast && isRunning ? Math.sin(t * 2.4 + rowIdx) * 0.01 : 0;
          const x = leftPad + trackW * blk.start;
          const bw = Math.max(26, trackW * (blk.len + pulseLen) - 4);
          const y = yCenter - bh / 2;
          const bCol = phaseColor(blk.kind, pal);

          ctx.fillStyle = bCol;
          ctx.globalAlpha = blk.kind === 'hold' ? 0.82 + 0.16 * Math.sin(t * 5) : 0.18;
          ctx.beginPath();
          ctx.roundRect(x, y, bw, bh, 5);
          ctx.fill();
          ctx.globalAlpha = 1;

          ctx.strokeStyle = bCol;
          ctx.lineWidth = blk.kind === 'hold' || isLast ? 1.8 : 1.1;
          ctx.stroke();

          ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
          const fitted = fitLabel(blk.label, bw - 12);
          if (fitted) {
            ctx.fillStyle = blk.kind === 'hold' ? pal.bg : pal.ink;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(fitted, x + 6, yCenter + 0.5);
            ctx.textBaseline = 'alphabetic';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
      {/* Live Cluster Canvases */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
        {showForge && (
          <div
            ref={forgeWrapRef}
            style={{
              position: 'relative',
              flex: mode === 'split' ? '1.15 1 285px' : '1 1 420px',
              minHeight: mode === 'split' ? 270 : 380,
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 8,
                left: 12,
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
                fontFamily: 'var(--mono)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            >
              <strong style={{ color: 'var(--ink)' }}>Isometric Taksal Forge</strong>
              <span>· {visibleSessions.length} active bay{visibleSessions.length === 1 ? '' : 's'}</span>
              <span
                style={{
                  color: overlaps.length > 0 ? 'var(--status-critical)' : 'var(--status-good)',
                  fontWeight: 600,
                }}
              >
                · {overlaps.length > 0 ? `! ${overlaps.length} conflict overlap${overlaps.length === 1 ? '' : 's'}` : '0 file overlaps'}
              </span>
            </div>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ position: 'absolute', top: 6, right: 10, zIndex: 2, fontSize: 11 }}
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
              flex: mode === 'split' ? '0.95 1 225px' : '1 1 400px',
              minHeight: mode === 'split' ? 215 : 360,
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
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
