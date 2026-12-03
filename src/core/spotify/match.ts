/** Matching albums from the article to Spotify albums (scores tuned on real articles). */
import { tokenSetRatio, tokenSortRatio } from "../fuzz";
import { normalize } from "../normalize";
import type { CheckedMention, MatchedAlbum, MatchNote, SpotifyAlbum } from "../types";

export const MATCH_THRESHOLD = 85;
export const GOOD_ENOUGH = 95;

// "edycja" / "wersja": Polish for "edition" / "version".
const EDITION_RE =
  /\s*[([][^)\]]*(deluxe|remaster|expanded|edition|anniversary|bonus|edycja|wersja)[^)\]]*[)\]]/giu;
const EDITION_SUFFIX_RE = /\s+-\s+.*(deluxe|remaster|expanded|edition|anniversary).*$/iu;
// Python's \w and \b are Unicode-aware; JS needs explicit classes.
const NOT_WORD_SPACE_AMP = /[^\p{L}\p{N}_\s&]/gu;
const ARTIST_JOINERS = /(?<![\p{L}\p{N}_])(and|i|oraz|feat\.?|ft\.?|x|with)(?![\p{L}\p{N}_])/gu;

/** Strip suffixes such as "(Deluxe Edition)" or "- 2015 Remaster". */
export function cleanTitle(title: string): string {
  return title.replace(EDITION_RE, "").replace(EDITION_SUFFIX_RE, "").trim();
}

export const normTitle = (s: string) => normalize(cleanTitle(s)).replace(NOT_WORD_SPACE_AMP, " ").trim();

export function normArtist(s: string): string {
  // "i" / "oraz": Polish for "and"
  return normalize(s)
    .replace(ARTIST_JOINERS, "&")
    .replace(NOT_WORD_SPACE_AMP, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

const isEdition = (title: string) => cleanTitle(title) !== title.trim();

export function toSpotifyAlbum(item: any): SpotifyAlbum {
  const date: string = item.release_date || "";
  const y = date.slice(0, 4);
  return {
    id: item.id,
    name: item.name,
    artists: (item.artists ?? []).map((a: { name: string }) => a.name),
    year: /^\d{4}$/.test(y) ? Number(y) : null,
    totalTracks: item.total_tracks ?? 0,
    albumType: item.album_type ?? "",
    uri: item.uri,
    url: item.external_urls?.spotify ?? "",
  };
}

/** Title plus its parts, with weights. Articles write e.g. "Series Part 3: Title", while Spotify has just "Title". */
export function titleVariants(album: string): [string, number][] {
  const base = cleanTitle(album);
  const out: [string, number][] = [[base, 1.0]];
  for (const sep of [":", " - ", " – ", " / "]) {
    const i = base.indexOf(sep);
    if (i >= 0) {
      const head = base.slice(0, i).trim();
      const tail = base.slice(i + sep.length).trim();
      out.push([tail, 0.97], [head, 0.9]);
      break;
    }
  }
  const seen = new Set<string>();
  return out.filter(([t]) => {
    const k = t.toLowerCase();
    if (Array.from(t).length < 2 || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function albumSimilarity(a: string, b: string): number {
  const na = normTitle(a);
  const nb = normTitle(b);
  // token_set catches extra words in the Spotify title (e.g. "noizu ノイズ"), with a penalty so "Mercy" != "Mercy Seat"
  return Math.max(tokenSortRatio(na, nb), 0.92 * tokenSetRatio(na, nb));
}

/** Python's round(x, 1): correctly rounded, exact ties go to the even digit. */
function round1(x: number): number {
  const y = x * 10;
  const f = Math.floor(y);
  if (y - f === 0.5) return (f % 2 === 0 ? f : f + 1) / 10;
  return Number(x.toFixed(1));
}

export function score(artist: string, album: string, year: number | null, cand: SpotifyAlbum): number {
  const albumScore = Math.max(...titleVariants(album).map(([t, w]) => w * albumSimilarity(t, cand.name)));
  const mArtist = normArtist(artist);
  const joined = normArtist(cand.artists.join(" & "));
  const artistScore = Math.max(
    tokenSetRatio(mArtist, joined),
    ...cand.artists.map((a) => tokenSetRatio(mArtist, normArtist(a))),
  );
  let s = 0.55 * albumScore + 0.45 * artistScore;
  if (cand.albumType === "album") s += 1.0;
  else if (cand.albumType === "compilation") s -= 3.0;
  if (isEdition(cand.name)) s -= 1.5;
  if (year && cand.year) s += Math.abs(year - cand.year) <= 1 ? 1.0 : -2.0;
  return round1(s); // may exceed 100: bonuses/penalties break ties
}

export function bestCandidate(
  artist: string,
  album: string,
  year: number | null,
  candidates: SpotifyAlbum[],
): [SpotifyAlbum | null, number] {
  let best: SpotifyAlbum | null = null;
  let bestScore = 0;
  for (const c of candidates) {
    const sc = score(artist, album, year, c);
    if (sc > bestScore) [best, bestScore] = [c, sc];
  }
  return [best, bestScore];
}

export function searchQueries(artist: string, album: string): string[] {
  const who = artist.replaceAll('"', "");
  const titles = titleVariants(album).map(([t]) => t.replaceAll('"', ""));
  const qs = [`album:"${titles[0]}" artist:"${who}"`, `${who} ${titles[0]}`];
  for (const t of titles.slice(1)) qs.push(`album:"${t}" artist:"${who}"`, `${who} ${t}`);
  qs.push(`album:"${titles[0]}"`, `artist:"${who}"`);
  return qs;
}

/** What matching needs from the Spotify client (lets tests use a fake). */
export interface AlbumSource {
  searchAlbums(q: string, signal?: AbortSignal): Promise<SpotifyAlbum[]>;
  getAlbum(id: string, signal?: AbortSignal): Promise<SpotifyAlbum>;
}

export async function searchCandidates(
  api: AlbumSource,
  artist: string,
  album: string,
  year: number | null,
  signal?: AbortSignal,
): Promise<SpotifyAlbum[]> {
  const found = new Map<string, SpotifyAlbum>();
  for (const q of searchQueries(artist, album)) {
    for (const a of await api.searchAlbums(q, signal)) if (a.id && !found.has(a.id)) found.set(a.id, a);
    const [, sc] = bestCandidate(artist, album, year, [...found.values()]);
    if (sc >= GOOD_ENOUGH) break;
  }
  return [...found.values()];
}

export async function fetchAlbums(api: AlbumSource, ids: string[], signal?: AbortSignal): Promise<SpotifyAlbum[]> {
  const out: SpotifyAlbum[] = [];
  for (const id of ids) {
    try {
      out.push(await api.getAlbum(id, signal));
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  return out;
}

export async function matchAll(
  api: AlbumSource,
  checked: CheckedMention[],
  embeddedIds: string[] = [],
  onProgress?: (done: number, total: number, cm: CheckedMention) => void,
  signal?: AbortSignal,
): Promise<MatchedAlbum[]> {
  const embedded = await fetchAlbums(api, embeddedIds, signal);
  const results: MatchedAlbum[] = [];
  for (const [i, cm] of checked.entries()) {
    onProgress?.(i, checked.length, cm);
    const m = cm.mention;
    let [best, sc] = bestCandidate(m.artist, m.album, m.year, embedded);
    let fromEmbed = !!best && sc >= MATCH_THRESHOLD;
    if (sc < GOOD_ENOUGH) {
      const cands = await searchCandidates(api, m.artist, m.album, m.year, signal);
      const [b2, s2] = bestCandidate(m.artist, m.album, m.year, cands);
      if (s2 > sc) [best, sc, fromEmbed] = [b2, s2, false];
    }
    if (sc < MATCH_THRESHOLD) best = null;
    const notes: MatchNote[] = [];
    if (fromEmbed) notes.push("embedded");
    if (!cm.evidenceOk) notes.push("quoteMissing");
    if (m.confidence === "low") notes.push("lowConfidence");
    const selected = best !== null && cm.evidenceOk && m.confidence !== "low";
    results.push({ checked: cm, match: best, score: sc, selected, notes });
  }
  onProgress?.(checked.length, checked.length, checked[checked.length - 1]);
  return results;
}
