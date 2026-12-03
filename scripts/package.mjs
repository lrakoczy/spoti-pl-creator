// Builds the extension and packs it into release/spoti-pl-creator-<version>.zip, ready to give to someone:
// they unzip it and load the folder in chrome://extensions → "Load unpacked" (no Node.js needed on their side).
//
//   npm run package                                   # they use their own Spotify app (Client ID)
//   SPOTIFY_CLIENT_ID=<your client id> npm run package   # your Spotify app's Client ID built in as the default
//
// The zip holds one folder: the built extension plus INSTALL.txt (Polish and English).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extensionIdFromKey } from "./ext-id.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf-8"));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
if (manifest.version !== pkg.version) {
  console.error(`Version mismatch: manifest.json ${manifest.version}, package.json ${pkg.version}. Make them equal.`);
  process.exit(1);
}
if (!manifest.key) {
  console.error("manifest.json has no \"key\": run npm run gen-key first, so that the extension ID is fixed.");
  process.exit(1);
}

const clientId = (process.env.SPOTIFY_CLIENT_ID ?? "").trim();
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { stdio: "inherit", env: process.env });

const id = extensionIdFromKey(manifest.key);
const name = `spoti-pl-creator-${manifest.version}`;
const release = join(root, "release");
const folder = join(release, name);
rmSync(folder, { recursive: true, force: true });
rmSync(join(release, `${name}.zip`), { force: true });
mkdirSync(release, { recursive: true });
cpSync(join(root, "dist"), folder, { recursive: true });
writeFileSync(join(folder, "INSTALL.txt"), installText(id, Boolean(clientId), manifest.version));

try {
  execFileSync("zip", ["-r", "-X", "-q", `${name}.zip`, name], { cwd: release, stdio: "inherit" });
} catch {
  console.error(`Could not run "zip". The folder is ready: ${folder} (pack it by hand).`);
  process.exit(1);
}
rmSync(folder, { recursive: true, force: true });
console.log(`\npackage → ${join(release, `${name}.zip`)}`);
console.log(`extension ID: ${id}`);
console.log(
  clientId
    ? "Spotify Client ID built in: add each person (name + Spotify e-mail) under User Management in your app (max 5)."
    : "No Spotify Client ID built in: each person sets up their own Spotify app (see INSTALL.txt).",
);

function installText(id, withClientId, version) {
  const origins = `chrome-extension://${id}`;
  const redirect = `https://${id}.chromiumapp.org/`;
  const spotifyPl = withClientId
    ? `   Wtyczka ma już wpisany Client ID aplikacji Spotify osoby, od której ją dostałeś/-aś.
   Wyślij tej osobie imię i adres e-mail swojego konta Spotify: musi Cię dodać w swojej aplikacji
   (Spotify Developer Dashboard → User Management), inaczej Spotify odmówi dostępu (błąd 403).
   Potem w ustawieniach wtyczki kliknij „Zaloguj do Spotify”.
   Możesz też użyć własnej aplikacji Spotify: patrz instrukcja, sekcja 3, i wpisz jej Client ID.`
    : `   Załóż własną aplikację w Spotify Developer Dashboard (https://developer.spotify.com/dashboard),
   wpisz w niej Redirect URI:
       ${redirect}
   zaznacz „Web API”, dodaj swoje konto w „User Management”, skopiuj Client ID do ustawień wtyczki
   i kliknij „Zaloguj do Spotify”. Szczegóły: instrukcja, sekcja 3.`;
  const spotifyEn = withClientId
    ? `   The extension already has the Client ID of the Spotify app of the person who gave it to you.
   Send them the name and e-mail of your Spotify account: they must add you in their app
   (Spotify Developer Dashboard → User Management), otherwise Spotify refuses access (error 403).
   Then click "Sign in to Spotify" in the extension's settings.
   You can also use your own Spotify app instead: see the guide, section 3, and enter its Client ID.`
    : `   Create your own app in the Spotify Developer Dashboard (https://developer.spotify.com/dashboard),
   add this Redirect URI to it:
       ${redirect}
   tick "Web API", add your account under "User Management", copy the Client ID into the extension's
   settings and click "Sign in to Spotify". Details: the guide, section 3.`;

  return `spoti-pl-creator ${version}
Wtyczka Chrome: albumy wspomniane w artykule → playlista w Spotify.
Chrome extension: albums mentioned in an article → a Spotify playlist.
(English below)

=== INSTALACJA ===

1. Przenieś ten folder w miejsce, z którego go nie usuniesz (np. Dokumenty). Chrome wczytuje
   wtyczkę z tego folderu przy każdym uruchomieniu: po jego usunięciu wtyczka przestanie działać.
2. W Chrome otwórz chrome://extensions i włącz „Tryb dewelopera” (prawy górny róg).
3. Kliknij „Załaduj rozpakowane” i wskaż ten folder (ten, w którym jest plik manifest.json).
4. Przypnij ikonę wtyczki (ikona puzzla → pinezka przy „spoti-pl”).

Otworzy się strona ustawień z listą „Gotowość”: pokazuje, czego brakuje, a przycisk
„Instrukcja konfiguracji” otwiera pełną instrukcję z poleceniami do skopiowania.

=== KONFIGURACJA (raz) ===

A. Model językowy, który czyta artykuł. Domyślnie lokalna Ollama (tekst nie opuszcza komputera):
   - zainstaluj Ollamę: https://ollama.com/download
   - pobierz model (ok. 9 GB):  ollama pull qwen3:14b
   - pozwól wtyczce łączyć się z Ollamą (macOS), potem zamknij i uruchom Ollamę ponownie:
       launchctl setenv OLLAMA_ORIGINS "${origins}"
     Inne systemy: instrukcja, sekcja „OLLAMA_ORIGINS”.
   Zamiast Ollamy można w ustawieniach wybrać LM Studio, inny serwer zgodny z OpenAI albo Claude (klucz API).

B. Spotify:
${spotifyPl}

ID wtyczki: ${id} (takie samo u wszystkich, którzy zainstalują tę paczkę).

=== AKTUALIZACJA ===

Zastąp zawartość folderu nową wersją i kliknij „Odśwież” (strzałka) przy wtyczce w chrome://extensions.
Nie usuwaj wtyczki: usunięcie kasuje jej ustawienia i logowanie do Spotify.


=== INSTALLATION ===

1. Move this folder somewhere you will keep it (e.g. Documents). Chrome loads the extension from
   this folder every time it starts: if you delete it, the extension stops working.
2. In Chrome open chrome://extensions and turn on "Developer mode" (top right).
3. Click "Load unpacked" and select this folder (the one that contains manifest.json).
4. Pin the extension's icon (puzzle icon → pin next to "spoti-pl").

The settings page opens with a "Readiness" checklist: it shows what is missing, and the
"Setup guide" button opens the full guide with commands to copy.

=== SETUP (once) ===

A. A language model that reads the article. By default a local Ollama (the text stays on your computer):
   - install Ollama: https://ollama.com/download
   - download the model (about 9 GB):  ollama pull qwen3:14b
   - let the extension connect to Ollama (macOS), then quit and restart Ollama:
       launchctl setenv OLLAMA_ORIGINS "${origins}"
     Other systems: the guide, section "OLLAMA_ORIGINS".
   Instead of Ollama you can pick LM Studio, another OpenAI-compatible server or Claude (API key) in the settings.

B. Spotify:
${spotifyEn}

Extension ID: ${id} (the same for everyone who installs this package).

=== UPDATING ===

Replace the folder's contents with the new version and click "Reload" (arrow) on the extension in chrome://extensions.
Don't remove the extension: removing it deletes its settings and the Spotify sign-in.
`;
}
