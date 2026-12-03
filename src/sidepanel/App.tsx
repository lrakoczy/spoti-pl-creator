import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { AppError, isAbort, toAppError } from "../core/errors";
import { t } from "../core/i18n";
import { extractAlbums } from "../core/llm";
import { MIN_FULL_TEXT, spotifyAlbumIds } from "../core/pageExtract";
import { isReady, runChecks, SPOTIFY_CHECKS, type Check } from "../core/readiness";
import { hasSiteAccess, readTab, requestSiteAccess } from "../core/readTab";
import { hostOf, isLocalUrl, loadSettings, onSettingsChanged, originPattern, saveSettings, type Settings } from "../core/settings";
import { SpotifyApi } from "../core/spotify/api";
import { login } from "../core/spotify/auth";
import { matchAll } from "../core/spotify/match";
import type { CheckedMention, MatchedAlbum, PageContent } from "../core/types";
import { Checklist, ProblemView, StatusIcon, type ProblemHandlers } from "../ui/components";
import { formatNumber, formatSeconds, openHelp, openOptions } from "../ui/helpers";

type Phase = "idle" | "reading" | "extracting" | "matching" | "creating";

interface Progress {
  key: string;
  vars?: Record<string, string | number>;
  startedAt: number;
}

interface PlaylistResult {
  name: string;
  url: string;
  albums: number;
  tracks: number;
  publicIgnored: boolean;
}

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [showAllChecks, setShowAllChecks] = useState(false);

  const [page, setPage] = useState<PageContent | null>(null);
  const [siteAccess, setSiteAccess] = useState(true);
  const [onlySelection, setOnlySelection] = useState(false);
  const [manual, setManual] = useState<{ title: string; text: string } | null>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [, setTick] = useState(0);
  const [error, setError] = useState<AppError | null>(null);

  const [consent, setConsent] = useState(false);
  const [rememberConsent, setRememberConsent] = useState(false);
  const [checked, setChecked] = useState<CheckedMention[] | null>(null);
  const [matches, setMatches] = useState<MatchedAlbum[] | null>(null);
  const [playlistName, setPlaylistName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [result, setResult] = useState<PlaylistResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const busy = phase !== "idle";

  // ---------- settings & readiness ----------

  const recheck = useCallback(async (s?: Settings) => {
    const current = s ?? (await loadSettings());
    setChecking(true);
    try {
      setChecks(await runChecks(current));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      setIsPublic(s.playlistPublic);
      recheck(s);
    });
    let timer: ReturnType<typeof setTimeout>;
    const off = onSettingsChanged((s) => {
      setSettings(s);
      clearTimeout(timer);
      timer = setTimeout(() => recheck(s), 400);
    });
    const onPerms = () => loadSettings().then((s) => recheck(s));
    chrome.permissions.onAdded.addListener(onPerms);
    chrome.permissions.onRemoved.addListener(onPerms);
    return () => {
      off();
      chrome.permissions.onAdded.removeListener(onPerms);
      chrome.permissions.onRemoved.removeListener(onPerms);
    };
  }, [recheck]);

  // re-render every second while working, for the elapsed time
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [busy]);

  // ---------- reading the page ----------

  const resetResults = () => {
    setChecked(null);
    setMatches(null);
    setResult(null);
    setError(null);
  };

  const doRead = useCallback(async (tabId?: number) => {
    setPhase("reading");
    setProgress({ key: "progressReading", startedAt: Date.now() });
    setManual(null);
    resetResults();
    try {
      const p = await readTab(tabId);
      setPage(p);
      setOnlySelection(!!p.selection && p.selection.length >= 200);
      setPlaylistName(p.title);
      setSiteAccess(await hasSiteAccess(p.url));
    } catch (e) {
      setPage(null);
      setError(toAppError(e));
    } finally {
      setPhase("idle");
      setProgress(null);
    }
  }, []);

  // The context-menu item "Make a playlist from this page" asks the panel to read that tab right away.
  useEffect(() => {
    const take = async () => {
      const { pendingRead } = await chrome.storage.session.get("pendingRead");
      const pr = pendingRead as { tabId: number; at: number } | undefined;
      if (!pr) return;
      await chrome.storage.session.remove("pendingRead");
      if (Date.now() - pr.at < 15_000) doRead(pr.tabId);
    };
    take();
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes.pendingRead?.newValue) take();
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [doRead]);

  const useManualText = () => {
    if (!manual?.text.trim()) return;
    resetResults();
    setPage({
      url: "",
      title: manual.title.trim(),
      text: manual.text.trim(),
      selection: "",
      spotifyAlbumIds: spotifyAlbumIds(manual.text),
      source: "manual",
    });
    setPlaylistName(manual.title.trim());
    setOnlySelection(false);
    setManual(null);
  };

  // ---------- model, Spotify, playlist ----------

  const modelHost = settings ? hostOf(settings.llm.baseUrl) : "";
  const remote = settings ? !isLocalUrl(settings.llm.baseUrl) : false;
  const trusted = !!settings && settings.trustedHosts.includes(modelHost);
  const needsConsent = remote && !trusted;
  const llmReady = isReady(checks, ["llmConfig", "llmPermission"]);
  const spotifyReady = isReady(checks, SPOTIFY_CHECKS);
  const text = page ? (onlySelection && page.selection ? page.selection : page.text) : "";

  const start = (key: string, vars?: Progress["vars"]) => setProgress({ key, vars, startedAt: Date.now() });

  async function runMatching(list: CheckedMention[], s: Settings) {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase("matching");
    start("progressMatching", { i: 0, n: list.length });
    try {
      const api = new SpotifyApi(s.spotify.clientId.trim(), s.spotify.market || "PL");
      const res = await matchAll(
        api,
        list,
        page?.spotifyAlbumIds ?? [],
        (i, n, cm) =>
          setProgress((p) => ({ key: "progressMatching", vars: { i: Math.min(i + 1, n), n, album: cm?.mention.album ?? "" }, startedAt: p?.startedAt ?? Date.now() })),
        ctrl.signal,
      );
      setMatches(res);
    } catch (e) {
      if (!isAbort(e)) setError(toAppError(e));
      if (toAppError(e).code === "spotifyNotLoggedIn") recheck(s);
    } finally {
      setPhase("idle");
      setProgress(null);
    }
  }

  async function runExtraction() {
    if (!settings || !page) return;
    resetResults();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase("extracting");
    start("progressExtracting", { i: 1, n: 1, model: settings.llm.model });
    let list: CheckedMention[] = [];
    try {
      if (needsConsent && rememberConsent) {
        await saveSettings({ ...settings, trustedHosts: [...settings.trustedHosts, modelHost] });
      }
      list = await extractAlbums(settings.llm, text, {
        signal: ctrl.signal,
        onChunk: (i, n) =>
          setProgress((p) => ({ key: "progressExtracting", vars: { i: i + 1, n, model: settings.llm.model }, startedAt: p?.startedAt ?? Date.now() })),
      });
      setChecked(list);
    } catch (e) {
      if (!isAbort(e)) setError(toAppError(e));
      setPhase("idle");
      setProgress(null);
      return;
    }
    setPhase("idle");
    setProgress(null);
    if (list.length && spotifyReady) await runMatching(list, settings);
  }

  async function spotifyLogin() {
    if (!settings) return;
    setError(null);
    try {
      await login(settings.spotify.clientId.trim());
      const fresh = await runChecks(settings);
      setChecks(fresh);
      if (checked?.length && !matches && isReady(fresh, SPOTIFY_CHECKS)) await runMatching(checked, settings);
    } catch (e) {
      setError(toAppError(e));
    }
  }

  function grantModel() {
    if (!settings) return;
    // permissions.request must be called directly in the click handler
    chrome.permissions.request({ origins: [originPattern(settings.llm.baseUrl)] }).then(() => recheck(settings));
  }

  async function createPlaylist() {
    if (!settings || !matches) return;
    const chosen = matches.filter((m) => m.selected && m.match);
    if (!chosen.length) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase("creating");
    setError(null);
    try {
      const api = new SpotifyApi(settings.spotify.clientId.trim(), settings.spotify.market || "PL");
      const uris: string[] = [];
      for (const [i, m] of chosen.entries()) {
        setProgress((p) => ({ key: "progressTracks", vars: { i: i + 1, n: chosen.length }, startedAt: p?.startedAt ?? Date.now() }));
        uris.push(...(await api.albumTrackUris(m.match!.id, ctrl.signal)));
      }
      start("progressCreating");
      const name = playlistName.trim() || page?.title || t("defaultPlaylistName");
      const description = page?.url ? t("playlistDescriptionUrl", { url: page.url }) : t("playlistDescription");
      const pl = await api.createPlaylist(name, description, uris, isPublic, ctrl.signal);
      setResult({ name, url: pl.url, albums: chosen.length, tracks: uris.length, publicIgnored: !isPublic && pl.public });
      if (isPublic !== settings.playlistPublic) saveSettings({ ...settings, playlistPublic: isPublic });
    } catch (e) {
      if (!isAbort(e)) setError(toAppError(e));
    } finally {
      setPhase("idle");
      setProgress(null);
    }
  }

  const toggle = (i: number) =>
    setMatches((ms) => ms && ms.map((m, j) => (j === i && m.match ? { ...m, selected: !m.selected } : m)));
  const setAll = (on: boolean) => setMatches((ms) => ms && ms.map((m) => ({ ...m, selected: on && !!m.match })));

  const handlers: ProblemHandlers = {
    grantModel,
    spotifyLogin,
    pasteText: () => {
      setError(null);
      setManual({ title: "", text: "" });
    },
  };

  const problems = useMemo(() => (checks ?? []).filter((c) => c.status === "error" || c.status === "warn"), [checks]);
  const selectedCount = matches?.filter((m) => m.selected && m.match).length ?? 0;
  const selectedTracks = matches?.filter((m) => m.selected && m.match).reduce((n, m) => n + (m.match?.totalTracks ?? 0), 0) ?? 0;

  // ---------- render ----------

  return (
    <div class="app">
      <header class="header">
        <img src="icons/48.png" alt="" />
        <h1>{t("appName")}</h1>
        <button class="icon" title={t("help")} aria-label={t("help")} onClick={() => openHelp()}>
          ?
        </button>
        <button class="icon" title={t("settings")} aria-label={t("settings")} onClick={openOptions}>
          ⚙
        </button>
      </header>

      {/* readiness */}
      <section class="card subtle" aria-label={t("readinessTitle")}>
        {checks && problems.length === 0 && !showAllChecks ? (
          <div class="row between">
            <span class="row small">
              <StatusIcon status="ok" /> {t("readyAll", { model: settings?.llm.model ?? "" })}
            </span>
            <button class="link small" onClick={() => setShowAllChecks(true)}>
              {t("showDetails")}
            </button>
          </div>
        ) : (
          <>
            <div class="row between">
              <h2>{problems.length ? t("readinessProblems", { n: problems.length }) : t("readinessTitle")}</h2>
              <button class="small" disabled={checking} onClick={() => recheck()}>
                {checking ? t("checking") : t("recheck")}
              </button>
            </div>
            <Checklist checks={checks} checking={checking} provider={settings?.llm.provider ?? "ollama"} handlers={handlers} onlyProblems={!showAllChecks} />
          </>
        )}
      </section>

      {/* source */}
      <section class="card" aria-label={t("sourceTitle")}>
        {manual ? (
          <>
            <h2>{t("pasteTitle")}</h2>
            <label class="field">
              <span>{t("pasteTitleLabel")}</span>
              <input type="text" value={manual.title} onInput={(e) => setManual({ ...manual, title: e.currentTarget.value })} />
            </label>
            <label class="field">
              <span>{t("pasteTextLabel")}</span>
              <textarea value={manual.text} onInput={(e) => setManual({ ...manual, text: e.currentTarget.value })} />
            </label>
            <div class="row">
              <button class="primary" disabled={!manual.text.trim()} onClick={useManualText}>
                {t("pasteUse")}
              </button>
              <button onClick={() => setManual(null)}>{t("cancel")}</button>
            </div>
          </>
        ) : !page ? (
          <>
            <h2>{t("sourceTitle")}</h2>
            <p class="small muted">{t("privacyNote")}</p>
            <div class="row">
              <button class="primary" disabled={busy} onClick={() => doRead()}>
                {t("readPage")}
              </button>
              <button disabled={busy} onClick={() => setManual({ title: "", text: "" })}>
                {t("pasteText")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div class="row between">
              <div class="grow">
                <h2 class="ellipsis" title={page.title}>
                  {page.title || t("untitled")}
                </h2>
                <div class="small muted ellipsis">{page.url ? hostOf(page.url) : t("source_manual")}</div>
              </div>
              <button class="small" disabled={busy} onClick={() => (page.source === "manual" ? setManual({ title: page.title, text: page.text }) : doRead())}>
                {page.source === "manual" ? t("edit") : t("readAgain")}
              </button>
              <button class="small" disabled={busy} onClick={() => (setPage(null), resetResults())}>
                {t("clear")}
              </button>
            </div>
            <div class="chips">
              <span class="chip">{t("chars", { n: formatNumber(text.length) })}</span>
              <span class="chip">{t(`source_${page.source}`)}</span>
              {page.spotifyAlbumIds.length > 0 && <span class="chip ok">{t("embeds", { n: page.spotifyAlbumIds.length })}</span>}
            </div>
            {page.text.length < MIN_FULL_TEXT && !onlySelection && <div class="banner">{t("shortTextWarning")}</div>}
            {page.selection && (
              <div class="row small" role="radiogroup">
                <label class="check">
                  <input type="radio" checked={!onlySelection} onChange={() => setOnlySelection(false)} /> {t("useWholePage")}
                </label>
                <label class="check">
                  <input type="radio" checked={onlySelection} onChange={() => setOnlySelection(true)} />{" "}
                  {t("useSelection", { n: formatNumber(page.selection.length) })}
                </label>
              </div>
            )}
            <details>
              <summary class="small">{t("previewText")}</summary>
              <div class="preview">{text}</div>
            </details>
            {page.url && !siteAccess && (
              <button
                class="link small"
                style={{ alignSelf: "flex-start" }}
                onClick={() => requestSiteAccess(page.url).then(setSiteAccess)}
                title={t("rememberSiteHint")}
              >
                {t("rememberSite", { host: hostOf(page.url) })}
              </button>
            )}
          </>
        )}
      </section>

      {/* send to model */}
      {page && !manual && !result && (
        <section class="card" aria-label={t("extractTitle")}>
          <div class="small">
            {remote ? t("sendRemote", { host: modelHost, model: settings?.llm.model ?? "" }) : t("sendLocal", { host: modelHost, model: settings?.llm.model ?? "" })}
          </div>
          {needsConsent && (
            <div class="banner">
              <label class="check">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.currentTarget.checked)} />
                {t("consentSend", { host: modelHost })}
              </label>
              <label class="check small">
                <input type="checkbox" checked={rememberConsent} disabled={!consent} onChange={(e) => setRememberConsent(e.currentTarget.checked)} />
                {t("consentRemember")}
              </label>
            </div>
          )}
          {!llmReady && checks && <div class="small muted">{t("configureModelFirst")}</div>}
          <div class="row">
            <button class="primary" disabled={busy || !llmReady || !text || (needsConsent && !consent)} onClick={runExtraction}>
              {checked ? t("searchAgain") : t("searchAlbums")}
            </button>
          </div>
        </section>
      )}

      {/* progress */}
      {busy && progress && (
        <section class="card" aria-live="polite">
          <div class="row">
            <span class="spinner" />
            <span class="grow">{t(progress.key, progress.vars)}</span>
            <span class="small muted">{formatSeconds(Date.now() - progress.startedAt)}</span>
            {phase !== "reading" && (
              <button class="small" onClick={() => abortRef.current?.abort()}>
                {t("cancel")}
              </button>
            )}
          </div>
          {phase === "extracting" && <div class="small muted">{t("extractingHint")}</div>}
        </section>
      )}

      {error && (
        <ProblemView
          error={error}
          provider={settings?.llm.provider}
          handlers={{ ...handlers, retry: page && !manual ? (checked ? undefined : runExtraction) : () => doRead() }}
        />
      )}

      {/* nothing found */}
      {checked && checked.length === 0 && !busy && (
        <div class="banner info">{t("noAlbums")}</div>
      )}

      {/* extraction results without Spotify */}
      {checked && checked.length > 0 && !matches && !busy && (
        <section class="card">
          <h2>{t("foundAlbums", { n: checked.length })}</h2>
          <ul class="albums">
            {checked.map((cm) => (
              <li>
                <span />
                <div class="main">
                  <strong>
                    {cm.mention.artist} – {cm.mention.album}
                    {cm.mention.year ? ` (${cm.mention.year})` : ""}
                  </strong>
                  <span class="small muted ellipsis" title={cm.mention.evidence}>
                    „{cm.mention.evidence}”
                  </span>
                </div>
                <div class="chips">
                  {!cm.evidenceOk && <span class="chip warn">{t("note_quoteMissing")}</span>}
                  {cm.mention.confidence !== "high" && <span class="chip">{t(`confidence_${cm.mention.confidence}`)}</span>}
                </div>
              </li>
            ))}
          </ul>
          {!spotifyReady ? (
            <div class="banner">{t("spotifyNeededToMatch")}</div>
          ) : (
            <button class="primary" onClick={() => settings && runMatching(checked, settings)}>
              {t("matchOnSpotify")}
            </button>
          )}
        </section>
      )}

      {/* matches */}
      {matches && !result && (
        <section class="card">
          <div class="row between">
            <h2>{t("matchesTitle", { n: matches.filter((m) => m.match).length, total: matches.length })}</h2>
            <span class="row small">
              <button class="link small" onClick={() => setAll(true)} disabled={busy}>
                {t("selectAll")}
              </button>
              <button class="link small" onClick={() => setAll(false)} disabled={busy}>
                {t("selectNone")}
              </button>
            </span>
          </div>
          <ul class="albums">
            {matches.map((m, i) => (
              <li class={m.selected ? "" : "off"}>
                <input
                  type="checkbox"
                  checked={m.selected}
                  disabled={!m.match || busy}
                  onChange={() => toggle(i)}
                  aria-label={`${m.checked.mention.artist} – ${m.checked.mention.album}`}
                />
                <div class="main">
                  <strong>
                    {m.checked.mention.artist} – {m.checked.mention.album}
                  </strong>
                  {m.match ? (
                    <span class="small">
                      <a href={m.match.url} target="_blank" rel="noreferrer">
                        {m.match.artists.join(", ")} – {m.match.name}
                      </a>
                      <span class="muted">
                        {" · "}
                        {m.match.year ?? "?"} · {t("tracks", { n: m.match.totalTracks })}
                      </span>
                    </span>
                  ) : (
                    <span class="small muted">{t("notFound")}</span>
                  )}
                  <span class="small muted ellipsis" title={m.checked.mention.evidence}>
                    „{m.checked.mention.evidence}”
                  </span>
                  {m.notes.length > 0 && (
                    <div class="chips">
                      {m.notes.map((n) => (
                        <span class={`chip ${n === "embedded" ? "ok" : "warn"}`}>{t(`note_${n}`)}</span>
                      ))}
                    </div>
                  )}
                </div>
                <span class="score" title={t("scoreHint")}>
                  {Math.round(m.score)}
                </span>
              </li>
            ))}
          </ul>
          <label class="field">
            <span>{t("playlistName")}</span>
            <input type="text" value={playlistName} maxLength={100} onInput={(e) => setPlaylistName(e.currentTarget.value)} />
          </label>
          <label class="check small">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.currentTarget.checked)} /> {t("publicPlaylist")}
          </label>
          <button class="primary" disabled={busy || selectedCount === 0} onClick={createPlaylist}>
            {t("createPlaylist", { n: selectedCount, tracks: selectedTracks })}
          </button>
        </section>
      )}

      {/* done */}
      {result && (
        <section class="card">
          <div class="banner ok">
            <strong>{t("doneTitle")}</strong> {t("doneBody", { name: result.name, albums: result.albums, tracks: result.tracks })}
          </div>
          <div class="row">
            <a class="btn primary" href={result.url} target="_blank" rel="noreferrer">
              {t("openInSpotify")}
            </a>
            <button onClick={() => (setResult(null), setMatches(null), setChecked(null), setPage(null))}>{t("startOver")}</button>
          </div>
          {result.publicIgnored && <div class="banner">{t("publicIgnored")}</div>}
        </section>
      )}
    </div>
  );
}
