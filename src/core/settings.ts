/** Settings in chrome.storage.local (not sync: they may hold an API key). */

export type Provider = "ollama" | "openai" | "anthropic";

export interface LlmSettings {
  provider: Provider;
  baseUrl: string;
  model: string;
  apiKey: string;
  think: boolean;
}

export interface Settings {
  version: 1;
  llm: LlmSettings;
  spotify: { clientId: string; market: string };
  playlistPublic: boolean;
  /** Remote model hosts the user agreed to send article text to (local hosts need no consent). */
  trustedHosts: string[];
}

export const PROVIDER_DEFAULTS: Record<Provider, { baseUrl: string; model: string }> = {
  ollama: { baseUrl: "http://localhost:11434", model: "qwen3:14b" },
  openai: { baseUrl: "http://localhost:1234/v1", model: "" },
  anthropic: { baseUrl: "https://api.anthropic.com", model: "claude-opus-5-5" },
};

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  llm: { provider: "ollama", ...PROVIDER_DEFAULTS.ollama, apiKey: "", think: false },
  spotify: { clientId: __DEFAULT_SPOTIFY_CLIENT_ID__, market: "PL" },
  playlistPublic: false,
  trustedHosts: [],
};

const KEY = "settings";

export async function loadSettings(): Promise<Settings> {
  const raw = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  return migrate(raw);
}

export function migrate(raw: Partial<Settings> | undefined): Settings {
  const d = DEFAULT_SETTINGS;
  return {
    version: 1,
    llm: { ...d.llm, ...raw?.llm },
    spotify: { ...d.spotify, ...raw?.spotify },
    playlistPublic: raw?.playlistPublic ?? d.playlistPublic,
    trustedHosts: raw?.trustedHosts ?? [],
  };
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: s });
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && changes[KEY]) cb(migrate(changes[KEY].newValue as Partial<Settings>));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Host-permission pattern for a URL. Match patterns ignore the port, so one pattern covers localhost:11434. */
export function originPattern(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
}

export function isLocalUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost");
  } catch {
    return false;
  }
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export function isValidHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
