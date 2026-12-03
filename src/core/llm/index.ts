import { verifyEvidence } from "../evidence";
import { chunkText, dedupe } from "../normalize";
import type { LlmSettings, Provider } from "../settings";
import type { AlbumMention, CheckedMention } from "../types";
import { anthropicProvider } from "./anthropic";
import { ollamaProvider } from "./ollama";
import { openaiCompatProvider } from "./openaiCompat";
import type { LlmProvider } from "./types";

const FACTORIES: Record<Provider, (cfg: LlmSettings) => LlmProvider> = {
  ollama: ollamaProvider,
  openai: openaiCompatProvider,
  anthropic: anthropicProvider,
};

export const makeProvider = (cfg: LlmSettings): LlmProvider => FACTORIES[cfg.provider](cfg);

export interface ExtractOptions {
  signal?: AbortSignal;
  onChunk?: (index: number, total: number) => void;
}

/** Port of extract_albums(): extract (chunk by chunk), dedupe, check every quote against the text. */
export async function extractAlbums(cfg: LlmSettings, text: string, opts: ExtractOptions = {}): Promise<CheckedMention[]> {
  const provider = makeProvider(cfg);
  const chunks = provider.chunked ? chunkText(text) : [text];
  const mentions: AlbumMention[] = [];
  for (const [i, chunk] of chunks.entries()) {
    opts.onChunk?.(i, chunks.length);
    mentions.push(...(await provider.extractChunk(chunk, opts.signal)));
  }
  return verifyEvidence(dedupe(mentions), text);
}

export type { LlmProvider, ProbeResult } from "./types";
