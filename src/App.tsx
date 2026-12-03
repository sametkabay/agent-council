import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HomeAmbient } from "@/demo/ambient/HomeAmbient";
import { resolveHomeMode, useAmbientExit } from "@/demo/ambient/homeMode";
import { testModelTarget } from "@/hall/failedModel";
import { createFrameBatch } from "@/hall/frameBatch";
import { createCheckpointWriter } from "@/hall/checkpoint";
import { createTabWatch } from "@/hall/tabWatch";
import { holdWakeLock } from "@/hall/wakeLock";
import { wasStopped } from "@/hall/stopped";
import { beatWhileRunning, canResume, missingKeys, recoverCheckpoints, runIsLive, type MissingKey } from "@/hall/resume";
import { DEMO_NAMES, DEMO_REFEREE } from "@/hall/demo";
import { useStage } from "@/hall/useStage";
import { HistoryDrawer } from "@/history/HistoryDrawer";
import { LazyScreenBoundary } from "@/hall/LazyScreenBoundary";
import { LazyReplayView, LazyResultScreen } from "@/hall/lazyScreens";
import { preloadResultScreen } from "@/hall/preloadResult";
import { buildResultView } from "@/hall/resultView";
import {
  createInitialSetup,
  draftToConfig,
  fromComposerRecord,
  toComposerRecord,
  validateSetup,
  withSeat,
  type SetupDraft,
  type SetupIssue,
} from "@/hall/setup";
import { HomeReady } from "@/home/HomeReady";
import { ShortcutsDialog } from "@/home/ShortcutsDialog";
import { KeyPromptDialog } from "@/models/KeyPromptDialog";
import { loadDemoRecording, recordedNames } from "@/replay/demoPlayer";
import { buildExport, downloadText, exportFileName, metaFromEvents, readImportFile } from "@/replay/io";
import { namesFromConfig } from "@/replay/names";
import { replayOpening } from "@/replay/opening";
import type { ReplaySource } from "@/replay/ReplayView";
import { useReplay } from "@/replay/useReplay";
import type { CouncilProfileConfig } from "@/core/config";
import { redactText } from "@/core/redact";
import type { CouncilEvent, LiveEvent } from "@/core/types";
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
import { PwaNotices } from "@/pwa/PwaNotices";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { ToastProvider } from "@/ui/Toast";
import { TopBar } from "@/ui/TopBar";
import { useHashRoute } from "@/ui/useHashRoute";
import { usePrefs } from "@/ui/usePrefs";
import { useSettingsShortcut } from "@/ui/useSettingsShortcut";
import { useSingleKeyShortcuts } from "@/ui/useShortcuts";

type View = "setup" | "running" | "result" | "replay";
type KeyIssue = Extract<SetupIssue, { code: "key_missing" }>;

/** Names a run was started with, kept so the stage does not rename its seats when the library changes. */
interface RunNames {
  seats: string[];
  referee: string | null;
}

export default function App() {
  const { prefs, update: updatePrefs, theme } = usePrefs();
  const { locale } = prefs;
  const { route, openSettings, openHistory, selectSettingsTab, closeOverlay } = useHashRoute();
  const settingsTab = route.settings?.tab ?? "general";
  useSettingsShortcut(() => openSettings());
  const [view, setView] = useState<View>("setup");
  const [draft, setDraft] = useState<SetupDraft>(createInitialSetup);
  const [question, setQuestion] = useState("");
  const [keysTick, setKeysTick] = useState(0);
  const [restored, setRestored] = useState({ seats: false, referee: false });
  const [keyPrompt, setKeyPrompt] = useState<KeyIssue | null>(null);
  /** A resume that waits for a key: the session and the first slot it still needs. */
  const [resumeAsk, setResumeAsk] = useState<{ record: SessionRecord; missing: MissingKey } | null>(null);
  /** The question of the session on the stage (a resumed one has its own, not the composer's). */
  const [runQuestion, setRunQuestion] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [runNames, setRunNames] = useState<RunNames | null>(null);
  /** The seat that asked for "Add a new model…", and the models that were there when it did. */
  const pendingSeat = useRef<{ seat: number; known: ReadonlySet<string> } | null>(null);
  /** The composer record has been read; writing it earlier would overwrite the last visit. */
  const composerLoaded = useRef(false);
  const [record, setRecord] = useState<SessionRecord | null>(null);
  /** `null` until the store has been read for the first time. */
  const [history, setHistory] = useState<SessionListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** A file imported from the History drawer that did not open; shown there, since the page behind it is inert. */
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyNow, setHistoryNow] = useState(0);
  /** Sessions in the list that the user stopped. The record is not told apart in storage; its events say it. */
  const [stoppedSids, setStoppedSids] = useState<ReadonlySet<string>>(new Set());
  const [engineDone, setEngineDone] = useState(false);
  /** The tab left view while a session ran ("hidden"), or came back ("back"); `null` otherwise. */
  const [away, setAway] = useState<{ state: "hidden" | "back"; minutes: number } | null>(null);
  const stage = useStage(draft.agentCount, draft.rounds);
  const { reset: resetStage, settled, skip: skipStage } = stage;
  const { controller, snapshot } = useReplay(stage, draft.agentCount, draft.rounds);
  const [source, setSource] = useState<ReplaySource | null>(null);
  const [replayNames, setReplayNames] = useState<{ seats: string[]; referee: string | null }>({ seats: [], referee: null });
  const [replayConfig, setReplayConfig] = useState<unknown>(undefined);
  /** The stored session a replay shows, when it failed or was stopped: the toolbar can continue it. */
  const [replayTarget, setReplayTarget] = useState<SessionRecord | null>(null);
  const vault = useMemo(() => createBrowserVault(), []);
  const storeRef = useRef<SessionStore | null>(null);
  /** The running session's stop switch; `null` when none runs. */
  const runAbort = useRef<AbortController | null>(null);
  /** True while `runAbort` holds a controller — PWA Reload would cut in-flight calls. */
  const [liveRun, setLiveRun] = useState(false);
  // The model library lives in IndexedDB; where that is not there it lives in memory, with a notice.
  const [store, setStore] = useState<SessionStore | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  /** An older tab holds up the database upgrade ("blocked"), or a newer tab took this tab's connection ("superseded"). */
  const [storageHold, setStorageHold] = useState<"blocked" | "superseded" | null>(null);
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
  /** The Models row a failed result pointed at; it lives as long as that Settings stays open. */
  const [focusModelId, setFocusModelId] = useState<string | null>(null);
  // The notice belongs to the Settings opened from the ambient "New session"; it goes when that closes.
  const settingsOpen = route.settings !== null;
  const [wasOpen, setWasOpen] = useState(settingsOpen);
  if (wasOpen !== settingsOpen) {
    setWasOpen(settingsOpen);
    if (!settingsOpen) {
      setNeedModel(false);
      setFocusModelId(null);
    }
  }
  const focusAfterSettings = useRef(false);
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);

  /**
   * Moves to the question field and shows where it is for 400 ms (§3.3). False when it is not on screen.
   * `top`: the page goes back to its top first (back home from Settings, a result or History). The page
   * then scrolls only when the field is still out of sight, as on a phone; at 1440×900 it does not (B18).
   */
  const focusComposer = useCallback((top = false) => {
    const field = globalThis.document.getElementById("setup-question") as HTMLTextAreaElement | null;
    if (!field) return false;
    if (top) globalThis.document.scrollingElement?.scrollTo?.({ top: 0, behavior: "instant" });
    field.focus({ preventScroll: true });
    const bar = globalThis.document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
    const box = field.getBoundingClientRect();
    if (box.top < bar || box.bottom > globalThis.innerHeight) field.scrollIntoView?.({ block: "center", behavior: isReducedMotion() ? "auto" : "smooth" });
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
    focusComposer(true);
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
    openSessionStore("agent-council", {
      onBlocked: () => live && setStorageHold("blocked"),
      onSuperseded: () => live && setStorageHold("superseded"),
    })
      .then(async (store) => {
        if (!live) return store.close();
        setStorageHold((hold) => (hold === "blocked" ? null : hold));
        storeRef.current = store;
        // Once per database; a failure leaves it unmarked, so the next load tries again.
        await store.migrateLegacyConfig().catch(() => []);
        // A run the tab did not outlive (a reload, a crash) becomes a failed session the user can continue.
        await recoverCheckpoints(store, { busy: runIsLive(Date.now()), secrets: () => vault.secrets() }).catch(() => 0);
        const saved = await store.loadComposer().catch(() => null);
        if (saved && live) {
          setDraft(fromComposerRecord(saved));
          setRestored({ seats: saved.seatModelIds.some((id) => id !== null), referee: saved.referee !== "unset" });
        }
        composerLoaded.current = true;
        if (live) setStore(store);
      })
      .catch(() => {
        // Not a save error: the banner under the top bar says the session runs in memory (ui-ux-v2 §8.4).
        setStorageFailed(true);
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

  /** The failed sessions among `items` that were a stop: read from each one's core events (ui-ux-v3 §10.1). */
  const readStopped = useCallback(async (items: readonly SessionListItem[], from: SessionStore | null): Promise<ReadonlySet<string>> => {
    const failed = items.filter((item) => item.status === "failed");
    if (!from || failed.length === 0) return new Set();
    const records = await Promise.all(failed.map((item) => from.getSession(item.sid).catch(() => undefined)));
    return new Set(records.flatMap((found, index) => (found && wasStopped(found.events) ? [failed[index]!.sid] : [])));
  }, []);

  const refreshHistory = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    const items = await store.listSessions();
    setHistory(items);
    setStoppedSids(await readStopped(items, store));
  }, [readStopped]);

  /** The History drawer: the list is read each time it opens, so it never shows a stale session. */
  const showHistory = useCallback(() => {
    setHistoryError(null);
    openHistory();
  }, [openHistory]);

  // The drawer is a route (`#history`), so a reload, a link or Forward can open it without `showHistory`:
  // the list and the clock are read whenever it is open and the store is ready (or has failed).
  useEffect(() => {
    if (!route.history) return;
    const read = store ? store.listSessions() : storageFailed ? Promise.resolve([]) : null;
    if (!read) return;
    let live = true;
    void read
      .catch(() => [])
      .then(async (items) => {
        const stopped = await readStopped(items, store);
        if (!live) return;
        setHistoryNow(Date.now());
        setHistory(items);
        setStoppedSids(stopped);
      });
    return () => {
      live = false;
    };
  }, [route.history, store, storageFailed, readStopped]);

  // The composer's own record: agents, rounds, seats and referee, never the question or a key.
  useEffect(() => {
    if (!composerLoaded.current || store === null) return;
    void store.saveComposer(toComposerRecord(draft)).catch(() => undefined);
  }, [draft, store]);

  /** Changing a field ends its "last choice" label. */
  const changeDraft = (next: SetupDraft) => {
    setRestored((was) => ({
      seats: was.seats && next.seatModelIds === draft.seatModelIds && next.agentCount === draft.agentCount,
      referee: was.referee && next.referee === draft.referee,
    }));
    setDraft(next);
  };

  const issues = useMemo(
    () => validateSetup(draft, { question, models: library.models, hasKey: (keyRef) => vault.has(keyRef) }),
    // `keysTick` stands for "a key changed in the vault".
    // oxlint-disable-next-line react/exhaustive-deps
    [draft, question, library.models, vault, keysTick],
  );

  // A model saved from "Add a new model…" goes to the seat that asked for it.
  useEffect(() => {
    const pending = pendingSeat.current;
    if (!pending) return;
    const added = library.models.find((model) => !pending.known.has(model.id));
    if (!added) return;
    pendingSeat.current = null;
    setDraft((current) => withSeat(current, pending.seat, added.id));
    setRestored((was) => ({ ...was, seats: false }));
  }, [library.models]);
  useEffect(() => {
    if (route.settings === null) pendingSeat.current = null;
  }, [route.settings]);

  const scrub = (message: string) => redactText(message, vault.secrets());

  // Streamed pieces reach the hall once a frame, not once each (several seats stream at the same time).
  const progressBatch = useMemo(() => createFrameBatch((event) => controller.pushProgress(event)), [controller]);
  useEffect(() => () => progressBatch.dispose(), [progressBatch]);
  const onEvent = useCallback((event: CouncilEvent) => {
    // What happened before this log event is shown first, so the hall never sees it out of order.
    progressBatch.flush();
    // The controller plays the event in the hall when the cursor follows the live end.
    controller.pushLive(event);
  }, [controller, progressBatch]);
  // A seat that is done shows as done at once; the log only gets it when the whole phase is done.
  const onProgress = useCallback((event: LiveEvent) => {
    progressBatch.push(event);
  }, [progressBatch]);

  const beginRun = (names: RunNames | null, resumed?: SessionRecord) => {
    setError(null);
    setRunNames(names);
    preloadResultScreen();
    setEngineDone(false);
    progressBatch.dispose();
    if (resumed) {
      // The session so far is on the stage as it was, and the run goes on after it.
      resetStage(resumed.config.defaults.seats.length, resumed.config.defaults.rounds);
      controller.resumeLive(resumed.events);
    } else {
      resetStage(draft.agentCount, draft.rounds);
      controller.startLive();
    }
    setSource(null);
    setView("running");
  };

  /** "Stop" (§4.3), after the user confirmed: every call in flight is cut short, the written answers are kept. */
  const stopRun = useCallback(() => {
    runAbort.current?.abort();
  }, []);

  const start = async () => {
    let config: CouncilProfileConfig;
    try {
      config = draftToConfig(draft, library.models, { lang: locale, theme });
    } catch (failure) {
      setError(scrub(failure instanceof Error ? failure.message : String(failure)));
      setView("setup");
      return;
    }
    await execute({ config, question: question.trim() });
  };

  /** "Continue" on a failed or stopped session: asks for the keys the vault lacks, then goes on from the log. */
  const resumeSession = (target: SessionRecord) => {
    const missing = missingKeys(target.config, (keyRef) => vault.has(keyRef));
    if (missing[0]) {
      setResumeAsk({ record: target, missing: missing[0] });
      return;
    }
    setResumeAsk(null);
    void execute({ config: target.config, question: target.question, resume: target });
  };

  const execute = async (job: { config: CouncilProfileConfig; question: string; resume?: SessionRecord }) => {
    const abort = new AbortController();
    runAbort.current = abort;
    setLiveRun(true);
    // A hidden tab can freeze and drop its connections. Progress goes to IndexedDB as the run goes, the
    // screen is kept awake where the browser allows, and a return from a long absence ends dead streams.
    const watch = createTabWatch();
    const wake = holdWakeLock();
    let writer: ReturnType<typeof createCheckpointWriter> | null = null;
    const stopHide = watch.onHide(() => {
      setAway({ state: "hidden", minutes: 0 });
      void writer?.flush();
    });
    const stopResume = watch.onResume((gone) => {
      setAway({ state: "back", minutes: Math.max(1, Math.round(gone.awayMs / 60_000)) });
    });
    const stopBeat = beatWhileRunning();
    const stopVisible = () => {
      if (document.visibilityState === "visible") wake.reacquire();
    };
    document.addEventListener("visibilitychange", stopVisible);
    try {
      const { config, resume } = job;
      beginRun(namesFromConfig(config), resume);
      setRunQuestion(job.question);
      setAway(null);
      writer = storeRef.current
        ? createCheckpointWriter({
            store: storeRef.current,
            config,
            question: job.question,
            secrets: () => vault.secrets(),
            ...(resume ? { initial: resume.events, createdAt: resume.createdAt } : {}),
          })
        : null;
      // The engine and the provider clients load when a run starts, not with the first screen.
      const sessionMod = await import("@/hall/runSession");
      if (!sessionMod.runSession) throw new Error("Failed to load the session runner");
      const run = await sessionMod.runSession({
        config,
        question: job.question,
        vault,
        ...(resume ? { resume } : {}),
        onEvent: (event) => {
          onEvent(event);
          writer?.push(event);
        },
        onProgress,
        signal: abort.signal,
        onResume: watch.onResume,
      });
      progressBatch.flush();
      // A stopped session does not replay what it never got to: the table settles at once.
      if (abort.signal.aborted) skipStage();
      const secrets = vault.secrets();
      setRecord(redactRecord(run, secrets));
      setEngineDone(true);
      try {
        await storeRef.current?.saveSession(run, secrets);
        // Saved: the checkpoint has done its work. A failed save keeps it.
        await writer?.finish();
      } catch {
        setError(t("storageError"));
      }
    } catch (failure) {
      // Stopped before the first event: there is no session to keep, and nothing went wrong.
      if (!abort.signal.aborted) setError(scrub(failure instanceof Error ? failure.message : String(failure)));
      // A resume that could not start leaves the session as it was; a new one goes back to the form.
      setView(job.resume ? "result" : "setup");
    } finally {
      writer?.dispose();
      stopBeat();
      stopHide();
      stopResume();
      watch.dispose();
      document.removeEventListener("visibilitychange", stopVisible);
      void wake.release();
      setAway(null);
      if (runAbort.current === abort) runAbort.current = null;
      setLiveRun(false);
    }
  };

  const openReplay = (
    events: readonly CouncilEvent[],
    next: ReplaySource,
    names: { seats: string[]; referee: string | null },
    config?: unknown,
    resumable?: SessionRecord,
  ) => {
    setError(null);
    setReplayTarget(resumable && canResume(resumable) ? resumable : null);
    setSource(next);
    setReplayNames(names);
    setReplayConfig(config);
    // A finished session opens on its last step, a failed one on the call that failed, the sample record at its start (§4.7).
    progressBatch.dispose();
    controller.load(events, { at: replayOpening(events, next.kind) });
    setView("replay");
  };

  const openDemoReplay = async () => {
    try {
      const sampleMod = await import("@/demo/sample-session.json");
      const sample = sampleMod.default;
      if (!sample) throw new Error("Failed to load the sample session");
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

  /** Opens a recording as a replay. A problem is told where the file came from: in the drawer, or on the page. */
  const importFile = async (file: File, fromHistory = false): Promise<boolean> => {
    const result = await readImportFile(file, vault.secrets());
    if (!result.ok) {
      const message = result.unreadable
        ? t("io_readFailed")
        : `${t("io_importError")}${result.issue ? ` ${t("io_importIssue", { issue: result.issue })}` : ""}`;
      if (fromHistory) setHistoryError(message);
      else setError(message);
      return false;
    }
    openReplay(result.events, { kind: "file", name: result.name }, namesFromConfig(result.config), result.config ?? undefined);
    return true;
  };

  const replaySaved = async (sid: string) => {
    const found = await storeRef.current?.getSession(sid);
    if (!found) return;
    openReplay(found.events, { kind: "history" }, namesFromConfig(found.config), found.config, found);
  };

  /** Downloads the record; false when it has no session start to name the file by. */
  const exportRecord = (target: SessionRecord): boolean => {
    const meta = metaFromEvents(target.events, target.config);
    if (!meta) return false;
    downloadText(exportFileName(meta.sid), buildExport(meta, target.events, vault.secrets(), false));
    return true;
  };

  const openSession = async (sid: string) => {
    const found = await storeRef.current?.getSession(sid);
    if (!found) return;
    setRecord(found);
    setView("result");
  };

  /** Deletes a saved session and returns the way back: the record is kept in memory for the toast's Undo. */
  const deleteSession = async (sid: string): Promise<(() => Promise<void>) | undefined> => {
    const store = storeRef.current;
    const kept = await store?.getSession(sid);
    await store?.deleteSession(sid);
    await refreshHistory();
    if (!store || !kept) return undefined;
    return async () => {
      await store.saveSession(kept, vault.secrets());
      await refreshHistory();
    };
  };

  /** True only once the file was handed to the browser: a missing or unreadable record says so. */
  const exportSaved = async (sid: string): Promise<boolean> => {
    try {
      const found = await storeRef.current?.getSession(sid);
      return found ? exportRecord(found) : false;
    } catch {
      return false;
    }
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
    setHistoryError(null);
    setRecord(null);
    setError(null);
    setView("setup");
    await library.refresh();
    closeOverlay();
  };

  const summarize = async (seat: number, text: string): Promise<LazySummary> => {
    if (!record) return { ok: false, reason: "no_session" };
    const sessionMod = await import("@/hall/runSession");
    if (!sessionMod.summarizeAnswer) throw new Error("Failed to load the session runner");
    const outcome = await sessionMod.summarizeAnswer({
      config: record.config,
      question: record.question,
      text,
      vault,
    });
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
  // The composer's choices as names for the preview; a running session keeps the names it started with.
  const labelOf = (id: string | null) => library.models.find((model) => model.id === id)?.label ?? "";
  const draftSeatNames = draft.seatModelIds.slice(0, draft.agentCount).map(labelOf);
  const draftReferee = draft.referee === "unset" || draft.referee === "none" ? null : labelOf(draft.referee) || null;
  const seatNames = view === "setup" || !runNames ? draftSeatNames : runNames.seats;
  const refereeName = view === "setup" || !runNames ? draftReferee : runNames.referee;
  const view_ = record ? buildResultView(record.events) : null;
  // A failed result offers "Test model" for the seat that failed; hidden when that model left the library.
  const failedTarget = record && view_?.status === "failed" && !view_.stopped ? testModelTarget(record.config, view_.failedSeat, library.models) : null;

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
  useSingleKeyShortcuts(prefs.shortcuts, {
    focus: () => {
      if (screen === "setup" && homeMode === "ready") focusComposer();
    },
    new: newSession,
    history: () => {
      if (screen !== "running") showHistory();
    },
    help: () => setHelpOpen(true),
  });

  const startNow = () => {
    void start();
  };
  const keyIssueModels = keyPrompt ? library.models.filter((model) => keyPrompt.modelIds.includes(model.id)) : [];
  const startsAfterKey =
    keyPrompt !== null &&
    issues.every((issue) => issue.code === "key_missing" && issue.keyRef === keyPrompt.keyRef);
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
          onHistory={showHistory}
          onSettings={() => openSettings()}
        />
        {storageFailed && screen === "setup" && !route.history ? (
          <div className="storage-notice">
            <Banner tone="warning" role="status">
              {t("storageUnavailable")}
            </Banner>
          </div>
        ) : null}
        {storageHold ? (
          <div className="storage-notice">
            <Banner
              tone="warning"
              role="status"
              action={
                storageHold === "superseded" ? (
                  <Button type="button" size="sm" variant="primary" onClick={() => window.location.reload()}>
                    {t("storageSupersededReload")}
                  </Button>
                ) : undefined
              }
            >
              {t(storageHold === "blocked" ? "storageBlocked" : "storageSuperseded")}
            </Banner>
          </div>
        ) : null}
        <PwaNotices
          t={t}
          liveSession={liveRun}
          overlay={screen === "running" || screen === "replay"}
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
            <HomeReady
              t={t}
              stage={stage}
              entering={exit.leaving}
              seatNames={seatNames}
              refereeName={refereeName}
              refereePending={draft.referee === "unset"}
              composer={{
                locale,
                draft,
                onDraft: changeDraft,
                question,
                onQuestion: setQuestion,
                models: library.models,
                vault,
                restored,
                issues,
                onStart: startNow,
                onAddModel: (seat) => {
                  pendingSeat.current = { seat, known: new Set(library.models.map((model) => model.id)) };
                  openSettings("models", "new");
                },
                onEnterKey: setKeyPrompt,
                onTestModel: (modelId) => {
                  setFocusModelId(modelId);
                  openSettings("models");
                },
              }}
            />
          ) : null}
          {screen === "running" && away ? (
            <Banner tone="warning" role="status">
              {away.state === "hidden" ? t("awayHidden") : t("awayBack", { minutes: away.minutes })}
            </Banner>
          ) : null}
          {screen === "running" || screen === "replay" ? (
            <LazyScreenBoundary t={t}>
              <Suspense fallback={loading}>
                <LazyReplayView
                  controller={controller}
                  snapshot={snapshot}
                  stage={stage}
                  locale={locale}
                  seatNames={screen === "replay" ? replayNames.seats : seatNames}
                  refereeName={screen === "replay" ? replayNames.referee : refereeName}
                  source={screen === "replay" ? source : null}
                  {...(screen === "replay" ? { onExit: () => setView("setup") } : { question: runQuestion })}
                  inspectorPref={prefs.inspectorOpen}
                  onInspectorPref={(open) => updatePrefs({ inspectorOpen: open })}
                  onImportFile={importFile}
                  importError={null}
                  secrets={() => vault.secrets()}
                  {...(screen === "replay" && replayConfig !== undefined ? { config: replayConfig } : {})}
                  onDemoReplay={openDemoReplay}
                  onTestModel={() => openSettings("models")}
                  {...(screen === "running" ? { onStop: stopRun } : {})}
                  {...(screen === "replay" && replayTarget ? { onResume: () => resumeSession(replayTarget) } : {})}
                />
              </Suspense>
            </LazyScreenBoundary>
          ) : null}
          {screen === "result" && record && view_ ? (
            <LazyScreenBoundary t={t}>
              <Suspense fallback={loading}>
                <LazyResultScreen
                  locale={locale}
                  view={view_}
                  record={record}
                  onSummarize={summarize}
                  seatNames={namesFromConfig(record.config).seats}
                  onNew={() => setView("setup")}
                  {...(canResume(record) ? { onResume: () => resumeSession(record) } : {})}
                  onInspect={() => openReplay(record.events, { kind: "history" }, namesFromConfig(record.config), record.config, record)}
                  onExport={() => exportRecord(record)}
                  secrets={() => vault.secrets()}
                  {...(failedTarget?.show
                    ? {
                        onTestModel: () => {
                          setFocusModelId(failedTarget.modelId);
                          openSettings("models");
                        },
                      }
                    : {})}
                />
              </Suspense>
            </LazyScreenBoundary>
          ) : null}
        </main>
        <HistoryDrawer
          t={t}
          locale={locale}
          open={route.history}
          onClose={closeOverlay}
          items={history}
          stopped={stoppedSids}
          now={historyNow}
          error={historyError}
          storageUnavailable={storageFailed}
          onDismissError={() => setHistoryError(null)}
          onOpen={(sid) => {
            closeOverlay();
            void openSession(sid);
          }}
          onReplay={(sid) => {
            closeOverlay();
            void replaySaved(sid);
          }}
          onExport={exportSaved}
          onDelete={deleteSession}
          onSample={() => {
            closeOverlay();
            void openDemoReplay();
          }}
          onImport={(file) => {
            void importFile(file, true).then((opened) => {
              if (opened) closeOverlay();
            });
          }}
        />
        <ShortcutsDialog t={t} open={helpOpen} singleKeys={prefs.shortcuts} onClose={() => setHelpOpen(false)} />
        {keyPrompt ? (
          <KeyPromptDialog
            t={t}
            open
            provider={keyPrompt.provider}
            keyRef={keyPrompt.keyRef}
            models={keyIssueModels}
            vault={vault}
            submitLabel={startsAfterKey && question.trim() !== "" ? t("cmpSaveAndStart") : t("mdlSave")}
            onSaved={() => {
              setKeysTick((tick) => tick + 1);
              const startToo = startsAfterKey;
              setKeyPrompt(null);
              if (startToo) startNow();
            }}
            onClose={() => setKeyPrompt(null)}
          />
        ) : null}
        {resumeAsk ? (
          <KeyPromptDialog
            t={t}
            open
            provider={resumeAsk.missing.provider}
            keyRef={resumeAsk.missing.keyRef}
            models={resumeAsk.missing.labels.map((label) => ({ label }))}
            vault={vault}
            submitLabel={t("result_resumeKeys")}
            onSaved={() => {
              setKeysTick((tick) => tick + 1);
              resumeSession(resumeAsk.record);
            }}
            onClose={() => setResumeAsk(null)}
          />
        ) : null}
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
          focusModelId={focusModelId}
          notice={needModel && library.models.length === 0 ? t("settingsNeedModel") : null}
          onCreateSession={() => {
            focusAfterSettings.current = true;
            closeOverlay();
          }}
          onWatchDemo={() => {
            // The demo lives on the home screen: go there from a result or a replay. A running session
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
