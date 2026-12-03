/**
 * Errors the UI knows how to explain. Each code has two messages in _locales:
 *   err_<code>  – what went wrong,   hint_<code> – how to fix it.
 * `vars` fill the {placeholders}; `details` is the raw technical message, shown folded.
 */
export type ErrorCode =
  | "llmNotConfigured"
  | "llmNoPermission"
  | "llmUnreachable"
  | "ollamaOrigin"
  | "llmModelMissing"
  | "llmModelUnknown"
  | "llmAuth"
  | "llmBadResponse"
  | "llmRefusal"
  | "llmTruncated"
  | "llmHttp"
  | "spotifyNoClientId"
  | "spotifyNotLoggedIn"
  | "spotifyForbidden"
  | "spotifyRedirect"
  | "spotifyAuthFailed"
  | "spotifyAuthCancelled"
  | "spotifyRateLimited"
  | "spotifyHttp"
  | "pageRestricted"
  | "pageNoAccess"
  | "pageFileAccess"
  | "pageEmpty"
  | "aborted"
  | "unknown";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly vars: Record<string, string | number> = {},
    readonly details = "",
  ) {
    super(details ? `${code}: ${details}` : code);
    this.name = "AppError";
  }
}

export const isAbort = (e: unknown) =>
  (e instanceof AppError && e.code === "aborted") ||
  (e instanceof DOMException && e.name === "AbortError") ||
  (e instanceof Error && e.name === "APIUserAbortError");

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (isAbort(e)) return new AppError("aborted");
  return new AppError("unknown", {}, e instanceof Error ? e.message : String(e));
}
