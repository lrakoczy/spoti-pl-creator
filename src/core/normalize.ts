/** Text helpers: normalization for comparisons, deduplication, splitting long articles for small context windows. */
import type { AlbumMention } from "./types";

// Ollama context window: the default is small, and a long text would be silently truncated.
export const CTX_STEPS = [8192, 16384, 32768] as const;
export const CHARS_PER_TOKEN = 2.5; // conservative for Polish text
export const PROMPT_RESERVE_TOKENS = 2500;
export const OUTPUT_RESERVE_TOKENS = 4096;
export const THINK_OUTPUT_RESERVE_TOKENS = 12288; // "thinking" tokens count toward the output limit
export const CHUNK_CHARS = Math.trunc(
  (CTX_STEPS[CTX_STEPS.length - 1] - PROMPT_RESERVE_TOKENS - OUTPUT_RESERVE_TOKENS) * CHARS_PER_TOKEN,
);
export const CHUNK_OVERLAP = 1500;

const QUOTES_RE = /[„”“"'«»‘’`]/gu;

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replaceAll("ł", "l")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(QUOTES_RE, "")
    .replace(/\s+/gu, " ")
    .trim();
}

export function dedupe(mentions: AlbumMention[]): AlbumMention[] {
  const seen = new Map<string, AlbumMention>();
  for (const m of mentions) {
    const key = `${normalize(m.artist)}\u0000${normalize(m.album)}`;
    if (!seen.has(key)) seen.set(key, m);
  }
  return [...seen.values()];
}

export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  if (text.length <= size) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      // like Python's text.rfind("\n", start + size // 2, end)
      const cut = text.lastIndexOf("\n", end - 1);
      if (cut >= start + Math.floor(size / 2) && cut > 0) end = cut;
    }
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

export function numCtxFor(text: string, outputTokens = OUTPUT_RESERVE_TOKENS): number {
  const needed = text.length / CHARS_PER_TOKEN + PROMPT_RESERVE_TOKENS + outputTokens;
  for (const step of CTX_STEPS) if (needed <= step) return step;
  return CTX_STEPS[CTX_STEPS.length - 1];
}
