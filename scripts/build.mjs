// Builds the extension into dist/ (load it in chrome://extensions → "Load unpacked").
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { marked } from "marked";
import { contentScriptBuild } from "./content-build.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const watch = process.argv.includes("--watch");

// Optional: a Spotify Client ID built in as the default (for a package you give to others, see scripts/package.mjs).
// It is not a secret (sign-in uses PKCE), but each person must be added under User Management in your Spotify app.
const defaultClientId = (process.env.SPOTIFY_CLIENT_ID ?? "").trim();
if (defaultClientId && !/^[0-9a-f]{32}$/i.test(defaultClientId)) {
  console.error(`SPOTIFY_CLIENT_ID does not look like a Spotify Client ID (32 hex characters): ${defaultClientId}`);
  process.exit(1);
}

const common = {
  bundle: true,
  target: "chrome116",
  loader: { ".txt": "text" },
  jsx: "automatic",
  jsxImportSource: "preact",
  logLevel: "info",
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  legalComments: "none",
  define: { __DEFAULT_SPOTIFY_CLIENT_ID__: JSON.stringify(defaultClientId) },
};

const builds = [
  {
    ...common,
    entryPoints: {
      background: join(root, "src/background.ts"),
      sidepanel: join(root, "src/sidepanel/main.tsx"),
      options: join(root, "src/options/main.tsx"),
      help: join(root, "src/help/main.ts"),
    },
    outdir: dist,
    format: "esm",
  },
  { ...contentScriptBuild(common), outdir: dist },
];

function copyStatic() {
  mkdirSync(dist, { recursive: true });
  const noDotfiles = (src) => !/(^|[\\/])\.[^\\/]+$/.test(src);
  cpSync(join(root, "public"), dist, { recursive: true, filter: noDotfiles });
  cpSync(join(root, "_locales"), join(dist, "_locales"), { recursive: true });
  cpSync(join(root, "manifest.json"), join(dist, "manifest.json"));
  buildHelp();
}

/** docs/SETUP.<lang>.md → dist/help.<lang>.html: the setup guide is available offline, inside the extension. */
function buildHelp() {
  const template = readFileSync(join(root, "public/help.template.html"), "utf-8");
  for (const lang of ["pl", "en"]) {
    const md = readFileSync(join(root, `docs/SETUP.${lang}.md`), "utf-8");
    const html = template.replace("{{lang}}", lang).replace("{{content}}", marked.parse(md, { async: false }));
    writeFileSync(join(dist, `help.${lang}.html`), html);
  }
  rmSync(join(dist, "help.template.html"), { force: true });
}

rmSync(dist, { recursive: true, force: true });
copyStatic();
if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  console.log("watching… (static files and docs are copied only at start)");
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
  console.log(`built → ${dist}${defaultClientId ? " (with a default Spotify Client ID)" : ""}`);
}
