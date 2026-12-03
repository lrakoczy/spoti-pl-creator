import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // Same as esbuild's "text" loader in scripts/build.mjs: import a .txt file as a string.
      name: "txt-as-string",
      enforce: "pre",
      load(id) {
        if (id.endsWith(".txt")) return `export default ${JSON.stringify(readFileSync(id, "utf-8"))};`;
      },
    },
  ],
  define: { __DEFAULT_SPOTIFY_CLIENT_ID__: JSON.stringify("") },
  test: { globals: true, environment: "node", include: ["src/test/**/*.test.ts"] },
});
