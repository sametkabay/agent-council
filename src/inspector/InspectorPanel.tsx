import { useMemo, useState, type ReactElement } from "react";
import type { CouncilEvent } from "@/core/types";
import type { Locale } from "@/i18n";
import { ALL_CALLS, callRows, currentCall, type CallSelection } from "./calls";
import { CallInspector } from "./CallInspector";
import { CallSelector } from "./CallSelector";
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
export function InspectorPanel({ events, seatNames, locale, started, onFilterLog, focus, seatFilter }: InspectorPanelProps): ReactElement {
  const t = useTranslate(locale);
  const [selection, setSelection] = useState<CallSelection>(ALL_CALLS);
  const [follow, setFollow] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const rows = useMemo(() => callRows(events), [events]);
  const here = useMemo(() => currentCall(events), [events]);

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
      {selected ? (
        <CallInspector events={events} call={selected} seatNames={seatNames} locale={locale} t={t} onFilterLog={onFilterLog} />
      ) : (
        <p className="ins-empty">{t("insp_noCallSelected")}</p>
      )}
      <p className="ins-note">{t("insp_readOnly")}</p>
    </section>
  );
}
