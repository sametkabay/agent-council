import { Check, Download, PanelRight, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement } from "react";
import { CouncilHall } from "@/hall/CouncilHall";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { numberFormat } from "@/hall/hallText";
import { PhaseStepper } from "@/hall/PhaseStepper";
import { liveStatusText } from "@/hall/liveStatus";
import { answerProgress, hasScores } from "@/hall/stopped";
import { failedSeats, stageStopped } from "@/stage/liveView";
import { formatElapsed, useElapsed } from "@/hall/useElapsed";
import { useSlowWait } from "@/hall/useSlowWait";
import { SLOW_SEAT_MS } from "@/ui/motion";
import { PACE } from "@/hall/tokens";
import type { UseStage } from "@/hall/useStage";
import type { Locale } from "@/i18n";
import { InspectorPanel, type FocusRequest, type SeatFilterRequest } from "@/inspector/InspectorPanel";
import { LogView } from "@/inspector/LogView";
import { DEFAULT_LOG_FILTER, type LogUiFilter } from "@/inspector/logUi";
import { eventSummary } from "@/inspector/format";
import { useMediaQuery, useTranslate } from "@/inspector/hooks";
import { Tabs, type TabSpec } from "@/inspector/ui";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { agentName } from "@/stage/agentNames";
import { useConfirm } from "@/ui/useConfirm";
import { useFlash } from "@/ui/useFlash";
import type { CouncilEvent } from "@/core/types";
import { REPLAY_SPEEDS, type ReplayController, type ReplaySnapshot, type ReplaySpeed } from "./controller";
import { buildExport, downloadText, exportFileName, metaFromEvents } from "./io";
import { actionForKey, targetInfo, type ReplayAction } from "./keys";
import { autoplays } from "./opening";
import { LiveStatusBar } from "./LiveStatusBar";
import { ReplayToolbar } from "./ReplayToolbar";
import { Runbar } from "./Runbar";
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
  /** Offered with a failed run: the way to Settings to test the model. */
  onTestModel?: () => void;
  /** The question of a live session: it stays in view in the run bar. */
  question?: string;
  /** Live only: the user's last pick for the inspector beside the stage (closed until they open it), and how to remember a new one. */
  inspectorPref?: boolean;
  onInspectorPref?: (open: boolean) => void;
  /** Live only: stops the session (its calls are cut short). The view asks "Stop the session?" first. Left out, there is no Stop. */
  onStop?: () => void;
  /** Replay of a failed or stopped session: goes on from where it stopped. Left out, the toolbar has no such button. */
  onResume?: () => void;
}

const MOBILE_QUERY = "(max-width: 767px)";
/** From here the inspector is a split panel beside the stage; below it is a drawer (ui-ux-v2 §9.2). */
const WIDE_QUERY = "(min-width: 1280px)";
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
  const wide = useMediaQuery(WIDE_QUERY);
  // A phone opens on the stage ("Salon") for a live run and for a replay alike (ui-ux-v3 §4.7).
  const [tab, setTab] = useState<ShellTab>("hall");
  const [filter, setFilter] = useState<LogUiFilter>({ ...DEFAULT_LOG_FILTER });
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [seatFilter, setSeatFilter] = useState<SeatFilterRequest | null>(null);
  /** The user's own choice for the inspector; until there is one it follows the width (split open, drawer closed). */
  const [inspectorPick, setInspectorPick] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState(false);
  const [exported, setExported] = useState("");
  /** The export icon turns into a check and the status line clears after 1.2 s (ui-ux-v2 §8.3). */
  const [exportedFlash, flashExport] = useFlash();
  const root = useRef<HTMLElement | null>(null);
  const toggleButton = useRef<HTMLButtonElement | null>(null);
  // The seat whose reader is open: the status line's "Open in reader" opens it too, so the stage takes it from here.
  const [readSeat, setReadSeat] = useState<number | null>(null);
  // A live run has no replay controls and starts with the inspector closed; the split panel remembers the user's last pick.
  const live = source === null;
  const inspectorOpen = inspectorPick ?? (live ? wide && (props.inspectorPref ?? false) : wide);

  const strip = useMemo(
    () => stripInfo(snapshot.applied, snapshot.all, snapshot.live, snapshot.streams),
    [snapshot.applied, snapshot.all, snapshot.live, snapshot.streams],
  );
  const board = useMemo(() => standing(snapshot.applied), [snapshot.applied]);
  const numbers = numberFormat(locale);
  const shown: ShellTab = mobile ? tab : tab === "hall" ? "inspector" : tab;
  const answers = useMemo(() => answerProgress(snapshot.applied), [snapshot.applied]);
  // The badge counts the same events as its total: the log's pool (`steps`), not the trace that is hidden from it.
  const errors = useMemo(() => snapshot.steps.filter((event) => event.lvl === "error").length, [snapshot.steps]);

  // A replay opens with the cursor on Play. The sample record also starts by itself; leaving the view pauses it.
  const autoplay = source !== null && autoplays(source.kind);
  useEffect(() => {
    if (source === null) return;
    root.current?.querySelector<HTMLElement>(".rp-play")?.focus();
    if (autoplay) controller.play();
    return () => controller.pause();
  }, [source, autoplay, controller]);

  // A live run plays a little slower than its design speed; a replay plays at it (ui-ux-v2 §6.4).
  const { setPace } = stage;
  useEffect(() => {
    setPace(live ? PACE.live : PACE.replay);
  }, [live, setPace]);
  const running = stage.view.state.status === "running";
  const elapsed = useElapsed(live && running);
  // Stop is offered until the session is over; once asked it waits for the calls to wind down.
  const [stopping, setStopping] = useState(false);
  const confirm = useConfirm({ cancel: t("stop_keepGoing"), close: t("confirmClose") });
  const { ask } = confirm;
  const { onStop } = props;
  const sessionOver = stage.view.state.status === "completed" || stage.view.state.status === "failed";
  const requestStop = useCallback(async () => {
    const ok = await ask({ title: t("stop_title"), body: t("stop_body"), confirmLabel: t("stop_confirm") });
    if (!ok) return;
    setStopping(true);
    onStop?.();
  }, [ask, t, onStop]);
  const stopControl = live && onStop && !sessionOver ? { stopping, onStop: () => void requestStop() } : undefined;
  // The seat the others wait for: named on the status line once it has been alone for SLOW_SEAT_MS (ui-ux-v4 §4.1).
  const waitingFor = useSlowWait(stage.view.state.slow, live);
  const slowSeat = waitingFor !== null && waitingFor >= SLOW_SEAT_MS ? stage.view.state.slow : null;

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
    // A live run has its own live region on the stage, and no steps to count.
    if (snapshot.playing || live) return;
    const last = snapshot.applied.at(-1);
    const id = setTimeout(() => {
      if (!last) {
        setAnnouncement("");
        return;
      }
      setAnnouncement(t("rp_announce", { n: snapshot.cursor.seq, total: snapshot.total, text: `${last.type} ${eventSummary(last, t, locale)}`.trim() }));
    }, ANNOUNCE_MS);
    return () => clearTimeout(id);
  }, [snapshot.playing, snapshot.applied, snapshot.cursor.seq, snapshot.total, t, locale, live]);

  const { onInspectorPref } = props;
  const toggleInspector = useCallback(() => {
    setInspectorPick(!inspectorOpen);
    // Only the split panel is remembered; a drawer is opened for a moment.
    if (live && wide) onInspectorPref?.(!inspectorOpen);
  }, [inspectorOpen, live, wide, onInspectorPref]);

  /** Alt+I that opens the drawer moves focus into it, so Esc and Tab work from there. */
  const focusSide = useRef(false);
  useEffect(() => {
    if (!inspectorOpen || !focusSide.current) return;
    focusSide.current = false;
    root.current?.querySelector<HTMLElement>("#rv-side [role=tab][aria-selected=true], #rv-side button")?.focus();
  }, [inspectorOpen]);

  const closeDrawer = useCallback(() => {
    setInspectorPick(false);
    toggleButton.current?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey && event.code === "KeyI" && !mobile) {
      event.preventDefault();
      if (!wide) {
        if (inspectorOpen) {
          if ((event.target as Element).closest("#rv-side")) toggleButton.current?.focus();
        } else focusSide.current = true;
      }
      toggleInspector();
      return;
    }
    // As a drawer the inspector closes with Esc from anywhere in the view; fields, dialogs and
    // widgets that used the key themselves (open lists, a selected log row) keep it.
    if (event.key === "Escape" && !mobile && !wide && inspectorOpen && !event.defaultPrevented) {
      const target = event.target as Element;
      const own = target.closest("input, textarea, select, dialog, [role=dialog], [role=listbox], [role=menu]");
      if (!own && !target.matches("[aria-expanded=true]") && !targetInfo(target).editable) {
        event.preventDefault();
        event.stopPropagation();
        closeDrawer();
        return;
      }
    }
    // Keys pressed inside a dialog (the seat reader's arrows, Space in its text) are the dialog's own: the replay keeps its place.
    if (event.target instanceof Element && event.target.closest("dialog, [role=dialog]")) return;
    // A live session has no replay controls: the arrows, Space and Home/End do nothing there.
    if (live) return;
    const action = actionForKey(event.nativeEvent, targetInfo(event.target as Element));
    if (!action) return;
    event.preventDefault();
    runAction(controller, action);
  };

  const filterLogToCall = useCallback((call: string) => {
    setFilter({ ...DEFAULT_LOG_FILTER, text: call });
    setInspectorPick(true);
    setTab("log");
  }, []);

  const showSeat = useCallback((seat: number) => {
    setSeatFilter({ seat, nonce: Date.now() + Math.random() });
    setInspectorPick(true);
    setTab("inspector");
  }, []);

  /** Opens the inspector on one call (its log entries and detail). */
  const openCall = useCallback((call: string) => {
    setFocus({ call, nonce: Date.now() + Math.random() });
    setInspectorPick(true);
    setTab("inspector");
  }, []);

  const openInInspector = useCallback(
    (event: CouncilEvent) => {
      if (event.call !== null) openCall(event.call);
    },
    [openCall],
  );

  const exportJson = () => {
    const meta = metaFromEvents(snapshot.all, config);
    if (!meta) return;
    downloadText(exportFileName(meta.sid), buildExport(meta, snapshot.all, secrets(), snapshot.includeTrace));
    setExported(t("io_exported", { n: snapshot.includeTrace ? snapshot.all.length : snapshot.all.filter((event) => event.cls === "core").length }));
    flashExport();
  };

  // The narrow "⋯" menu is a <details>: it closes after any action in it, on Escape and on a
  // press outside it, and hands focus back to its summary when the close came from inside.
  const menuRef = useRef<HTMLDetailsElement | null>(null);
  const closeMenu = useCallback((refocus: boolean) => {
    const menu = menuRef.current;
    if (!menu?.open) return;
    menu.open = false;
    if (refocus) menu.querySelector("summary")?.focus();
  }, []);
  const menuAction = (action: () => void) => () => {
    action();
    closeMenu(true);
  };
  const onMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !menuRef.current?.open) return;
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
  };
  useEffect(() => {
    if (!mobile) return;
    const onPointerDown = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) closeMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [mobile, closeMenu]);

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
  const shellTabs: TabSpec<ShellTab>[] = [
    ...(mobile ? [{ id: "hall" as const, label: t("insp_shell_hall") }] : []),
    { id: "inspector", label: t("insp_shell_inspector") },
    {
      id: "log",
      label: (
        <>
          {t("insp_shell_log")} <span className="ins-count-pill">{snapshot.total}</span>
          {errors > 0 ? <span className="ins-count-pill" data-error="true"> !{errors}</span> : null}
        </>
      ),
      name: t("insp_logLabel", { n: snapshot.total, errors }),
    },
  ];

  const menu = mobile && !live ? (
    <details ref={menuRef} className="rp-menu" onKeyDown={onMenuKeyDown}>
      <summary tabIndex={0} aria-label={t("insp_shell_label")}>⋯</summary>
      <div className="rp-menu-body">
        <button type="button" onClick={menuAction(() => controller.toStart())}>
          {t("rp_start")}
        </button>
        <button type="button" onClick={menuAction(() => controller.toEnd())}>
          {t("rp_end")}
        </button>
        <label className="rp-speed">
          <span>{t("rp_speed")}</span>
          <select value={snapshot.speed} onChange={(event) => menuAction(() => controller.setSpeed(event.target.value as ReplaySpeed))()}>
            {REPLAY_SPEEDS.map((option) => (
              <option key={option} value={option}>
                {t(SPEED_KEYS[option])}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={menuAction(exportJson)} disabled={snapshot.all.length === 0}>
          {t("io_export")}
        </button>
      </div>
    </details>
  ) : null;

  const toolbar = live ? null : <ReplayToolbar snapshot={snapshot} controller={controller} t={t} narrow={mobile} menu={menu} {...(props.onResume ? { onResume: props.onResume } : {})} />;
  const state = stage.view.state;
  /** Live: the run bar (question, inspector toggle, stop slot), under the top bar on every width. */
  const runbar = live ? (
    <Runbar
      question={props.question ?? ""}
      t={t}
      toggleRef={toggleButton}
      {...(mobile ? {} : { inspector: { open: inspectorOpen, onToggle: toggleInspector } })}
      {...(!mobile && stopControl ? { stop: stopControl } : {})}
    />
  ) : null;
  // The error chip takes the reader to the first seat that failed: its avatar is focused and the card scrolls into view.
  const focusFailedSeat = () => {
    const seat = state.seats.find((entry) => entry.failed)?.seat;
    if (seat !== undefined) root.current?.querySelector<HTMLElement>(`.cs-seat[data-seat="${seat}"] .seat-unit__avatar`)?.focus();
  };
  const statusbar = live ? (
    <LiveStatusBar
      locale={locale}
      text={liveStatusText(state, t)}
      onSkip={running ? stage.skip : undefined}
      stop={mobile ? stopControl : undefined}
      errors={failedSeats(state)}
      onErrors={focusFailedSeat}
      {...(slowSeat === null
        ? {}
        : {
            slow: {
              text: t("stage_slowSeat", { name: agentName(locale, slowSeat.seat), time: formatElapsed(waitingFor ?? 0) }),
              onRead: () => setReadSeat(slowSeat.seat),
            },
          })}
    />
  ) : null;
  const seatActions = { onFixModel: props.onTestModel, onDetail: openCall, onStop: stopControl?.onStop };
  const tabs = mobile ? <Tabs label={t("insp_shell_label")} tabs={shellTabs} active={shown} onChange={setTab} idBase="rv-shell" className="rv-tabs" /> : null;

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
            {t("rp_bannerHead", { source: sourceName })}
            <span className="rp-banner__calls"> · {t("rp_bannerCalls")}</span>
            {source.note ? <span className="ins-note rp-banner__note"> · {t("rp_fixtureNote", { with: source.note })}</span> : null}
          </p>
          {!mobile ? (
            <div className="rp-banner__tools">
              <Button
                ref={toggleButton}
                size="sm"
                variant={inspectorOpen ? "primary" : "secondary"}
                icon={<PanelRight size={16} strokeWidth={1.75} />}
                aria-pressed={inspectorOpen}
                aria-controls="rv-side"
                aria-keyshortcuts="Alt+I"
                onClick={toggleInspector}
              >
                {t("insToggle")}
              </Button>
              <IconButton
                size="sm"
                label={t("io_export")}
                icon={exportedFlash ? <Check size={16} strokeWidth={1.75} /> : <Download size={16} strokeWidth={1.75} />}
                tooltipAlign="end"
                disabled={snapshot.all.length === 0}
                onClick={exportJson}
              />
            </div>
          ) : null}
          {onExit ? (
            <button type="button" onClick={onExit}>
              {t("rp_exit")}
            </button>
          ) : null}
        </div>
      ) : null}

      {live && mobile ? (
        <div className="rv-head">
          {runbar}
          <PhaseStepper state={state} locale={locale} variant="strip" />
          {tabs}
        </div>
      ) : (
        tabs
      )}

      <div className="rv-grid" data-inspector={mobile || inspectorOpen ? "open" : "closed"}>
        <div className="rv-main" id="rv-shell-panel-hall" role={mobile ? "tabpanel" : undefined} aria-labelledby={mobile ? "rv-shell-tab-hall" : undefined} hidden={mobile && shown !== "hall"}>
          {live && !mobile ? runbar : null}
          {importError ? (
            <p className="ins-error" role="alert">
              {importError}
            </p>
          ) : null}
          {live ? null : (
            <p className="ins-note rv-exported" role="status">
              {exportedFlash ? exported : ""}
              {exportedFlash && exported ? ` · ${t("io_exportNote")}` : ""}
            </p>
          )}
          {live && mobile ? null : <PhaseStepper state={state} locale={locale} />}
          {stage.view.state.status === "failed" && stageStopped(stage.view.state) ? (
            <Banner tone="info" role="status" title={t("stopped_title", { n: answers.done, m: answers.total })}>
              {t(hasScores(snapshot.applied) ? "stopped_bodyScored" : "stopped_body")}
            </Banner>
          ) : stage.view.state.status === "failed" ? (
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
          {strip.stopped !== null && !stageStopped(stage.view.state) ? (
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
            events={snapshot.applied}
            readerSeat={readSeat}
            onReaderSeat={setReadSeat}
            actions={seatActions}
            {...(live ? { live, elapsedMs: elapsed } : {})}
            {...(!mobile && inspectorOpen && wide ? { compact: true } : {})}
          />
          {!live && !mobile ? toolbar : null}
          {live && !mobile ? statusbar : null}
          {live ? null : (
            <div className="rv-foot">
              {board.length > 0 ? (
                <ol className="rv-standing" aria-label={t("hallBoard")}>
                  {board.map((row, index) => (
                    <li key={row.seat}>
                      <span>{index + 1}</span> <GlyphIcon seat={row.seat} size={14} />
                      <span className="ins-sr"> {glyphChar(row.seat)}</span> {agentName(locale, row.seat)}{" "}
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
          )}
        </div>

        <aside
          id="rv-side"
          className="rv-side"
          data-layout={wide ? "split" : "drawer"}
          aria-label={t("inspector")}
          hidden={mobile ? shown === "hall" : !inspectorOpen}
        >
          {!mobile ? (
            <div className="rv-side__head">
              <Tabs label={t("insp_shell_label")} tabs={shellTabs} active={shown} onChange={setTab} idBase="rv-shell" className="rv-tabs" />
              {!wide ? (
                <IconButton
                  size="sm"
                  label={t("insClose")}
                  icon={<X size={16} strokeWidth={1.75} />}
                  tooltipAlign="end"
                  onClick={closeDrawer}
                />
              ) : null}
            </div>
          ) : null}
          <div id="rv-shell-panel-inspector" role="tabpanel" aria-labelledby="rv-shell-tab-inspector" hidden={shown !== "inspector"} className="rv-panel">
            <InspectorPanel
              events={snapshot.applied}
              seatNames={seatNames}
              locale={locale}
              started={snapshot.applied.length > 0}
              onFilterLog={filterLogToCall}
              focus={focus}
              seatFilter={seatFilter}
              streams={snapshot.streams}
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

      {live && mobile ? statusbar : mobile ? <div className="rv-bar">{toolbar}</div> : null}
      <div className="ins-sr" role="status" aria-live="polite">
        {announcement}
      </div>
      {dragging ? <div className="rv-drop">{t("io_dropHere")}</div> : null}
      {confirm.element}
    </section>
  );
}
