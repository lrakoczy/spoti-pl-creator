// @vitest-environment node
// The built page reader must evaluate to the page content (that is what executeScript returns) and leave no global.
import * as esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { contentScriptBuild } from "../../scripts/content-build.mjs";

test("injected script returns the page content and cleans up", async () => {
  const out = await esbuild.build({ ...contentScriptBuild(), write: false, outdir: "out", logLevel: "silent" });
  const code = out.outputFiles[0].text;
  const body = "Treść artykułu. ".repeat(100);
  const dom = new JSDOM(
    `<html><head><title>T</title><script type="application/ld+json">{"articleBody":"${body}"}</script></head><body><p>x</p></body></html>`,
    { url: "https://example.com/a", runScripts: "outside-only" },
  );
  const r = dom.window.eval(code) as { source: string; title: string; text: string; url: string };
  expect(r.source).toBe("jsonld");
  expect(r.title).toBe("T");
  expect(r.url).toBe("https://example.com/a");
  expect(r.text.length).toBeGreaterThan(1000);
  expect("__spotiPlResult" in dom.window).toBe(false);
});
