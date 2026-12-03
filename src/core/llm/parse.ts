/** Validates the model's JSON answer (see EXTRACTION_SCHEMA) without a schema library. */
import type { AlbumMention, Confidence } from "../types";

export class SchemaError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.slice(0, 3).join("; "));
    this.name = "SchemaError";
  }
}

/** Some models wrap JSON in <think> blocks or ``` fences; take the outermost object. */
export function extractJsonText(content: string): string {
  const s = content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  return start >= 0 && end > start ? s.slice(start, end + 1) : s;
}

const CONFIDENCE: Confidence[] = ["high", "medium", "low"];

export function parseExtraction(content: string): AlbumMention[] {
  let data: unknown;
  try {
    data = JSON.parse(extractJsonText(content));
  } catch (e) {
    throw new SchemaError([`invalid JSON: ${(e as Error).message}`]);
  }
  const albums = (data as { albums?: unknown })?.albums;
  if (!Array.isArray(albums)) throw new SchemaError(['field "albums" must be an array']);
  const issues: string[] = [];
  const out: AlbumMention[] = [];
  albums.forEach((raw, i) => {
    const a = raw as Record<string, unknown>;
    const at = (f: string) => `albums[${i}].${f}`;
    if (typeof a !== "object" || a === null) return issues.push(`albums[${i}] must be an object`);
    for (const f of ["artist", "album", "evidence"]) if (typeof a[f] !== "string") issues.push(`${at(f)} must be a string`);
    let year: number | null = null;
    if (a.year !== undefined && a.year !== null) {
      const y = typeof a.year === "string" && /^\d{4}$/.test(a.year) ? Number(a.year) : a.year;
      if (typeof y === "number" && Number.isInteger(y)) year = y;
      else issues.push(`${at("year")} must be an integer or null`);
    }
    if (!CONFIDENCE.includes(a.confidence as Confidence)) issues.push(`${at("confidence")} must be one of high, medium, low`);
    out.push({
      artist: String(a.artist ?? "").trim(),
      album: String(a.album ?? "").trim(),
      year,
      evidence: String(a.evidence ?? ""),
      confidence: a.confidence as Confidence,
    });
  });
  if (issues.length) throw new SchemaError(issues);
  return out.filter((m) => m.artist && m.album);
}
