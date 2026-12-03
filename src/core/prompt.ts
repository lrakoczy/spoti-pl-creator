// The extraction prompt. Its example snippets stay in Polish on purpose: the model must learn to undo Polish declension.
import SYSTEM_PROMPT from "./prompts/extract_albums.txt";

export { SYSTEM_PROMPT };

export const userMessage = (text: string) => `Article text:\n<article>\n${text}\n</article>`;

/** JSON schema of the model's answer, strict-mode compatible. */
export const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    albums: {
      type: "array",
      items: {
        type: "object",
        properties: {
          artist: { type: "string", description: "Artist in base (nominative) form, as printed on the cover." },
          album: { type: "string", description: "Original album title, without quotation marks." },
          year: { type: ["integer", "null"], description: "Release year, if stated in the text." },
          evidence: { type: "string", description: "Short verbatim excerpt of the article where the album is mentioned." },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
        required: ["artist", "album", "year", "evidence", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["albums"],
  additionalProperties: false,
} as const;
