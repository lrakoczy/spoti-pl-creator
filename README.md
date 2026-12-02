# spoti-pl-creator

Give it a link to an article (e.g. from Gazeta Wyborcza) and it finds the albums mentioned in the text and
creates a Spotify playlist on your account with their full contents.

```
uv run spoti-pl "https://wyborcza.pl/7,113768,33160584,....html"
```

## How it works

1. **Fetching the article** – for wyborcza.pl the program logs in by itself (Playwright, credentials from `.env`)
   and keeps the session in `.secrets/wyborcza_state.json`. It logs in again only when it detects a paywall.
   Other sites: a plain download plus content extraction (`trafilatura`).
2. **Album extraction** – a local Ollama model (default `qwen3:14b`) returns a list of
   `artist / album / quote / confidence` in an enforced JSON format. Every quote is checked against the text:
   entries whose quote is not found in the article, or with low confidence, are deselected by default.
3. **Spotify matching** – search plus name comparison (ignoring diacritics and suffixes such as "Deluxe",
   and also trying the part of a title after a colon, e.g. "Series Part 3: Title" → "Title").
   Albums embedded in the article as Spotify players take priority.
4. **Confirmation** – a table of matches; toggle entries by number, Enter creates the (private) playlist.

## Setup (one-time)

1. `uv sync` (with the Claude backend: `uv sync --extra claude`), then `uv run playwright install chromium`.
2. `ollama pull qwen3:14b`
3. A Spotify app at <https://developer.spotify.com/dashboard>:
   - Redirect URI: `http://127.0.0.1:8888/callback` (Spotify does not accept `localhost`),
   - API: Web API,
   - under *User Management* add your Spotify e-mail. Development Mode requires a Premium account for the app owner.
4. Fill in `.env` (template: `.env.example`): `WYBORCZA_LOGIN`, `WYBORCZA_PASSWORD`, `SPOTIPY_CLIENT_ID`,
   `SPOTIPY_CLIENT_SECRET`. On the first run your browser will ask for Spotify consent.

## Options

| Option | Effect |
|---|---|
| `--dry-run` | show matches, do not create the playlist |
| `--extract-only` | only the list of albums from the text (no Spotify) |
| `--think` | qwen3 thinking mode: same result on the test article, about 2× slower |
| `--backend claude` | extraction via the Claude API (`ANTHROPIC_API_KEY`) – for comparison |
| `--model M` | a different Ollama model, e.g. `--model qwen2.5:3b` |
| `--text-file F` | text from a file (`-` = stdin) instead of fetching |
| `--name N`, `--public`, `-y` | playlist name, public playlist, no confirmation prompt |
| `--login-headed` | log in to Wyborcza in a visible window (when a CAPTCHA / 2FA shows up) |
| `--relogin` | force a new login |

## Known limitations

- **Private playlists:** Spotify's API sometimes ignores `public: false` and the playlist ends up public
  (a known issue on Spotify's side). The program warns about it; hide the playlist manually in the app if needed.

## Tests

```
uv run pytest            # fast, offline
uv run pytest -m live -s # real models on the test article (tests/fixtures/, not in git)
```

## Notes

- Intended for personal use with your own Wyborcza subscription; respect the terms of the sites you fetch from.
  The article text is not stored in the repository (`tests/fixtures/*.txt` is git-ignored).

## License

Public domain – [The Unlicense](UNLICENSE).
