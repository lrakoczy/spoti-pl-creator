import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { AppError, ErrorCode } from "../core/errors";
import { t } from "../core/i18n";
import type { Check, CheckStatus } from "../core/readiness";
import type { Provider } from "../core/settings";
import { copyText, extensionOrigin, hasMessage, openHelp, openOptions } from "./helpers";

export function StatusIcon({ status }: { status: CheckStatus | "checking" }) {
  const sign = { ok: "✓", warn: "!", error: "✕", skipped: "–", checking: "…" }[status];
  return (
    <span class={`status ${status}`} aria-label={t(`status_${status}`)} role="img">
      {sign}
    </span>
  );
}

export function Copyable({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="copyable">
      <pre aria-label={label}>{text}</pre>
      <button
        class="small"
        onClick={async () => {
          if (await copyText(text)) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }
        }}
      >
        {copied ? t("copied") : t("copy")}
      </button>
    </div>
  );
}

/** Where in the setup guide each problem is explained. */
function helpAnchor(code: ErrorCode, provider?: Provider): string {
  const map: Partial<Record<ErrorCode, string>> = {
    llmNotConfigured: "model",
    llmNoPermission: "model",
    llmUnreachable: provider && provider !== "ollama" ? "providers" : "ollama",
    ollamaOrigin: "ollama-origins",
    llmModelMissing: provider && provider !== "ollama" ? "providers" : "ollama",
    llmModelUnknown: "providers",
    llmAuth: "providers",
    spotifyNoClientId: "spotify",
    spotifyForbidden: "spotify",
    spotifyRedirect: "spotify",
    spotifyAuthCancelled: "spotify",
    spotifyAuthFailed: "spotify",
    pageNoAccess: "privacy",
    pageRestricted: "usage",
    pageFileAccess: "usage",
    pageEmpty: "usage",
  };
  return map[code] ?? "troubleshooting";
}

export interface ProblemHandlers {
  grantModel?: () => void;
  spotifyLogin?: () => void;
  pasteText?: () => void;
  retry?: () => void;
}

export function ProblemView({
  error,
  provider,
  handlers = {},
  warn = false,
}: {
  error: AppError;
  provider?: Provider;
  handlers?: ProblemHandlers;
  warn?: boolean;
}) {
  const { code, vars, details } = error;
  const hintKey = provider && hasMessage(`hint_${code}_${provider}`) ? `hint_${code}_${provider}` : `hint_${code}`;
  const origin = extensionOrigin();
  const copies: { label: string; text: string }[] = [];
  if (code === "ollamaOrigin") {
    copies.push(
      { label: t("copyMacApp"), text: `launchctl setenv OLLAMA_ORIGINS "${origin}"` },
      { label: t("copyTerminal"), text: `OLLAMA_ORIGINS="${origin}" ollama serve` },
    );
  }
  if (code === "llmModelMissing" && vars.command) copies.push({ label: t("copyCommand"), text: String(vars.command) });
  if (["spotifyNoClientId", "spotifyRedirect", "spotifyAuthCancelled", "spotifyAuthFailed"].includes(code) && vars.redirect)
    copies.push({ label: t("copyRedirect"), text: String(vars.redirect) });

  const buttons: ComponentChildren[] = [];
  const btn = (key: string, onClick: () => void, primary = false) =>
    buttons.push(
      <button class={primary ? "primary small" : "small"} onClick={onClick}>
        {t(key)}
      </button>,
    );
  if (code === "llmNoPermission" && handlers.grantModel) btn("actionGrant", handlers.grantModel, true);
  if (code === "spotifyNotLoggedIn" && handlers.spotifyLogin) btn("actionSpotifyLogin", handlers.spotifyLogin, true);
  if (["pageRestricted", "pageFileAccess", "pageEmpty", "pageNoAccess"].includes(code) && handlers.pasteText) btn("actionPaste", handlers.pasteText);
  if (["llmNotConfigured", "llmAuth", "spotifyNoClientId", "llmModelMissing", "llmModelUnknown"].includes(code)) btn("actionOpenSettings", openOptions);
  if (handlers.retry && !["aborted"].includes(code)) btn("actionRetry", handlers.retry);
  btn("actionHowToFix", () => openHelp(helpAnchor(code, provider)));

  return (
    <div class={`problem ${warn ? "warn" : ""}`} role={warn ? "status" : "alert"}>
      <div class="title">{t(`err_${code}`, vars)}</div>
      <div>{t(hintKey, vars)}</div>
      {copies.map((c) => (
        <div>
          <div class="small muted">{c.label}</div>
          <Copyable text={c.text} label={c.label} />
        </div>
      ))}
      <div class="row">{buttons}</div>
      {details && (
        <details>
          <summary>{t("technicalDetails")}</summary>
          <pre>{details}</pre>
        </details>
      )}
    </div>
  );
}

export function Checklist({
  checks,
  checking,
  provider,
  handlers,
  onlyProblems = false,
}: {
  checks: Check[] | null;
  checking: boolean;
  provider: Provider;
  handlers?: ProblemHandlers;
  onlyProblems?: boolean;
}) {
  if (!checks) {
    return (
      <div class="row muted">
        <span class="spinner" /> {t("checking")}
      </div>
    );
  }
  const shown = onlyProblems ? checks.filter((c) => c.status === "error" || c.status === "warn") : checks;
  return (
    <ul class="checklist">
      {shown.map((c) => (
        <li>
          <div class="line">
            <StatusIcon status={checking && c.status !== "ok" ? "checking" : c.status} />
            <span class="grow">{t(`check_${c.id}`)}</span>
            {c.info && <span class="small muted ellipsis">{c.info}</span>}
          </div>
          {c.problem && (c.status === "error" || c.status === "warn") && (
            <ProblemView error={c.problem} provider={provider} handlers={handlers} warn={c.status === "warn"} />
          )}
        </li>
      ))}
    </ul>
  );
}
