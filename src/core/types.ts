/** Data model. */

export type Confidence = "high" | "medium" | "low";

/** One album mentioned in the article (LLM extraction output). */
export interface AlbumMention {
  artist: string;
  album: string;
  year: number | null;
  evidence: string;
  confidence: Confidence;
}

/** A mention after checking that its evidence quote really occurs in the text. */
export interface CheckedMention {
  mention: AlbumMention;
  evidenceOk: boolean;
}

export interface SpotifyAlbum {
  id: string;
  name: string;
  artists: string[];
  year: number | null;
  totalTracks: number;
  albumType: string;
  uri: string;
  url: string;
}

export type MatchNote = "embedded" | "quoteMissing" | "lowConfidence";

export interface MatchedAlbum {
  checked: CheckedMention;
  match: SpotifyAlbum | null;
  score: number;
  selected: boolean;
  notes: MatchNote[];
}

/** What the on-demand page reader returns. */
export interface PageContent {
  url: string;
  title: string;
  text: string;
  selection: string;
  spotifyAlbumIds: string[];
  source: "jsonld" | "readability" | "body" | "manual";
}
