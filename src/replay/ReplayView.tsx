import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement } from "react";
import { CouncilHall } from "@/hall/CouncilHall";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { numberFormat } from "@/hall/hallText";
import { PhaseStepper } from "@/hall/PhaseStepper";
import { RunFooter } from "@/hall/RunFooter";
import { useElapsed } from "@/hall/useElapsed";
import { PACE } from "@/hall/tokens";
import type { UseStage } from "@/hall/useStage";
import type { Locale } from "@/i18n";
import { InspectorPanel, type FocusRequest, type SeatFilterRequest } from "@/inspector/InspectorPanel";
import { LogView } from "@/inspector/LogView";
import { DEFAULT_LOG_FILTER, type LogUiFilter } from "@/inspector/logUi";
import { eventSummary, phaseLabel } from "@/inspector/format";
import { useMediaQuery, useTranslate } from "@/inspector/hooks";
import { Tabs, type TabSpec } from "@/inspector/ui";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import type { CouncilEvent } from "@/core/types";
import { REPLAY_SPEEDS, type ReplayController, type ReplaySnapshot, type ReplaySpeed } from "./controller";
import { ImportButton } from "./ImportButton";
import { buildExport, downloadText, exportFileName, metaFromEvents } from "./io";
import { actionForKey, targetInfo, type ReplayAction } from "./keys";
import { ReplayToolbar } from "./ReplayToolbar";
import { SPEED_KEYS } from "./speed";
import { standing, stripInfo } from "./status";

export interface ReplaySource {
  kind: "demo" | "history" | "file";
  /** File name for `file`. */
  name?: string;
  /** What the recording was made with; shown under the banner. */
  note?: string;
}

export type ShellTab = "hall" | "inspector" | "log";

interface ReplayViewProps {
  controller: ReplayController;
  snapshot: ReplaySnapshot;
  stage: UseStage;
  locale: Locale;
  seatNames: readonly string[];
  refereeName: string | null;
  /** Null for a live session: no banner, no exit. */
  source: ReplaySource | null;
  onExit?: () => void;
  onImportFile: (file: File) => void;
  importError: string | null;
  /** Vault secrets to scrub from an export, in every mode (live, stored or imported replay). */
  secrets: () => readonly string[];
  config?: unknown;
  onDemoReplay?: () => void;
  demo?: boolean;
  /** Offered with a failed run: the way to Settings to test the model. */
  onTestModel?: () => void;
}

const MOBILE_QUERY = "(max-width: 767px)";
const NARROW_QUERY = "(max-width: 639px)";
const ANNOUNCE_MS = 400;

function runAction(controller: ReplayController, action: ReplayAction): void {
  switch (action) {
    case "back":
      return controller.stepBack();
    case "forward":
      return controller.stepForward();
    case "toggle":
      return controller.togglePlay();
    case "start":
      return controller.toStart();
    case "end":
      return controller.toEnd();
    case "prevPhase":
      return controller.previousPhase();
    case "nextPhase":
      return controller.nextPhase();
  }
}

/**
 * The shell for a live session and for every replay: the hall, the replay toolbar and the
 * inspector share one cursor and one reducer. A live session is a replay with an open end.
 */
export function ReplayView(props: ReplayViewProps): ReactElement {
  const { controller, snapshot, stage, locale, seatNames, refereeName, source, onExit, onImportFile, importError, secrets, config } = props;
  const t = useTranslate(locale);
  const mobile = useMediaQuery(MOBILE_QUERY);
  const narrow = useMediaQuery(NARROW_QUERY);
  // A live run opens on the stage on a phone; a replay opens on the inspector.
  const [tab, setTab] = useState<ShellTab>(source === null ? "hall" : "inspector");
  const [filter, setFilter] = useState<LogUiFilter>({ ...DEFAULT_LOG_FILTER });
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [seatFilter, setSeatFilter] = useState<SeatFilterRequest | null>(null);
  const [dragging, setDragging] = useState(false);
  const [exported, setExported] = useState("");
  const root = useRef<HTMLElement | null>(null);

  const strip = useMemo(() => stripInfo(snapshot.applied, snapshot.all, snapshot.live), [snapshot.applied, snapshot.all, snapshot.live]);
  const board = useMemo(() => standing(snapshot.applied), [snapshot.applied]);
  const numbers = numberFormat(locale);
  const shown: ShellTab = mobile ? tab : tab === "hall" ? "inspector" : tab;
  const errors = useMemo(() => snapshot.all.filter((event) => event.lvl === "error").length, [snapshot.all]);

  // A replay opens paused with the cursor on Play.
  useEffect(() => {
    if (source === null) return;
    root.current?.querySelector<HTMLElement>(".rp-play")?.focus();
  }, [source]);

  // A live run plays a little slower than its design speed; a replay plays at it (ui-ux-v2 §6.4).
  const live = source === null;
  const { setPace } = stage;
  useEffect(() => {
    setPace(live ? PACE.live : PACE.replay);
  }, [live, setPace]);
  const running = stage.view.state.status === "running";
  const elapsed = useElapsed(live && running);

  // A hidden tab must not keep playing.
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) controller.pause();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [controller]);

  // One polite announcement per pause or step, at most every 400 ms. Never while playing.
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (snapshot.playing) return;
    const last = snapshot.applied.at(-1);
    const id = setTimeout(() => {
      if (!last) {
        setAnnouncement("");
        return;
      }
      setAnnouncement(t("rp_announce", { n: snapshot.cursor.seq, total: snapshot.total, text: `${last.type} ${eventSummary(last, t, locale)}`.trim() }));
    }, ANNOUNCE_MS);
    return () => clearTimeout(id);
  }, [snapshot.playing, snapshot.applied, snapshot.cursor.seq, snapshot.total, t, locale]);

  const onKeyDown = (event: KeyboardEvent) => {
    const action = actionForKey(event.nativeEvent, targetInfo(event.target as Element));
    if (!action) return;
    event.preventDefault();
    runAction(controller, action);
  };

  const filterLogToCall = useCallback((call: string) => {
    setFilter({ ...DEFAULT_LOG_FILTER, text: call });
    setTab("log");
  }, []);

  const showSeat = useCallback((seat: number) => {
    setSeatFilter({ seat, nonce: Date.now() + Math.random() });
    setTab("inspector");
  }, []);

  const openInInspector = useCallback((event: CouncilEvent) => {
    if (event.call === null) return;
    setFocus({ call: event.call, nonce: Date.now() + Math.random() });
    setTab("inspector");
  }, []);

  const exportJson = () => {
    const meta = metaFromEvents(snapshot.all, config);
    if (!meta) return;
    downloadText(exportFileName(meta.sid), buildExport(meta, snapshot.all, secrets(), snapshot.includeTrace));
    setExported(t("io_exported", { n: snapshot.includeTrace ? snapshot.all.length : snapshot.all.filter((event) => event.cls === "core").length }));
  };

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    setDragging(true);
  };
  const onDrop = (event: DragEvent) => {
    const file = event.dataTransfer?.files[0];
    setDragging(false);
    if (!file) return;
    event.preventDefault();
    onImportFile(file);
  };

  const sourceName = source === null ? "" : source.kind === "demo" ? t("rp_sourceDemo") : source.kind === "history" ? t("rp_sourceHistory") : t("rp_sourceFile", { name: source.name ?? "" });
  const stripText =
    strip.totalCalls === null
      ? t("rp_stripLive", { round: strip.round, rounds: strip.rounds, phase: phaseLabel(strip.phase, t), calls: strip.calls })
      : t("rp_strip", { round: strip.round, rounds: strip.rounds, phase: phaseLabel(strip.phase, t), calls: strip.calls, total: strip.totalCalls });

  const shellTabs: TabSpec<ShellTab>[] = [
    ...(mobile ? [{ id: "hall" as const, label: t("insp_shell_hall") }] : []),
    { id: "inspector", label: t("insp_shell_inspector") },
    {
      id: "log",
      label: (
        <>
          {t("insp_shell_log")} <span className="ins-count-pill">{snapshot.all.length}</span>
          {errors > 0 ? <span className="ins-count-pill" data-error="true"> !{errors}</span> : null}
        </>
      ),
      name: t("insp_logLabel", { n: snapshot.all.length, errors }),
    },
  ];

  const menu = narrow ? (
    <details className="rp-menu">
      <summary aria-label={t("insp_shell_label")}>⋯</summary>
      <div className="rp-menu-body">
        <button type="button" onClick={() => controller.toStart()}>
          {t("rp_start")}
        </button>
        <button type="button" onClick={() => controller.toEnd()}>
          {snapshot.live ? t("rp_backToLive") : t("rp_end")}
        </button>
        <label className="rp-speed">
          <span>{t("rp_speed")}</span>
          <select value={snapshot.speed} onChange={(event) => controller.setSpeed(event.target.value as ReplaySpeed)}>
            {REPLAY_SPEEDS.map((option) => (
              <option key={option} value={option}>
                {t(SPEED_KEYS[option])}
              </option>
            ))}
          </select>
        </label>
        <ImportButton t={t} onFile={onImportFile} />
        <button type="button" onClick={exportJson} disabled={snapshot.all.length === 0}>
          {t("io_export")}
        </button>
      </div>
    </details>
  ) : null;

  const toolbar = <ReplayToolbar snapshot={snapshot} controller={controller} strip={strip} t={t} narrow={narrow} menu={menu} />;

  return (
    <section
      ref={root}
      className="rv"
      data-mobile={mobile}
      data-tab={shown}
      data-dragging={dragging}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onDragOver={onDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {source !== null ? (
        <div className="rp-banner" role="note">
          <p>
            <span aria-hidden="true">⟲ </span>
            {t("rp_banner", { source: sourceName })}
            {source.note ? <span className="ins-note"> · {t("rp_fixtureNote", { with: source.note })}</span> : null}
          </p>
          {onExit ? (
            <button type="button" onClick={onExit}>
              {t("rp_exit")}
            </button>
          ) : null}
        </div>
      ) : null}

      {mobile ? <Tabs label={t("insp_shell_label")} tabs={shellTabs} active={shown} onChange={setTab} idBase="rv-shell" className="rv-tabs" /> : null}

      <div className="rv-grid">
        <div className="rv-main" id="rv-shell-panel-hall" role={mobile ? "tabpanel" : undefined} aria-labelledby={mobile ? "rv-shell-tab-hall" : undefined} hidden={mobile && shown !== "hall"}>
          <PhaseStepper state={stage.view.state} locale={locale} />
          {stage.view.state.status === "failed" ? (
            <Banner
              tone="danger"
              title={t("runFailedTitle")}
              {...(props.onTestModel ? { action: <Button size="sm" onClick={props.onTestModel}>{t("runFailedSettings")}</Button> } : {})}
            >
              <details>
                <summary>{t("runFailedDetails")}</summary>
                <p className="note">{stage.view.state.failure}</p>
              </details>
            </Banner>
          ) : null}
          {strip.stopped !== null ? (
            <p className="ins-error" role="status">
              {t("rp_stopped", { reason: strip.stopped })}
            </p>
          ) : null}
          <CouncilHall
            stage={stage}
            locale={locale}
            seatNames={seatNames}
            refereeName={refereeName}
            pace={live ? PACE.live : PACE.replay}
            onSeat={showSeat}
          />
          <RunFooter
            locale={locale}
            text={stripText}
            {...(live ? { elapsedMs: elapsed } : {})}
            {...(live && running ? { onSkip: stage.skip } : {})}
          />
          {!mobile ? toolbar : null}
          {board.length > 0 ? (
            <ol className="rv-standing" aria-label={t("hallBoard")}>
              {board.map((row, index) => (
                <li key={row.seat}>
                  <span>{index + 1}</span> <GlyphIcon seat={row.seat} size={14} />
                  <span className="ins-sr"> {glyphChar(row.seat)}</span> {seatNames[row.seat]?.trim() || t("seat", { n: row.seat + 1 })}{" "}
                  <strong>{numbers.format(row.median)}</strong>
                </li>
              ))}
            </ol>
          ) : null}
          <details className="rp-help">
            <summary>{t("rp_shortcuts")}</summary>
            <ul>
              <li>{t("rp_keyStep")}</li>
              <li>{t("rp_keyPlay")}</li>
              <li>{t("rp_keyEnds")}</li>
              <li>{t("rp_keyPhase")}</li>
              <li>{t("rp_keyAlt")}</li>
            </ul>
            <p className="ins-note">{t("rp_keyScope")}</p>
          </details>
        </div>

        <aside className="rv-side" aria-label={t("inspector")} hidden={mobile && shown === "hall"}>
          {!mobile ? <Tabs label={t("insp_shell_label")} tabs={shellTabs} active={shown} onChange={setTab} idBase="rv-shell" className="rv-tabs" /> : null}
          {!mobile ? (
            <div className="rv-io">
              <ImportButton t={t} onFile={onImportFile} />
              <button type="button" className="ins-btn" onClick={exportJson} disabled={snapshot.all.length === 0}>
                {t("io_export")}
              </button>
            </div>
          ) : null}
          {importError ? (
            <p className="ins-error" role="alert">
              {importError}
            </p>
          ) : null}
          <p className="ins-note" role="status">
            {exported}
            {exported ? ` · ${t("io_exportNote")}` : ""}
          </p>
          <div id="rv-shell-panel-inspector" role="tabpanel" aria-labelledby="rv-shell-tab-inspector" hidden={shown !== "inspector"} className="rv-panel">
            <InspectorPanel
              events={snapshot.applied}
              seatNames={seatNames}
              locale={locale}
              started={snapshot.applied.length > 0}
              onFilterLog={filterLogToCall}
              focus={focus}
              seatFilter={seatFilter}
            />
          </div>
          <div id="rv-shell-panel-log" role="tabpanel" aria-labelledby="rv-shell-tab-log" hidden={shown !== "log"} className="rv-panel">
            <LogView
              events={snapshot.all}
              filter={filter}
              onFilter={setFilter}
              currentSeq={snapshot.cursor.seq}
              live={snapshot.live}
              atLive={snapshot.atLive}
              includeTrace={snapshot.includeTrace}
              onIncludeTrace={(next) => controller.setIncludeTrace(next)}
              seatNames={seatNames}
              locale={locale}
              onGoToStep={(seq) => controller.seek(seq)}
              onOpenInInspector={openInInspector}
              onDemo={props.onDemoReplay}
            />
          </div>
        </aside>
      </div>

      {mobile ? <div className="rv-bar">{toolbar}</div> : null}
      <div className="ins-sr" role="status" aria-live="polite">
        {announcement}
      </div>
      {dragging ? <div className="rv-drop">{t("io_dropHere")}</div> : null}
    </section>
  );
}
