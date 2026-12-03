// Run by "npm version" (the "version" script): copies package.json's new version into manifest.json,
// so that one command bumps both, commits and tags (v<version>), which starts the release workflow.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
const path = join(root, "manifest.json");
const manifest = JSON.parse(readFileSync(path, "utf-8"));
manifest.version = version;
writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n");
console.log(`manifest.json → ${version}`);
