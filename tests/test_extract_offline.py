from spoti_pl_creator.extract import chunk_text, dedupe, num_ctx_for, verify_evidence
from spoti_pl_creator.fetch import looks_paywalled, parse_article
from spoti_pl_creator.models import AlbumMention

# Test inputs are Polish on purpose: the app processes Polish articles (diacritics, quote marks).
TEXT = "Kwartet Błoto zaskoczył mnie płytą „Spirala”. To najlepsze od czasu debiutu."


def m(album, evidence, artist="Błoto"):
    return AlbumMention(artist=artist, album=album, evidence=evidence, confidence="high")


def test_verify_evidence_accepts_quote_with_different_quote_marks():
    [c] = verify_evidence([m("Spirala", "zaskoczył mnie płytą «Spirala»")], TEXT)
    assert c.evidence_ok


def test_verify_evidence_rejects_invented():
    [c] = verify_evidence([m("Nieistniejący", "Nagrali też album Nieistniejący w Paryżu")], TEXT)
    assert not c.evidence_ok


def test_dedupe_case_and_diacritics():
    out = dedupe([m("Spirala", "a"), m("spirala", "b", artist="Bloto")])
    assert len(out) == 1


def test_num_ctx_grows_with_text():
    assert num_ctx_for("x" * 1000) == 8192
    assert num_ctx_for("x" * 30_000) == 32768


def test_chunking_covers_whole_text():
    text = "\n".join(f"akapit {i} " + "x" * 200 for i in range(1000))
    chunks = chunk_text(text, size=20_000, overlap=500)
    assert len(chunks) > 1
    assert chunks[0].startswith("akapit 0") and chunks[-1].endswith(text[-50:])


def test_parse_article_jsonld_and_spotify_embeds():
    body = "Treść artykułu. " * 100
    html = f"""<html><head><meta property="og:title" content="Płyty listopada &amp; inne">
    <script type="application/ld+json">{{"@type":"NewsArticle","articleBody":"{body}"}}</script></head>
    <body><iframe src="https://open.spotify.com/embed/album/4LH4d3cOWNNsVw41Gqt2kv?utm=1"></iframe></body></html>"""
    a = parse_article(html, "https://example.com/x")
    assert a.title == "Płyty listopada & inne"
    assert a.text.startswith("Treść artykułu.")
    assert a.spotify_album_ids == ["4LH4d3cOWNNsVw41Gqt2kv"]
    assert not looks_paywalled(html, a)
