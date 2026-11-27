import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import type { CouncilEvent, EventLevel } from "@/core/types";
import { GlyphIcon } from "@/hall/glyphs";
import type { Locale } from "@/i18n";
import { eventSummary, formatClock, groupOf, LOG_GROUPS, seatShort, type LogGroup, type Translate } from "./format";
import { filterEvents, logFacets, type Seat } from "./logFilter";
import {
  ALL_LEVELS,
  COMPACT_BELOW_PX,
  countActiveFilters,
  DEFAULT_LEVELS,
  DEFAULT_LOG_FILTER,
  FALLBACK_VIEWPORT,
  indexAtSeq,
  ROW_COMPACT,
  ROW_WIDE,
  SEARCH_DELAY_MS,
  toggle,
  type LogUiFilter,
} from "./logUi";
import { centerScrollTop, scrollTopFor, virtualWindow } from "./virtual";
import { CopyButton, Marked, Switch } from "./ui";
import { useMediaQuery, useTranslate } from "./hooks";

interface LogViewProps {
  events: readonly CouncilEvent[];
  filter: LogUiFilter;
  onFilter: (filter: LogUiFilter) => void;
  /** Position of the replay: rows after it are drawn faded. */
  currentSeq: number;
  /** The log can still grow. */
  live: boolean;
  /** The cursor sits at the end of a log that can still grow. */
  atLive: boolean;
  includeTrace: boolean;
  onIncludeTrace: (next: boolean) => void;
  seatNames: readonly string[];
  locale: Locale;
  onGoToStep: (seq: number) => void;
  onOpenInInspector: (event: CouncilEvent) => void;
  onDemo?: (() => void) | undefined;
}

function LevelBadge({ level, t }: { level: EventLevel; t: Translate }): ReactElement {
  return (
    <span className="ins-lvl" data-level={level} title={t(`log_level_${level}`)}>
      {level === "warn" ? <span aria-hidden="true">△</span> : level === "error" ? <span aria-hidden="true">⬢</span> : null}
      <span aria-hidden="true">{t(`log_levelShort_${level}`)}</span>
      <span className="ins-sr">{t(`log_level_${level}`)}</span>
    </span>
  );
}

/** Level, type, seat, round and text filters over a fixed-height virtual list, with a detail pane. */
export function LogView(props: LogViewProps): ReactElement {
  const { events, filter, onFilter, currentSeq, live, atLive, includeTrace, onIncludeTrace, seatNames, locale, onGoToStep, onOpenInInspector } = props;
  const t = useTranslate(locale);
  const mobile = useMediaQuery("(max-width: 767px)");
  const hasTrace = useMemo(() => events.some((event) => event.cls === "trace"), [events]);
  const pool = useMemo(() => (includeTrace ? events : events.filter((event) => event.cls === "core")), [events, includeTrace]);
  const facets = useMemo(() => logFacets(pool), [pool]);
  const rows = useMemo(() => filterEvents(pool, filter), [pool, filter]);

  const [search, setSearch] = useState(filter.text);
  // The box follows a filter set from outside ("Filter log to this call", "Clear filters").
  const [syncedText, setSyncedText] = useState(filter.text);
  if (syncedText !== filter.text) {
    setSyncedText(filter.text);
    setSearch(filter.text);
  }
  useEffect(() => {
    if (search === filter.text) return;
    const id = setTimeout(() => onFilter({ ...filter, text: search }), SEARCH_DELAY_MS);
    return () => clearTimeout(id);
  }, [search, filter, onFilter]);

  const [follow, setFollow] = useState(true);
  const [followNote, setFollowNote] = useState("");
  const [seenAtOff, setSeenAtOff] = useState(0);
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(FALLBACK_VIEWPORT);
  const [compact, setCompact] = useState(false);
  const scroller = useRef<HTMLDivElement | null>(null);
  const programmatic = useRef<number | null>(null);
  const rowHeight = compact ? ROW_COMPACT : ROW_WIDE;

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      setViewport(node.clientHeight || FALLBACK_VIEWPORT);
      setCompact(node.clientWidth > 0 && node.clientWidth < COMPACT_BELOW_PX);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const currentIndex = indexAtSeq(rows, currentSeq);
  const followIndex = live && atLive ? rows.length - 1 : currentIndex;

  const scrollTo = useCallback((top: number) => {
    const node = scroller.current;
    if (!node) return;
    programmatic.current = top;
    node.scrollTop = top;
    setScrollTop(node.scrollTop || top);
  }, []);

  useEffect(() => {
    if (!follow || followIndex < 0) return;
    scrollTo(centerScrollTop(followIndex, rowHeight, viewport, rows.length));
  }, [follow, followIndex, rowHeight, viewport, rows.length, scrollTo]);

  const turnFollowOff = () => {
    if (!follow) return;
    setFollow(false);
    setSeenAtOff(rows.length);
    setFollowNote(t("log_followClosed"));
  };

  const onScroll = () => {
    const node = scroller.current;
    if (!node) return;
    setScrollTop(node.scrollTop);
    const expected = programmatic.current;
    if (expected !== null && Math.abs(node.scrollTop - expected) < 2) {
      programmatic.current = null;
      return;
    }
    programmatic.current = null;
    if (follow) turnFollowOff();
  };

  const win = virtualWindow({ scrollTop, viewport, rowHeight, count: rows.length });
  const slice = rows.slice(win.start, win.end);
  const activeRendered = active >= win.start && active < win.end;
  const selected = selectedSeq === null ? null : (rows.find((event) => event.seq === selectedSeq) ?? events.find((event) => event.seq === selectedSeq) ?? null);

  const move = (index: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, index));
    setActive(next);
    const node = scroller.current;
    if (node) {
      programmatic.current = null;
      scrollTo(scrollTopFor(next, rowHeight, viewport, node.scrollTop));
    }
    queueMicrotask(() => scroller.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus());
  };

  const onRowKey = (event: KeyboardEvent, index: number, row: CouncilEvent) => {
    const page = Math.max(1, Math.floor(viewport / rowHeight) - 1);
    const keys: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      PageDown: index + page,
      PageUp: index - page,
      Home: 0,
      End: rows.length - 1,
    };
    if (event.key in keys) {
      event.preventDefault();
      move(keys[event.key] as number);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelectedSeq(row.seq);
    } else if (event.key === "Escape" && selectedSeq !== null) {
      event.preventDefault();
      setSelectedSeq(null);
    }
  };

  const filtersActive = countActiveFilters(filter);
  const errors = pool.filter((event) => event.lvl === "error").length;
  const newCount = live && !follow ? Math.max(0, rows.length - seenAtOff) : 0;

  const seatName = (seat: Seat) => (seat === "hakem" ? t("insp_referee") : seatNames[seat]?.trim() || t("seat", { n: seat + 1 }));

  const chips: Array<{ key: string; name: string; remove: () => void }> = [];
  if (filter.levels.length !== DEFAULT_LEVELS.length || filter.levels.some((level) => !DEFAULT_LEVELS.includes(level))) {
    for (const level of filter.levels) {
      chips.push({ key: `l-${level}`, name: `${t("log_level")}: ${t(`log_levelShort_${level}`)}`, remove: () => onFilter({ ...filter, levels: filter.levels.filter((item) => item !== level) }) });
    }
  }
  for (const type of filter.types) chips.push({ key: `t-${type}`, name: `${t("log_type")}: ${type}`, remove: () => onFilter({ ...filter, types: filter.types.filter((item) => item !== type) }) });
  for (const seat of filter.seats) chips.push({ key: `s-${seat}`, name: `${t("log_seat")}: ${seatShort(seat, t)}`, remove: () => onFilter({ ...filter, seats: filter.seats.filter((item) => item !== seat) }) });
  for (const round of filter.rounds) chips.push({ key: `r-${round}`, name: `${t("log_round")}: ${round}`, remove: () => onFilter({ ...filter, rounds: filter.rounds.filter((item) => item !== round) }) });
  if (filter.text.trim() !== "") chips.push({ key: "text", name: `“${filter.text.trim()}”`, remove: () => onFilter({ ...filter, text: "" }) });

  const typeGroups = LOG_GROUPS.map((group) => ({ group, types: facets.types.filter((type) => groupOf(type) === group) })).filter((item) => item.types.length > 0);

  const filterControls = (
    <div className="ins-filters">
      <div className="ins-filter-row" role="group" aria-label={t("log_level")}>
        <span className="ins-label">{t("log_level")}</span>
        {ALL_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            className="ins-chip"
            aria-pressed={filter.levels.includes(level)}
            onClick={() => onFilter({ ...filter, levels: toggle(filter.levels, level) })}
          >
            <LevelBadge level={level} t={t} />
          </button>
        ))}
      </div>
      <details className="ins-types">
        <summary>{filter.types.length > 0 ? t("log_typeCount", { n: filter.types.length }) : t("log_type")}</summary>
        {typeGroups.map(({ group, types }) => {
          const all = types.every((type) => filter.types.includes(type));
          return (
            <fieldset key={group} className="ins-type-group">
              <legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={() =>
                      onFilter({
                        ...filter,
                        types: all ? filter.types.filter((type) => !types.includes(type)) : [...new Set([...filter.types, ...types])],
                      })
                    }
                  />
                  {t(`log_group_${group as LogGroup}`)}
                </label>
              </legend>
              {types.map((type) => (
                <label key={type} className="check">
                  <input type="checkbox" checked={filter.types.includes(type)} onChange={() => onFilter({ ...filter, types: toggle(filter.types, type) })} />
                  <code>{type}</code>
                </label>
              ))}
            </fieldset>
          );
        })}
      </details>
      {facets.seats.length > 0 ? (
        <div className="ins-filter-row" role="group" aria-label={t("log_seat")}>
          <span className="ins-label">{t("log_seat")}</span>
          {facets.seats.map((seat) => (
            <button
              key={String(seat)}
              type="button"
              className="ins-chip"
              aria-pressed={filter.seats.includes(seat)}
              title={seatName(seat)}
              onClick={() => onFilter({ ...filter, seats: toggle(filter.seats, seat) })}
            >
              {seat === "hakem" ? <span className="ins-hglyph" aria-hidden="true">H</span> : <GlyphIcon seat={seat} size={16} />}
              <span>{seatShort(seat, t)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {facets.rounds.length > 0 ? (
        <div className="ins-filter-row" role="group" aria-label={t("log_round")}>
          <span className="ins-label">{t("log_round")}</span>
          {facets.rounds.map((round) => (
            <button
              key={round}
              type="button"
              className="ins-chip"
              aria-pressed={filter.rounds.includes(round)}
              onClick={() => onFilter({ ...filter, rounds: toggle(filter.rounds, round) })}
            >
              {round}
            </button>
          ))}
        </div>
      ) : null}
      <div className="ins-filter-row">
        <label className="check">
          <input
            type="checkbox"
            checked={includeTrace}
            disabled={!hasTrace && !includeTrace}
            onChange={(event) => onIncludeTrace(event.target.checked)}
          />
          {t("log_includeTrace")}
        </label>
        {!hasTrace ? <span className="ins-note">{t("log_noTrace")}</span> : null}
      </div>
    </div>
  );

  return (
    <section className="ins-log" aria-label={t("log_label")} data-compact={compact}>
      <div className="ins-log-bar">
        <input
          type="search"
          className="ins-search"
          value={search}
          placeholder={t("log_search")}
          aria-label={t("log_search")}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Switch
          label={t("log_follow")}
          checked={follow}
          onChange={(next) => {
            if (next) {
              setFollow(true);
              setFollowNote("");
            } else turnFollowOff();
          }}
          stateText={follow ? t("insp_followOn") : t("insp_followOff")}
        />
        {filtersActive > 0 ? (
          <button type="button" className="ins-btn" onClick={() => onFilter({ ...DEFAULT_LOG_FILTER })}>
            {t("log_clear")}
          </button>
        ) : null}
      </div>
      {mobile ? (
        <details className="ins-filter-disclosure">
          <summary>{t("log_filters", { n: filtersActive })}</summary>
          {filterControls}
        </details>
      ) : (
        filterControls
      )}
      {chips.length > 0 ? (
        <ul className="ins-active-filters" aria-label={t("log_filters", { n: chips.length })}>
          {chips.map((chip) => (
            <li key={chip.key}>
              <span>{chip.name}</span>
              <button type="button" aria-label={t("log_removeFilter", { name: chip.name })} onClick={chip.remove}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="ins-count" role="status">
        {filtersActive > 0 ? t("log_matchesFiltered", { n: rows.length, total: pool.length }) : t("log_matches", { n: rows.length, total: pool.length })}
        {errors > 0 ? ` · ${errors} ${t("log_level_error")}` : ""}
        <span className="ins-sr"> {followNote}</span>
      </p>
      {newCount > 0 ? (
        <button
          type="button"
          className="ins-btn ins-newbtn"
          onClick={() => {
            setFollow(true);
            setFollowNote("");
          }}
        >
          {t("log_newEvents", { n: newCount })}
        </button>
      ) : null}
      {!live && !follow ? (
        <button
          type="button"
          className="ins-btn"
          onClick={() => {
            setFollow(true);
            setFollowNote("");
          }}
        >
          {t("log_backToStep")}
        </button>
      ) : null}

      {rows.length === 0 ? (
        <div className="ins-empty">
          <p>{pool.length === 0 ? t("log_empty") : t("log_noMatch")}</p>
          {pool.length === 0 && props.onDemo ? (
            <button type="button" className="ins-btn" onClick={props.onDemo}>
              {t("io_demoReplay")}
            </button>
          ) : null}
          {pool.length > 0 ? (
            <button type="button" className="ins-btn" onClick={() => onFilter({ ...DEFAULT_LOG_FILTER })}>
              {t("log_clear")}
            </button>
          ) : null}
        </div>
      ) : (
        <div role="table" aria-label={t("log_label")} aria-rowcount={rows.length + 1} className="ins-table-wrap">
          <div role="row" aria-rowindex={1} className="ins-log-head">
            <span role="columnheader" className="c-seq">{t("log_col_seq")}</span>
            <span role="columnheader" className="c-t">{t("log_col_t")}</span>
            <span role="columnheader" className="c-lvl">{t("log_col_level")}</span>
            <span role="columnheader" className="c-seat">{t("log_col_seat")}</span>
            <span role="columnheader" className="c-type">{t("log_col_type")}</span>
            <span role="columnheader" className="c-sum">{t("log_col_summary")}</span>
          </div>
          <div
            ref={scroller}
            className="ins-scroller"
            role="rowgroup"
            data-compact={compact}
            tabIndex={activeRendered ? -1 : 0}
            onScroll={onScroll}
            onKeyDown={(event) => {
              if (event.target === event.currentTarget && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                move(currentIndex >= 0 ? currentIndex : 0);
              }
            }}
          >
            <div className="ins-spacer" style={{ height: win.totalHeight }}>
              {slice.map((event, offset) => {
                const index = win.start + offset;
                const future = event.seq > currentSeq;
                const now = index === currentIndex;
                const summary = eventSummary(event, t, locale);
                return (
                  <div
                    key={event.seq}
                    role="row"
                    aria-rowindex={index + 2}
                    aria-selected={event.seq === selectedSeq}
                    aria-current={now ? "step" : undefined}
                    data-index={index}
                    data-level={event.lvl}
                    data-future={future}
                    data-now={now}
                    className="ins-row"
                    tabIndex={index === active ? 0 : -1}
                    style={{ top: index * rowHeight, height: rowHeight }}
                    onClick={() => {
                      setActive(index);
                      setSelectedSeq(event.seq);
                    }}
                    onFocus={() => setActive(index)}
                    onKeyDown={(keyEvent) => onRowKey(keyEvent, index, event)}
                  >
                    <span role="cell" className="c-gut" aria-hidden="true">{now ? "▶" : ""}</span>
                    <span role="cell" className="c-seq">{event.seq}</span>
                    <span role="cell" className="c-t">{formatClock(event.t)}</span>
                    <span role="cell" className="c-lvl"><LevelBadge level={event.lvl} t={t} /></span>
                    <span role="cell" className="c-seat">
                      {event.seat === null ? "—" : event.seat === "hakem" ? "H" : (
                        <>
                          <GlyphIcon seat={event.seat} size={14} /> {seatShort(event.seat, t)}
                        </>
                      )}
                    </span>
                    <span role="cell" className="c-type"><code>{event.type}</code></span>
                    <span role="cell" className="c-sum">
                      <Marked text={summary} needle={filter.text} t={t} />
                      {future ? <span className="ins-sr"> {t("log_future")}</span> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {selected ? (
        <section className="ins-detail" aria-label={t("log_detail")}>
          <header>
            <h3 className="ins-h3">
              seq {selected.seq} · {formatClock(selected.t)} · <code>{selected.type}</code>
            </h3>
            <button type="button" className="ins-btn" onClick={() => setSelectedSeq(null)}>
              {t("log_close")}
            </button>
          </header>
          <pre className="ins-pre" role="region" aria-label={t("log_detailData")} tabIndex={0}>
            <Marked text={JSON.stringify(selected.data, null, 2)} t={t} />
          </pre>
          <div className="ins-actions">
            <button type="button" className="ins-btn" onClick={() => onGoToStep(selected.seq)}>
              {t("log_goToStep")}
            </button>
            {selected.call !== null ? (
              <button type="button" className="ins-btn" onClick={() => onOpenInInspector(selected)}>
                {t("log_openInInspector")}
              </button>
            ) : null}
            <CopyButton text={JSON.stringify(selected.data, null, 2)} t={t} />
            {selected.parent !== null ? (
              <button
                type="button"
                className="ins-btn"
                onClick={() => {
                  const parent = selected.parent;
                  if (parent === null) return;
                  setSelectedSeq(parent);
                  const index = rows.findIndex((event) => event.seq === parent);
                  if (index >= 0) move(index);
                }}
              >
                {t("log_why", { n: selected.parent })}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </section>
  );
}
