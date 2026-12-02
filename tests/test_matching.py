from spoti_pl_creator.models import SpotifyAlbum
from spoti_pl_creator.spotify import MATCH_THRESHOLD, best_candidate, clean_title, score


def alb(name, artists, year=2026, album_type="album", id_=None):
    return SpotifyAlbum(
        id=id_ or name, name=name, artists=artists, year=year, total_tracks=10,
        album_type=album_type, uri=f"spotify:album:{id_ or name}", url="",
    )


def test_clean_title():
    assert clean_title("OK Computer (Deluxe Edition)") == "OK Computer"
    assert clean_title("Abbey Road - 2019 Remaster") == "Abbey Road"
    assert clean_title("Basta") == "Basta"


def test_exact_match_high_score():
    assert score("Cult of Luna", "The Long Road North", 2022, alb("The Long Road North", ["Cult of Luna"], 2022)) >= 95


def test_collaboration_matches_joined_artists():
    c = alb("Some Title", ["The Body", "Cel Genesis"])
    assert score("The Body & Cel Genesis", "Some Title", None, c) >= 95
    assert score("The Body and Cel Genesis", "Some Title", None, c) >= 95


def test_polish_diacritics_ignored():
    c = alb("Złote Przeboje", ["Łąki Łan"])
    assert score("Laki Lan", "Zlote przeboje", None, c) >= 95


def test_prefers_regular_over_deluxe_and_compilation():
    regular = alb("Kid A", ["Radiohead"], 2000, id_="r")
    deluxe = alb("Kid A (Deluxe)", ["Radiohead"], 2000, id_="d")
    comp = alb("Kid A", ["Radiohead"], 2000, album_type="compilation", id_="c")
    best, _ = best_candidate("Radiohead", "Kid A", 2000, [deluxe, comp, regular])
    assert best.id == "r"


def test_series_prefix_matches_subtitle():
    rooster = alb("Year of the Rooster", ["Fucked Up"], id_="r")
    monkey = alb("Year of the Monkey", ["Fucked Up"], id_="m")
    best, sc = best_candidate("Fucked Up", "Grass Can Move Stones Part 3: Year of the Rooster", None, [monkey, rooster])
    assert best.id == "r" and sc >= 95


def test_extra_suffix_in_spotify_title():
    _, sc = best_candidate(")))echo~echo(((", "noizu", None, [alb("noizu ノイズ", [")))echo~echo((("])])
    assert sc >= 95


def test_title_subset_with_wrong_artist_rejected():
    _, sc = best_candidate("Armand Hammer", "Mercy", None, [alb("Mercy Seat", ["Nick Cave"])])
    assert sc < MATCH_THRESHOLD


def test_wrong_artist_below_threshold():
    best, sc = best_candidate("Armand Hammer", "Mercy", None, [alb("Mercy", ["Kanye West"])])
    assert sc < MATCH_THRESHOLD
