// Both languages have the same keys, every key the code uses exists, and no message needs Chrome's "$" escaping.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import pl from "../../_locales/pl/messages.json";
import en from "../../_locales/en/messages.json";
import type { ErrorCode } from "../core/errors";

const root = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? (f === "test" ? [] : files(join(dir, f))) : [join(dir, f)]));
const source = files(root)
  .filter((f) => /\.(ts|tsx)$/.test(f))
  .map((f) => readFileSync(f, "utf-8"))
  .join("\n");

test("pl and en have the same keys", () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(pl).sort());
});

test("no '$' in messages (Chrome treats it as a placeholder)", () => {
  for (const m of [...Object.values(pl), ...Object.values(en)]) expect(m.message).not.toContain("$");
});

test("keys are unique ignoring case (Chrome compares them case-insensitively)", () => {
  const lower = Object.keys(pl).map((k) => k.toLowerCase());
  expect(new Set(lower).size).toBe(lower.length);
});

test("every literal key used in the code exists", () => {
  const used = new Set<string>();
  for (const m of source.matchAll(/\bt\(\s*"([A-Za-z0-9_]+)"/g)) used.add(m[1]);
  for (const m of source.matchAll(/getMessage\("([A-Za-z0-9_]+)"\)/g)) used.add(m[1]);
  const manifest = readFileSync(join(root, "..", "manifest.json"), "utf-8");
  for (const m of manifest.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(m[1]);
  const missing = [...used].filter((k) => !(k in pl));
  expect(missing).toEqual([]);
});

test("every error code has a message and a hint", () => {
  const codes = [...readFileSync(join(root, "core/errors.ts"), "utf-8").matchAll(/\| "([A-Za-z]+)"/g)].map((m) => m[1] as ErrorCode);
  expect(codes.length).toBeGreaterThan(20);
  for (const c of codes) {
    expect(pl, c).toHaveProperty(`err_${c}`);
    expect(pl, c).toHaveProperty(`hint_${c}`);
  }
});

test("dynamic key families are complete", () => {
  const families: Record<string, string[]> = {
    check_: ["llmConfig", "llmPermission", "llmServer", "llmModel", "spotifyClientId", "spotifyLogin"],
    confidence_: ["high", "medium", "low"],
    note_: ["embedded", "quoteMissing", "lowConfidence"],
    provider_: ["ollama", "openai", "anthropic"],
    providerHint_: ["ollama", "openai", "anthropic"],
    source_: ["jsonld", "readability", "body", "manual"],
    status_: ["ok", "warn", "error", "skipped", "checking"],
    missing_: ["url", "model", "key"],
  };
  for (const [prefix, names] of Object.entries(families)) for (const n of names) expect(pl).toHaveProperty(prefix + n);
});
