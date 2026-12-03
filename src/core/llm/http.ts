import { AppError } from "../errors";
import { hostOf } from "../settings";

export interface HttpResult {
  status: number;
  ok: boolean;
  text: string;
  json: unknown;
}

/** fetch + JSON, with network failures and aborts turned into AppErrors. */
export async function http(url: string, init: RequestInit, signal?: AbortSignal): Promise<HttpResult> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal });
  } catch (e) {
    if (signal?.aborted) throw new AppError("aborted");
    throw new AppError("llmUnreachable", { host: hostOf(url) }, (e as Error).message);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: res.status, ok: res.ok, text, json };
}

/** The most useful error text from a JSON error body ({error: "..."} or {error: {message: "..."}}). */
export function errorText(r: HttpResult): string {
  const err = (r.json as { error?: unknown } | null)?.error;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return r.text.slice(0, 300) || `HTTP ${r.status}`;
}

export const joinUrl = (base: string, path: string) => base.replace(/\/+$/, "") + path;
