/** Ollama's native API (/api/chat with a JSON schema in "format"), with one repair round for invalid JSON. */
import { AppError } from "../errors";
import { numCtxFor, OUTPUT_RESERVE_TOKENS, THINK_OUTPUT_RESERVE_TOKENS } from "../normalize";
import { EXTRACTION_SCHEMA, SYSTEM_PROMPT, userMessage } from "../prompt";
import type { LlmSettings } from "../settings";
import type { AlbumMention } from "../types";
import { errorText, http, joinUrl, type HttpResult } from "./http";
import { parseExtraction, SchemaError } from "./parse";
import type { LlmProvider, ProbeResult } from "./types";

export function ollamaModelMatches(installed: string, wanted: string): boolean {
  const w = wanted.trim();
  return installed === w || installed === `${w}:latest` || (!w.includes(":") && installed.startsWith(`${w}:`));
}

export function ollamaProvider(cfg: LlmSettings): LlmProvider {
  const url = (p: string) => joinUrl(cfg.baseUrl, p);

  function check(r: HttpResult) {
    // Ollama answers 403 with an empty body when the request's Origin is not in OLLAMA_ORIGINS.
    if (r.status === 403) throw new AppError("ollamaOrigin", { origin: globalThis.location?.origin ?? "" }, errorText(r));
    if (r.status === 404) throw new AppError("llmModelMissing", { model: cfg.model, command: `ollama pull ${cfg.model}` }, errorText(r));
    if (!r.ok) throw new AppError("llmHttp", { status: r.status }, errorText(r));
  }

  return {
    chunked: true,

    async probe(signal): Promise<ProbeResult> {
      const r = await http(url("/api/tags"), { method: "GET" }, signal);
      check(r);
      const models = ((r.json as { models?: { name: string }[] })?.models ?? []).map((m) => m.name);
      // Chrome sends the Origin header only with POST requests, so the GET above passes even when Ollama
      // would reject the extension. A POST shows the OLLAMA_ORIGINS problem now, not at the first search.
      const show = await http(
        url("/api/show"),
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: cfg.model }) },
        signal,
      );
      if (show.status === 404) return { models, modelFound: false };
      check(show);
      return { models, modelFound: true };
    },

    async extractChunk(text, signal): Promise<AlbumMention[]> {
      const outTokens = cfg.think ? THINK_OUTPUT_RESERVE_TOKENS : OUTPUT_RESERVE_TOKENS;
      const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userMessage(text) },
      ];
      let last: SchemaError | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await http(
          url("/api/chat"),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model: cfg.model,
              messages,
              format: EXTRACTION_SCHEMA,
              stream: false,
              think: cfg.think,
              options: { temperature: 0, num_ctx: numCtxFor(text, outTokens), num_predict: outTokens },
            }),
          },
          signal,
        );
        check(r);
        const content = (r.json as { message?: { content?: string } })?.message?.content ?? "";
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
