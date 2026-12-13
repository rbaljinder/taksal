import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';

// Bind async completions to the session where they started, even if a different
// thread is visible now. File bodies and attachment bytes stay in memory.
export function useSessionValue<T>(id: number, initial: T): [T, Dispatch<SetStateAction<T>>, Readonly<Record<number, T>>] {
  const [values, setValues] = useState<Record<number, T>>({});
  const fallback = useRef(initial).current;
  const set = useCallback((action: SetStateAction<T>) => {
    setValues(prev => {
      const last = Object.hasOwn(prev, id) ? prev[id]! : fallback;
      const value = typeof action === 'function' ? (action as (v: T) => T)(last) : action;
      return Object.is(value, last) ? prev : { ...prev, [id]: value };
    });
  }, [id, fallback]);
  return [Object.hasOwn(values, id) ? values[id]! : fallback, set, values];
}

export function composePrompt(
  raw: string,
  snippets: readonly { label: string; text?: string }[],
  files: readonly { label: string; mimeType: string; sizeBytes: number }[],
) {
  const code = snippets.map(a => '- ' + a.label + (a.text ? '\n```\n' + a.text + '\n```' : ''));
  const metadata = files.map(f => `- ${f.label} (${f.mimeType}, ${Math.max(1, Math.round(f.sizeBytes / 1024))} KB)`);
  return [
    raw.trim(),
    code.length ? 'Attached code snippets:\n' + code.join('\n') : '',
    metadata.length ? 'Attached files (metadata only):\n' + metadata.join('\n') : '',
  ].filter(Boolean).join('\n\n');
}

export function promptError(text: string, steer = false) {
  const [min, max] = steer ? [3, 2000] as const : [2, 6000] as const;
  if (text.length < min) return `Enter at least ${min} characters.`;
  if (text.length > max) return `Shorten the ${steer ? 'directive' : 'message'} by ${text.length - max} characters, including attached context.`;
}
