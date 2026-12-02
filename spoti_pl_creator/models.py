from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, Field


class AlbumMention(BaseModel):
    """One album mentioned in the article (LLM extraction output)."""

    artist: str = Field(description="Artist in base (nominative) form, as printed on the cover.")
    album: str = Field(description="Original album title, without quotation marks.")
    year: int | None = Field(default=None, description="Release year, if stated in the text.")
    evidence: str = Field(description="Short verbatim excerpt of the article where the album is mentioned.")
    confidence: Literal["high", "medium", "low"]


class ExtractionResult(BaseModel):
    albums: list[AlbumMention]


@dataclass
class Article:
    url: str | None
    title: str | None
    text: str
    spotify_album_ids: list[str] = field(default_factory=list)


@dataclass
class CheckedMention:
    """A mention after checking that its evidence quote really occurs in the text."""

    mention: AlbumMention
    evidence_ok: bool


@dataclass
class SpotifyAlbum:
    id: str
    name: str
    artists: list[str]
    year: int | None
    total_tracks: int
    album_type: str
    uri: str
    url: str


@dataclass
class MatchedAlbum:
    checked: CheckedMention
    match: SpotifyAlbum | None
    score: float
    selected: bool
    note: str = ""
