import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HomeAmbient } from "@/demo/ambient/HomeAmbient";
import { resolveHomeMode, useAmbientExit } from "@/demo/ambient/homeMode";
import { DEMO_NAMES, DEMO_REFEREE, runDemo } from "@/hall/demo";
import { useStage } from "@/hall/useStage";
import { HallSkeleton } from "@/hall/HallSkeleton";
import { HistoryList } from "@/hall/HistoryList";
import { LazyCouncilHall, LazyReplayView, LazyResultScreen } from "@/hall/lazyScreens";
import { SetupForm } from "@/hall/SetupForm";
import { buildResultView } from "@/hall/resultView";
import { runSession, summarizeAnswer } from "@/hall/runSession";
import {
  configToDraft,
  createInitialSetup,
  draftToConfig,
  validateSetup,
  type SetupDraft,
} from "@/hall/setup";
import { loadDemoRecording, recordedNames } from "@/replay/demoPlayer";
import { ImportButton } from "@/replay/ImportButton";
import { buildExport, downloadText, exportFileName, metaFromEvents, readImportFile } from "@/replay/io";
import { namesFromConfig } from "@/replay/names";
import type { ReplaySource } from "@/replay/ReplayView";
import { useReplay } from "@/replay/useReplay";
import { redactText } from "@/core/redact";
import type { CouncilEvent } from "@/core/types";
import { translate, type MessageKey } from "@/i18n";
import { createMemoryModelsPort } from "@/models/library";
import { loadPrefs, PREFS_KEY } from "@/prefs";
import { isReducedMotion } from "@/ui/reducedMotion";
import { SettingsDialog } from "@/settings/SettingsDialog";
import { useModelLibrary } from "@/settings/useModelLibrary";
import {
  openSessionStore,
  redactRecord,
  type LazySummary,
  type SessionListItem,
  type SessionRecord,
  type SessionStore,
} from "@/storage/db";
import { createBrowserVault } from "@/vault/keyVault";
import { ToastProvider } from "@/ui/Toast";
import { TopBar } from "@/ui/TopBar";
import { useHashRoute } from "@/ui/useHashRoute";
import { usePrefs } from "@/ui/usePrefs";
import { useSettingsShortcut } from "@/ui/useSettingsShortcut";

type View = "setup" | "running" | "result" | "history" | "replay";

export default function App() {
  const { prefs, update: updatePrefs, theme } = usePrefs();
  const { locale } = prefs;
  const { route, openSettings, selectSettingsTab, closeOverlay } = useHashRoute();
  const settingsTab = route.settings?.tab ?? "general";
  useSettingsShortcut(() => openSettings());
  const [view, setView] = useState<View>("setup");
  const [draft, setDraft] = useState<SetupDraft>(createInitialSetup);
  const [question, setQuestion] = useState("");
  const [, setKeysTick] = useState(0);
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [history, setHistory] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [engineDone, setEngineDone] = useState(false);
  const stage = useStage(draft.agentCount, draft.rounds);
  const { reset: resetStage, settled } = stage;
  const { controller, snapshot } = useReplay(stage, draft.agentCount, draft.rounds);
  const [source, setSource] = useState<ReplaySource | null>(null);
  const [replayNames, setReplayNames] = useState<{ seats: string[]; referee: string | null }>({ seats: [], referee: null });
  const [replayConfig, setReplayConfig] = useState<unknown>(undefined);
  const vault = useMemo(() => createBrowserVault(), []);
  const storeRef = useRef<SessionStore | null>(null);
  // The model library lives in IndexedDB; where that is not there it lives in memory, with a notice.
  const [store, setStore] = useState<SessionStore | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const memoryPort = useMemo(() => createMemoryModelsPort(), []);
  const library = useModelLibrary(store ?? (storageFailed ? memoryPort : null), store !== null, vault);
  // The home screen follows one fact: is there a model in the library (ui-ux-v2 §3.1)?
  const [watching, setWatching] = useState(false);
  // "Watch the demo" is a one-pass request that needs a model to return to; with none left it lapses,
  // so the first model saved afterwards still plays the ambient → ready move (§3.2).
  if (watching && library.ready && library.models.length === 0) setWatching(false);
  const homeMode = resolveHomeMode({ libraryReady: library.ready, modelCount: library.models.length, watching });
  const exit = useAmbientExit(homeMode);
  const [needModel, setNeedModel] = useState(false);
  // The notice belongs to the Settings opened from the ambient "New session"; it goes when that closes.
  const settingsOpen = route.settings !== null;
  const [wasOpen, setWasOpen] = useState(settingsOpen);
  if (wasOpen !== settingsOpen) {
    setWasOpen(settingsOpen);
    if (!settingsOpen) setNeedModel(false);
  }
  const focusAfterSettings = useRef(false);
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);

  /** Moves to the question field and shows where it is for 400 ms (§3.3). False when it is not on screen. */
  const focusComposer = useCallback(() => {
    const field = globalThis.document.getElementById("setup-question") as HTMLTextAreaElement | null;
    if (!field) return false;
    field.scrollIntoView?.({ block: "center", behavior: isReducedMotion() ? "auto" : "smooth" });
    field.focus({ preventScroll: true });
    const form = field.closest("form");
    form?.setAttribute("data-pulse", "true");
    setTimeout(() => form?.removeAttribute("data-pulse"), 400);
    return true;
  }, []);

  // The first model was saved: once Settings is out of the way, the question field takes the focus (§3.2).
  useEffect(() => {
    if (exit.leaving) focusAfterSettings.current = true;
  }, [exit.leaving]);
  useEffect(() => {
    if (!focusAfterSettings.current || route.settings !== null || view !== "setup" || homeMode !== "ready") return;
    focusAfterSettings.current = false;
    focusComposer();
  }, [route.settings, view, homeMode, focusComposer]);
  // No model left: the demo is back, and a pending "go to the question" has nowhere to go.
  useEffect(() => {
    if (homeMode === "ambient") focusAfterSettings.current = false;
  }, [homeMode]);

  // The setup screen shows the empty hall with as many seats as the form asks for.
  useEffect(() => {
    if (view !== "setup") return;
    resetStage(draft.agentCount, draft.rounds);
  }, [view, draft.agentCount, draft.rounds, resetStage]);


  useEffect(() => {
    let live = true;
    openSessionStore()
      .then(async (store) => {
        if (!live) return store.close();
        storeRef.current = store;
        // Once per database; a failure leaves it unmarked, so the next load tries again.
        await store.migrateLegacyConfig().catch(() => []);
        const saved = await store.loadConfig();
        if (saved && live) setDraft(configToDraft(saved));
        if (live) setStore(store);
      })
      .catch(() => {
        setStorageFailed(true);
        setError(t("storageError"));
      });
    return () => {
      live = false;
      storeRef.current?.close();
      storeRef.current = null;
      setStore(null);
    };
    // The store opens once. `t` only reads the locale for an error string.
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const refreshHistory = useCallback(async () => {
    const store = storeRef.current;
    if (store) setHistory(await store.listSessions());
  }, []);

  const issues = validateSetup(draft, (provider) => vault.has(provider));

  const scrub = (message: string) => redactText(message, vault.secrets());

  const onEvent = useCallback((event: CouncilEvent) => {
    // The controller plays the event in the hall when the cursor follows the live end.
    controller.pushLive(event);
  }, [controller]);

  const beginRun = (isDemo: boolean) => {
    setError(null);
    setDemo(isDemo);
    setEngineDone(false);
    resetStage(draft.agentCount, draft.rounds);
    controller.startLive();
    setSource(null);
    setView("running");
  };

  const playDemo = async () => {
    beginRun(true);
    try {
      const run = await runDemo({
        agentCount: draft.agentCount,
        rounds: draft.rounds,
        locale,
        onEvent,
      });
      setRecord(run);
      setEngineDone(true);
    } catch (failure) {
      setError(scrub(failure instanceof Error ? failure.message : String(failure)));
      setView("setup");
    }
  };

  const start = async () => {
    try {
      const config = draftToConfig(draft, { lang: locale, theme });
      beginRun(false);
      await storeRef.current?.saveConfig(config).catch(() => setError(t("storageError")));
      const run = await runSession({ config, question: question.trim(), vault, onEvent });
      const secrets = vault.secrets();
      setRecord(redactRecord(run, secrets));
      setEngineDone(true);
      try {
        await storeRef.current?.saveSession(run, secrets);
      } catch {
        setError(t("storageError"));
      }
    } catch (failure) {
      setError(scrub(failure instanceof Error ? failure.message : String(failure)));
      setView("setup");
    }
  };

  const openReplay = (
    events: readonly CouncilEvent[],
    next: ReplaySource,
    names: { seats: string[]; referee: string | null },
    config?: unknown,
  ) => {
    setError(null);
    setSource(next);
    setReplayNames(names);
    setReplayConfig(config);
    controller.load(events);
    setView("replay");
  };

  const openDemoReplay = async () => {
    try {
      const sample = (await import("@/demo/sample-session.json")).default;
      const playback = loadDemoRecording(sample);
      const created = playback.events.find((event) => event.type === "session.created");
      const count = Number(((created?.data.config ?? {}) as Record<string, unknown>).agentCount) || DEMO_NAMES.length;
      openReplay(
        playback.events,
        { kind: "demo", note: playback.generatedWith },
        recordedNames(playback.generatedWith, count) ?? { seats: DEMO_NAMES.slice(0, count), referee: DEMO_REFEREE },
      );
    } catch {
      setError(t("rp_demoEmpty"));
    }
  };

  const importFile = async (file: File) => {
    const result = await readImportFile(file, vault.secrets());
    if (!result.ok) {
      setError(
        result.unreadable
          ? t("io_readFailed")
          : `${t("io_importError")}${result.issue ? ` ${t("io_importIssue", { issue: result.issue })}` : ""}`,
      );
      return;
    }
    openReplay(result.events, { kind: "file", name: result.name }, namesFromConfig(result.config), result.config ?? undefined);
  };

  const replaySaved = async (sid: string) => {
    const found = await storeRef.current?.getSession(sid);
    if (!found) return;
    openReplay(found.events, { kind: "history" }, namesFromConfig(found.config), found.config);
  };

  const exportRecord = (target: SessionRecord) => {
    const meta = metaFromEvents(target.events, target.config);
    if (!meta) return;
    downloadText(exportFileName(meta.sid), buildExport(meta, target.events, vault.secrets(), false));
  };

  const openSession = async (sid: string) => {
    const found = await storeRef.current?.getSession(sid);
    if (!found) return;
    setDemo(false);
    setRecord(found);
    setView("result");
  };

  const deleteSession = async (sid: string) => {
    await storeRef.current?.deleteSession(sid);
    await refreshHistory();
  };

  const clearSessions = async () => {
    await storeRef.current?.clearSessions();
    setHistory([]);
  };

  /** Everything this app keeps in the browser: models, history, preferences and keys. */
  const resetAll = async () => {
    await storeRef.current?.resetAll();
    vault.clearAll();
    globalThis.localStorage?.removeItem(PREFS_KEY);
    updatePrefs(loadPrefs(undefined, globalThis.navigator?.language ?? "en"));
    setDraft(createInitialSetup());
    setQuestion("");
    setHistory([]);
    setRecord(null);
    setError(null);
    setView("setup");
    await library.refresh();
    closeOverlay();
  };

  const summarize = async (seat: number, text: string): Promise<LazySummary> => {
    if (!record) return { ok: false, reason: "no_session" };
    const outcome = await summarizeAnswer({ config: record.config, question: record.question, text, vault });
    const lazy: LazySummary =
      outcome.ok && outcome.profileId !== null
        ? { ok: true, text: outcome.text, profileId: outcome.profileId }
        : { ok: false, reason: outcome.ok ? "no_referee" : outcome.reason };
    const next: SessionRecord = redactRecord(
      { ...record, lazy: { ...record.lazy, [String(seat)]: lazy } },
      vault.secrets(),
    );
    setRecord(next);
    await storeRef.current?.saveSession(next, vault.secrets()).catch(() => setError(t("storageError")));
    return lazy;
  };

  // The engine never waits for the hall. The result opens once both have finished.
  const screen: View = view === "running" && engineDone && settled ? "result" : view;
  const inDemo = demo && view !== "setup";
  const seatNames = inDemo
    ? DEMO_NAMES.slice(0, draft.agentCount)
    : draft.seats.slice(0, draft.agentCount).map((seat) => seat.model);
  const refereeName = inDemo
    ? DEMO_REFEREE
    : draft.referee.mode === "model" && draft.referee.model.trim() !== ""
      ? draft.referee.model.trim()
      : null;
  const view_ = record ? buildResultView(record.events) : null;

  /** "New session" (§3.3): to Models with no model, to the question with one, home from a result or replay. */
  const newSession = () => {
    if (screen === "setup") {
      if (homeMode === "ambient") {
        setNeedModel(true);
        openSettings("models", "new");
      } else if (homeMode === "ready") {
        focusComposer();
      }
      return;
    }
    // From a result, a replay or History: back home, the question empty and focused. Seats and referee stay.
    setQuestion("");
    setView("setup");
    focusAfterSettings.current = true;
  };
  const ambientHome = screen === "setup" && (homeMode === "ambient" || homeMode === "ambient-once" || exit.leaving);
  const loading = (
    <p className="panel note" role="status">
      {t("loading")}
    </p>
  );

  return (
    <ToastProvider closeLabel={t("toastClose")}>
      <div className="app" data-screen={screen}>
        <TopBar
          t={t}
          busy={screen === "running"}
          onHome={() => {
            if (screen !== "running") setView("setup");
          }}
          needsModel={screen === "setup" && homeMode === "ambient"}
          halo={exit.leaving}
          onNew={newSession}
          onHistory={() => {
            void refreshHistory();
            setView("history");
          }}
          onSettings={() => openSettings()}
        />
        <main {...(screen === "setup" ? { "data-home": homeMode } : {})}>
          {error ? (
            <p className="panel notice" role="alert">
              {error}
            </p>
          ) : null}
          {screen === "setup" && ambientHome ? (
            <HomeAmbient
              t={t}
              locale={locale}
              once={homeMode === "ambient-once"}
              leaving={exit.leaving}
              onAddModel={() => openSettings("models", "new")}
              onDone={() => setWatching(false)}
            />
          ) : null}
          {screen === "setup" && homeMode === "loading" ? <div className="home-loading" aria-busy="true" /> : null}
          {screen === "setup" && homeMode === "ready" ? (
            <div className="home-ready" data-entering={exit.leaving ? "true" : undefined}>
              <Suspense fallback={<HallSkeleton count={draft.agentCount} />}>
                <LazyCouncilHall
                  stage={stage}
                  locale={locale}
                  seatNames={seatNames}
                  refereeName={refereeName}
                  refereePending={draft.referee.mode === "unset"}
                  bare
                />
              </Suspense>
              <section className="panel demo">
                <p className="note">{t("demoHelp")}</p>
                <div className="demo-actions">
                  <button type="button" onClick={playDemo}>
                    {t("demoStart")}
                  </button>
                  <button type="button" onClick={openDemoReplay}>
                    {t("io_demoReplay")}
                  </button>
                  <ImportButton t={t} onFile={importFile} />
                </div>
                <p className="note">{t("io_demoReplayHelp")}</p>
              </section>
              <SetupForm
                locale={locale}
                draft={draft}
                onDraft={setDraft}
                question={question}
                onQuestion={setQuestion}
                vault={vault}
                issues={issues}
                onKeysChanged={() => setKeysTick((tick) => tick + 1)}
                onStart={start}
              />
            </div>
          ) : null}
          {screen === "running" || screen === "replay" ? (
            <Suspense fallback={loading}>
              <LazyReplayView
                controller={controller}
                snapshot={snapshot}
                stage={stage}
                locale={locale}
                seatNames={screen === "replay" ? replayNames.seats : seatNames}
                refereeName={screen === "replay" ? replayNames.referee : refereeName}
                source={screen === "replay" ? source : null}
                {...(screen === "replay" ? { onExit: () => setView("setup") } : {})}
                onImportFile={importFile}
                importError={null}
                secrets={() => vault.secrets()}
                {...(screen === "replay" && replayConfig !== undefined ? { config: replayConfig } : {})}
                onDemoReplay={openDemoReplay}
                demo={screen === "replay" ? source?.kind === "demo" : inDemo}
              />
            </Suspense>
          ) : null}
          {screen === "result" && record && view_ ? (
            <Suspense fallback={loading}>
              <LazyResultScreen
                locale={locale}
                view={view_}
                record={record}
                onSummarize={summarize}
                onNew={() => setView("setup")}
                onInspect={() =>
                  demo
                    ? openReplay(
                        record.events,
                        { kind: "demo" },
                        { seats: DEMO_NAMES.slice(0, draft.agentCount), referee: DEMO_REFEREE },
                      )
                    : openReplay(record.events, { kind: "history" }, namesFromConfig(record.config), record.config)
                }
                onExport={() => exportRecord(record)}
              />
            </Suspense>
          ) : null}
          {screen === "history" ? (
            <HistoryList locale={locale} items={history} onOpen={openSession} onDelete={deleteSession} onReplay={replaySaved} />
          ) : null}
        </main>
        <SettingsDialog
          t={t}
          locale={locale}
          open={route.settings !== null}
          tab={settingsTab}
          sub={route.settings?.sub ?? null}
          onTab={selectSettingsTab}
          onNavigate={(sub) => openSettings("models", sub)}
          onClose={closeOverlay}
          prefs={prefs}
          onPrefs={updatePrefs}
          library={library}
          onImportReplay={(file) => {
            closeOverlay();
            void importFile(file);
          }}
          onClearSessions={clearSessions}
          onResetAll={resetAll}
          notice={needModel && library.models.length === 0 ? t("settingsNeedModel") : null}
          onCreateSession={() => {
            focusAfterSettings.current = true;
            closeOverlay();
          }}
          onWatchDemo={() => {
            // The demo lives on the home screen: go there from History or a result. A running session
            // is not left. With models the demo plays one pass and returns (§3.1); with none it is
            // already playing, so no flag is set.
            focusAfterSettings.current = false;
            closeOverlay();
            if (screen === "running") return;
            setView("setup");
            if (library.models.length > 0) setWatching(true);
          }}
        />
      </div>
    </ToastProvider>
  );
}
