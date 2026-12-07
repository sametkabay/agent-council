import { intlTag, translate, type Locale, type MessageKey } from "@/i18n";
import type { CouncilEvent, EventPhase } from "@/core/types";

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function numberFormatter(locale: Locale, digits = 1): Intl.NumberFormat {
  return new Intl.NumberFormat(intlTag(locale), { maximumFractionDigits: digits });
}

/**
 * `820 ms` under a second, `1,2 sn` / `1.2 s` (the language's own separator and unit) from there. A time that rounds to nothing is `<1 ms`, never `0 ms`
 * (AGENTS.md: no 0 ms). `null` is a missing value.
 */
export function formatDuration(ms: number | null, locale: Locale): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const whole = Math.round(ms);
  if (whole < 1000) return whole < 1 ? "<1 ms" : `${whole} ms`;
  return `${numberFormatter(locale).format(ms / 1000)} ${translate(locale, "unitSeconds")}`;
}

/** Monotonic event time as `m:ss.mmm`. */
export function formatClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const rest = safe % 1000;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(rest).padStart(3, "0")}`;
}

export function formatPercent(ratio: number, locale: Locale): string {
  return `${numberFormatter(locale, 0).format(Math.round(ratio * 100))}%`;
}

export const PHASE_KEYS: Record<EventPhase | "idle" | "done" | "failed", MessageKey> = {
  answer: "insp_phase_answer",
  critique: "insp_phase_critique",
  revise: "insp_phase_revise",
  score: "insp_phase_score",
  referee: "insp_phase_referee",
  idle: "insp_phase_idle",
  done: "insp_phase_done",
  failed: "insp_phase_failed",
};

export function phaseLabel(phase: EventPhase | "idle" | "done" | "failed" | null, t: Translate): string {
  return phase === null ? "—" : t(PHASE_KEYS[phase]);
}

export function seatShort(seat: number | "hakem" | null, t: Translate): string {
  if (seat === null) return "—";
  return seat === "hakem" ? "H" : t("insp_seatShort", { n: seat + 1 });
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function firstLine(value: string, limit: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

/** One line for the log list. The full `data` is in the detail pane. */
export function eventSummary(event: CouncilEvent, t: Translate, locale: Locale): string {
  const data = event.data;
  const round = event.round === null ? "" : t("insp_roundN", { n: event.round });
  switch (event.type) {
    case "session.created": {
      const config = (data.config ?? {}) as Record<string, unknown>;
      return `N=${String(config.agentCount ?? "?")} · R=${String(config.rounds ?? "?")} · seed ${String(data.seed ?? "?")}`;
    }
    case "phase.started":
    case "phase.completed": {
      const alive = Array.isArray(data.survivors) ? ` · ${t("log_alive", { n: data.survivors.length })}` : "";
      return `${phaseLabel(event.phase, t)} · ${round}${alive}`;
    }
    case "call.started":
      return event.call ?? "";
    case "call.completed":
      return typeof data.chars === "number" ? t("log_chars", { n: data.chars }) : (event.call ?? "");
    case "call.delta": {
      const piece = text(data.text);
      return piece !== "" ? firstLine(piece, 120) : `${t("insp_thought")}: ${firstLine(text(data.reasoning), 100)}`;
    }
    case "call.failed":
      return firstLine(`${text(data.class)} ${text(data.message)}`, 120);
    case "call.retry":
      if (typeof data.next === "number" && typeof data.of === "number") {
        const wait = typeof data.delayMs === "number" ? ` · ${(data.delayMs / 1000).toFixed(1)} s` : "";
        return `${t("log_attempt_of", { n: data.next, total: data.of })}${wait}`;
      }
      return t("log_attempt", { n: typeof data.next === "number" ? data.next : (event.att ?? 0) + 1 });
    case "parse.failed": {
      const issues = Array.isArray(data.issues) ? (data.issues as unknown[]).map(String) : [];
      return `${t("log_issues", { n: issues.length })} · ${issues.slice(0, 2).join(", ")}`;
    }
    case "parse.repair":
      return text(data.reason);
    case "answer.submitted":
    case "revision.submitted":
      return firstLine(text(data.text), 80);
    case "critique.submitted": {
      const votes = Array.isArray(data.votes) ? data.votes.length : 0;
      return t("log_votes", { n: votes });
    }
    case "scores.computed":
      return `${round || t("insp_roundN", { n: String(data.round ?? "?") })}${
        typeof data.w === "number" ? ` · W ${numberFormatter(locale, 2).format(data.w)}` : ""
      }`;
    case "ranking.final": {
      const top = Array.isArray(data.ranking) ? (data.ranking[0] as Record<string, unknown> | undefined) : undefined;
      if (!top || typeof top.seat !== "number") return "";
      return `1. ${seatShort(top.seat, t)} ${numberFormatter(locale).format(Number(top.median ?? 0))}`;
    }
    case "referee.summary.started":
      return text(data.profile);
    case "referee.summary.completed":
      return firstLine(text(data.text), 80);
    case "referee.summary.failed":
    case "referee.summary.skipped":
      return text(data.reason);
    case "session.failed":
      return firstLine(`${text(data.code)} ${text(data.message)}`, 120);
    case "log":
      return firstLine(text(data.msg), 120);
    default:
      return "";
  }
}

export type LogGroup = "session" | "phase" | "call" | "parse" | "protocol" | "referee" | "control" | "log";

export const LOG_GROUPS: readonly LogGroup[] = ["session", "phase", "call", "parse", "protocol", "referee", "control", "log"];

/** The type group a filter offers. `control` is reserved for pause and abort events. */
export function groupOf(type: string): LogGroup {
  if (type.startsWith("session.")) return "session";
  if (type.startsWith("phase.")) return "phase";
  if (type.startsWith("call.")) return "call";
  if (type.startsWith("parse.")) return "parse";
  if (type.startsWith("referee.")) return "referee";
  if (type === "log") return "log";
  if (type.startsWith("control.")) return "control";
  return "protocol";
}
