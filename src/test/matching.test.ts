import { MATCH_THRESHOLD, bestCandidate, cleanTitle, matchAll, score } from "../core/spotify/match";
import type { SpotifyAlbum } from "../core/types";

const alb = (name: string, artists: string[], year: number | null = 2026, albumType = "album", id?: string): SpotifyAlbum => ({
  id: id ?? name, name, artists, year, totalTracks: 10, albumType, uri: `spotify:album:${id ?? name}`, url: "",
});

test("cleanTitle", () => {
  expect(cleanTitle("OK Computer (Deluxe Edition)")).toBe("OK Computer");
  expect(cleanTitle("Abbey Road - 2019 Remaster")).toBe("Abbey Road");
  expect(cleanTitle("Basta")).toBe("Basta");
});

test("exact match has a high score", () => {
  expect(score("Cult of Luna", "The Long Road North", 2022, alb("The Long Road North", ["Cult of Luna"], 2022))).toBeGreaterThanOrEqual(95);
});

test("collaboration matches joined artists", () => {
  const c = alb("Some Title", ["The Body", "Cel Genesis"]);
  expect(score("The Body & Cel Genesis", "Some Title", null, c)).toBeGreaterThanOrEqual(95);
  expect(score("The Body and Cel Genesis", "Some Title", null, c)).toBeGreaterThanOrEqual(95);
});

test("Polish diacritics are ignored", () => {
  expect(score("Laki Lan", "Zlote przeboje", null, alb("Złote Przeboje", ["Łąki Łan"]))).toBeGreaterThanOrEqual(95);
});

test("prefers regular over deluxe and compilation", () => {
  const regular = alb("Kid A", ["Radiohead"], 2000, "album", "r");
  const deluxe = alb("Kid A (Deluxe)", ["Radiohead"], 2000, "album", "d");
  const comp = alb("Kid A", ["Radiohead"], 2000, "compilation", "c");
  expect(bestCandidate("Radiohead", "Kid A", 2000, [deluxe, comp, regular])[0]?.id).toBe("r");
});

test("series prefix matches the subtitle", () => {
  const rooster = alb("Year of the Rooster", ["Fucked Up"], 2026, "album", "r");
  const monkey = alb("Year of the Monkey", ["Fucked Up"], 2026, "album", "m");
  const [best, sc] = bestCandidate("Fucked Up", "Grass Can Move Stones Part 3: Year of the Rooster", null, [monkey, rooster]);
  expect(best?.id).toBe("r");
  expect(sc).toBeGreaterThanOrEqual(95);
});

test("extra suffix in the Spotify title", () => {
  expect(bestCandidate(")))echo~echo(((", "noizu", null, [alb("noizu ノイズ", [")))echo~echo((("])])[1]).toBeGreaterThanOrEqual(95);
});

test("title subset with the wrong artist is rejected", () => {
  expect(bestCandidate("Armand Hammer", "Mercy", null, [alb("Mercy Seat", ["Nick Cave"])])[1]).toBeLessThan(MATCH_THRESHOLD);
});

test("wrong artist is below the threshold", () => {
  expect(bestCandidate("Armand Hammer", "Mercy", null, [alb("Mercy", ["Kanye West"])])[1]).toBeLessThan(MATCH_THRESHOLD);
});

test("matchAll prefers embedded albums, then searches, and preselects only safe matches", async () => {
  const embedded = alb("Spirala", ["Błoto"], 2026, "album", "emb");
  const searched: string[] = [];
  const api = {
    getAlbum: async (id: string) => (id === "emb" ? embedded : Promise.reject(new Error("404"))),
    searchAlbums: async (q: string) => {
      searched.push(q);
      return q.includes("Lot") ? [alb("Lot", ["Błoto"], 2019, "album", "lot")] : [];
    },
  };
  const mention = (album: string, ok = true, confidence: "high" | "low" = "high") => ({
    mention: { artist: "Błoto", album, year: null, evidence: "x", confidence }, evidenceOk: ok,
  });
  const res = await matchAll(api, [mention("Spirala"), mention("Lot", false), mention("Nic", true, "low")], ["emb", "missing"]);
  expect(res[0].match?.id).toBe("emb");
  expect(res[0].notes).toEqual(["embedded"]);
  expect(res[0].selected).toBe(true);
  expect(res[1].match?.id).toBe("lot");
  expect(res[1].selected).toBe(false); // quote not found in text
  expect(res[1].notes).toContain("quoteMissing");
  expect(res[2].match).toBeNull();
  expect(res[2].notes).toContain("lowConfidence");
  expect(searched.some((q) => q.includes("Spirala"))).toBe(false); // embedded match was good enough
});
