/** OpenAI-compatible chat completions (LM Studio, llama.cpp server, vLLM, OpenRouter, OpenAI, Ollama's /v1). */
import { AppError } from "../errors";
import { EXTRACTION_SCHEMA, SYSTEM_PROMPT, userMessage } from "../prompt";
import type { LlmSettings } from "../settings";
import type { AlbumMention } from "../types";
import { errorText, http, joinUrl, type HttpResult } from "./http";
import { parseExtraction, SchemaError } from "./parse";
import type { LlmProvider, ProbeResult } from "./types";

type ResponseFormat = "json_schema" | "json_object";

export function openaiCompatProvider(cfg: LlmSettings): LlmProvider {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  let format: ResponseFormat = "json_schema";

  function check(r: HttpResult) {
    if (r.status === 401 || r.status === 403) throw new AppError("llmAuth", { status: r.status }, errorText(r));
    if (r.status === 404) throw new AppError("llmModelMissing", { model: cfg.model, command: "" }, errorText(r));
    if (!r.ok) throw new AppError("llmHttp", { status: r.status }, errorText(r));
  }

  const responseFormat = (f: ResponseFormat) =>
    f === "json_schema"
      ? { type: "json_schema", json_schema: { name: "album_extraction", strict: true, schema: EXTRACTION_SCHEMA } }
      : { type: "json_object" };

  return {
    chunked: true,

    async probe(signal): Promise<ProbeResult> {
      const r = await http(joinUrl(cfg.baseUrl, "/models"), { method: "GET", headers }, signal);
      if (r.status === 404) return { models: [], modelFound: null }; // some servers have no /models
      check(r);
      const models = ((r.json as { data?: { id: string }[] })?.data ?? []).map((m) => m.id);
      return { models, modelFound: models.length ? models.includes(cfg.model) : null };
    },

    async extractChunk(text, signal): Promise<AlbumMention[]> {
      const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userMessage(text) },
      ];
      let last: SchemaError | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await http(
          joinUrl(cfg.baseUrl, "/chat/completions"),
          {
            method: "POST",
            headers,
            body: JSON.stringify({ model: cfg.model, messages, temperature: 0, response_format: responseFormat(format) }),
          },
          signal,
        );
        // Servers without JSON-schema support reject it with 400/422: fall back to plain JSON mode once.
        if ((r.status === 400 || r.status === 422) && format === "json_schema") {
          format = "json_object";
          continue;
        }
        check(r);
        const choice = (r.json as { choices?: { message?: { content?: string }; finish_reason?: string }[] })?.choices?.[0];
        if (choice?.finish_reason === "length") throw new AppError("llmTruncated");
        const content = choice?.message?.content ?? "";
        try {
          return parseExtraction(content);
        } catch (e) {
          if (!(e instanceof SchemaError)) throw e;
          last = e;
          messages.push(
            { role: "assistant", content },
            { role: "user", content: `The response does not match the schema: ${e.message}. Fix it and return only the JSON.` },
          );
        }
      }
      throw new AppError("llmBadResponse", {}, last?.message ?? "");
    },
  };
}
