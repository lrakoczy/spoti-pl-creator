/** Reading the active tab, on explicit request only (see content/readPage.ts). */
import { AppError } from "./errors";
import type { PageContent } from "./types";

function mapInjectionError(message: string): AppError {
  if (/file:\/\//i.test(message)) return new AppError("pageFileAccess", {}, message);
  if (/chrome:\/\/|chrome-extension:\/\/|edge:\/\/|about:|devtools:|view-source:|extensions gallery|webstore|cannot be scripted/i.test(message))
    return new AppError("pageRestricted", {}, message);
  return new AppError("pageNoAccess", {}, message);
}

export async function activeTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new AppError("pageNoAccess", {}, "no active tab");
  return tab.id;
}

/**
 * Works when the extension has access to the tab: after a click on its icon, its context-menu item or
 * its keyboard shortcut (activeTab), or for sites the user granted permanently.
 */
export async function readTab(tabId?: number): Promise<PageContent> {
  const target = tabId ?? (await activeTabId());
  let results: chrome.scripting.InjectionResult<unknown>[];
  try {
    results = await chrome.scripting.executeScript({ target: { tabId: target }, files: ["content/readPage.js"] });
  } catch (e) {
    throw mapInjectionError((e as Error).message ?? String(e));
  }
  const page = results?.[0]?.result as PageContent | undefined;
  if (!page || !(page.text || page.selection)) throw new AppError("pageEmpty");
  return page;
}

/** Remember access to a site, so it can be read without clicking the icon first. Must run in a click handler. */
export function requestSiteAccess(url: string): Promise<boolean> {
  const u = new URL(url);
  return chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
}

export async function hasSiteAccess(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return await chrome.permissions.contains({ origins: [`${u.protocol}//${u.hostname}/*`] });
  } catch {
    return false;
  }
}
