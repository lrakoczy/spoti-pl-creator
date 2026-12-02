"""Searching albums on Spotify and creating the playlist.

Endpoints after Spotify's 2026 changes: POST /me/playlists, POST /playlists/{id}/items,
GET /search (limit max 10), GET /albums/{id}, GET /albums/{id}/tracks.
spotipy 2.26 already uses the new paths.
"""

from __future__ import annotations

import re

from rapidfuzz import fuzz

from .extract import normalize
from .models import CheckedMention, MatchedAlbum, SpotifyAlbum
from .paths import SPOTIFY_CACHE

SCOPES = "playlist-modify-private playlist-modify-public"
MARKET = "PL"
SEARCH_LIMIT = 10
MATCH_THRESHOLD = 85
GOOD_ENOUGH = 95

# "edycja" / "wersja": Polish for "edition" / "version".
_EDITION_RE = re.compile(
    r"\s*[\(\[][^\)\]]*(deluxe|remaster|expanded|edition|anniversary|bonus|edycja|wersja)[^\)\]]*[\)\]]",
    re.I,
)
_EDITION_SUFFIX_RE = re.compile(r"\s+-\s+.*(deluxe|remaster|expanded|edition|anniversary).*$", re.I)


def clean_title(title: str) -> str:
    """Strip suffixes such as "(Deluxe Edition)" or "- 2015 Remaster"."""
    t = _EDITION_RE.sub("", title)
    t = _EDITION_SUFFIX_RE.sub("", t)
    return t.strip()


def _norm_title(s: str) -> str:
    return re.sub(r"[^\w\s&]", " ", normalize(clean_title(s))).strip()


def _norm_artist(s: str) -> str:
    s = normalize(s)
    # "i" / "oraz": Polish for "and"
    s = re.sub(r"\b(and|i|oraz|feat\.?|ft\.?|x|with)\b", "&", s)
    s = re.sub(r"[^\w\s&]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _is_edition(title: str) -> bool:
    return clean_title(title) != title.strip()


def to_spotify_album(item: dict) -> SpotifyAlbum:
    date = item.get("release_date") or ""
    return SpotifyAlbum(
        id=item["id"],
        name=item["name"],
        artists=[a["name"] for a in item.get("artists", [])],
        year=int(date[:4]) if date[:4].isdigit() else None,
        total_tracks=item.get("total_tracks", 0),
        album_type=item.get("album_type", ""),
        uri=item["uri"],
        url=item.get("external_urls", {}).get("spotify", ""),
    )


def title_variants(album: str) -> list[tuple[str, float]]:
    """Title plus its parts, with weights. Articles write e.g. "Series Part 3: Title", while Spotify has just "Title"."""
    base = clean_title(album)
    out = [(base, 1.0)]
    for sep in (":", " - ", " – ", " / "):
        if sep in base:
            head, tail = (x.strip() for x in base.split(sep, 1))
            out += [(tail, 0.97), (head, 0.9)]
            break
    seen, uniq = set(), []
    for t, w in out:
        if len(t) >= 2 and t.lower() not in seen:
            seen.add(t.lower())
            uniq.append((t, w))
    return uniq


def _album_similarity(a: str, b: str) -> float:
    na, nb = _norm_title(a), _norm_title(b)
    # token_set catches extra words in the Spotify title (e.g. "noizu ノイズ"), with a penalty so "Mercy" != "Mercy Seat"
    return max(fuzz.token_sort_ratio(na, nb), 0.92 * fuzz.token_set_ratio(na, nb))


def score(mention_artist: str, mention_album: str, mention_year: int | None, cand: SpotifyAlbum) -> float:
    album_score = max(w * _album_similarity(t, cand.name) for t, w in title_variants(mention_album))
    m_artist = _norm_artist(mention_artist)
    joined = _norm_artist(" & ".join(cand.artists))
    artist_score = max(
        [fuzz.token_set_ratio(m_artist, joined)]
        + [fuzz.token_set_ratio(m_artist, _norm_artist(a)) for a in cand.artists]
    )
    s = 0.55 * album_score + 0.45 * artist_score
    if cand.album_type == "album":
        s += 1.0
    elif cand.album_type == "compilation":
        s -= 3.0
    if _is_edition(cand.name):
        s -= 1.5
    if mention_year and cand.year:
        s += 1.0 if abs(mention_year - cand.year) <= 1 else -2.0
    return round(s, 1)  # may exceed 100: bonuses/penalties break ties


def best_candidate(
    mention_artist: str, mention_album: str, mention_year: int | None, candidates: list[SpotifyAlbum]
) -> tuple[SpotifyAlbum | None, float]:
    best, best_score = None, 0.0
    for cand in candidates:
        sc = score(mention_artist, mention_album, mention_year, cand)
        if sc > best_score:
            best, best_score = cand, sc
    return best, best_score


# ---------- client ----------


def client():
    import spotipy
    from spotipy.oauth2 import SpotifyOAuth

    auth = SpotifyOAuth(scope=SCOPES, cache_handler=spotipy.CacheFileHandler(cache_path=str(SPOTIFY_CACHE)))
    return spotipy.Spotify(auth_manager=auth, retries=3, requests_timeout=20)


def _queries(artist: str, album: str) -> list[str]:
    who = artist.replace('"', "")
    titles = [t.replace('"', "") for t, _ in title_variants(album)]
    qs = [f'album:"{titles[0]}" artist:"{who}"', f"{who} {titles[0]}"]
    for t in titles[1:]:
        qs += [f'album:"{t}" artist:"{who}"', f"{who} {t}"]
    qs += [f'album:"{titles[0]}"', f'artist:"{who}"']
    return qs


def search_candidates(sp, artist: str, album: str, year: int | None) -> list[SpotifyAlbum]:
    found: dict[str, SpotifyAlbum] = {}
    for q in _queries(artist, album):
        res = sp.search(q=q, type="album", limit=SEARCH_LIMIT, market=MARKET)
        for item in (res.get("albums") or {}).get("items") or []:
            if item and item.get("id"):
                found.setdefault(item["id"], to_spotify_album(item))
        _, sc = best_candidate(artist, album, year, list(found.values()))
        if sc >= GOOD_ENOUGH:
            break
    return list(found.values())


def fetch_albums(sp, album_ids: list[str]) -> list[SpotifyAlbum]:
    out = []
    for aid in album_ids:
        try:
            out.append(to_spotify_album(sp.album(aid, market=MARKET)))
        except Exception:
            continue
    return out


def match_all(sp, checked: list[CheckedMention], embedded_ids: list[str] | None = None, log=print) -> list[MatchedAlbum]:
    embedded = fetch_albums(sp, embedded_ids or [])
    results = []
    for i, cm in enumerate(checked, 1):
        m = cm.mention
        log(f"[{i}/{len(checked)}] Searching: {m.artist} – {m.album}")
        best, sc = best_candidate(m.artist, m.album, m.year, embedded)
        note = "embedded in article" if best and sc >= MATCH_THRESHOLD else ""
        if sc < GOOD_ENOUGH:
            cands = search_candidates(sp, m.artist, m.album, m.year)
            b2, s2 = best_candidate(m.artist, m.album, m.year, cands)
            if s2 > sc:
                best, sc, note = b2, s2, ""
        if sc < MATCH_THRESHOLD:
            best = None
        notes = [n for n in (note,) if n]
        if not cm.evidence_ok:
            notes.append("quote not found in text")
        if m.confidence == "low":
            notes.append("low confidence")
        selected = best is not None and cm.evidence_ok and m.confidence != "low"
        results.append(MatchedAlbum(checked=cm, match=best, score=sc, selected=selected, note=", ".join(notes)))
    return results


def album_track_uris(sp, album_id: str) -> list[str]:
    uris: list[str] = []
    page = sp.album_tracks(album_id, limit=50, market=MARKET)
    while page:
        uris += [t["uri"] for t in page.get("items", []) if t and t.get("uri")]
        page = sp.next(page) if page.get("next") else None
    return uris


def create_playlist(sp, name: str, description: str, uris: list[str], public: bool = False) -> dict:
    playlist = sp.current_user_playlist_create(
        name=name[:100], public=public, collaborative=False, description=description[:300]
    )
    for i in range(0, len(uris), 100):
        sp.playlist_add_items(playlist["id"], uris[i : i + 100])
    return playlist
