/**
 * Thin Spotify Web API client (endpoints after Spotify's 2026 changes):
 * GET /search (limit ≤ 10), GET /albums/{id}, GET /albums/{id}/tracks, POST /me/playlists, POST /playlists/{id}/items.
 */
import { AppError } from "../errors";
import type { SpotifyAlbum } from "../types";
import { accessToken } from "./auth";
import { toSpotifyAlbum, type AlbumSource } from "./match";

const API = "https://api.spotify.com/v1";
const SEARCH_LIMIT = 10;
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(id), reject(new AppError("aborted"))), { once: true });
  });

export class SpotifyApi implements AlbumSource {
  constructor(
    private readonly clientId: string,
    private readonly market = "PL",
  ) {}

  private async request<T>(method: string, pathOrUrl: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : API + pathOrUrl;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const token = await accessToken(this.clientId);
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          signal,
          headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) {
        if (signal?.aborted) throw new AppError("aborted");
        throw new AppError("spotifyHttp", { status: 0 }, (e as Error).message);
      }
      if (res.status === 401 && !refreshed) {
        refreshed = true;
        await accessToken(this.clientId, true);
        continue;
      }
      if (res.status === 429) {
        const wait = Math.min(Number(res.headers.get("Retry-After") ?? "2") || 2, 30);
        if (attempt >= 3) throw new AppError("spotifyRateLimited", { seconds: wait });
        await sleep(wait * 1000, signal);
        continue;
      }
      const text = await res.text();
      const json = text ? JSON.parse(text) : {};
      if (res.status === 403) throw new AppError("spotifyForbidden", {}, json?.error?.message ?? text);
      if (!res.ok) throw new AppError("spotifyHttp", { status: res.status }, json?.error?.message ?? text);
      return json as T;
    }
  }

  async searchAlbums(q: string, signal?: AbortSignal): Promise<SpotifyAlbum[]> {
    const params = new URLSearchParams({ q, type: "album", limit: String(SEARCH_LIMIT), market: this.market });
    const res = await this.request<{ albums?: { items?: unknown[] } }>("GET", `/search?${params}`, undefined, signal);
    return (res.albums?.items ?? []).filter((i) => i && (i as { id?: string }).id).map(toSpotifyAlbum);
  }

  async getAlbum(id: string, signal?: AbortSignal): Promise<SpotifyAlbum> {
    return toSpotifyAlbum(await this.request("GET", `/albums/${id}?market=${this.market}`, undefined, signal));
  }

  async albumTrackUris(id: string, signal?: AbortSignal): Promise<string[]> {
    const uris: string[] = [];
    let next: string | null = `/albums/${id}/tracks?limit=50&market=${this.market}`;
    while (next) {
      const page: { items?: { uri?: string }[]; next?: string | null } = await this.request("GET", next, undefined, signal);
      for (const t of page.items ?? []) if (t?.uri) uris.push(t.uri);
      next = page.next ?? null;
    }
    return uris;
  }

  async createPlaylist(
    name: string,
    description: string,
    uris: string[],
    isPublic: boolean,
    signal?: AbortSignal,
  ): Promise<{ id: string; url: string; public: boolean }> {
    const pl = await this.request<{ id: string; public?: boolean; external_urls?: { spotify?: string } }>(
      "POST",
      "/me/playlists",
      { name: name.slice(0, 100), public: isPublic, collaborative: false, description: description.slice(0, 300) },
      signal,
    );
    for (let i = 0; i < uris.length; i += 100) {
      await this.request("POST", `/playlists/${pl.id}/items`, { uris: uris.slice(i, i + 100) }, signal);
    }
    return { id: pl.id, url: pl.external_urls?.spotify ?? `https://open.spotify.com/playlist/${pl.id}`, public: !!pl.public };
  }
}
