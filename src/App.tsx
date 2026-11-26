import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEMO_NAMES, DEMO_REFEREE, runDemo } from "@/hall/demo";
import { useStage } from "@/hall/useStage";
import { HistoryList } from "@/hall/HistoryList";
import { LazyCouncilHall, LazyResultScreen } from "@/hall/lazyScreens";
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
import { InspectorPanel } from "@/inspector/InspectorPanel";
import { ReplayView } from "@/replay/ReplayView";
import { redactText } from "@/core/redact";
import type { CouncilEvent } from "@/core/types";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { loadPrefs, savePrefs, type Theme } from "@/prefs";
import {
  openSessionStore,
  redactRecord,
  type LazySummary,
  type SessionListItem,
  type SessionRecord,
  type SessionStore,
} from "@/storage/db";
import { createBrowserVault } from "@/vault/keyVault";

type View = "setup" | "running" | "result" | "history";

interface Progress {
  round: number;
  phase: string;
  calls: number;
}

export default function App() {
  const initial = useMemo(() => loadPrefs(globalThis.localStorage, globalThis.navigator.language), []);
  const [locale, setLocale] = useState<Locale>(initial.locale);
  const [theme, setTheme] = useState<Theme>(initial.theme);
  const [view, setView] = useState<View>("setup");
  const [draft, setDraft] = useState<SetupDraft>(createInitialSetup);
  const [question, setQuestion] = useState("");
  const [, setKeysTick] = useState(0);
  const [progress, setProgress] = useState<Progress>({ round: 1, phase: "idle", calls: 0 });
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [history, setHistory] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [engineDone, setEngineDone] = useState(false);
  const stage = useStage(draft.agentCount, draft.rounds);
  const { reset: resetStage, push: pushStage, settled } = stage;
  const vault = useMemo(() => createBrowserVault(), []);
  const storeRef = useRef<SessionStore | null>(null);
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);

  useEffect(() => {
    savePrefs(globalThis.localStorage, { locale, theme });
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = locale;
  }, [locale, theme]);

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
        const saved = await store.loadConfig();
        if (saved && live) setDraft(configToDraft(saved));
      })
      .catch(() => setError(t("storageError")));
    return () => {
      live = false;
      storeRef.current?.close();
      storeRef.current = null;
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
    pushStage(event);
    setProgress((now) => {
      let phase = now.phase;
      if (event.type === "phase.started" && event.phase) phase = event.phase;
      if (event.type === "referee.summary.started") phase = "referee";
      return {
        round: event.round ?? now.round,
        phase,
        calls: event.type === "call.started" ? now.calls + 1 : now.calls,
      };
    });
  }, [pushStage]);

  const beginRun = (isDemo: boolean) => {
    setError(null);
    setDemo(isDemo);
    setEngineDone(false);
    resetStage(draft.agentCount, draft.rounds);
    setProgress({ round: 1, phase: "idle", calls: 0 });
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

  const openSession = async (sid: string) => {
    const found = await storeRef.current?.getSession(sid);
    if (!found) return;
    setRecord(found);
    setView("result");
  };

  const deleteSession = async (sid: string) => {
    await storeRef.current?.deleteSession(sid);
    await refreshHistory();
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
  const loading = (
    <p className="panel note" role="status">
      {t("loading")}
    </p>
  );

  return (
    <div className="app" data-theme={theme} data-screen={screen}>
      <header className="topbar">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1>{t("title")}</h1>
        </div>
        <div className="controls">
          <button type="button" onClick={() => setView("setup")} disabled={screen === "running"}>
            {t("navNew")}
          </button>
          <button
            type="button"
            disabled={screen === "running"}
            onClick={() => {
              void refreshHistory();
              setView("history");
            }}
          >
            {t("navHistory")}
          </button>
          <button type="button" onClick={() => setLocale(locale === "en" ? "tr" : "en")}>
            {locale === "en" ? "TR" : "EN"}
          </button>
          <button type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? t("light") : t("dark")}
          </button>
        </div>
      </header>
      <main>
        {error ? (
          <p className="panel notice" role="alert">
            {error}
          </p>
        ) : null}
        {screen === "setup" ? (
          <>
            <Suspense fallback={loading}>
              <LazyCouncilHall
                stage={stage}
                locale={locale}
                seatNames={seatNames}
                refereeName={refereeName}
              />
            </Suspense>
            <section className="panel demo">
              <p className="note">{t("demoHelp")}</p>
              <button type="button" onClick={playDemo}>
                {t("demoStart")}
              </button>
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
            <InspectorPanel title={t("inspector")} body={t("inspectorBody")} />
            <ReplayView title={t("replay")} body={t("replayBody")} />
          </>
        ) : null}
        {screen === "running" ? (
          <Suspense fallback={loading}>
            <LazyCouncilHall
              stage={stage}
              locale={locale}
              seatNames={seatNames}
              refereeName={refereeName}
              calls={progress.calls}
              demo={inDemo}
              skippable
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
            />
          </Suspense>
        ) : null}
        {screen === "history" ? (
          <HistoryList locale={locale} items={history} onOpen={openSession} onDelete={deleteSession} />
        ) : null}
      </main>
    </div>
  );
}
