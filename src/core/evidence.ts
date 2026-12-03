/** Quote verification: drops nothing, but marks albums whose quote the model may have made up. */
import { partialRatio } from "./fuzz";
import { normalize } from "./normalize";
import type { AlbumMention, CheckedMention } from "./types";

/** Check that the quote given by the model really occurs in the article. */
export function verifyEvidence(mentions: AlbumMention[], text: string, threshold = 90): CheckedMention[] {
  const normText = normalize(text);
  return mentions.map((m) => {
    const ev = normalize(m.evidence);
    let ok = !!ev && (normText.includes(ev) || partialRatio(ev, normText, threshold) >= threshold);
    if (!ok) {
      // fallback: the album title itself occurs in the text
      const album = normalize(m.album);
      ok = normText.includes(album) && Array.from(album).length >= 3;
    }
    return { mention: m, evidenceOk: ok };
  });
}
