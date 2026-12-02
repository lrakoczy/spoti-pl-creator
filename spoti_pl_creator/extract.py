"""Extracting mentioned albums from article text with an LLM (Ollama or Claude)."""

from __future__ import annotations

import os
import re
import unicodedata
from typing import Literal

from pydantic import ValidationError
from rapidfuzz import fuzz

from .models import AlbumMention, CheckedMention, ExtractionResult

Backend = Literal["ollama", "claude"]
DEFAULT_OLLAMA_MODEL = "qwen3:14b"
CLAUDE_MODEL = "claude-opus-5-5"

# The example article snippets stay in Polish on purpose: the model must learn to undo Polish declension.
SYSTEM_PROMPT = """\
You are a music editor. You receive the text of an article (usually in Polish). \
List ALL music albums (LP, EP, mixtape, live album released as a record) \
mentioned in it by name, in order of first appearance.

Rules:
- Albums/records/EPs only. Skip individual songs and singles, concerts, tours, festivals, books, films.
- Include both albums that are reviewed and those mentioned in passing: earlier records, records "from years ago", \
records brought up for comparison, joint records with other artists. Go through the text sentence by sentence and \
check every quoted title: if it is the name of a record, it must be on the list.
- Give `artist` and `album` in their original base form, as printed on the cover. Undo Polish declension: \
"na nowej płycie Kayah" → artist "Kayah"; "album Nosowskiej «Basta»" → artist "Katarzyna Nosowska" \
if the full name appears in the text, otherwise "Nosowska".
- Title without quotation marks. Keep the title's original language (do not translate).
- Albums recorded jointly by two artists are written with "&", e.g. artist "Artist A & Artist B".
- Do not guess: every album must have a title and an artist named in the article text.
- When the text says "new album by X" and the title appears elsewhere, combine the information.
- If the album title cannot be determined from the text, do not invent one: skip that album.
- `evidence`: a short (up to ~120 characters) VERBATIM excerpt of the article, copied unchanged, where the album appears.
- `year`: only if it follows from the text or is obvious from context (e.g. a records-of-the-month roundup); otherwise null.
- `confidence`: high = title and artist stated directly; medium = something had to be inferred; \
low = unsure whether it is an album.
- Remove duplicates (the same album mentioned several times = one entry).

Example 1
Text: "Kwartet Błoto zaskoczył mnie płytą «Spirala». To najlepsze, co nagrali od czasu debiutanckiego «Lotu» \
z 2019 r. Najmocniejszy jest singiel «Wiatr»."
Output: {"albums": [
 {"artist": "Błoto", "album": "Spirala", "year": null, \
"evidence": "Kwartet Błoto zaskoczył mnie płytą «Spirala»", "confidence": "high"},
 {"artist": "Błoto", "album": "Lot", "year": 2019, \
"evidence": "od czasu debiutanckiego «Lotu» z 2019 r.", "confidence": "medium"}
]}
("Lotu" → "Lot": declension undone. The single «Wiatr» is not an album.)

Example 2
Text: "Na «Ghosts of Paradise» Kate Tempest wraca do rapu. Dla porównania warto odświeżyć «Let Them Eat Chaos». \
Wcześniej w tym miesiącu Taco Hemingway zagrał w Spodku."
Output: {"albums": [
 {"artist": "Kate Tempest", "album": "Ghosts of Paradise", "year": null, \
"evidence": "Na «Ghosts of Paradise» Kate Tempest wraca do rapu", "confidence": "high"},
 {"artist": "Kate Tempest", "album": "Let Them Eat Chaos", "year": null, \
"evidence": "warto odświeżyć «Let Them Eat Chaos»", "confidence": "high"}
]}
(Taco Hemingway's concert is not an album, so it is not listed.)

Respond only with a JSON object matching the schema.
"""

# Ollama context window: the default is small, and a long text would be silently truncated.
CTX_STEPS = (8192, 16384, 32768)
CHARS_PER_TOKEN = 2.5  # conservative for Polish text
PROMPT_RESERVE_TOKENS = 2500
OUTPUT_RESERVE_TOKENS = 4096
THINK_OUTPUT_RESERVE_TOKENS = 12288  # "thinking" tokens count toward the output limit
CHUNK_CHARS = int((CTX_STEPS[-1] - PROMPT_RESERVE_TOKENS - OUTPUT_RESERVE_TOKENS) * CHARS_PER_TOKEN)
CHUNK_OVERLAP = 1500


class ExtractionError(RuntimeError):
    pass


# ---------- shared ----------


def _user_message(text: str) -> str:
    return f"Article text:\n<article>\n{text}\n</article>"


def normalize(s: str) -> str:
    s = s.lower().replace("ł", "l")
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[„”“\"'«»‘’`]", "", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def dedupe(mentions: list[AlbumMention]) -> list[AlbumMention]:
    seen: dict[tuple[str, str], AlbumMention] = {}
    for m in mentions:
        key = (normalize(m.artist), normalize(m.album))
        if key not in seen:
            seen[key] = m
    return list(seen.values())


def verify_evidence(mentions: list[AlbumMention], text: str, threshold: float = 90) -> list[CheckedMention]:
    """Check that the quote given by the model really occurs in the article."""
    norm_text = normalize(text)
    out = []
    for m in mentions:
        ev = normalize(m.evidence)
        ok = bool(ev) and (ev in norm_text or fuzz.partial_ratio(ev, norm_text) >= threshold)
        if not ok:
            # fallback: the album title itself occurs in the text
            ok = normalize(m.album) in norm_text and len(normalize(m.album)) >= 3
        out.append(CheckedMention(mention=m, evidence_ok=ok))
    return out


def chunk_text(text: str, size: int = CHUNK_CHARS, overlap: int = CHUNK_OVERLAP) -> list[str]:
    if len(text) <= size:
        return [text]
    chunks, start = [], 0
    while start < len(text):
        end = min(len(text), start + size)
        if end < len(text):
            cut = text.rfind("\n", start + size // 2, end)
            end = cut if cut > 0 else end
        chunks.append(text[start:end])
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return chunks


def num_ctx_for(text: str, output_tokens: int = OUTPUT_RESERVE_TOKENS) -> int:
    needed = len(text) / CHARS_PER_TOKEN + PROMPT_RESERVE_TOKENS + output_tokens
    for step in CTX_STEPS:
        if needed <= step:
            return step
    return CTX_STEPS[-1]


# ---------- Ollama ----------


def _ollama_chunk(text: str, model: str, think: bool) -> ExtractionResult:
    import ollama

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": _user_message(text)},
    ]
    out_tokens = THINK_OUTPUT_RESERVE_TOKENS if think else OUTPUT_RESERVE_TOKENS
    options = {"temperature": 0, "num_ctx": num_ctx_for(text, out_tokens), "num_predict": out_tokens}
    schema = ExtractionResult.model_json_schema()
    last_error: Exception | None = None
    for _attempt in range(2):
        try:
            resp = ollama.chat(model=model, messages=messages, format=schema, options=options, think=think)
        except ollama.ResponseError as e:
            if e.status_code == 404:
                raise ExtractionError(f"Model {model} is not available in Ollama. Run: ollama pull {model}") from e
            raise ExtractionError(f"Ollama error: {e.error}") from e
        except (ConnectionError, OSError) as e:
            raise ExtractionError("Cannot connect to Ollama. Run: ollama serve") from e
        content = resp.message.content or ""
        try:
            return ExtractionResult.model_validate_json(content)
        except ValidationError as e:
            last_error = e
            messages += [
                {"role": "assistant", "content": content},
                {"role": "user", "content": f"The response does not match the schema: {e.errors()[:3]}. "
                                            "Fix it and return only the JSON."},
            ]
    raise ExtractionError(f"The model returned invalid JSON: {last_error}")


def extract_ollama(text: str, model: str | None = None, think: bool = False) -> list[AlbumMention]:
    model = model or os.environ.get("OLLAMA_MODEL") or DEFAULT_OLLAMA_MODEL
    mentions: list[AlbumMention] = []
    for chunk in chunk_text(text):
        mentions += _ollama_chunk(chunk, model, think).albums
    return dedupe(mentions)


# ---------- Claude ----------


def extract_claude(text: str, model: str | None = None) -> list[AlbumMention]:
    try:
        import anthropic
    except ImportError as e:
        raise ExtractionError("The claude backend needs the anthropic package: uv sync --extra claude") from e

    client = anthropic.Anthropic()
    response = client.beta.messages.parse(
        model=model or CLAUDE_MODEL,
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": _user_message(text)}],
        output_format=ExtractionResult,
        output_config={"effort": "medium"},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    if response.stop_reason == "refusal":
        raise ExtractionError("Claude declined to answer this request.")
    if response.stop_reason == "max_tokens":
        raise ExtractionError("Claude's response was truncated (max_tokens).")
    if response.parsed_output is None:
        raise ExtractionError("Claude did not return a valid result.")
    return dedupe(response.parsed_output.albums)


# ---------- entry point ----------


def extract_albums(
    text: str, backend: Backend = "ollama", model: str | None = None, think: bool = False
) -> list[CheckedMention]:
    if backend == "ollama":
        mentions = extract_ollama(text, model=model, think=think)
    elif backend == "claude":
        mentions = extract_claude(text, model=model)
    else:
        raise ValueError(f"Unknown backend: {backend}")
    return verify_evidence(mentions, text)
