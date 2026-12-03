// @vitest-environment jsdom
import { Readability } from "@mozilla/readability";
import { extractPage, htmlToText } from "../core/pageExtract";

const body = "Treść artykułu. ".repeat(100);

test("JSON-LD articleBody, og:title and Spotify embeds (same as test_parse_article_jsonld_and_spotify_embeds)", () => {
  document.documentElement.innerHTML = `<head><meta property="og:title" content="Płyty listopada &amp; inne">
    <script type="application/ld+json">{"@type":"NewsArticle","articleBody":"${body}"}</script></head>
    <body><iframe src="https://open.spotify.com/embed/album/4LH4d3cOWNNsVw41Gqt2kv?utm=1"></iframe>
    <a href="https://open.spotify.com/intl-pl/album/4LH4d3cOWNNsVw41Gqt2kv">x</a></body>`;
  const p = extractPage(document, Readability, "  zaznaczone  ");
  expect(p.title).toBe("Płyty listopada & inne");
  expect(p.text.startsWith("Treść artykułu.")).toBe(true);
  expect(p.source).toBe("jsonld");
  expect(p.spotifyAlbumIds).toEqual(["4LH4d3cOWNNsVw41Gqt2kv"]);
  expect(p.selection).toBe("zaznaczone");
});

test("falls back to Readability and keeps paragraphs", () => {
  const paras = Array.from({ length: 12 }, (_, i) => `<p>Akapit ${i}: ${"Zespół nagrał nową płytę, która brzmi świetnie. ".repeat(6)}</p>`).join("");
  document.documentElement.innerHTML = `<head><title>Recenzja</title></head><body><nav>menu</nav><article><h1>Recenzja</h1>${paras}</article></body>`;
  const p = extractPage(document, Readability);
  expect(p.source).toBe("readability");
  expect(p.title).toBe("Recenzja");
  expect(p.text).toContain("Akapit 0:");
  expect(p.text).toMatch(/Akapit 0:[^\n]*\n\nAkapit 1:/);
  expect(p.text).not.toContain("menu");
});

test("htmlToText", () => {
  expect(htmlToText("<p>a <b>b</b></p><p>c<br>d</p><script>x</script>", document)).toBe("a b\n\nc\nd");
});
