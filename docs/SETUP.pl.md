# spoti-pl: konfiguracja wtyczki Chrome

<p class="langswitch"><a href="help.en.html">English</a></p>

Wtyczka znajduje albumy wspomniane w artykule i tworzy z nich playlistę w Spotify. Do działania potrzebuje
dwóch rzeczy, które konfigurujesz raz:

1. **modelu językowego**, który przeczyta artykuł (domyślnie lokalna [Ollama](#ollama));
2. **własnej aplikacji w Spotify Developer Dashboard**, dzięki której wtyczka może utworzyć playlistę na Twoim koncie.

Panel „Gotowość” w wtyczce (panel boczny i strona ustawień) pokazuje, czego jeszcze brakuje,
i przy każdym problemie ma przycisk „Jak to naprawić?”, który prowadzi do odpowiedniej sekcji tej instrukcji.

> W tej instrukcji `<extension-id>` oznacza ID Twojej wtyczki. Na stronie pomocy otwartej z wtyczki
> jest ono wstawione automatycznie, a polecenia można kopiować przyciskiem.

<a id="install"></a>

## 1. Instalacja

**Z gotowej paczki** (plik `spoti-pl-creator-<wersja>.zip`, bez Node.js): rozpakuj ją w miejsce, z którego
folderu nie usuniesz (Chrome wczytuje wtyczkę z niego przy każdym uruchomieniu). W folderze jest `INSTALL.txt`
ze skróconą instrukcją.

**Ze źródeł:** potrzebujesz [Node.js](https://nodejs.org) 20 lub nowszego.

```
npm install
npm run build
```

Potem w Chrome:

1. Otwórz `chrome://extensions` i włącz **Tryb dewelopera** (prawy górny róg).
2. Kliknij **Załaduj rozpakowane** i wskaż folder wtyczki: rozpakowany folder z paczki albo katalog `dist`
   w repozytorium.
3. Przypnij ikonę wtyczki do paska (ikona puzzla → pinezka przy „spoti-pl”).

Po instalacji otworzy się strona ustawień z listą kontrolną.

**ID wtyczki jest stałe.** W `manifest.json` jest zapisany klucz publiczny (`"key"`), więc ID nie zmienia się
między instalacjami ani komputerami. To ważne, bo ID występuje w `OLLAMA_ORIGINS` i w Redirect URI Spotify.
Aktualne ID widać na stronie ustawień (sekcja „O wtyczce”) i w `chrome://extensions`. Klucz tworzy
`npm run gen-key`; nie generuj nowego bez potrzeby (`--force`), bo ID się zmieni i trzeba będzie
poprawić obie konfiguracje.

Po zmianach w kodzie: `npm run build`, potem przycisk odświeżania przy wtyczce w `chrome://extensions`.
Aktualizacja z paczki: zastąp zawartość folderu nową wersją i kliknij odświeżanie. Nie usuwaj wtyczki,
bo usunięcie kasuje jej ustawienia i logowanie do Spotify.

**Paczka dla innej osoby:** `npm run package` buduje wtyczkę i tworzy `release/spoti-pl-creator-<wersja>.zip`.
ID wtyczki jest u wszystkich takie samo, więc polecenia z tej instrukcji pasują do każdej instalacji.
Z `SPOTIFY_CLIENT_ID=<Client ID> npm run package` w paczce będzie wpisany Client ID Twojej aplikacji Spotify
(zobacz [Spotify](#spotify-shared)).

<a id="model"></a>

## 2. Model językowy

Model czyta tekst artykułu i wypisuje albumy (wykonawca, tytuł, rok, cytat). Wybierasz go w ustawieniach
wtyczki → **Model językowy**:

| Dostawca | Adres domyślny | Kiedy wybrać |
|---|---|---|
| **Ollama** (domyślny) | `http://localhost:11434` | lokalnie, za darmo, tekst nie opuszcza komputera |
| **Zgodny z OpenAI** | `http://localhost:1234/v1` | LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI |
| **Anthropic (Claude)** | `https://api.anthropic.com` | najlepsza jakość, płatne, tekst trafia do Anthropic |

Po zapisaniu ustawień Chrome zapyta o zgodę na łączenie się z adresem modelu: zaakceptuj.
Przycisk **Testuj połączenie** sprawdza serwer i obecność modelu.

<a id="ollama"></a>

### Ollama

1. Zainstaluj Ollamę: <https://ollama.com/download>.
2. Pobierz model (jednorazowo, ok. 9 GB):

   ```
   ollama pull qwen3:14b
   ```

   Na słabszym komputerze możesz użyć mniejszego modelu (np. `qwen3:8b`) i wpisać jego nazwę w ustawieniach.
   Mniejsze modele częściej się mylą.
3. Pozwól wtyczce korzystać z Ollamy: [OLLAMA_ORIGINS](#ollama-origins), poniżej.

<a id="ollama-origins"></a>

### OLLAMA_ORIGINS: pozwolenie dla wtyczki

Ollama ze względów bezpieczeństwa odpowiada tylko na zapytania z dozwolonych adresów (originów). Adres wtyczki
(`chrome-extension://<extension-id>`) trzeba dodać do zmiennej środowiskowej `OLLAMA_ORIGINS`. Bez tego
wtyczka zobaczy błąd **„Ollama odrzuca zapytania z tej wtyczki (HTTP 403)”**.

Podaj konkretne ID wtyczki zamiast `chrome-extension://*`. Gwiazdka pozwoliłaby korzystać z Twojej Ollamy
każdej zainstalowanej wtyczce.

**macOS, aplikacja Ollama** (ikona na pasku menu):

```
launchctl setenv OLLAMA_ORIGINS "chrome-extension://<extension-id>"
```

Potem zamknij Ollamę (ikona na pasku menu → Quit Ollama) i uruchom ją ponownie. Ustawienie `launchctl` znika
po restarcie systemu: wtedy wykonaj polecenie jeszcze raz.

**macOS / Linux, serwer uruchamiany ręcznie** (najpierw zamknij aplikację Ollama):

```
OLLAMA_ORIGINS="chrome-extension://<extension-id>" ollama serve
```

Żeby nie wpisywać tego za każdym razem, dodaj do `~/.zshrc` lub `~/.bashrc`:

```
export OLLAMA_ORIGINS="chrome-extension://<extension-id>"
```

**Linux, Ollama jako usługa systemd:**

```
sudo systemctl edit ollama.service
```

W edytorze dopisz:

```
[Service]
Environment="OLLAMA_ORIGINS=chrome-extension://<extension-id>"
```

i uruchom ponownie: `sudo systemctl daemon-reload && sudo systemctl restart ollama`.

**Windows:** zamknij Ollamę (ikona w zasobniku → Quit). Ustawienia → System → Informacje → Zaawansowane ustawienia
systemu → Zmienne środowiskowe → Nowa (zmienne użytkownika): nazwa `OLLAMA_ORIGINS`, wartość
`chrome-extension://<extension-id>`. Uruchom Ollamę ponownie. Możesz też w PowerShell:

```
setx OLLAMA_ORIGINS "chrome-extension://<extension-id>"
```

**Jeśli `OLLAMA_ORIGINS` ma już wartość** (np. dla innej aplikacji), dopisz adres wtyczki po przecinku:
`OLLAMA_ORIGINS="http://moja-aplikacja,chrome-extension://<extension-id>"`.

**Sprawdzenie:** w ustawieniach wtyczki kliknij **Testuj połączenie** albo w panelu bocznym **Sprawdź ponownie**.

<a id="providers"></a>

### Inni dostawcy

**LM Studio:** pobierz model, w zakładce *Developer* kliknij **Start Server**. W ustawieniach wtyczki wybierz
„Zgodny z OpenAI”, adres `http://localhost:1234/v1`, a jako model wpisz identyfikator z LM Studio
(podpowie go pole „Model” po kliknięciu „Testuj połączenie”).

**Inne serwery zgodne z OpenAI** (llama.cpp `llama-server`, vLLM, OpenRouter, OpenAI): adres kończy się na `/v1`,
klucz API wpisz, jeśli serwer go wymaga. Wtyczka prosi o odpowiedź w formacie JSON schema, a jeśli serwer tego
nie obsługuje, przełącza się na zwykły tryb JSON.

**Anthropic (Claude):** utwórz klucz API na <https://platform.claude.com/settings/keys> (konto z doładowanymi
środkami), wybierz „Anthropic (Claude)” i wklej klucz. Domyślny model to `claude-opus-5-5`. Cały artykuł idzie
w jednym zapytaniu; koszt to zwykle ułamek centa do kilku centów za artykuł.

Przy dostawcach zewnętrznych (innych niż `localhost`) tekst artykułu opuszcza komputer. Wtyczka przed
pierwszym wysłaniem pyta o zgodę dla danego serwera. Zgodę można zapamiętać i odwołać w ustawieniach.

Klucz API jest zapisany tylko w tej przeglądarce (`chrome.storage.local`, bez szyfrowania, bez synchronizacji)
i wysyłany wyłącznie pod adres serwera z ustawień.

<a id="spotify"></a>

## 3. Spotify Developer Dashboard

Wtyczka tworzy playlistę przez Twoją własną aplikację w Spotify. Logowanie odbywa się metodą PKCE,
więc potrzebny jest tylko **Client ID** (Client Secret nie jest używany ani przechowywany).

1. Wejdź na <https://developer.spotify.com/dashboard> i zaloguj się kontem Spotify.
2. Kliknij **Create app** i wypełnij:
   - **App name**, **App description**: dowolne, np. „spoti-pl”;
   - **Redirect URIs**: wpisz dokładnie poniższy adres (z ukośnikiem na końcu) i kliknij **Add**:

     ```
     https://<extension-id>.chromiumapp.org/
     ```

   - **Which API/SDKs are you planning to use?**: zaznacz **Web API**;
   - zaakceptuj warunki i kliknij **Save**.
3. W aplikacji otwórz **Settings** i skopiuj **Client ID**.
4. W zakładce **User Management** dodaj swoje konto (imię i e-mail konta Spotify, na którym ma powstać playlista).
   W trybie *Development Mode* aplikacja działa tylko dla dodanych tu osób, a **właściciel aplikacji musi
   mieć Spotify Premium**.
5. W ustawieniach wtyczki → **Spotify** wklej Client ID, kliknij **Zapisz**, potem **Zaloguj do Spotify**
   i zaakceptuj uprawnienia w oknie Spotify.

Wtyczka prosi tylko o uprawnienia `playlist-modify-private` i `playlist-modify-public`: może tworzyć
i uzupełniać playlisty. Nie czyta Twojej biblioteki ani historii słuchania.

Częste błędy w oknie logowania:

| Komunikat Spotify | Przyczyna |
|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | Redirect URI w Dashboard różni się od adresu wtyczki (sprawdź ukośnik na końcu i ID) |
| `INVALID_CLIENT: Invalid client` | zły Client ID w ustawieniach wtyczki |
| błąd 403 przy szukaniu lub tworzeniu playlisty | Twoje konto nie jest dodane w *User Management* albo właściciel aplikacji nie ma Premium |

<a id="spotify-shared"></a>

**Jedna aplikacja Spotify dla kilku osób.** Zamiast zakładać aplikację każdemu, możesz dać innym paczkę
z wpisanym Client ID Twojej aplikacji (`SPOTIFY_CLIENT_ID=<Client ID> npm run package`). Każdą osobę dodajesz
wtedy w *User Management* (imię i e-mail jej konta Spotify). W *Development Mode* to najwyżej 5 osób na aplikację.
Client ID nie jest tajny (logowanie używa PKCE, bez Client Secret). Każdy loguje się własnym kontem, a playlisty
powstają na jego koncie. Wpisany Client ID można zmienić w ustawieniach wtyczki.

<a id="usage"></a>

## 4. Użycie

1. Otwórz artykuł (np. na wyborcza.pl, jeśli masz subskrypcję, zaloguj się w serwisie jak zwykle).
2. Kliknij ikonę wtyczki (albo **Alt+Shift+P**, albo prawy przycisk na stronie → „Utwórz playlistę z albumów
   na tej stronie”). Otworzy się panel boczny.
3. Kliknij **Przeczytaj tę stronę**. Zobaczysz tytuł, liczbę znaków i podgląd tekstu. Jeśli zaznaczysz fragment
   artykułu przed odczytem, możesz wysłać do modelu tylko zaznaczenie.
4. Kliknij **Szukaj albumów**. Lokalny model potrzebuje zwykle od kilkudziesięciu sekund do 2 minut.
5. Sprawdź listę dopasowań: odznacz to, czego nie chcesz. Albumy niepewne albo z cytatem, którego nie ma
   w tekście, są domyślnie odznaczone.
6. Ustaw nazwę i kliknij **Utwórz playlistę**.

Strony, których wtyczka nie może przeczytać (`chrome://…`, Chrome Web Store, PDF-y), obsłużysz przyciskiem
**Wklej tekst**.

<a id="privacy"></a>

## 5. Prywatność

- **Wtyczka nie czyta stron sama z siebie.** Nie ma stałego dostępu do żadnej strony (brak `content_scripts`,
  brak uprawnień do wszystkich stron). Kliknięcie ikony, skrótu lub pozycji w menu kontekstowym daje jej
  tymczasowy dostęp do bieżącej karty (`activeTab`), a treść jest odczytywana dopiero po kliknięciu
  **Przeczytaj tę stronę** (pozycja w menu kontekstowym od razu oznacza taką prośbę).
- Odczyt jest jednorazowy: skrypt zwraca tekst i niczego na stronie nie zostawia.
- Tekst artykułu trafia tylko do wybranego modelu i nie jest zapisywany. Przed wysłaniem do zewnętrznego serwera
  wtyczka pyta o zgodę.
- Do Spotify trafiają tylko nazwy wykonawców i albumów (wyszukiwanie) oraz nazwa i opis playlisty.
- Opcjonalnie możesz pozwolić wtyczce czytać wybraną stronę bez klikania ikony (link pod podglądem tekstu).
  Strona nadal jest czytana tylko na Twoje polecenie. Te zgody widać i można je odebrać w ustawieniach →
  **Prywatność i uprawnienia** albo w `chrome://extensions` → Szczegóły.
- Zapisywane są wyłącznie: ustawienia (w tym klucz API), tokeny Spotify i lista zaufanych serwerów,
  w `chrome.storage.local` tej przeglądarki.

<a id="troubleshooting"></a>

## 6. Rozwiązywanie problemów

| Objaw | Co zrobić |
|---|---|
| „Brak połączenia z serwerem modelu” | uruchom Ollamę / serwer; sprawdź adres w ustawieniach |
| „Ollama odrzuca zapytania z tej wtyczki (HTTP 403)” | ustaw [OLLAMA_ORIGINS](#ollama-origins) i uruchom Ollamę ponownie |
| „Model … nie jest dostępny” | `ollama pull <model>` albo popraw nazwę w ustawieniach |
| „Wtyczka nie ma pozwolenia na łączenie się z …” | kliknij „Nadaj dostęp” i zaakceptuj okno Chrome |
| „Model zwrócił odpowiedź w złym formacie” | spróbuj ponownie; przy małym modelu wybierz większy |
| „Wtyczka nie ma teraz dostępu do tej karty” | kliknij ikonę wtyczki na tej karcie, potem „Przeczytaj tę stronę” |
| „Tekst jest krótki” | to pewnie zajawka za paywallem: zaloguj się, odśwież, przeczytaj ponownie |
| „Okno logowania Spotify zostało zamknięte” | jeśli Spotify pokazało błąd, popraw Redirect URI / Client ID ([Spotify](#spotify)) |
| „Spotify odmówił dostępu (HTTP 403)” | dodaj swoje konto w *User Management*; właściciel aplikacji musi mieć Premium |
| playlista jest publiczna mimo ustawienia „prywatna” | znany problem API Spotify: w aplikacji ⋯ → Ustaw jako prywatną |
| zmienił się ID wtyczki | ktoś wygenerował nowy klucz; popraw `OLLAMA_ORIGINS` i Redirect URI w Spotify |

Szczegóły techniczne każdego błędu są dostępne pod komunikatem („Szczegóły techniczne”).
