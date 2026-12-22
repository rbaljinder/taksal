/**
 * Session Artifact Extraction & Versioning (`shared/sessionArtifacts.ts`).
 *
 * Wave 126 (Mistri 1.26.0):
 * Scans assistant messages for structured renderable fenced blocks (`html`, `svg`, `csv`,
 * `chart`, titled `markdown`, or explicit `artifact="..."` code blocks), groups iterations
 * of the same title/filename across turns into versioned `@mistriwork/agent-ui/artifacts`
 * `AgentArtifact` objects (`v1`, `v2`, ...), and maps each message to its artifact refs.
 */
import type {
  AgentArtifact,
  AgentArtifactChartData,
  AgentArtifactKind,
  AgentArtifactTableData,
  AgentArtifactVersion,
} from '@mistriwork/agent-ui/artifacts';

export interface ArtifactSourceMessage {
  readonly id: string | number;
  readonly role: string;
  readonly content: string;
  readonly timestamp?: string;
}

export interface MessageArtifactRef {
  readonly artifactId: string;
  readonly versionId: string;
  readonly versionLabel: string;
  readonly title: string;
  readonly kind: AgentArtifactKind;
}

export interface ExtractedSessionArtifacts {
  readonly artifacts: readonly AgentArtifact[];
  readonly byMessageId: Readonly<Record<string, readonly MessageArtifactRef[]>>;
}

const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g;

function parseInfoAttr(info: string, key: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${key}=(?:"([^"]+)"|'([^']+)'|([^\\s]+))`, 'i');
  const m = re.exec(info);
  const val = m?.[1] ?? m?.[2] ?? m?.[3];
  return val ? val.trim() : undefined;
}

function parseCsvData(raw: string): AgentArtifactTableData | undefined {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return undefined;
  const delim = lines[0]!.includes('\t') ? '\t' : ',';
  const splitRow = (line: string): string[] => {
    if (delim === '\t') return line.split('\t').map((c) => c.trim());
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const columns = splitRow(lines[0]!);
  if (columns.length < 2) return undefined;
  const rows = lines.slice(1).map((line) =>
    splitRow(line).map((cell) => {
      const num = Number(cell);
      return cell !== '' && Number.isFinite(num) && /^-?\d+(\.\d+)?$/.test(cell) ? num : cell;
    }),
  );
  return { columns, rows };
}

function parseChartSpec(raw: string): AgentArtifactChartData | undefined {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return undefined;
    if (typeof parsed.xKey !== 'string' || !Array.isArray(parsed.series) || !Array.isArray(parsed.data)) {
      return undefined;
    }
    const series = parsed.series
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        key: String(s.key ?? ''),
        label: String(s.label ?? s.key ?? ''),
        color: typeof s.color === 'string' ? s.color : undefined,
      }))
      .filter((s) => s.key.length > 0);
    if (series.length === 0 || parsed.data.length === 0) return undefined;
    const data = parsed.data.filter(
      (d): d is Record<string, string | number> => Boolean(d && typeof d === 'object' && !Array.isArray(d)),
    );
    if (data.length === 0) return undefined;
    return {
      chartType: parsed.chartType === 'line' ? 'line' : 'bar',
      xKey: parsed.xKey,
      series,
      data,
    };
  } catch {
    return undefined;
  }
}

function inferTitle(kind: AgentArtifactKind, info: string, code: string, fallbackIndex: number): { title: string; filename?: string } {
  const explicitTitle = parseInfoAttr(info, 'title') ?? parseInfoAttr(info, 'artifact');
  const explicitFile = parseInfoAttr(info, 'file') ?? parseInfoAttr(info, 'filename');
  if (explicitTitle) return { title: explicitTitle, filename: explicitFile };
  if (explicitFile) {
    const base = explicitFile.split('/').pop() || explicitFile;
    return { title: base, filename: explicitFile };
  }
  if (kind === 'html') {
    const m = /<title>([^<]{1,80})<\/title>/i.exec(code);
    if (m?.[1]?.trim()) return { title: m[1].trim(), filename: 'preview.html' };
    return { title: `Interactive HTML #${fallbackIndex}`, filename: `artifact-${fallbackIndex}.html` };
  }
  if (kind === 'svg') {
    const m = /<title>([^<]{1,80})<\/title>/i.exec(code);
    if (m?.[1]?.trim()) return { title: m[1].trim(), filename: 'graphic.svg' };
    return { title: `SVG Graphic #${fallbackIndex}`, filename: `graphic-${fallbackIndex}.svg` };
  }
  if (kind === 'markdown') {
    const heading = /^#\s+(.{2,80})$/m.exec(code);
    if (heading?.[1]?.trim()) return { title: heading[1].trim(), filename: 'brief.md' };
    return { title: `Document #${fallbackIndex}`, filename: `document-${fallbackIndex}.md` };
  }
  if (kind === 'table') {
    return { title: `Data Table #${fallbackIndex}`, filename: `table-${fallbackIndex}.csv` };
  }
  if (kind === 'chart') {
    return { title: `Metrics Chart #${fallbackIndex}`, filename: `chart-${fallbackIndex}.json` };
  }
  return { title: `Artifact #${fallbackIndex}` };
}

function slugifyKey(kind: AgentArtifactKind, title: string, filename?: string): string {
  const seed = (filename || title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'artifact';
  return `${kind}:${seed}`;
}

export function extractSessionArtifacts(messages: readonly ArtifactSourceMessage[]): ExtractedSessionArtifacts {
  const groups = new Map<
    string,
    {
      id: string;
      title: string;
      kind: AgentArtifactKind;
      language?: string;
      filename?: string;
      versions: AgentArtifactVersion[];
    }
  >();
  const byMessageId: Record<string, MessageArtifactRef[]> = {};
  let counter = 0;

  for (const msg of messages) {
    if (msg.role !== 'assistant' || !msg.content || !msg.content.includes('```')) continue;
    const msgId = String(msg.id);
    FENCE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = FENCE_RE.exec(msg.content)) !== null) {
      const rawInfo = (match[1] ?? '').trim();
      const body = (match[2] ?? '').trim();
      if (!body || body.length < 16) continue;

      const langToken = rawInfo.split(/\s+/)[0]?.toLowerCase() ?? '';
      const hasExplicitArtifactMeta = Boolean(parseInfoAttr(rawInfo, 'artifact') || parseInfoAttr(rawInfo, 'title'));

      let kind: AgentArtifactKind | null = null;
      let table: AgentArtifactTableData | undefined;
      let chart: AgentArtifactChartData | undefined;

      if (langToken === 'html' || langToken === 'htm') {
        if (/<[a-z][\s\S]*>/i.test(body)) kind = 'html';
      } else if (langToken === 'svg') {
        if (/<svg\b/i.test(body)) kind = 'svg';
      } else if (langToken === 'csv' || langToken === 'tsv') {
        table = parseCsvData(body);
        if (table) kind = 'table';
      } else if (langToken === 'chart' || langToken === 'taksal-chart') {
        chart = parseChartSpec(body);
        if (chart) kind = 'chart';
      } else if (langToken === 'json') {
        chart = parseChartSpec(body);
        if (chart) kind = 'chart';
      } else if (langToken === 'markdown' || langToken === 'md') {
        if (hasExplicitArtifactMeta || (/^#\s+.+/m.test(body) && body.split('\n').length >= 5)) {
          kind = 'markdown';
        }
      } else if (hasExplicitArtifactMeta && langToken && langToken !== 'diff' && langToken !== 'patch') {
        kind = 'code';
      }

      if (!kind) continue;
      counter += 1;
      const { title, filename } = inferTitle(kind, rawInfo, body, counter);
      const key = slugifyKey(kind, title, filename);

      let group = groups.get(key);
      if (!group) {
        group = {
          id: key,
          title,
          kind,
          language: langToken || undefined,
          filename,
          versions: [],
        };
        groups.set(key, group);
      }

      const vNum = group.versions.length + 1;
      const versionId = `${key}:v${vNum}`;
      const versionLabel = `v${vNum}`;
      group.versions.push({
        id: versionId,
        label: versionLabel,
        content: body,
        createdAt: msg.timestamp,
        table,
        chart,
      });

      const list = byMessageId[msgId] ?? [];
      list.push({
        artifactId: group.id,
        versionId,
        versionLabel,
        title: group.title,
        kind: group.kind,
      });
      byMessageId[msgId] = list;
    }
  }

  const artifacts: AgentArtifact[] = Array.from(groups.values()).map((g) => {
    const latest = g.versions[g.versions.length - 1]!;
    return {
      id: g.id,
      title: g.title,
      kind: g.kind,
      content: latest.content,
      language: g.language,
      filename: g.filename,
      table: latest.table,
      chart: latest.chart,
      versions: g.versions,
    };
  });

  return { artifacts, byMessageId };
}
