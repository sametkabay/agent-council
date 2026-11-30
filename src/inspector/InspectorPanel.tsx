import { useMemo, useState, type ReactElement } from "react";
import type { CouncilEvent } from "@/core/types";
import type { LiveStream } from "@/replay/controller";
import type { Locale } from "@/i18n";
import { ALL_CALLS, callRows, currentCall, type CallRow, type CallSelection } from "./calls";
import { CallInspector } from "./CallInspector";
import { CallSelector } from "./CallSelector";
import { LiveCall } from "./LiveCall";
import { useTranslate } from "./hooks";

export interface FocusRequest {
  call: string;
  /** Changes with every request, so asking for the same call twice still counts. */
  nonce: number;
}

interface InspectorPanelProps {
  /** Events up to the replay position, trace included when the log has it. */
  events: readonly CouncilEvent[];
  seatNames: readonly string[];
  locale: Locale;
  /** At least one event has been applied. */
  started: boolean;
  onFilterLog: (call: string) => void;
  focus?: FocusRequest | null;
  /** A seat was clicked on the stage: show that seat's calls. */
  seatFilter?: SeatFilterRequest | null;
  /** Calls running now whose phase the log does not have yet (a live session). */
  streams?: readonly LiveStream[];
}

const NO_STREAMS: readonly LiveStream[] = [];

/**
 * A running call as a row of the list, until the log has it. A call that has ended but is not in the log
 * yet (its phase is still open) takes its time from the stream, so it reads "Done 12.9 s", not "Done —".
 */
function liveRow(stream: LiveStream): CallRow {
  const completed = stream.done && stream.ended === undefined;
  return {
    call: stream.call,
    phase: stream.phase,
    round: stream.round,
    seat: stream.seat,
    outcome: completed ? "completed" : stream.done ? "failed" : "pending",
    attempts: stream.att,
    firstSeq: Number.MAX_SAFE_INTEGER,
    status: completed ? "done" : (stream.ended ?? "running"),
    durationMs: completed ? (stream.ms ?? null) : null,
    ...(stream.done || stream.text === "" ? {} : { writing: true }),
  };
}

export interface SeatFilterRequest {
  seat: number;
  /** Changes with every click, so clicking the same seat twice still counts. */
  nonce: number;
}

/**
 * The call inspector: seat / phase / round pick a call, six tabs show it. It reads the events
 * the replay position has applied and nothing else. It is read-only and never contacts a provider.
 */
export function InspectorPanel({ events, seatNames, locale, started, onFilterLog, focus, seatFilter, streams = NO_STREAMS }: InspectorPanelProps): ReactElement {
  const t = useTranslate(locale);
  const [selection, setSelection] = useState<CallSelection>(ALL_CALLS);
  const [follow, setFollow] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const logged = useMemo(() => callRows(events), [events]);
  const rows = useMemo(() => {
    const known = new Set(logged.map((row) => row.call));
    return [...logged, ...streams.filter((stream) => !known.has(stream.call)).map(liveRow)];
  }, [logged, streams]);
  // Following a live session means following the call that is running (the latest one).
  const here = useMemo(
    () => (streams.length > 0 ? ([...streams].reverse().find((stream) => !stream.done) ?? streams.at(-1))?.call ?? null : currentCall(events)),
    [events, streams],
  );

  // "Open in inspector" from the log: take the request once, while rendering.
  const [seenFocus, setSeenFocus] = useState<FocusRequest | null>(focus ?? null);
  if (focus && focus !== seenFocus) {
    setSeenFocus(focus);
    setFollow(false);
    setPicked(focus.call);
    setSelection(ALL_CALLS);
  }

  // A seat clicked on the stage: filter to its calls and show the latest of them.
  const [seenSeat, setSeenSeat] = useState<SeatFilterRequest | null>(seatFilter ?? null);
  if (seatFilter && seatFilter !== seenSeat) {
    setSeenSeat(seatFilter);
    setSelection({ ...ALL_CALLS, seat: seatFilter.seat });
    setFollow(false);
    const own = rows.filter((row) => row.seat === seatFilter.seat);
    setPicked(own.at(-1)?.call ?? null);
  }

  const selected = follow ? here : picked;
  const running = streams.find((stream) => stream.call === selected);
  return (
    <section className="ins-panel-root" aria-label={t("inspector")}>
      <CallSelector
        rows={rows}
        selection={selection}
        onSelection={setSelection}
        selected={selected}
        onSelect={(call) => {
          setFollow(false);
          setPicked(call);
        }}
        follow={follow}
        onFollow={(next) => {
          setFollow(next);
          if (!next && picked === null) setPicked(here);
        }}
        started={started}
        seatNames={seatNames}
        locale={locale}
        t={t}
      />
      {running ? (
        <LiveCall stream={running} seatNames={seatNames} t={t} />
      ) : selected ? (
        <CallInspector events={events} call={selected} seatNames={seatNames} locale={locale} t={t} onFilterLog={onFilterLog} />
      ) : (
        <p className="ins-empty">{t("insp_noCallSelected")}</p>
      )}
      <p className="ins-note">{t("insp_readOnly")}</p>
    </section>
  );
}
