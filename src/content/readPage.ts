/**
 * Injected into the active tab by chrome.scripting.executeScript, and only after the user clicks
 * "Read this page". It reads the DOM once, registers no listeners and changes nothing on the page.
 * The build adds a footer that returns __spotiPlResult as the injection result.
 */
import { Readability } from "@mozilla/readability";
import { extractPage } from "../core/pageExtract";

(globalThis as { __spotiPlResult?: unknown }).__spotiPlResult = extractPage(
  document,
  Readability,
  window.getSelection()?.toString() ?? "",
  document.body?.innerText,
);
