import { useCallback, useEffect, useState } from "preact/hooks";
import { AppError, toAppError } from "../core/errors";
import { t } from "../core/i18n";
import { makeProvider } from "../core/llm";
import { llmConfigProblem, runChecks, type Check } from "../core/readiness";
import {
  hostOf,
  isLocalUrl,
  isValidHttpUrl,
  loadSettings,
  onSettingsChanged,
  originPattern,
  PROVIDER_DEFAULTS,
  saveSettings,
  type LlmSettings,
  type Provider,
  type Settings,
} from "../core/settings";
import { isLoggedIn, login, logout, redirectUri } from "../core/spotify/auth";
import { Checklist, Copyable, ProblemView, StatusIcon } from "../ui/components";
import { extensionOrigin, openHelp } from "../ui/helpers";

const PROVIDERS: Provider[] = ["ollama", "openai", "anthropic"];

type TestState = { status: "idle" } | { status: "testing" } | { status: "ok"; models: string[]; found: boolean | null } | { status: "error"; error: AppError };

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [llm, setLlm] = useState<LlmSettings | null>(null); // draft, saved with the button
  const [clientId, setClientId] = useState("");
  const [market, setMarket] = useState("PL");
  const [showKey, setShowKey] = useState(false);
  const [saved, setSaved] = useState<"" | "llm" | "spotify">("");
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [spotifyError, setSpotifyError] = useState<AppError | null>(null);
  const [origins, setOrigins] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const s = await loadSettings();
    setSettings(s);
    setChecking(true);
    setLoggedIn(await isLoggedIn(s.spotify.clientId.trim()));
    setOrigins(((await chrome.permissions.getAll()).origins ?? []).filter((o) => !o.includes("spotify.com")));
    try {
      setChecks(await runChecks(s));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadSettings().then((s) => {
      setLlm(s.llm);
      setClientId(s.spotify.clientId);
      setMarket(s.spotify.market);
    });
    refresh();
    const off = onSettingsChanged(() => refresh());
    chrome.permissions.onAdded.addListener(refresh);
    chrome.permissions.onRemoved.addListener(refresh);
    return () => {
      off();
      chrome.permissions.onAdded.removeListener(refresh);
      chrome.permissions.onRemoved.removeListener(refresh);
    };
  }, [refresh]);

  if (!settings || !llm) return <div class="app">{t("loading")}</div>;

  const draft: Settings = { ...settings, llm };
  const draftProblem = llmConfigProblem(draft);
  const dirtyLlm = JSON.stringify(llm) !== JSON.stringify(settings.llm);

  function setProvider(p: Provider) {
    if (!llm) return;
    const old = PROVIDER_DEFAULTS[llm.provider];
    const keepUrl = llm.baseUrl && llm.baseUrl !== old.baseUrl;
    const keepModel = llm.model && llm.model !== old.model;
    setLlm({
      ...llm,
      provider: p,
      baseUrl: keepUrl ? llm.baseUrl : PROVIDER_DEFAULTS[p].baseUrl,
      model: keepModel ? llm.model : PROVIDER_DEFAULTS[p].model,
    });
    setTest({ status: "idle" });
  }

  /** Asks for access to the model's address. Must be the first thing a click handler does. */
  const requestModelAccess = (url: string) =>
    isValidHttpUrl(url) ? chrome.permissions.request({ origins: [originPattern(url)] }) : Promise.resolve(false);

  function saveLlm() {
    if (!llm) return;
    const access = requestModelAccess(llm.baseUrl);
    const clean = { ...llm, baseUrl: llm.baseUrl.trim().replace(/\/+$/, ""), model: llm.model.trim(), apiKey: llm.apiKey.trim() };
    access.finally(async () => {
      await saveSettings({ ...settings!, llm: clean });
      setLlm(clean);
      setSaved("llm");
      setTimeout(() => setSaved(""), 2000);
    });
  }

  function testConnection() {
    if (!llm) return;
    const access = requestModelAccess(llm.baseUrl);
    setTest({ status: "testing" });
    access.then(async (granted) => {
      if (!granted) return setTest({ status: "error", error: new AppError("llmNoPermission", { host: hostOf(llm.baseUrl) }) });
      try {
        const probe = await makeProvider(llm).probe();
        setTest({ status: "ok", models: probe.models, found: probe.modelFound });
      } catch (e) {
        setTest({ status: "error", error: toAppError(e) });
      }
    });
  }

  async function saveSpotify() {
    await saveSettings({ ...settings!, spotify: { clientId: clientId.trim(), market: market.trim().toUpperCase() || "PL" } });
    setSaved("spotify");
    setTimeout(() => setSaved(""), 2000);
  }

  async function spotifyLogin() {
    setSpotifyError(null);
    try {
      if (clientId.trim() !== settings!.spotify.clientId) await saveSpotify();
      await login(clientId.trim());
    } catch (e) {
      setSpotifyError(toAppError(e));
    }
    refresh();
  }

  const models = test.status === "ok" ? test.models : [];

  return (
    <div class="app" style={{ maxWidth: "720px", paddingBottom: "48px" }}>
      <header class="header">
        <img src="icons/48.png" alt="" />
        <h1>{t("optionsTitle")}</h1>
        <button onClick={() => openHelp()}>{t("setupGuide")}</button>
      </header>

      <section class="card">
        <div class="row between">
          <h2>{t("readinessTitle")}</h2>
          <button class="small" disabled={checking} onClick={refresh}>
            {checking ? t("checking") : t("recheck")}
          </button>
        </div>
        <Checklist
          checks={checks}
          checking={checking}
          provider={settings.llm.provider}
          handlers={{
            grantModel: () => requestModelAccess(settings.llm.baseUrl).then(refresh),
            spotifyLogin,
          }}
        />
      </section>

      {/* model */}
      <section class="card" id="model">
        <h2>{t("modelSection")}</h2>
        <p class="small muted">{t("modelSectionHint")}</p>
        <div class="tabs" role="group" aria-label={t("provider")}>
          {PROVIDERS.map((p) => (
            <button aria-pressed={llm.provider === p} onClick={() => setProvider(p)}>
              {t(`provider_${p}`)}
            </button>
          ))}
        </div>
        <p class="small muted">{t(`providerHint_${llm.provider}`)}</p>
        <label class="field">
          <span>{t("baseUrl")}</span>
          <input type="url" value={llm.baseUrl} placeholder={PROVIDER_DEFAULTS[llm.provider].baseUrl} onInput={(e) => setLlm({ ...llm, baseUrl: e.currentTarget.value })} />
        </label>
        <label class="field">
          <span>{t("model")}</span>
          <input type="text" list="models" value={llm.model} placeholder={PROVIDER_DEFAULTS[llm.provider].model || t("modelPlaceholder")} onInput={(e) => setLlm({ ...llm, model: e.currentTarget.value })} />
          <datalist id="models">
            {models.map((m) => (
              <option value={m} />
            ))}
          </datalist>
        </label>
        <label class="field">
          <span>
            {t("apiKey")} {llm.provider !== "anthropic" && <span class="muted">({t("optional")})</span>}
          </span>
          <div class="row" style={{ flexWrap: "nowrap" }}>
            {showKey ? (
              <input type="text" value={llm.apiKey} autocomplete="off" spellcheck={false} onInput={(e) => setLlm({ ...llm, apiKey: e.currentTarget.value })} />
            ) : (
              <input
                type="password"
                value={llm.apiKey}
                autocomplete="off"
                placeholder={llm.provider === "anthropic" ? "sk-ant-…" : ""}
                onInput={(e) => setLlm({ ...llm, apiKey: e.currentTarget.value })}
              />
            )}
            <button class="small" onClick={() => setShowKey(!showKey)}>
              {showKey ? t("hide") : t("show")}
            </button>
          </div>
          <span class="small muted">{t("apiKeyStorage")}</span>
        </label>
        {llm.provider === "ollama" && (
          <label class="check small">
            <input type="checkbox" checked={llm.think} onChange={(e) => setLlm({ ...llm, think: e.currentTarget.checked })} /> {t("thinkMode")}
          </label>
        )}
        {isValidHttpUrl(llm.baseUrl) && !isLocalUrl(llm.baseUrl) && <div class="banner">{t("remoteModelWarning", { host: hostOf(llm.baseUrl) })}</div>}
        {draftProblem && <div class="small muted">{t(`err_${draftProblem.code}`, draftProblem.vars)}</div>}
        <div class="row">
          <button class="primary" disabled={!dirtyLlm} onClick={saveLlm}>
            {t("save")}
          </button>
          <button disabled={!!draftProblem || test.status === "testing"} onClick={testConnection}>
            {test.status === "testing" ? t("testing") : t("testConnection")}
          </button>
          {saved === "llm" && <span class="small muted">{t("saved")}</span>}
        </div>
        {test.status === "ok" && (
          <div class={`banner ${test.found === false ? "" : "ok"}`}>
            {test.found === false
              ? t("testModelMissing", { model: llm.model, n: test.models.length })
              : test.found === null
                ? t("testOkUnknownModel")
                : t("testOk", { model: llm.model })}
          </div>
        )}
        {test.status === "ok" && test.found === false && llm.provider === "ollama" && <Copyable text={`ollama pull ${llm.model}`} />}
        {test.status === "error" && <ProblemView error={test.error} provider={llm.provider} />}
      </section>

      {/* Spotify */}
      <section class="card" id="spotify">
        <h2>{t("spotifySection")}</h2>
        <p class="small muted">{t("spotifySectionHint")}</p>
        <dl class="kv">
          <dt>{t("redirectUri")}</dt>
          <dd>
            <Copyable text={redirectUri()} />
          </dd>
        </dl>
        <label class="field">
          <span>{t("clientId")}</span>
          <input type="text" value={clientId} autocomplete="off" spellcheck={false} onInput={(e) => setClientId(e.currentTarget.value)} />
        </label>
        <label class="field" style={{ maxWidth: "140px" }}>
          <span>{t("market")}</span>
          <input type="text" value={market} maxLength={2} onInput={(e) => setMarket(e.currentTarget.value)} />
        </label>
        <div class="row">
          <button
            class="primary"
            disabled={clientId.trim() === settings.spotify.clientId && market.trim().toUpperCase() === settings.spotify.market}
            onClick={saveSpotify}
          >
            {t("save")}
          </button>
          {saved === "spotify" && <span class="small muted">{t("saved")}</span>}
        </div>
        <div class="row">
          <StatusIcon status={loggedIn ? "ok" : "error"} />
          <span class="grow">{loggedIn ? t("spotifyLoggedIn") : t("spotifyLoggedOut")}</span>
          {loggedIn ? (
            <button class="small" onClick={() => logout().then(refresh)}>
              {t("logout")}
            </button>
          ) : (
            <button class="primary small" disabled={!clientId.trim()} onClick={spotifyLogin}>
              {t("actionSpotifyLogin")}
            </button>
          )}
        </div>
        {spotifyError && <ProblemView error={spotifyError} />}
      </section>

      {/* privacy */}
      <section class="card" id="privacy">
        <h2>{t("privacySection")}</h2>
        <p class="small">{t("privacySummary")}</p>
        <h3>{t("siteAccessTitle")}</h3>
        {origins.length === 0 ? (
          <p class="small muted">{t("siteAccessNone")}</p>
        ) : (
          <ul class="checklist">
            {origins.map((o) => (
              <li>
                <div class="line">
                  <code class="grow ellipsis">{o}</code>
                  <button class="small" onClick={() => chrome.permissions.remove({ origins: [o] }).then(refresh)}>
                    {t("revoke")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <h3>{t("trustedHostsTitle")}</h3>
        {settings.trustedHosts.length === 0 ? (
          <p class="small muted">{t("trustedHostsNone")}</p>
        ) : (
          <ul class="checklist">
            {settings.trustedHosts.map((h) => (
              <li>
                <div class="line">
                  <code class="grow">{h}</code>
                  <button class="small" onClick={() => saveSettings({ ...settings, trustedHosts: settings.trustedHosts.filter((x) => x !== h) })}>
                    {t("revoke")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="card subtle">
        <h3>{t("aboutTitle")}</h3>
        <dl class="kv">
          <dt>{t("extensionId")}</dt>
          <dd>
            <code>{chrome.runtime.id}</code>
          </dd>
          <dt>{t("extensionOrigin")}</dt>
          <dd>
            <code>{extensionOrigin()}</code>
          </dd>
          <dt>{t("version")}</dt>
          <dd>{chrome.runtime.getManifest().version}</dd>
        </dl>
      </section>
    </div>
  );
}
