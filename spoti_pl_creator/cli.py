"""spoti-pl: article → Spotify playlist with the albums mentioned in the text."""

from __future__ import annotations

import argparse
import sys
import time
import warnings

warnings.filterwarnings("ignore", message=".*SOCKS support.*")

from dotenv import load_dotenv  # noqa: E402
from rich.console import Console  # noqa: E402
from rich.table import Table  # noqa: E402

from .paths import ENV_FILE  # noqa: E402

console = Console()


def log(msg: str) -> None:
    console.print(f"[dim]{msg}[/dim]")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="spoti-pl", description=__doc__)
    p.add_argument("url", nargs="?", help="article URL")
    p.add_argument("--text-file", help="instead of fetching: file with the article text ('-' = stdin)")
    p.add_argument("--backend", choices=["ollama", "claude"], default="ollama", help="extraction model (default: ollama)")
    p.add_argument("--model", help="model name (default: OLLAMA_MODEL or qwen3:14b; for claude: claude-opus-5-5)")
    p.add_argument("--think", action="store_true", help="Ollama model thinking mode (slower, sometimes more accurate)")
    p.add_argument("--dry-run", action="store_true", help="show matches, do not create the playlist")
    p.add_argument("--extract-only", action="store_true", help="only list the albums found (no Spotify)")
    p.add_argument("--yes", "-y", action="store_true", help="do not ask for confirmation")
    p.add_argument("--public", action="store_true", help="public playlist (default: private)")
    p.add_argument("--name", help="playlist name (default: article title)")
    p.add_argument("--login-headed", action="store_true", help="log in to Wyborcza in a visible window (CAPTCHA/2FA)")
    p.add_argument("--relogin", action="store_true", help="force a new Wyborcza login")
    args = p.parse_args(argv)
    if not args.url and not args.text_file and not (args.login_headed or args.relogin):
        p.error("give an article URL or --text-file")
    return args


def show_mentions(checked) -> None:
    t = Table(title="Albums found in the article")
    t.add_column("#", justify="right")
    t.add_column("Artist")
    t.add_column("Album")
    t.add_column("Year")
    t.add_column("Confidence")
    t.add_column("Quote in text")
    for i, cm in enumerate(checked, 1):
        m = cm.mention
        t.add_row(str(i), m.artist, m.album, str(m.year or ""), m.confidence, "yes" if cm.evidence_ok else "[red]NO[/red]")
    console.print(t)


def show_matches(matches) -> None:
    t = Table(title="Spotify matches", show_lines=False)
    for col, kw in [("#", {"justify": "right"}), ("✓", {}), ("From article", {}), ("On Spotify", {}),
                    ("Year", {}), ("Tracks", {"justify": "right"}), ("Score", {"justify": "right"}), ("Notes", {})]:
        t.add_column(col, **kw)
    for i, mt in enumerate(matches, 1):
        m = mt.checked.mention
        if mt.match:
            sp = f"{', '.join(mt.match.artists)} – {mt.match.name}"
            year, tracks = str(mt.match.year or ""), str(mt.match.total_tracks)
        else:
            sp, year, tracks = "[red]not found[/red]", "", ""
        t.add_row(str(i), "[green]✓[/green]" if mt.selected else "", f"{m.artist} – {m.album}", sp, year, tracks,
                  f"{mt.score:.0f}", mt.note)
    console.print(t)


def confirm_selection(matches) -> bool:
    """Lets the user toggle entries. Returns False if the user aborted."""
    while True:
        show_matches(matches)
        n_sel = sum(m.selected for m in matches)
        console.print(
            f"Selected: {n_sel}. [bold]Enter[/bold] = create playlist, "
            "numbers (e.g. [bold]3 5[/bold]) = toggle selection, [bold]q[/bold] = abort."
        )
        ans = console.input("> ").strip().lower()
        if ans == "":
            return True
        if ans in {"q", "quit", "n"}:
            return False
        for tok in ans.replace(",", " ").split():
            if tok.isdigit() and 1 <= int(tok) <= len(matches):
                mt = matches[int(tok) - 1]
                if mt.match is None:
                    console.print(f"[yellow]#{tok}: no Spotify match, cannot be selected.[/yellow]")
                else:
                    mt.selected = not mt.selected


def main(argv: list[str] | None = None) -> int:
    load_dotenv(ENV_FILE)
    args = parse_args(argv)

    from . import auth_wyborcza, fetch
    from .extract import ExtractionError, extract_albums

    try:
        if args.relogin or (args.login_headed and not args.url):
            auth_wyborcza.login(headed=args.login_headed, log=log)
            if not args.url and not args.text_file:
                return 0

        if args.text_file:
            article = fetch.read_text_file(args.text_file)
        else:
            with console.status("Fetching the article…"):
                article = fetch.fetch_article(args.url, login_headed=args.login_headed, log=log)
        console.print(f"[bold]{article.title or 'Article'}[/bold]  ({len(article.text)} characters of text)")
        if article.spotify_album_ids:
            log(f"The article embeds {len(article.spotify_album_ids)} Spotify albums.")

        t0 = time.monotonic()
        label = args.model or ("claude-opus-5-5" if args.backend == "claude" else "local model")
        with console.status(f"Looking for albums in the text ({args.backend}: {label})…"):
            checked = extract_albums(article.text, backend=args.backend, model=args.model, think=args.think)
        log(f"Extraction: {time.monotonic() - t0:.1f} s")
        if not checked:
            console.print("[yellow]No albums found in the text.[/yellow]")
            return 1
        show_mentions(checked)
        if args.extract_only:
            return 0

        from . import spotify

        sp = spotify.client()
        matches = spotify.match_all(sp, checked, article.spotify_album_ids, log=log)

        if args.dry_run:
            show_matches(matches)
            return 0
        if args.yes:
            show_matches(matches)
        elif not confirm_selection(matches):
            console.print("Aborted.")
            return 1

        chosen = [m for m in matches if m.selected and m.match]
        if not chosen:
            console.print("[yellow]Nothing selected, no playlist created.[/yellow]")
            return 1
        uris: list[str] = []
        with console.status("Fetching track lists…"):
            for m in chosen:
                uris += spotify.album_track_uris(sp, m.match.id)
        name = args.name or article.title or "Albums from the article"
        desc = f"Albums mentioned in the article: {article.url}" if article.url else "Albums mentioned in the article"
        with console.status("Creating the playlist…"):
            pl = spotify.create_playlist(sp, name, desc, uris, public=args.public)
        console.print(
            f"[green]Done:[/green] \"{name}\" – {len(chosen)} albums, {len(uris)} tracks\n"
            f"{pl.get('external_urls', {}).get('spotify', pl.get('id'))}"
        )
        if not args.public and pl.get("public"):
            console.print(
                "[yellow]Note:[/yellow] Spotify ignored the \"private\" setting (a known issue with their API). "
                "If you want, hide the playlist manually in the app: ⋯ → Make private / Remove from profile."
            )
        return 0
    except (auth_wyborcza.LoginError, fetch.FetchError, ExtractionError) as e:
        console.print(f"[red]Error:[/red] {e}")
        return 2
    except Exception as e:
        from spotipy.exceptions import SpotifyException
        from spotipy.oauth2 import SpotifyOauthError

        if isinstance(e, SpotifyOauthError):
            console.print(f"[red]Spotify login error:[/red] {e}\n"
                          "Check SPOTIPY_CLIENT_ID / SPOTIPY_CLIENT_SECRET / SPOTIPY_REDIRECT_URI in .env.")
            return 2
        if isinstance(e, SpotifyException):
            hint = ""
            if e.http_status == 403:
                hint = ("\nSpotify Development Mode requires Premium for the app owner, and your account "
                        "must be added under the app's User Management.")
            console.print(f"[red]Spotify error ({e.http_status}):[/red] {e.msg}{hint}")
            return 2
        raise
    except KeyboardInterrupt:
        console.print("\nAborted.")
        return 130


if __name__ == "__main__":
    sys.exit(main())
