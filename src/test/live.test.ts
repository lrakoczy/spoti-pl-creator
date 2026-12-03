// Live test against a real local Ollama. Skipped unless LIVE=1 and the article text is present:
//   LIVE=1 npx vitest run src/test/live.test.ts
// Node's fetch sends no Origin header, so this works without OLLAMA_ORIGINS.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { extractAlbums } from "../core/llm";
import { normalize } from "../core/normalize";
import { DEFAULT_SETTINGS } from "../core/settings";

// fixtures/listopad_2026.txt is the article text (git-ignored); the expected list is in the repo.
const FIX = join(__dirname, "fixtures");
const TEXT = join(FIX, "listopad_2026.txt");
const EXPECTED = join(FIX, "listopad_2026_expected.json");
const run = process.env.LIVE === "1" && existsSync(TEXT) && existsSync(EXPECTED);

test.runIf(run)("ollama finds at least 80% of the albums in the test article", { timeout: 600_000 }, async () => {
  const text = readFileSync(TEXT, "utf-8");
  const expected = JSON.parse(readFileSync(EXPECTED, "utf-8")) as { artist: string; album: string }[];
  const t0 = Date.now();
  const found = await extractAlbums(DEFAULT_SETTINGS.llm, text);
  const got = new Map(found.map((c) => [normalize(c.mention.album), c]));
  const exp = new Map(expected.map((e) => [normalize(e.album), e]));
  const hit = [...exp.keys()].filter((k) => got.has(k));
  console.log(`[ollama] ${Math.round((Date.now() - t0) / 1000)} s, found ${hit.length}/${exp.size}`);
  console.log("  missing:", [...exp.keys()].filter((k) => !got.has(k)));
  console.log("  extra:", [...got.keys()].filter((k) => !exp.has(k)));
  console.log("  quote not verified:", found.filter((c) => !c.evidenceOk).map((c) => c.mention.album));
  expect(hit.length / exp.size).toBeGreaterThanOrEqual(0.8);
});
