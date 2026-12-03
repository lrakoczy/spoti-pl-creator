// Regression data recorded from the original Python implementation (rapidfuzz), kept frozen:
// a change here means the matching behaves differently than the tuned version did.
import golden from "./golden.json";
import { partialRatio, ratio, tokenSetRatio, tokenSortRatio } from "../core/fuzz";
import { normalize } from "../core/normalize";
import { verifyEvidence } from "../core/evidence";
import { bestCandidate, cleanTitle, normArtist, normTitle, score, searchQueries, titleVariants } from "../core/spotify/match";
import type { Confidence } from "../core/types";

describe("fuzz parity with rapidfuzz", () => {
  for (const c of golden.fuzz) {
    test(`${JSON.stringify(c.a)} vs ${JSON.stringify(c.b)}`, () => {
      expect(ratio(c.a, c.b)).toBeCloseTo(c.ratio, 6);
      expect(partialRatio(c.a, c.b)).toBeCloseTo(c.partial_ratio, 6);
      expect(tokenSortRatio(c.a, c.b)).toBeCloseTo(c.token_sort_ratio, 6);
      expect(tokenSetRatio(c.a, c.b)).toBeCloseTo(c.token_set_ratio, 6);
    });
  }
});

test.each(golden.normalize)("normalize %#", (c) => expect(normalize(c.in)).toBe(c.out));

test.each(golden.titles)("title helpers: $in", (c) => {
  expect(cleanTitle(c.in)).toBe(c.clean);
  expect(normTitle(c.in)).toBe(c.norm);
  expect(titleVariants(c.in)).toEqual(c.variants);
});

test.each(golden.artists)("normArtist: $in", (c) => expect(normArtist(c.in)).toBe(c.norm));

test.each(golden.queries)("search queries: $artist", (c) => expect(searchQueries(c.artist, c.album)).toEqual(c.queries));

test.each(golden.scores)("score: $artist – $album vs $cand.name", (c) => {
  expect(Math.abs(score(c.artist, c.album, c.year, c.cand) - c.score)).toBeLessThanOrEqual(0.1 + 1e-9);
});

test.each(golden.best)("bestCandidate: $artist – $album", (c) => {
  const [best, sc] = bestCandidate(c.artist, c.album, c.year, c.cands);
  expect(best?.id ?? null).toBe(c.bestId);
  expect(Math.abs(sc - c.score)).toBeLessThanOrEqual(0.1 + 1e-9);
});

test.each(golden.evidence.cases)("verifyEvidence: $evidence", (c) => {
  const m = { artist: c.artist, album: c.album, year: null, evidence: c.evidence, confidence: "high" as Confidence };
  expect(verifyEvidence([m], golden.evidence.text)[0].evidenceOk).toBe(c.ok);
});
