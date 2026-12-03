import { t, uiLang } from "../core/i18n";

export const extensionOrigin = () => `chrome-extension://${chrome.runtime.id}`;

export function openHelp(anchor = "") {
  chrome.tabs.create({ url: chrome.runtime.getURL(`help.${uiLang()}.html${anchor ? `#${anchor}` : ""}`) });
}

export const openOptions = () => chrome.runtime.openOptionsPage();

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** True if _locales has this key (t() falls back to the key itself). */
export const hasMessage = (key: string) => !!chrome.i18n.getMessage(key);

export const formatNumber = (n: number) => n.toLocaleString(uiLang() === "pl" ? "pl-PL" : "en-US");

export function formatSeconds(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? t("secondsShort", { n: s }) : t("minutesShort", { m: Math.floor(s / 60), s: String(s % 60).padStart(2, "0") });
}
