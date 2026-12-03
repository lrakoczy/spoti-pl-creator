declare module "*.txt" {
  const text: string;
  export default text;
}

/** Spotify Client ID built in by SPOTIFY_CLIENT_ID at build time, or "". */
declare const __DEFAULT_SPOTIFY_CLIENT_ID__: string;
