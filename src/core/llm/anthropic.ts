/** Claude through the official SDK, called straight from the extension with the user's own API key. */
import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "../errors";
import { EXTRACTION_SCHEMA, SYSTEM_PROMPT, userMessage } from "../prompt";
import { hostOf, type LlmSettings } from "../settings";
import type { AlbumMention } from "../types";
import { parseExtraction, SchemaError } from "./parse";
import type { LlmProvider, ProbeResult } from "./types";

// Models that accept server-side refusal fallbacks (fallbacks: "default").
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

function mapError(e: unknown, cfg: LlmSettings): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AppError("aborted");
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new AppError("llmAuth", { status: e.status }, e.message);
  if (e instanceof Anthropic.NotFoundError) return new AppError("llmModelMissing", { model: cfg.model, command: "" }, e.message);
  if (e instanceof Anthropic.APIConnectionError) return new AppError("llmUnreachable", { host: hostOf(cfg.baseUrl) }, e.message);
  if (e instanceof Anthropic.APIError) return new AppError("llmHttp", { status: e.status ?? 0 }, e.message);
  return new AppError("unknown", {}, e instanceof Error ? e.message : String(e));
}

export function anthropicProvider(cfg: LlmSettings): LlmProvider {
  // The key belongs to the user and stays on their machine; the browser talks to the API directly.
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl, dangerouslyAllowBrowser: true, maxRetries: 2 });

  return {
    chunked: false, // 1M-token context: the whole article goes in one request

    async probe(signal): Promise<ProbeResult> {
      if (!cfg.apiKey) throw new AppError("llmAuth", { status: 401 }, "no API key");
      try {
        await client.models.retrieve(cfg.model, {}, { signal });
        return { models: [cfg.model], modelFound: true };
      } catch (e) {
        if (e instanceof Anthropic.NotFoundError) return { models: [], modelFound: false };
        throw mapError(e, cfg);
      }
    },

    async extractChunk(text, signal): Promise<AlbumMention[]> {
      try {
        const response = await client.beta.messages.create(
          {
            model: cfg.model,
            max_tokens: 16000,
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content: userMessage(text) }],
            output_config: { effort: "medium", format: { type: "json_schema", schema: EXTRACTION_SCHEMA as unknown as Record<string, unknown> } },
            ...(FALLBACK_MODELS.has(cfg.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal },
        );
        if (response.stop_reason === "refusal") throw new AppError("llmRefusal");
        if (response.stop_reason === "max_tokens") throw new AppError("llmTruncated");
        const textBlock = response.content.find((b) => b.type === "text");
        if (!textBlock || textBlock.type !== "text") throw new AppError("llmBadResponse", {}, "no text block");
        try {
          return parseExtraction(textBlock.text);
        } catch (e) {
          throw e instanceof SchemaError ? new AppError("llmBadResponse", {}, e.message) : e;
        }
      } catch (e) {
        throw mapError(e, cfg);
      }
    },
  };
}
