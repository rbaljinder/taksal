/**
 * Wave 90: Remote & Mobile Companion Mode (`server/remoteCompanion.ts`).
 *
 * Detects LAN & Tailnet (Tailscale CGNAT 100.64.0.0/10) endpoints, generates a
 * copy-ready Mistri `$mcp` remote control config for Claude Desktop / Cursor / Windsurf,
 * and builds an offline, zero-dependency SVG QR code for instant phone PWA pairing.
 */
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';

export interface RemoteEndpoint {
  readonly kind: 'public' | 'tailscale' | 'lan' | 'loopback';
  readonly label: string;
  readonly interfaceName: string;
  readonly address: string;
  readonly url: string;
}

export interface RemoteCompanionInfo {
  readonly port: number;
  readonly preferredUrl: string;
  readonly pairingUrl: string;
  readonly pairingToken: string;
  readonly endpoints: readonly RemoteEndpoint[];
  readonly mcpEndpointUrl: string;
  readonly mcpConfigJson: string;
  readonly qrMatrix: readonly string[];
  readonly pwaChecklist: readonly string[];
}

export function isTailscaleIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  // Tailscale CGNAT range: 100.64.0.0/10 (100.64.x.x – 100.127.x.x)
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function discoverRemoteEndpoints(
  port = 4111,
  options?: { readonly publicUrl?: string | null; readonly interfaces?: ReturnType<typeof networkInterfaces> },
): RemoteEndpoint[] {
  const out: RemoteEndpoint[] = [];
  const seen = new Set<string>();

  const pub = (options?.publicUrl ?? process.env.TAKSAL_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (pub && /^https?:\/\//i.test(pub)) {
    out.push({
      kind: 'public',
      label: 'Public / Tunnel URL',
      interfaceName: 'env',
      address: pub,
      url: pub,
    });
    seen.add(pub);
  }

  const ifaces = options?.interfaces ?? networkInterfaces();
  for (const [ifaceName, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (String(entry.family) !== 'IPv4' || entry.internal) continue;
      const addr = entry.address;
      const url = `http://${addr}:${port}`;
      if (seen.has(url)) continue;
      seen.add(url);

      const tailscale = isTailscaleIpv4(addr) || /tailscale|ts0/i.test(ifaceName);
      out.push({
        kind: tailscale ? 'tailscale' : 'lan',
        label: tailscale ? `Tailscale (${ifaceName})` : `Local Network (${ifaceName})`,
        interfaceName: ifaceName,
        address: addr,
        url,
      });
    }
  }

  // Sort priority: public > tailscale > lan
  const order: Record<RemoteEndpoint['kind'], number> = {
    public: 0,
    tailscale: 1,
    lan: 2,
    loopback: 3,
  };
  out.sort((a, b) => order[a.kind] - order[b.kind]);

  const loopbackUrl = `http://127.0.0.1:${port}`;
  if (!seen.has(loopbackUrl)) {
    out.push({
      kind: 'loopback',
      label: 'Loopback (This Machine)',
      interfaceName: 'lo',
      address: '127.0.0.1',
      url: loopbackUrl,
    });
  }

  return out;
}

/**
 * Compact deterministic Version 3-L (29×29) QR code matrix generator (ISO/IEC 18004)
 * supporting byte payloads up to 53 ASCII chars (cleanly fits `http://100.x.y.z:4111/?pair=xxxx`).
 * Uses GF(256) Reed-Solomon error correction (15 EC codewords, poly 0x11d) + mask 0.
 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  let gen = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array<number>(gen.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], factor);
    }
    gen = next;
  }
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i];
    if (coef === 0) continue;
    for (let j = 1; j < gen.length; j += 1) {
      msg[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return msg.slice(data.length);
}

export function encodeQrMatrixV3L(text: string): string[] {
  const bytes = new TextEncoder().encode(text.slice(0, 53));
  const totalDataCodewords = 55; // QR Version 3-L
  const ecCodewords = 15;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100), Length (8 bits for V1-V9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  // Terminator + byte alignment
  for (let i = 0; i < 4 && bits.length < totalDataCodewords * 8; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length && byteIdx < totalDataCodewords; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | (bits[i + j] ?? 0);
    data[byteIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  for (let p = 0; byteIdx < totalDataCodewords; p += 1) {
    data[byteIdx++] = padBytes[p % 2];
  }

  const ec = rsEncode(data, ecCodewords);
  const full = new Uint8Array(totalDataCodewords + ecCodewords);
  full.set(data);
  full.set(ec, totalDataCodewords);

  const size = 29;
  const grid: Int8Array[] = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved: Uint8Array[] = Array.from({ length: size }, () => new Uint8Array(size));

  const setMod = (r: number, c: number, dark: boolean, isFunc = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    if (isFunc) reserved[r][c] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(top + r, left + c, dark, true);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment pattern at (22, 22) for Version 3
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setMod(22 + r, 22 + c, dark, true);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }
  // Dark module
  setMod(size - 8, 8, true, true);

  // Reserve format info areas (EC=L 01, Mask=0 000 -> 15-bit format string 0x77c4)
  const formatBits = 0x77c4;
  for (let i = 0; i < 6; i += 1) {
    const bit = Boolean((formatBits >> (14 - i)) & 1);
    setMod(8, i, bit, true);
    setMod(size - 1 - i, 8, bit, true);
  }
  setMod(8, 7, Boolean((formatBits >> 8) & 1), true);
  setMod(8, 8, Boolean((formatBits >> 7) & 1), true);
  setMod(7, 8, Boolean((formatBits >> 6) & 1), true);
  for (let i = 0; i < 6; i += 1) {
    setMod(5 - i, 8, Boolean((formatBits >> (5 - i)) & 1), true);
  }
  for (let i = 0; i < 8; i += 1) {
    setMod(8, size - 8 + i, Boolean((formatBits >> (7 - i)) & 1), true);
  }
  setMod(size - 7, 8, Boolean((formatBits >> 8) & 1), true);

  // Place data + EC bits in standard upward/downward zigzag with mask 0 ((r + c) % 2 === 0)
  const bitStream: number[] = [];
  for (const b of full) {
    for (let i = 7; i >= 0; i -= 1) bitStream.push((b >> i) & 1);
  }
  let bitPos = 0;
  let goingUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = goingUp ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        const rawBit = bitPos < bitStream.length ? bitStream[bitPos++] : 0;
        const masked = ((r + c) % 2 === 0) ? rawBit ^ 1 : rawBit;
        grid[r][c] = masked;
      }
    }
    goingUp = !goingUp;
  }

  return grid.map((row) => Array.from(row, (v) => (v === 1 ? '1' : '0')).join(''));
}

export function buildRemoteCompanionInfo(options?: {
  readonly port?: number;
  readonly publicUrl?: string | null;
  readonly pairingToken?: string;
  readonly interfaces?: ReturnType<typeof networkInterfaces>;
}): RemoteCompanionInfo {
  const port = Number(options?.port ?? process.env.PORT ?? 4111) || 4111;
  const endpoints = discoverRemoteEndpoints(port, {
    publicUrl: options?.publicUrl,
    interfaces: options?.interfaces,
  });
  const preferred = endpoints[0]?.url ?? `http://127.0.0.1:${port}`;
  const pairingToken = options?.pairingToken ?? randomBytes(4).toString('hex');
  const pairingUrl = `${preferred}/?pair=${pairingToken}`;
  const mcpEndpointUrl = `${preferred}/api/apps/taksal/v1/$mcp`;
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        taksal: {
          url: mcpEndpointUrl,
          transport: 'streamable-http',
        },
      },
    },
    null,
    2,
  );

  return {
    port,
    preferredUrl: preferred,
    pairingUrl,
    pairingToken,
    endpoints,
    mcpEndpointUrl,
    mcpConfigJson,
    qrMatrix: encodeQrMatrixV3L(pairingUrl),
    pwaChecklist: [
      'Start with `--host 0.0.0.0` (or bind over Tailscale) so phones on your tailnet/LAN can reach the port.',
      'Scan the QR code from iOS Safari or Android Chrome and tap Add to Home Screen for standalone PWA mode.',
      'Enable Browser Push / OS Alerts below to receive instant Needs You approval pings while away from your desk.',
    ],
  };
}
