/**
 * Pulls the article out of a page's DOM. Runs inside the page (content/readPage.ts), only when the user asks.
 * Order: JSON-LD articleBody first, then a readability extraction, then the visible body text.
 */
import type { PageContent } from "./types";

export const SPOTIFY_ALBUM_RE = /open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(?:embed\/)?album\/([A-Za-z0-9]{22})/g;
export const MIN_FULL_TEXT = 1500;

type ReadabilityCtor = new (doc: Document) => { parse(): { content?: string | null; textContent?: string | null } | null };

export function jsonLdArticleBody(doc: Document): string | null {
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length) {
      const obj = stack.pop();
      if (Array.isArray(obj)) stack.push(...obj);
      else if (obj && typeof obj === "object") {
        const body = (obj as Record<string, unknown>).articleBody;
        if (typeof body === "string" && body.length > 500) return body;
        stack.push(...Object.values(obj).filter((v) => v && typeof v === "object"));
      }
    }
  }
  return null;
}

export function pageTitle(doc: Document): string {
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute("content");
  return (og || doc.title || "").trim();
}

const BLOCK = new Set([
  "P", "DIV", "SECTION", "ARTICLE", "LI", "UL", "OL", "BLOCKQUOTE", "FIGCAPTION", "TR", "TABLE", "PRE",
  "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "FOOTER", "ASIDE",
]);

/** Text of an HTML fragment with paragraph breaks kept (textContent would glue paragraphs together). */
export function htmlToText(html: string, doc: Document): string {
  const root = doc.createElement("div");
  root.innerHTML = html; // inert: an element not attached to any document does not load or run anything
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) parts.push((node.nodeValue ?? "").replace(/\s+/g, " "));
    else if (node.nodeType === 1) {
      const el = node as Element;
      if (el.tagName === "BR") return void parts.push("\n");
      if (el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
      const block = BLOCK.has(el.tagName);
      if (block) parts.push("\n\n");
      el.childNodes.forEach(walk);
      if (block) parts.push("\n\n");
    }
  };
  walk(root);
  return parts
    .join("")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function spotifyAlbumIds(html: string): string[] {
  return [...new Set(Array.from(html.matchAll(SPOTIFY_ALBUM_RE), (m) => m[1]))];
}

export function extractPage(doc: Document, Readability: ReadabilityCtor, selection = "", bodyText?: string): PageContent {
  const base = {
    url: doc.location?.href ?? "",
    title: pageTitle(doc),
    selection: selection.trim(),
    spotifyAlbumIds: spotifyAlbumIds(doc.documentElement.outerHTML),
  };
  const ld = jsonLdArticleBody(doc);
  if (ld) return { ...base, text: ld.trim(), source: "jsonld" };
  try {
    const article = new Readability(doc.cloneNode(true) as Document).parse();
    const text = article?.content ? htmlToText(article.content, doc) : (article?.textContent ?? "").trim();
    if (text) return { ...base, text, source: "readability" };
  } catch {
    /* fall through */
  }
  return { ...base, text: (bodyText ?? doc.body?.textContent ?? "").trim(), source: "body" };
}
