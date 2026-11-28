import type { MessageKey } from "@/i18n";

/**
 * The status vocabulary (ui-ux-v3 §3.4). One table: the seat chip, the inspector's call list and the
 * screen-reader announcements all name a state with these words and no others. `thinkingLong` is the
 * same call as `thinking`, once it has gone `THINK_LONG_MS` without a first token.
 */
export type StatusKey = "waiting" | "thinking" | "thinkingLong" | "writing" | "reading" | "done" | "failed" | "stopped";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const KEY = {
  waiting: "status_waiting",
  thinking: "status_thinking",
  thinkingLong: "status_thinkingLong",
  writing: "status_writing",
  reading: "status_reading",
  done: "status_done",
  failed: "status_failed",
  stopped: "status_stopped",
} as const satisfies Record<StatusKey, MessageKey>;

export function isStatusKey(value: string): value is StatusKey {
  return Object.hasOwn(KEY, value);
}

/** The word for a state. `thinkingLong` takes `s`, the whole seconds it has been thinking. */
export function statusText(status: StatusKey, t: Translate, vars?: Record<string, string | number>): string {
  return t(KEY[status], vars);
}

/** Whole seconds for "Uzun düşünüyor · 45 sn". Never negative. */
export function thinkingSeconds(elapsedMs: number): number {
  return Math.max(0, Math.floor(elapsedMs / 1000));
}
