// Text helpers and quote verification, plus a speed check for the latter.
import { chunkText, dedupe, numCtxFor } from "../core/normalize";
import { verifyEvidence } from "../core/evidence";
import type { AlbumMention } from "../core/types";

// Test inputs are Polish on purpose: the extension processes Polish articles (diacritics, quote marks).
const TEXT = "Kwartet Błoto zaskoczył mnie płytą „Spirala”. To najlepsze od czasu debiutu.";
const m = (album: string, evidence: string, artist = "Błoto"): AlbumMention => ({ artist, album, evidence, year: null, confidence: "high" });

test("verifyEvidence accepts a quote with different quote marks", () => {
  expect(verifyEvidence([m("Spirala", "zaskoczył mnie płytą «Spirala»")], TEXT)[0].evidenceOk).toBe(true);
});

test("verifyEvidence rejects an invented quote", () => {
  expect(verifyEvidence([m("Nieistniejący", "Nagrali też album Nieistniejący w Paryżu")], TEXT)[0].evidenceOk).toBe(false);
});

test("dedupe ignores case and diacritics", () => {
  expect(dedupe([m("Spirala", "a"), m("spirala", "b", "Bloto")])).toHaveLength(1);
});

test("num_ctx grows with the text", () => {
  expect(numCtxFor("x".repeat(1000))).toBe(8192);
  expect(numCtxFor("x".repeat(30_000))).toBe(32768);
});

test("chunking covers the whole text", () => {
  const text = Array.from({ length: 1000 }, (_, i) => `akapit ${i} ` + "x".repeat(200)).join("\n");
  const chunks = chunkText(text, 20_000, 500);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks[0].startsWith("akapit 0")).toBe(true);
  expect(chunks[chunks.length - 1].endsWith(text.slice(-50))).toBe(true);
});

test("quote verification is fast on a long article", () => {
  const words = "płyta album zespół koncert brzmienie gitara perkusja wokal tekst premiera".split(" ");
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const text = Array.from({ length: 6000 }, () => words[Math.floor(rnd() * words.length)]).join(" ");
  const quotes = Array.from({ length: 10 }, (_, i) => m(`Tytuł ${i}`, `zupełnie inny cytat numer ${i} którego nie ma w tekście artykułu wcale`));
  const t0 = performance.now();
  const res = verifyEvidence(quotes, text);
  const ms = performance.now() - t0;
  expect(res.every((r) => !r.evidenceOk)).toBe(true);
  expect(text.length).toBeGreaterThan(40_000);
  expect(ms).toBeLessThan(2000); // generous for CI; typically well under 200 ms
});
