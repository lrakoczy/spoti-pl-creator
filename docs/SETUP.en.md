# spoti-pl: setting up the Chrome extension

<p class="langswitch"><a href="help.pl.html">Polski</a></p>

The extension finds the albums mentioned in an article and turns them into a Spotify playlist. It needs two
things, set up once:

1. **a language model** to read the article (a local [Ollama](#ollama) by default);
2. **your own app in the Spotify Developer Dashboard**, so the extension can create a playlist on your account.

The "Readiness" checklist in the extension (side panel and settings page) shows what is still missing, and each
problem has a "How to fix this" button that opens the right section of this guide.

> In this guide `<extension-id>` stands for your extension's ID. On the help page opened from the extension it is
> filled in for you, and commands can be copied with a button.

<a id="install"></a>

## 1. Installation

**From a ready package** (a `spoti-pl-creator-<version>.zip` file, no Node.js needed): unzip it somewhere you
will keep the folder (Chrome loads the extension from it every time it starts). The folder has an `INSTALL.txt`
with a short version of this guide.

**From source:** you need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run build
```

Then in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and select the extension's folder: the unzipped folder from the package, or the
   `dist` folder of the repository.
3. Pin the extension's icon to the toolbar (puzzle icon → pin next to "spoti-pl").

After installation the settings page opens with the checklist.

**The extension ID is fixed.** `manifest.json` holds a public key (`"key"`), so the ID is the same on every
install and computer. This matters because the ID is part of `OLLAMA_ORIGINS` and of the Spotify Redirect URI.
You can see it on the settings page ("About") and in `chrome://extensions`. The key comes from `npm run gen-key`;
don't generate a new one (`--force`) without a reason: the ID would change and both configurations would need
updating.

After changing the code: `npm run build`, then the reload button on the extension in `chrome://extensions`.
Updating from a package: replace the folder's contents with the new version and click reload. Don't remove the
extension: removing it deletes its settings and the Spotify sign-in.

**A package for someone else:** `npm run package` builds the extension and creates
`release/spoti-pl-creator-<version>.zip`. The extension ID is the same for everyone, so the commands in this guide
fit every install. With `SPOTIFY_CLIENT_ID=<Client ID> npm run package` the package has your Spotify app's Client
ID built in (see [Spotify](#spotify-shared)).

<a id="model"></a>

## 2. Language model

The model reads the article and lists the albums (artist, title, year, quote). Choose it in the extension's
settings → **Language model**:

| Provider | Default address | Choose it when |
|---|---|---|
| **Ollama** (default) | `http://localhost:11434` | local, free, the text never leaves your computer |
| **OpenAI-compatible** | `http://localhost:1234/v1` | LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI |
| **Anthropic (Claude)** | `https://api.anthropic.com` | best quality, paid, the text is sent to Anthropic |

When you save, Chrome asks for permission to connect to the model's address: accept it.
**Test connection** checks the server and whether the model exists.

<a id="ollama"></a>

### Ollama

1. Install Ollama: <https://ollama.com/download>.
2. Download the model (once, about 9 GB):

   ```
   ollama pull qwen3:14b
   ```

   On a less powerful computer you can use a smaller model (e.g. `qwen3:8b`) and enter its name in the settings.
   Smaller models make more mistakes.
3. Let the extension use Ollama: [OLLAMA_ORIGINS](#ollama-origins), below.

<a id="ollama-origins"></a>

### OLLAMA_ORIGINS: allowing the extension

For security, Ollama answers only requests from allowed origins. The extension's origin
(`chrome-extension://<extension-id>`) must be added to the `OLLAMA_ORIGINS` environment variable. Without it the
extension shows **"Ollama rejects requests from this extension (HTTP 403)"**.

Use the exact extension ID rather than `chrome-extension://*`: the wildcard would let every installed
extension use your Ollama.

**macOS, Ollama app** (menu-bar icon):

```
launchctl setenv OLLAMA_ORIGINS "chrome-extension://<extension-id>"
```

Then quit Ollama (menu-bar icon → Quit Ollama) and start it again. The `launchctl` setting is lost when the
computer restarts: run the command again then.

**macOS / Linux, server started by hand** (quit the Ollama app first):

```
OLLAMA_ORIGINS="chrome-extension://<extension-id>" ollama serve
```

To avoid typing it every time, add to `~/.zshrc` or `~/.bashrc`:

```
export OLLAMA_ORIGINS="chrome-extension://<extension-id>"
```

**Linux, Ollama as a systemd service:**

```
sudo systemctl edit ollama.service
```

In the editor add:

```
[Service]
Environment="OLLAMA_ORIGINS=chrome-extension://<extension-id>"
```

and restart: `sudo systemctl daemon-reload && sudo systemctl restart ollama`.

**Windows:** quit Ollama (tray icon → Quit). Settings → System → About → Advanced system settings → Environment
Variables → New (user variables): name `OLLAMA_ORIGINS`, value `chrome-extension://<extension-id>`. Start Ollama
again. Or in PowerShell:

```
setx OLLAMA_ORIGINS "chrome-extension://<extension-id>"
```

**If `OLLAMA_ORIGINS` already has a value** (e.g. for another app), append the extension's origin after a comma:
`OLLAMA_ORIGINS="http://my-app,chrome-extension://<extension-id>"`.

**Check:** click **Test connection** in the extension's settings, or **Check again** in the side panel.

<a id="providers"></a>

### Other providers

**LM Studio:** download a model, and on the *Developer* tab click **Start Server**. In the extension's settings
choose "OpenAI-compatible", address `http://localhost:1234/v1`, and enter the model identifier from LM Studio
(the "Model" field suggests it after "Test connection").

**Other OpenAI-compatible servers** (llama.cpp `llama-server`, vLLM, OpenRouter, OpenAI): the address ends with
`/v1`; enter an API key if the server needs one. The extension asks for a JSON-schema response, and falls back to
plain JSON mode if the server does not support it.

**Anthropic (Claude):** create an API key at <https://platform.claude.com/settings/keys> (the account needs
credits), choose "Anthropic (Claude)" and paste the key. The default model is `claude-opus-5-5`. The whole article
goes in one request; the cost is usually a fraction of a cent to a few cents per article.

With external providers (anything other than `localhost`) the article text leaves your computer. Before the first
request to a server the extension asks for your consent. You can remember it, and revoke it in the settings.

The API key is stored only in this browser (`chrome.storage.local`, unencrypted, not synced) and is sent only to
the server address from the settings.

<a id="spotify"></a>

## 3. Spotify Developer Dashboard

The extension creates the playlist through your own Spotify app. Sign-in uses PKCE, so only the **Client ID** is
needed (the Client Secret is never used or stored).

1. Go to <https://developer.spotify.com/dashboard> and sign in with your Spotify account.
2. Click **Create app** and fill in:
   - **App name**, **App description**: anything, e.g. "spoti-pl";
   - **Redirect URIs**: enter exactly this address (with the trailing slash) and click **Add**:

     ```
     https://<extension-id>.chromiumapp.org/
     ```

   - **Which API/SDKs are you planning to use?**: tick **Web API**;
   - accept the terms and click **Save**.
3. In the app, open **Settings** and copy the **Client ID**.
4. On the **User Management** tab add your account (name and e-mail of the Spotify account that should get the
   playlist). In *Development Mode* the app works only for the people added there, and **the app's owner needs
   Spotify Premium**.
5. In the extension's settings → **Spotify**, paste the Client ID, click **Save**, then **Sign in to Spotify** and
   accept the permissions in Spotify's window.

The extension asks only for `playlist-modify-private` and `playlist-modify-public`: it can create and fill
playlists. It cannot read your library or listening history.

Common errors in the sign-in window:

| Spotify's message | Cause |
|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | the Redirect URI in the Dashboard differs from the extension's (check the trailing slash and the ID) |
| `INVALID_CLIENT: Invalid client` | wrong Client ID in the extension's settings |
| error 403 when searching or creating a playlist | your account is not added under *User Management*, or the app's owner has no Premium |

<a id="spotify-shared"></a>

**One Spotify app for a few people.** Instead of everyone creating an app, you can give others a package with your
app's Client ID built in (`SPOTIFY_CLIENT_ID=<Client ID> npm run package`). Add each person under *User Management*
(name and e-mail of their Spotify account). In *Development Mode* that is at most 5 people per app. The Client ID is
not a secret (sign-in uses PKCE, no Client Secret). Everyone signs in with their own account, and the playlists are
created on it. The built-in Client ID can be changed in the extension's settings.

<a id="usage"></a>

## 4. Usage

1. Open an article (e.g. on wyborcza.pl: if you have a subscription, sign in to the site as usual).
2. Click the extension's icon (or **Alt+Shift+P**, or right-click the page → "Make a playlist from the albums on
   this page"). The side panel opens.
3. Click **Read this page**. You will see the title, the number of characters and a preview of the text. If you
   select part of the article before reading, you can send only the selection to the model.
4. Click **Find albums**. A local model usually needs between half a minute and 2 minutes.
5. Review the matches and untick what you don't want. Uncertain albums, and albums whose quote is not in the text,
   start unticked.
6. Set the name and click **Create playlist**.

Pages the extension cannot read (`chrome://…`, the Chrome Web Store, PDFs) can be handled with **Paste text**.

<a id="privacy"></a>

## 5. Privacy

- **The extension never reads pages on its own.** It has no standing access to any site (no `content_scripts`, no
  all-sites permission). Clicking its icon, its shortcut or its context-menu item gives it temporary access to the
  current tab (`activeTab`), and the content is read only after you click **Read this page** (choosing the
  context-menu item counts as asking for it).
- Reading is one-off: the script returns the text and leaves nothing behind on the page.
- The article text goes only to the model you chose and is not stored. Before sending it to an external server the
  extension asks for consent.
- Spotify receives only artist and album names (for searching) and the playlist's name and description.
- Optionally you can let the extension read a chosen site without clicking the icon (link below the text
  preview). The site is still read only when you ask. These permissions are listed, and can be revoked, in the
  settings → **Privacy and permissions**, or in `chrome://extensions` → Details.
- Only these are stored, in this browser's `chrome.storage.local`: the settings (including the API key), Spotify
  tokens and the list of trusted servers.

<a id="troubleshooting"></a>

## 6. Troubleshooting

| Symptom | What to do |
|---|---|
| "Cannot reach the model server" | start Ollama / the server; check the address in the settings |
| "Ollama rejects requests from this extension (HTTP 403)" | set [OLLAMA_ORIGINS](#ollama-origins) and restart Ollama |
| "The model … is not available" | `ollama pull <model>`, or fix the name in the settings |
| "The extension may not connect to … yet" | click "Grant access" and accept Chrome's prompt |
| "The model returned an answer in the wrong format" | try again; with a small model, choose a bigger one |
| "The extension has no access to this tab right now" | click the extension's icon on that tab, then "Read this page" |
| "The text is short" | probably a teaser behind a paywall: sign in, reload, read again |
| "The Spotify sign-in window was closed" | if Spotify showed an error, fix the Redirect URI / Client ID ([Spotify](#spotify)) |
| "Spotify refused access (HTTP 403)" | add your account under *User Management*; the app's owner needs Premium |
| the playlist is public although "private" was chosen | a known Spotify API issue: in the app ⋯ → Make private |
| the extension ID changed | someone generated a new key; update `OLLAMA_ORIGINS` and the Spotify Redirect URI |

Each error has its technical details under the message ("Technical details").
