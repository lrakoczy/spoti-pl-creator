import type { LlmSettings } from "../settings";
import type { AlbumMention } from "../types";

export interface ProbeResult {
  /** true/false when the server lists its models; null when it cannot tell. */
  modelFound: boolean | null;
  models: string[];
}

export interface LlmProvider {
  /** Checks the server and the model. Throws AppError (llmUnreachable, ollamaOrigin, llmAuth, …). */
  probe(signal?: AbortSignal): Promise<ProbeResult>;
  /** Albums mentioned in one piece of the article. */
  extractChunk(text: string, signal?: AbortSignal): Promise<AlbumMention[]>;
  /** Long texts are split for local models with a small context window. */
  readonly chunked: boolean;
}

export type ProviderFactory = (cfg: LlmSettings) => LlmProvider;
