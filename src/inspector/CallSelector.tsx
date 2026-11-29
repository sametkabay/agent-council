import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactElement } from "react";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import type { EventPhase } from "@/core/types";
import { ALL_CALLS, CALL_PHASES, callFacets, selectCalls, type CallRow, type CallSelection } from "./calls";
import { formatDuration, PHASE_KEYS, seatShort, type Translate } from "./format";
import type { Seat } from "./logFilter";
import { ChipRadio, PhaseTag, SeatTag, StatusBadge, Switch, type ChipSpec } from "./ui";
import type { Locale } from "@/i18n";

interface CallSelectorProps {
  rows: readonly CallRow[];
  selection: CallSelection;
  onSelection: (selection: CallSelection) => void;
  /** The call the inspector shows. */
  selected: string | null;
  onSelect: (call: string) => void;
  follow: boolean;
  onFollow: (next: boolean) => void;
  /** Replay position has not applied any call yet. */
  started: boolean;
  seatNames: readonly string[];
  locale: Locale;
  t: Translate;
}

function seatChip(seat: Seat, names: readonly string[], t: Translate): ChipSpec<string> {
  const full = seat === "hakem" ? t("insp_referee") : (names[seat]?.trim() || t("seat", { n: seat + 1 }));
  return {
    id: String(seat),
    name: `${seatShort(seat, t)} ${full}`,
    title: full,
    label:
      seat === "hakem" ? (
        <>
          <span className="ins-hglyph" aria-hidden="true">
            H
          </span>
          <span>H</span>
        </>
      ) : (
        <>
          <GlyphIcon seat={seat} size={16} />
          <span>{seatShort(seat, t)}</span>
          <span className="ins-sr">{glyphChar(seat)}</span>
        </>
      ),
  };
}

/** Seat, phase and round pick a list of calls; one of them is open in the inspector below. */
export function CallSelector(props: CallSelectorProps): ReactElement {
  const { rows, selection, onSelection, selected, onSelect, follow, onFollow, started, seatNames, locale, t } = props;
  const facets = callFacets(rows);
  const visible = selectCalls(rows, selection);
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const listRef = useRef<HTMLUListElement | null>(null);

  // The open call stays in view in the list: following a replay to its last step must not leave it below the fold.
  // Only the list scrolls (never the panel or the page), and only when the row is out of sight.
  const reveal = useCallback(() => {
    const list = listRef.current;
    const row = selected === null ? undefined : itemRefs.current.get(selected);
    // A hidden list (the Inspector tab on a phone, a closed drawer) measures 0: nothing to do until it is shown.
    if (!list || !row || list.clientHeight === 0) return;
    const above = row.offsetTop;
    const below = above + row.offsetHeight;
    if (above < list.scrollTop) list.scrollTop = above;
    else if (below > list.scrollTop + list.clientHeight) list.scrollTop = below - list.clientHeight;
  }, [selected]);

  useEffect(() => {
    reveal();
  }, [reveal, visible.length]);

  // The list may be shown after the call was selected: the same scroll runs once it has a size.
  const hasList = visible.length > 0;
  useEffect(() => {
    const list = listRef.current;
    if (!hasList || !list || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasList, reveal]);

  const seatChips: ChipSpec<string>[] = [
    { id: "all", name: t("insp_all"), label: t("insp_all") },
    ...facets.seats.map((seat) => seatChip(seat, seatNames, t)),
  ];
  const phaseChips: ChipSpec<string>[] = [
    { id: "all", name: t("insp_all"), label: t("insp_all") },
    ...CALL_PHASES.map((phase) => {
      const present = facets.phases.includes(phase);
      return {
        id: phase,
        name: present ? t(PHASE_KEYS[phase]) : t("insp_phaseMissing", { phase: t(PHASE_KEYS[phase]) }),
        disabled: !present,
        label: present ? (
          <PhaseTag phase={phase} t={t} />
        ) : (
          <>
            <PhaseTag phase={phase} t={t} />
            <span className="ins-chip__count">0</span>
          </>
        ),
      };
    }),
  ];
  const roundChips: ChipSpec<string>[] = [
    { id: "all", name: t("insp_all"), label: t("insp_all") },
    ...facets.rounds.map((round) => ({ id: String(round), name: t("insp_roundN", { n: round }), label: t("insp_roundN", { n: round }) })),
  ];

  const onKey = (event: KeyboardEvent) => {
    const index = visible.findIndex((row) => row.call === selected);
    let next = -1;
    if (event.key === "ArrowDown") next = Math.min(visible.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    if (next < 0 || visible.length === 0) return;
    event.preventDefault();
    const row = visible[next];
    if (!row) return;
    onSelect(row.call);
    itemRefs.current.get(row.call)?.focus();
  };

  const tabbable = visible.some((row) => row.call === selected) ? selected : (visible[0]?.call ?? null);
  const filtered = selection.seat !== "all" || selection.phase !== "all" || selection.round !== "all";

  return (
    <section className="ins-selector" aria-label={t("insp_callsLabel")}>
      <div className="ins-sel-row">
        <span className="ins-label">{t("insp_selSeat")}</span>
        <ChipRadio
          label={t("insp_selSeat")}
          chips={seatChips}
          value={String(selection.seat)}
          onChange={(id) => onSelection({ ...selection, seat: id === "all" ? "all" : id === "hakem" ? "hakem" : Number(id) })}
        />
      </div>
      <div className="ins-sel-row">
        <span className="ins-label">{t("insp_selPhase")}</span>
        <ChipRadio
          label={t("insp_selPhase")}
          chips={phaseChips}
          value={selection.phase}
          onChange={(id) => onSelection({ ...selection, phase: id === "all" ? "all" : (id as EventPhase) })}
        />
      </div>
      <div className="ins-sel-row">
        <span className="ins-label">{t("insp_selRound")}</span>
        <ChipRadio
          label={t("insp_selRound")}
          chips={roundChips}
          value={String(selection.round)}
          onChange={(id) => onSelection({ ...selection, round: id === "all" ? "all" : Number(id) })}
        />
      </div>
      <div className="ins-sel-row">
        <Switch
          label={t("insp_follow")}
          checked={follow}
          onChange={onFollow}
          stateText={follow ? t("insp_followOn") : t("insp_followOff")}
        />
        {!follow ? (
          <button type="button" className="ins-btn" onClick={() => onFollow(true)}>
            {t("insp_backToStep")}
          </button>
        ) : null}
      </div>

      <h3 className="ins-h3">{t("insp_calls", { n: visible.length })}</h3>
      {visible.length === 0 ? (
        <div className="ins-empty">
          <p>{rows.length === 0 ? (started ? t("insp_noCallsYet") : t("insp_notStarted")) : t("insp_noCalls")}</p>
          {filtered ? (
            <button type="button" className="ins-btn" onClick={() => onSelection(ALL_CALLS)}>
              {t("insp_clearSelection")}
            </button>
          ) : null}
        </div>
      ) : (
        <ul ref={listRef} role="listbox" aria-label={t("insp_callsLabel")} className="ins-calls" onKeyDown={onKey}>
          {visible.map((row) => (
            <li
              key={row.call}
              role="option"
              aria-selected={row.call === selected}
              tabIndex={row.call === tabbable ? 0 : -1}
              className="ins-call"
              data-status={row.status}
              ref={(node) => {
                if (node) itemRefs.current.set(row.call, node);
                else itemRefs.current.delete(row.call);
              }}
              onClick={() => onSelect(row.call)}
            >
              <SeatTag seat={row.seat} t={t} />
              <PhaseTag phase={row.phase} t={t} />
              <span className="ins-call-meta">
                {row.round === null ? "" : t("insp_roundN", { n: row.round })}
                {row.attempts > 1
                  ? ` · ${t("insp_attemptShort", { n: 1 })}→${t("insp_attemptShort", { n: row.attempts })}`
                  : ""}
              </span>
              <StatusBadge
                status={row.status}
                t={t}
                writing={row.writing === true}
                // A finished call with no measured time says "—" and why, never "0 ms".
                {...(row.durationMs !== null ? { extra: formatDuration(row.durationMs, locale) } : row.status === "done" ? { extra: "—", extraTitle: t("status_noTime") } : {})}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
