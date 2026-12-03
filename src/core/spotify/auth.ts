/**
 * Spotify login: Authorization Code with PKCE through chrome.identity (no client secret needed).
 * Redirect URI: https://<extension-id>.chromiumapp.org/  (must be added in the Spotify Developer Dashboard).
 */
import { AppError } from "../errors";

const SCOPES = "playlist-modify-private playlist-modify-public";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const KEY = "spotifyTokens";

interface Tokens {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms since epoch
}

export const redirectUri = () => chrome.identity.getRedirectURL();

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function randomString(len = 64): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

async function loadTokens(): Promise<Tokens | null> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Tokens | undefined) ?? null;
}

async function saveTokens(json: Record<string, unknown>, clientId: string, previous?: Tokens): Promise<Tokens> {
  const tokens: Tokens = {
    clientId,
    accessToken: String(json.access_token),
    // Spotify may or may not rotate the refresh token.
    refreshToken: String(json.refresh_token ?? previous?.refreshToken ?? ""),
    expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000,
  };
  await chrome.storage.local.set({ [KEY]: tokens });
  return tokens;
}

async function tokenRequest(params: Record<string, string>): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
  } catch (e) {
    throw new AppError("spotifyHttp", { status: 0 }, (e as Error).message);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

export async function isLoggedIn(clientId: string): Promise<boolean> {
  const t = await loadTokens();
  return !!t && t.clientId === clientId && !!t.refreshToken;
}

export async function logout(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}

export async function login(clientId: string): Promise<void> {
  if (!clientId) throw new AppError("spotifyNoClientId");
  const verifier = randomString(64);
  const state = randomString(24);
  const url = new URL("https://accounts.spotify.com/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: SCOPES,
    redirect_uri: redirectUri(),
    code_challenge_method: "S256",
    code_challenge: await pkceChallenge(verifier),
    state,
  }).toString();

  let responseUrl: string | undefined;
  try {
    responseUrl = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
  } catch (e) {
    // The window was closed. Spotify shows errors such as "INVALID_CLIENT: Invalid redirect URI" in that
    // window instead of redirecting back, so a closed window may also mean a configuration problem.
    throw new AppError("spotifyAuthCancelled", { redirect: redirectUri() }, (e as Error).message);
  }
  const back = new URL(responseUrl ?? "");
  const err = back.searchParams.get("error");
  if (err === "access_denied") throw new AppError("spotifyAuthCancelled", { redirect: redirectUri() }, err);
  if (err) throw new AppError(/redirect/i.test(err) ? "spotifyRedirect" : "spotifyAuthFailed", { redirect: redirectUri() }, err);
  if (back.searchParams.get("state") !== state) throw new AppError("spotifyAuthFailed", { redirect: redirectUri() }, "state mismatch");

  const { ok, json } = await tokenRequest({
    grant_type: "authorization_code",
    code: back.searchParams.get("code") ?? "",
    redirect_uri: redirectUri(),
    client_id: clientId,
    code_verifier: verifier,
  });
  if (!ok) {
    const desc = `${json.error ?? ""} ${json.error_description ?? ""}`.trim();
    throw new AppError(/redirect/i.test(desc) ? "spotifyRedirect" : "spotifyAuthFailed", { redirect: redirectUri() }, desc);
  }
  await saveTokens(json, clientId);
}

/** A valid access token, refreshed when needed. */
export async function accessToken(clientId: string, forceRefresh = false): Promise<string> {
  const t = await loadTokens();
  if (!t || t.clientId !== clientId || !t.refreshToken) throw new AppError("spotifyNotLoggedIn");
  if (!forceRefresh && t.expiresAt - 60_000 > Date.now()) return t.accessToken;
  const { ok, json } = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken, client_id: clientId });
  if (!ok) {
    await logout(); // the refresh token was revoked or belongs to another app
    throw new AppError("spotifyNotLoggedIn", {}, String(json.error_description ?? json.error ?? ""));
  }
  return (await saveTokens(json, clientId, t)).accessToken;
}
