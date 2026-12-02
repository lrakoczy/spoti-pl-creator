"""Live tests: a real model on the text of the test article.

Run: uv run pytest -m live -s
Requires: tests/fixtures/listopad_2026.txt and tests/fixtures/listopad_2026_expected.json
(a list [{"artist": ..., "album": ...}] written down by hand from the article).
"""

import json
import time
from pathlib import Path

import pytest

from spoti_pl_creator.extract import extract_albums, normalize

FIX = Path(__file__).parent / "fixtures"
TEXT = FIX / "listopad_2026.txt"
EXPECTED = FIX / "listopad_2026_expected.json"

pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(not (TEXT.exists() and EXPECTED.exists()), reason="article fixture missing"),
]


def _key(artist: str, album: str) -> str:
    return normalize(album)


def _report(name: str, found, expected, seconds: float) -> float:
    exp = {_key(e["artist"], e["album"]): e for e in expected}
    got = {_key(c.mention.artist, c.mention.album): c for c in found}
    hit = exp.keys() & got.keys()
    missing = [f'{exp[k]["artist"]} – {exp[k]["album"]}' for k in exp.keys() - got.keys()]
    extra = [f"{got[k].mention.artist} – {got[k].mention.album}" for k in got.keys() - exp.keys()]
    recall = len(hit) / len(exp) if exp else 1.0
    print(f"\n[{name}] {seconds:.0f} s, found {len(hit)}/{len(exp)} ({recall:.0%})")
    print("  missing:", missing or "-")
    print("  extra:", extra or "-")
    return recall


@pytest.mark.parametrize(
    "backend,think",
    [("ollama", False), ("ollama", True), pytest.param("claude", False, marks=pytest.mark.claude)],
)
def test_extraction_recall(backend, think):
    if backend == "claude":
        import os

        if not os.environ.get("ANTHROPIC_API_KEY"):
            pytest.skip("ANTHROPIC_API_KEY not set")
    text = TEXT.read_text(encoding="utf-8")
    expected = json.loads(EXPECTED.read_text(encoding="utf-8"))
    t0 = time.monotonic()
    found = extract_albums(text, backend=backend, think=think)
    recall = _report(f"{backend}{' +think' if think else ''}", found, expected, time.monotonic() - t0)
    assert recall >= 0.8
