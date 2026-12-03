/** The "what is still missing" checklist shown in the side panel and on the settings page. */
import { AppError, toAppError } from "./errors";
import { t } from "./i18n";
import { makeProvider } from "./llm";
import { isValidHttpUrl, originPattern, hostOf, type Settings } from "./settings";
import { isLoggedIn, redirectUri } from "./spotify/auth";

export type CheckId = "llmConfig" | "llmPermission" | "llmServer" | "llmModel" | "spotifyClientId" | "spotifyLogin";
export type CheckStatus = "ok" | "warn" | "error" | "skipped";

export interface Check {
  id: CheckId;
  status: CheckStatus;
  /** What is wrong and how to fix it (for warn/error). */
  problem?: AppError;
  /** Short detail for an ok check, e.g. the model name. */
  info?: string;
}

export const LLM_CHECKS: CheckId[] = ["llmConfig", "llmPermission", "llmServer", "llmModel"];
export const SPOTIFY_CHECKS: CheckId[] = ["spotifyClientId", "spotifyLogin"];

export function llmConfigProblem(s: Settings): AppError | null {
  const { provider, baseUrl, model, apiKey } = s.llm;
  const missing: string[] = [];
  if (!isValidHttpUrl(baseUrl)) missing.push("url");
  if (!model.trim()) missing.push("model");
  if (provider === "anthropic" && !apiKey.trim()) missing.push("key");
  return missing.length ? new AppError("llmNotConfigured", { missing: missing.map((m) => t(`missing_${m}`)).join(", ") }) : null;
}

export const hasModelPermission = (s: Settings) =>
  chrome.permissions.contains({ origins: [originPattern(s.llm.baseUrl)] });

export async function runChecks(s: Settings, signal?: AbortSignal): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (id: CheckId, status: CheckStatus, problem?: AppError, info?: string) => checks.push({ id, status, problem, info });

  // --- model ---
  const cfgProblem = llmConfigProblem(s);
  add("llmConfig", cfgProblem ? "error" : "ok", cfgProblem ?? undefined, cfgProblem ? undefined : `${s.llm.model} · ${hostOf(s.llm.baseUrl)}`);
  let llmOk = !cfgProblem;
  if (llmOk && !(await hasModelPermission(s))) {
    add("llmPermission", "error", new AppError("llmNoPermission", { host: hostOf(s.llm.baseUrl) }));
    llmOk = false;
  } else add("llmPermission", llmOk ? "ok" : "skipped");

  if (llmOk) {
    try {
      const probe = await makeProvider(s.llm).probe(signal);
      add("llmServer", "ok", undefined, hostOf(s.llm.baseUrl));
      if (probe.modelFound === false) {
        const command = s.llm.provider === "ollama" ? `ollama pull ${s.llm.model}` : "";
        add("llmModel", "error", new AppError("llmModelMissing", { model: s.llm.model, command }, probe.models.slice(0, 20).join(", ")));
      } else if (probe.modelFound === null) {
        // The server does not list its models: we will know only after the first request.
        add("llmModel", "warn", new AppError("llmModelUnknown", { model: s.llm.model }), s.llm.model);
      } else add("llmModel", "ok", undefined, s.llm.model);
    } catch (e) {
      add("llmServer", "error", toAppError(e));
      add("llmModel", "skipped");
    }
  } else {
    add("llmServer", "skipped");
    add("llmModel", "skipped");
  }

  // --- Spotify ---
  const clientId = s.spotify.clientId.trim();
  if (!clientId) {
    add("spotifyClientId", "error", new AppError("spotifyNoClientId", { redirect: redirectUri() }));
    add("spotifyLogin", "skipped");
  } else {
    add("spotifyClientId", "ok", undefined, `${clientId.slice(0, 6)}…`);
    const loggedIn = await isLoggedIn(clientId);
    add("spotifyLogin", loggedIn ? "ok" : "error", loggedIn ? undefined : new AppError("spotifyNotLoggedIn"));
  }
  return checks;
}

/** True when none of the given checks failed (warnings are fine). */
export const isReady = (checks: Check[] | null, ids: CheckId[]) =>
  !!checks && ids.every((id) => ["ok", "warn"].includes(checks.find((c) => c.id === id)?.status ?? ""));
