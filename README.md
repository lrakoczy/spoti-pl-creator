# spoti-pl-creator

A Chrome extension that finds the albums mentioned in an article (e.g. a monthly roundup on Gazeta Wyborcza)
and turns them into a Spotify playlist with their full contents.

Open the article, click the extension's icon, then **Read this page** → **Find albums** → **Create playlist**.

## How it works

1. **Reading the page, only on request.** The extension has no standing access to any site. Clicking its icon
   (or Alt+Shift+P, or the context-menu item) gives it temporary access to the current tab, and the article is
   read only when you click **Read this page**. It reads the page you are already logged in to, so paywalled
   articles you subscribe to work. Text comes from the article's JSON-LD `articleBody`, or a Readability
   extraction. You can also send only the selected text, or paste text by hand.
2. **Album extraction.** A language model returns `artist / album / year / quote / confidence` in an enforced
   JSON format. Every quote is checked against the text; albums whose quote is not in the article, or with low
   confidence, start unticked. Models: a local [Ollama](https://ollama.com) (default `qwen3:14b`, the text never
   leaves your computer), any OpenAI-compatible server (LM Studio, llama.cpp, OpenRouter…), or Claude via the
   Anthropic API. Before text goes to an external server, the extension asks for consent.
3. **Spotify matching.** Search plus name comparison (ignoring diacritics and suffixes such as "Deluxe", and
   trying the part of a title after a colon, e.g. "Series Part 3: Title" → "Title"). Albums embedded in the
   article as Spotify players take priority.
4. **Confirmation.** A list of matches with checkboxes, the playlist name and a public/private switch.

A **Readiness** checklist (side panel and settings page) shows what is not set up yet and how to fix it, with
ready-to-copy commands.

## Setup

```
npm install
npm run build
```

Then `chrome://extensions` → Developer mode → **Load unpacked** → the `dist` folder.

**Giving it to someone else** (no Node.js or Chrome Web Store on their side): `npm run package` creates
`release/spoti-pl-creator-<version>.zip` with the built extension and an `INSTALL.txt` (Polish and English).
They unzip it and load the folder the same way. With `SPOTIFY_CLIENT_ID=<your Client ID> npm run package` your
Spotify app's Client ID is built in, so they don't need their own Spotify app: add each of them under
*User Management* in your app (Development Mode allows 5 people).

Ready packages are published under the repository's **Releases** (built by GitHub Actions for every version tag).
To build your Client ID into them, set the repository variable `SPOTIFY_CLIENT_ID`
(Settings → Secrets and variables → Actions → Variables).

The full guide covers Ollama's `OLLAMA_ORIGINS`, the Spotify Developer Dashboard and the fixed extension ID.
It is also bundled in the extension as its help page:
[docs/SETUP.en.md](docs/SETUP.en.md) · [po polsku: docs/SETUP.pl.md](docs/SETUP.pl.md).

The extension's ID is `lgkhhambcnbgmdifgnhemdjphbehiamp` (fixed by the public key in `manifest.json`).

## Development

| Command | What it does |
|---|---|
| `npm run build` | build into `dist/` |
| `npm run watch` | rebuild on changes (reload the extension in `chrome://extensions` afterwards) |
| `npm test` | unit tests (Vitest) |
| `LIVE=1 npx vitest run src/test/live.test.ts` | real extraction with a local Ollama; needs the article text in `src/test/fixtures/listopad_2026.txt` (not in git) |
| `npm run typecheck` | TypeScript |
| `npm version patch` (or `minor`, `1.0.0`…) | bump the version in `package.json` and `manifest.json`, commit and tag; `git push --follow-tags` then publishes a GitHub Release with the zip (`.github/workflows/release.yml`) |
| `npm run package` | build and pack into `release/spoti-pl-creator-<version>.zip` (`SPOTIFY_CLIENT_ID=…` to build in a Client ID) |
| `npm run gen-key` | print the extension ID (`--force` makes a new key and changes the ID) |

Layout: `src/core` (extraction, matching, Spotify, settings: no UI), `src/sidepanel`, `src/options`,
`src/content/readPage.ts` (the script injected into a page on request), `_locales/{pl,en}` (all UI text),
`docs/` (setup guide), `public/` (HTML, CSS, icons).

The matching scores were tuned in an earlier Python version of this project (rapidfuzz);
`src/test/golden.json` holds its results, and the tests check that the TypeScript code still gives them.

## Known limitations

- **Private playlists:** Spotify's API sometimes ignores `public: false` and the playlist ends up public (a known
  issue on Spotify's side). The extension warns about it; hide the playlist manually in the app if needed.
- In Spotify's *Development Mode* the app works only for accounts added under *User Management*, and its owner
  needs Premium.

## Notes

Intended for personal use with your own subscriptions; respect the terms of the sites you read.
The article text is not stored anywhere, and the test article is not in the repository.

## License

Public domain – [The Unlicense](UNLICENSE).
