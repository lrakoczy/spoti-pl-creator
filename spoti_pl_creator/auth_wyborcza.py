"""Automatic login to Wyborcza (Playwright) and session persistence.

Selectors and URLs live here so they are easy to fix when Wyborcza changes its site.
The password never ends up in logs or error messages.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

from .paths import SECRETS_DIR, WYBORCZA_STATE

LOGIN_URL = "https://login.wyborcza.pl/"
# The has-text values are Wyborcza's (Polish) UI labels, not translatable.
WYBORCZA_FORM = 'form.account-form-slide:has-text("Zaloguj się kontem Wyborcza")'
EMAIL_INPUT = f'{WYBORCZA_FORM} input[name="email"]'
PASSWORD_INPUT = f'{WYBORCZA_FORM} input[name="password"]'
SUBMIT_BUTTON = f'{WYBORCZA_FORM} button[type="submit"]:has-text("Zaloguj")'
COOKIE_ACCEPT = "#onetrust-accept-btn-handler"

BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"
)

HEADLESS_TIMEOUT_S = 45
HEADED_TIMEOUT_S = 300

# Fragments of Wyborcza's (Polish) form error messages.
ERROR_KEYWORDS = ("nieprawidłow", "błęd", "błąd", "niepoprawn", "spróbuj ponownie")


class LoginError(RuntimeError):
    pass


def _credentials() -> tuple[str | None, str | None]:
    return os.environ.get("WYBORCZA_LOGIN") or None, os.environ.get("WYBORCZA_PASSWORD") or None


def _logged_in(page) -> bool:
    if "login.wyborcza.pl" not in page.url:
        return True
    try:
        return not page.locator(EMAIL_INPUT).first.is_visible()
    except Exception:
        return False


def _visible_error(page) -> str | None:
    """Return a visible form error message (never includes credentials)."""
    try:
        text = page.locator(WYBORCZA_FORM).first.inner_text(timeout=1000)
    except Exception:
        return None
    for line in text.splitlines():
        if any(k in line.lower() for k in ERROR_KEYWORDS):
            return line.strip()
    return None


def login(*, headed: bool = False, state_path: Path = WYBORCZA_STATE, log=print) -> Path:
    """Log in to Wyborcza and save the session cookies to `state_path`.

    headless: requires WYBORCZA_LOGIN and WYBORCZA_PASSWORD.
    headed: opens a visible window; credentials from .env are filled in automatically (if present),
            and you finish CAPTCHA / 2FA by hand.
    """
    from playwright.sync_api import TimeoutError as PWTimeout
    from playwright.sync_api import sync_playwright

    email, password = _credentials()
    if not headed and not (email and password):
        raise LoginError(
            "WYBORCZA_LOGIN / WYBORCZA_PASSWORD missing in .env. "
            "Fill them in or log in manually: spoti-pl --login-headed"
        )

    SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    SECRETS_DIR.chmod(0o700)
    timeout_s = HEADED_TIMEOUT_S if headed else HEADLESS_TIMEOUT_S
    log(f"Logging in to Wyborcza ({'visible window' if headed else 'headless'})…")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not headed)
        context = browser.new_context(locale="pl-PL", user_agent=BROWSER_UA, viewport={"width": 1280, "height": 900})
        page = context.new_page()
        try:
            page.goto(LOGIN_URL, wait_until="domcontentloaded", timeout=45_000)
            try:
                page.locator(COOKIE_ACCEPT).click(timeout=8_000)
            except PWTimeout:
                pass

            if email and password:
                page.locator(EMAIL_INPUT).first.fill(email, timeout=15_000)
                page.locator(PASSWORD_INPUT).first.fill(password)
                page.locator(SUBMIT_BUTTON).first.click()
            if headed:
                log(f"Finish logging in in the opened window (you have {HEADED_TIMEOUT_S // 60} min).")

            deadline = time.monotonic() + timeout_s
            while time.monotonic() < deadline:
                if _logged_in(page):
                    break
                if not headed and (err := _visible_error(page)):
                    raise LoginError(f"Wyborcza rejected the login: {err}")
                page.wait_for_timeout(500)
            else:
                shot = SECRETS_DIR / "login_failed.png"
                page.screenshot(path=str(shot))
                raise LoginError(
                    f"Login did not finish within {timeout_s} s (screenshot: {shot}). "
                    "If a CAPTCHA appeared, use: spoti-pl --login-headed"
                )

            # give the redirect a moment to set cookies
            try:
                page.wait_for_load_state("networkidle", timeout=10_000)
            except PWTimeout:
                pass
            context.storage_state(path=str(state_path))
        finally:
            browser.close()

    state_path.chmod(0o600)
    log("Logged in, session saved.")
    return state_path
