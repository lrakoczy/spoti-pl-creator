// esbuild options for the script injected into a page (shared by build.mjs and the tests).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Injected only when the user asks to read the page (chrome.scripting.executeScript with `files`).
 * An injected file returns the value of its last expression, hence the footer, which also removes the global.
 */
export function contentScriptBuild(common = {}) {
  return {
    ...common,
    bundle: true,
    entryPoints: { "content/readPage": join(root, "src/content/readPage.ts") },
    format: "iife",
    target: "chrome116",
    footer: {
      js: ";(() => { const r = globalThis.__spotiPlResult; delete globalThis.__spotiPlResult; return r; })();",
    },
  };
}
