/**
 * Pure Test Explorer helpers (`pages/workbench/testExplorerHelpers.ts`).
 * Wave 93: Stacktrace `file:line` extraction for clickable jump-to-editor chips.
 */
export interface TestStackLocation {
  readonly file: string;
  readonly line: number;
}

/** Extract clickable relative workspace `file:line` locations from test stack traces. */
export function extractTestStackLocations(excerpt: string): TestStackLocation[] {
  const seen = new Set<string>();
  const out: TestStackLocation[] = [];
  const rx = /(?:^|[\s(])((?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.(?:ts|tsx|js|jsx|mjs|py|go|rs)):(\d+)/gm;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(excerpt)) !== null) {
    const file = m[1]!;
    const line = Number(m[2]);
    if (!file || !Number.isFinite(line) || file.startsWith('node:')) continue;
    const key = `${file}:${line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ file, line });
    if (out.length >= 6) break;
  }
  return out;
}
