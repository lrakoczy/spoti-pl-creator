import { AppError } from "../core/errors";
import { extractAlbums } from "../core/llm";
import { ollamaModelMatches, ollamaProvider } from "../core/llm/ollama";
import { openaiCompatProvider } from "../core/llm/openaiCompat";
import { parseExtraction } from "../core/llm/parse";
import { DEFAULT_SETTINGS, type LlmSettings } from "../core/settings";

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const ollama: LlmSettings = { ...DEFAULT_SETTINGS.llm };
const openai: LlmSettings = { provider: "openai", baseUrl: "http://localhost:1234/v1", model: "m", apiKey: "k", think: false };
const album = { artist: "Błoto", album: "Spirala", year: null, evidence: "zaskoczył mnie płytą «Spirala»", confidence: "high" };

let calls: { url: string; body: any; headers: any }[] = [];
function mockFetch(...responses: (Response | Error)[]) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers });
    const r = responses.shift();
    if (!r) throw new Error("unexpected request");
    if (r instanceof Error) throw r;
    return r;
  });
}
afterEach(() => vi.unstubAllGlobals());

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as AppError).code;
  }
  return "no error";
};

describe("parseExtraction", () => {
  test("accepts fenced JSON after a think block and string years", () => {
    const out = parseExtraction('<think>hmm</think>```json\n{"albums":[{"artist":"A","album":"B","year":"2019","evidence":"e","confidence":"medium"}]}\n```');
    expect(out).toEqual([{ artist: "A", album: "B", year: 2019, evidence: "e", confidence: "medium" }]);
  });
  test("reports schema problems", () => {
    expect(() => parseExtraction('{"albums":[{"artist":"A","confidence":"sure"}]}')).toThrow(/album.*must be a string/);
    expect(() => parseExtraction("not json")).toThrow(/invalid JSON/);
  });
});

describe("Ollama", () => {
  test("model names", () => {
    expect(ollamaModelMatches("qwen3:14b", "qwen3:14b")).toBe(true);
    expect(ollamaModelMatches("qwen3:latest", "qwen3")).toBe(true);
    expect(ollamaModelMatches("qwen3:8b", "qwen3:14b")).toBe(false);
  });

  test("403 means the origin is not allowed", async () => {
    mockFetch(new Response("", { status: 403 }));
    expect(await code(ollamaProvider(ollama).probe())).toBe("ollamaOrigin");
  });

  test("network error means the server is down", async () => {
    mockFetch(new TypeError("Failed to fetch"));
    expect(await code(ollamaProvider(ollama).probe())).toBe("llmUnreachable");
  });

  test("probe reports a missing model", async () => {
    mockFetch(ok({ models: [{ name: "llama3:8b" }] }), ok({ error: "model not found" }, 404));
    expect(await ollamaProvider(ollama).probe()).toEqual({ models: ["llama3:8b"], modelFound: false });
  });

  test("probe catches the origin problem that only POST requests reveal", async () => {
    // GET /api/tags passes (Chrome sends no Origin), POST /api/show is rejected
    mockFetch(ok({ models: [{ name: "qwen3:14b" }] }), new Response("", { status: 403 }));
    expect(await code(ollamaProvider(ollama).probe())).toBe("ollamaOrigin");
    expect(calls[1]).toMatchObject({ url: "http://localhost:11434/api/show", body: { model: "qwen3:14b" } });
  });

  test("probe confirms an installed model", async () => {
    mockFetch(ok({ models: [{ name: "qwen3:14b" }] }), ok({ details: {} }));
    expect(await ollamaProvider(ollama).probe()).toEqual({ models: ["qwen3:14b"], modelFound: true });
  });

  test("chat 404 asks to pull the model", async () => {
    mockFetch(ok({ error: "model 'qwen3:14b' not found" }, 404));
    const err = (await ollamaProvider(ollama).extractChunk("x").catch((e) => e)) as AppError;
    expect(err.code).toBe("llmModelMissing");
    expect(err.vars.command).toBe("ollama pull qwen3:14b");
  });

  test("retries once with a repair message after invalid JSON, sends schema and context size", async () => {
    mockFetch(ok({ message: { content: "{oops" } }), ok({ message: { content: JSON.stringify({ albums: [album] }) } }));
    const out = await ollamaProvider(ollama).extractChunk("tekst");
    expect(out[0].album).toBe("Spirala");
    expect(calls[0].body.format.required).toEqual(["albums"]);
    expect(calls[0].body.options).toMatchObject({ temperature: 0, num_ctx: 8192 });
    expect(calls[1].body.messages.at(-1).content).toMatch(/does not match the schema/);
  });

  test("gives up after two invalid answers", async () => {
    mockFetch(ok({ message: { content: "{" } }), ok({ message: { content: "{" } }));
    expect(await code(ollamaProvider(ollama).extractChunk("x"))).toBe("llmBadResponse");
  });

  test("extractAlbums verifies quotes and dedupes", async () => {
    const fake = { ...album, album: "Nieistniejący", evidence: "nagrali album Nieistniejący w Paryżu" };
    mockFetch(ok({ message: { content: JSON.stringify({ albums: [album, { ...album, artist: "bloto" }, fake] }) } }));
    const res = await extractAlbums(ollama, "Kwartet Błoto zaskoczył mnie płytą „Spirala”.");
    expect(res.map((r) => [r.mention.album, r.evidenceOk])).toEqual([
      ["Spirala", true],
      ["Nieistniejący", false],
    ]);
  });
});

describe("OpenAI-compatible", () => {
  test("falls back to json_object when json_schema is rejected, sends the key", async () => {
    mockFetch(ok({ error: { message: "response_format not supported" } }, 400), ok({ choices: [{ message: { content: JSON.stringify({ albums: [album] }) } }] }));
    const out = await openaiCompatProvider(openai).extractChunk("x");
    expect(out).toHaveLength(1);
    expect(calls[0].body.response_format.type).toBe("json_schema");
    expect(calls[1].body.response_format.type).toBe("json_object");
    expect(calls[0].headers.Authorization).toBe("Bearer k");
  });

  test("401 is an API key problem", async () => {
    mockFetch(ok({ error: { message: "bad key" } }, 401));
    expect(await code(openaiCompatProvider(openai).probe())).toBe("llmAuth");
  });

  test("truncated answers are reported", async () => {
    mockFetch(ok({ choices: [{ message: { content: "{" }, finish_reason: "length" }] }));
    expect(await code(openaiCompatProvider(openai).extractChunk("x"))).toBe("llmTruncated");
  });

  test("a server without /models cannot confirm the model", async () => {
    mockFetch(new Response("", { status: 404 }));
    expect(await openaiCompatProvider(openai).probe()).toEqual({ models: [], modelFound: null });
  });
});
