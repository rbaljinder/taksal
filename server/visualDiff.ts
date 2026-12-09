/**
 * Pure-Node PNG Codec & Pixel-Diff Visual QA Baseline Engine (`server/visualDiff.ts`).
 *
 * Wave 30:
 * - Zero external native dependencies: decodes standard 8-bit PNG images (Grayscale, RGB, Grayscale+Alpha, RGBA)
 *   using `node:zlib` inflateSync + PNG scanline unfiltering (None/Sub/Up/Average/Paeth).
 * - Stores repo-native visual baselines under `.taksal/baselines/<viewport>.png`.
 * - Computes exact pixel-diff percentage, changed pixel count, and bounding box against saved baselines.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

export interface PixelDiffBoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PixelDiffResult {
  readonly matched: boolean;
  readonly dimensionMismatch: boolean;
  readonly width: number;
  readonly height: number;
  readonly baselineWidth: number;
  readonly baselineHeight: number;
  readonly changedPixels: number;
  readonly totalPixels: number;
  readonly diffPct: number;
  readonly boundingBox: PixelDiffBoundingBox | null;
}

export interface BaselineCompareResult extends PixelDiffResult {
  readonly viewport: string;
  readonly baselinePath: string;
  readonly baselineSaved: boolean;
  readonly summary: string;
  readonly baselineDataUrl?: string;
  readonly currentDataUrl?: string;
  readonly diffOverlayDataUrl?: string;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG buffer (color types 0, 2, 4, 6) into RGBA bytes.
 */
export function decodePng(buf: Buffer): DecodedPng {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG header signature.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`Truncated PNG chunk "${type}".`);
    }
    const chunkData = buf.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8] ?? 0;
      colorType = chunkData[9] ?? 0;
      interlace = chunkData[12] ?? 0;
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) throw new Error('PNG missing valid IHDR dimensions.');
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${bitDepth} (expected 8).`);
  if (interlace !== 0) throw new Error('Interlaced PNGs are not supported by visualDiff.');

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (channels === 0) {
    throw new Error(`Unsupported PNG color type: ${colorType}.`);
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  const expectedMin = height * (stride + 1);
  if (raw.length < expectedMin) {
    throw new Error(`PNG IDAT stream shorter than expected (${raw.length} < ${expectedMin}).`);
  }

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowIn = y * (stride + 1);
    const filter = raw[rowIn] ?? 0;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + 1 + x] ?? 0;
      const a = x >= channels ? (recon[rowOut + x - channels] ?? 0) : 0;
      const b = y > 0 ? (recon[rowOut - stride + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (recon[rowOut - stride + x - channels] ?? 0) : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 0xff;
      else if (filter === 2) out = (val + b) & 0xff;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[rowOut + x] = out;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const src = i * channels;
    if (channels === 4) {
      rgba[p] = recon[src] ?? 0;
      rgba[p + 1] = recon[src + 1] ?? 0;
      rgba[p + 2] = recon[src + 2] ?? 0;
      rgba[p + 3] = recon[src + 3] ?? 255;
    } else if (channels === 3) {
      rgba[p] = recon[src] ?? 0;
      rgba[p + 1] = recon[src + 1] ?? 0;
      rgba[p + 2] = recon[src + 2] ?? 0;
      rgba[p + 3] = 255;
    } else if (channels === 2) {
      const g = recon[src] ?? 0;
      rgba[p] = g;
      rgba[p + 1] = g;
      rgba[p + 2] = g;
      rgba[p + 3] = recon[src + 1] ?? 255;
    } else {
      const g = recon[src] ?? 0;
      rgba[p] = g;
      rgba[p + 1] = g;
      rgba[p + 2] = g;
      rgba[p + 3] = 255;
    }
  }

  return { width, height, rgba };
}

// Precomputed CRC32 table for pure-Node PNG encoding
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (CRC_TABLE[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Encode an RGBA byte array into a valid 8-bit RGBA PNG buffer.
 */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (width <= 0 || height <= 0) throw new Error('Invalid PNG dimensions.');
  if (rgba.length < width * height * 4) throw new Error('RGBA buffer too small for dimensions.');

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    raw[rowOut] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOut + 1);
  }

  const compressed = deflateSync(raw);
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Compare two PNG buffers pixel-by-pixel with configurable channel tolerance and diff threshold.
 */
export function comparePngBuffers(
  baselineBuf: Buffer,
  currentBuf: Buffer,
  opts?: { tolerance?: number; maxDiffPct?: number },
): PixelDiffResult {
  const tolerance = Math.max(0, opts?.tolerance ?? 8);
  const maxDiffPct = Math.max(0, opts?.maxDiffPct ?? 0.5);

  const base = decodePng(baselineBuf);
  const curr = decodePng(currentBuf);
  const totalPixels = Math.max(1, curr.width * curr.height);

  if (base.width !== curr.width || base.height !== curr.height) {
    return {
      matched: false,
      dimensionMismatch: true,
      width: curr.width,
      height: curr.height,
      baselineWidth: base.width,
      baselineHeight: base.height,
      changedPixels: totalPixels,
      totalPixels,
      diffPct: 100,
      boundingBox: { x: 0, y: 0, width: curr.width, height: curr.height },
    };
  }

  let changedPixels = 0;
  let minX = curr.width;
  let minY = curr.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < curr.height; y++) {
    for (let x = 0; x < curr.width; x++) {
      const idx = (y * curr.width + x) * 4;
      const dr = Math.abs((base.rgba[idx] ?? 0) - (curr.rgba[idx] ?? 0));
      const dg = Math.abs((base.rgba[idx + 1] ?? 0) - (curr.rgba[idx + 1] ?? 0));
      const db = Math.abs((base.rgba[idx + 2] ?? 0) - (curr.rgba[idx + 2] ?? 0));
      const da = Math.abs((base.rgba[idx + 3] ?? 0) - (curr.rgba[idx + 3] ?? 0));
      if (dr > tolerance || dg > tolerance || db > tolerance || da > tolerance) {
        changedPixels += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  const diffPct = Math.round(((changedPixels / totalPixels) * 100) * 1000) / 1000;
  const boundingBox =
    changedPixels > 0
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  return {
    matched: diffPct <= maxDiffPct,
    dimensionMismatch: false,
    width: curr.width,
    height: curr.height,
    baselineWidth: base.width,
    baselineHeight: base.height,
    changedPixels,
    totalPixels,
    diffPct,
    boundingBox,
  };
}

export function sanitizeViewportSlug(viewport: string): string {
  const cleaned = viewport
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'desktop';
}

export function decodeDataUrlPng(dataUrl: string): Buffer | null {
  const match = dataUrl.trim().match(/^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match?.[1]) return null;
  return Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
}

export async function saveViewportBaseline(
  repoDir: string,
  viewport: string,
  pngBuffer: Buffer,
): Promise<{ readonly baselinePath: string; readonly width: number; readonly height: number; readonly bytes: number }> {
  const decoded = decodePng(pngBuffer);
  const slug = sanitizeViewportSlug(viewport);
  const baselinesDir = resolve(repoDir, '.taksal', 'baselines');
  await mkdir(baselinesDir, { recursive: true });
  const absPath = join(baselinesDir, `${slug}.png`);
  await writeFile(absPath, pngBuffer);
  return {
    baselinePath: `.taksal/baselines/${slug}.png`,
    width: decoded.width,
    height: decoded.height,
    bytes: pngBuffer.length,
  };
}

export function encodePngDataUrl(buf: Buffer): string {
  return `data:image/png;base64,${buf.toString('base64')}`;
}

/**
 * Render a visual highlight overlay PNG where unchanged pixels are softly dimmed
 * and changed pixels (delta > tolerance) glow crimson, framed by an amber bounding box.
 */
export function renderDiffOverlayPng(
  baselineBuf: Buffer,
  currentBuf: Buffer,
  opts?: { tolerance?: number },
): Buffer {
  const tolerance = Math.max(0, opts?.tolerance ?? 8);
  const base = decodePng(baselineBuf);
  const curr = decodePng(currentBuf);

  const width = curr.width;
  const height = curr.height;
  const out = new Uint8Array(width * height * 4);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = curr.rgba[cIdx] ?? 0;
      const cg = curr.rgba[cIdx + 1] ?? 0;
      const cb = curr.rgba[cIdx + 2] ?? 0;
      const ca = curr.rgba[cIdx + 3] ?? 255;

      let changed = false;
      if (x < base.width && y < base.height) {
        const bIdx = (y * base.width + x) * 4;
        const dr = Math.abs((base.rgba[bIdx] ?? 0) - cr);
        const dg = Math.abs((base.rgba[bIdx + 1] ?? 0) - cg);
        const db = Math.abs((base.rgba[bIdx + 2] ?? 0) - cb);
        const da = Math.abs((base.rgba[bIdx + 3] ?? 255) - ca);
        changed = dr > tolerance || dg > tolerance || db > tolerance || da > tolerance;
      } else {
        changed = true;
      }

      if (changed) {
        out[cIdx] = 244;
        out[cIdx + 1] = 63;
        out[cIdx + 2] = 94;
        out[cIdx + 3] = 255;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      } else {
        const luma = Math.round(0.299 * cr + 0.587 * cg + 0.114 * cb);
        const dimmed = Math.round(luma * 0.34 + 14);
        out[cIdx] = dimmed;
        out[cIdx + 1] = dimmed;
        out[cIdx + 2] = Math.min(255, dimmed + 6);
        out[cIdx + 3] = 255;
      }
    }
  }

  // Draw 1px amber bounding-box frame around changed region when present and non-full-frame.
  if (maxX >= minX && maxY >= minY && (maxX - minX + 1 < width || maxY - minY + 1 < height)) {
    const x0 = Math.max(0, minX - 1);
    const y0 = Math.max(0, minY - 1);
    const x1 = Math.min(width - 1, maxX + 1);
    const y1 = Math.min(height - 1, maxY + 1);
    const paintAmber = (px: number, py: number) => {
      const idx = (py * width + px) * 4;
      out[idx] = 245;
      out[idx + 1] = 158;
      out[idx + 2] = 11;
      out[idx + 3] = 255;
    };
    for (let x = x0; x <= x1; x++) {
      paintAmber(x, y0);
      paintAmber(x, y1);
    }
    for (let y = y0; y <= y1; y++) {
      paintAmber(x0, y);
      paintAmber(x1, y);
    }
  }

  return encodePng(width, height, out);
}

export async function compareAgainstViewportBaseline(
  repoDir: string,
  viewport: string,
  currentPng: Buffer,
  opts?: { updateBaseline?: boolean; tolerance?: number; maxDiffPct?: number },
): Promise<BaselineCompareResult> {
  const slug = sanitizeViewportSlug(viewport);
  const relPath = `.taksal/baselines/${slug}.png`;
  const absPath = resolve(repoDir, '.taksal', 'baselines', `${slug}.png`);

  const exists = await stat(absPath)
    .then((s) => s.isFile())
    .catch(() => false);

  if (opts?.updateBaseline || !exists) {
    const saved = await saveViewportBaseline(repoDir, slug, currentPng);
    const totalPixels = Math.max(1, saved.width * saved.height);
    const currentDataUrl = encodePngDataUrl(currentPng);
    return {
      viewport: slug,
      baselinePath: saved.baselinePath,
      baselineSaved: true,
      matched: true,
      dimensionMismatch: false,
      width: saved.width,
      height: saved.height,
      baselineWidth: saved.width,
      baselineHeight: saved.height,
      changedPixels: 0,
      totalPixels,
      diffPct: 0,
      boundingBox: null,
      baselineDataUrl: currentDataUrl,
      currentDataUrl,
      summary: opts?.updateBaseline
        ? `Updated visual baseline ${saved.baselinePath} (${saved.width}x${saved.height}).`
        : `Saved initial visual baseline ${saved.baselinePath} (${saved.width}x${saved.height}).`,
    };
  }

  const baselineBuf = await readFile(absPath);
  const diff = comparePngBuffers(baselineBuf, currentPng, opts);
  const overlayPng = renderDiffOverlayPng(baselineBuf, currentPng, opts);
  const summary = diff.dimensionMismatch
    ? `Viewport size changed for ${slug}: baseline ${diff.baselineWidth}x${diff.baselineHeight} vs current ${diff.width}x${diff.height}.`
    : diff.matched
      ? `Visual QA matched ${relPath} (${diff.diffPct.toFixed(2)}% diff, ${diff.changedPixels.toLocaleString()} px changed).`
      : `Visual regression detected vs ${relPath}: ${diff.diffPct.toFixed(2)}% changed (${diff.changedPixels.toLocaleString()} / ${diff.totalPixels.toLocaleString()} px).`;

  return {
    ...diff,
    viewport: slug,
    baselinePath: relPath,
    baselineSaved: false,
    baselineDataUrl: encodePngDataUrl(baselineBuf),
    currentDataUrl: encodePngDataUrl(currentPng),
    diffOverlayDataUrl: encodePngDataUrl(overlayPng),
    summary,
  };
}
