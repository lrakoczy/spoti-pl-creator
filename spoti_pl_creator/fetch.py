"""Fetching an article and extracting its clean text."""

from __future__ import annotations

import html as html_lib
import json
import re
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests
import trafilatura

from . import auth_wyborcza
from .models import Article
from .paths import WYBORCZA_STATE

MIN_FULL_TEXT = 1500
SPOTIFY_ALBUM_RE = re.compile(r"open\.spotify\.com/(?:intl-[a-z]{2}/)?(?:embed/)?album/([A-Za-z0-9]{22})")
PAYWALL_MARKERS = ("article--content-fadeout",)


class FetchError(RuntimeError):
    pass


class PaywallError(FetchError):
    pass


def is_wyborcza(url: str) -> bool:
    host = urlsplit(url).hostname or ""
    return host == "wyborcza.pl" or host.endswith(".wyborcza.pl")


def _with_param(url: str, key: str, value: str) -> str:
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != key] + [(key, value)]
    return urlunsplit(parts._replace(query=urlencode(query), fragment=""))


def _strip_fragment(url: str) -> str:
    return urlunsplit(urlsplit(url)._replace(fragment=""))


def make_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(
        {
            "User-Agent": auth_wyborcza.BROWSER_UA,
            "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
    )
    return s


def load_state_cookies(session: requests.Session, state_path: Path = WYBORCZA_STATE) -> bool:
    """Load cookies from a Playwright storage_state file. Returns False if the file is missing."""
    if not state_path.exists():
        return False
    state = json.loads(state_path.read_text(encoding="utf-8"))
    for c in state.get("cookies", []):
        session.cookies.set(c["name"], c["value"], domain=c.get("domain"), path=c.get("path", "/"))
    return True


def get_html(session: requests.Session, url: str) -> str:
    url = _strip_fragment(url)
    r = session.get(url, timeout=30)
    r.raise_for_status()
    # Wyborcza first serves a JS challenge page ("squid"); the no-JS variant sets a cookie and returns the content.
    if "squid_js=false" in r.text[:5000] and len(r.text) < 60_000:
        r = session.get(_with_param(url, "squid_js", "false"), timeout=30)
        r.raise_for_status()
    r.encoding = r.encoding or "utf-8"
    return r.text


def _jsonld_article_body(html: str) -> str | None:
    for m in re.finditer(r"<script[^>]*application/ld\+json[^>]*>(.*?)</script>", html, re.S | re.I):
        try:
            data = json.loads(m.group(1))
        except json.JSONDecodeError:
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            obj = stack.pop()
            if isinstance(obj, dict):
                body = obj.get("articleBody")
                if isinstance(body, str) and len(body) > 500:
                    return body
                stack.extend(v for v in obj.values() if isinstance(v, (dict, list)))
            elif isinstance(obj, list):
                stack.extend(obj)
    return None


def _title(html: str) -> str | None:
    m = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)', html, re.I)
    if not m:
        m = re.search(r"<title>([^<]+)</title>", html, re.I)
    if not m:
        return None
    return html_lib.unescape(m.group(1)).strip()


def parse_article(html: str, url: str | None) -> Article:
    text = _jsonld_article_body(html)
    if not text:
        text = trafilatura.extract(
            html,
            url=url,
            include_comments=False,
            include_tables=True,
            favor_recall=True,
        ) or ""
    ids = list(dict.fromkeys(SPOTIFY_ALBUM_RE.findall(html)))
    return Article(url=url, title=_title(html), text=text.strip(), spotify_album_ids=ids)


def looks_paywalled(html: str, article: Article) -> bool:
    return len(article.text) < MIN_FULL_TEXT or any(m in html for m in PAYWALL_MARKERS)


def fetch_article(url: str, *, login_headed: bool = False, log=print) -> Article:
    session = make_session()
    if not is_wyborcza(url):
        html = get_html(session, url)
        article = parse_article(html, url)
        if len(article.text) < MIN_FULL_TEXT:
            log(f"Warning: the fetched text is short ({len(article.text)} chars), it may be paywalled.")
        if not article.text:
            raise FetchError("Could not extract the article text. Use --text-file.")
        return article

    if not load_state_cookies(session):
        auth_wyborcza.login(headed=login_headed, log=log)
        load_state_cookies(session)

    html = get_html(session, url)
    article = parse_article(html, url)
    if not looks_paywalled(html, article):
        return article

    log("Looks like a paywall: the session expired or is missing. Logging in again…")
    auth_wyborcza.login(headed=login_headed, log=log)
    session = make_session()
    load_state_cookies(session)
    html = get_html(session, url)
    article = parse_article(html, url)
    if looks_paywalled(html, article):
        raise PaywallError(
            f"Still only a teaser after logging in ({len(article.text)} chars). "
            "Check that the account has an active subscription, or use --text-file."
        )
    return article


def read_text_file(path: str) -> Article:
    text = sys.stdin.read() if path == "-" else Path(path).read_text(encoding="utf-8")
    return Article(url=None, title=None, text=text.strip())
