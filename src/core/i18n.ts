/**
 * Translations come from _locales/<lang>/messages.json through chrome.i18n (Chrome picks the browser's language).
 * Variables use {name} (substituted here), so messages never need Chrome's "$" placeholders.
 */
export type Vars = Record<string, string | number>;

export function t(key: string, vars?: Vars): string {
  const raw = (globalThis as { chrome?: typeof chrome }).chrome?.i18n?.getMessage?.(key) || key;
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
}

/** "pl" or "en": which help page and number formatting to use. */
export function uiLang(): "pl" | "en" {
  const lang = (globalThis as { chrome?: typeof chrome }).chrome?.i18n?.getUILanguage?.() ?? "en";
  return lang.toLowerCase().startsWith("pl") ? "pl" : "en";
}
