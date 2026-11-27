/** Motion tokens for the hall (design note §3). Durations are for the 1× speed. */

export { ease, spring } from "@/ui/motion";

/**
 * How long a beat is held, as a multiple of its design length (ui-ux-v2 §6.4). A live session plays
 * a little slower than the design speed so the stage stays readable; a replay plays at it. The
 * queue rules below (`FAST_ABOVE`, `INSTANT_ABOVE`) are untouched: the engine is never kept waiting.
 */
export const PACE = { live: 1.25, replay: 1 } as const;

/** Playback speed of the beat queue. */
export type Speed = "1x" | "2x" | "instant";

/** With `prefers-reduced-motion`, nothing flies: things fade in place for this long (ms). */
export const REDUCED_MS = 150;

/** Queue rules (§3.3): more than 3 pending beats double the speed, more than 8 skip animation. */
export const FAST_ABOVE = 3;
export const INSTANT_ABOVE = 8;
/** The queue must stay nearly empty this long before the speed steps back down (ms). */
export const CALM_MS = 300;

export const BEAT = {
  seatStagger: 60,
  seat: 250,
  write: 200,
  seal: 400,
  sealStagger: 60,
  collect: 420,
  collectStagger: 50,
  shuffle: 400,
  deal: 480,
  dealStagger: 70,
  gavel: 260,
  score: 350,
  scoreCount: 600,
  stamp: 90,
  flip: 240,
  result: 700,
  referee: 320,
  error: 400,
  banner: { in: 280, hold: 900, out: 200 },
} as const;

/** Ornaments (pen, gavel, shuffle sway, score count) are dropped as soon as the queue is behind. */
export function scaled(ms: number, speed: Speed, ornament = false): number {
  if (speed === "instant") return 0;
  if (speed === "2x") return ornament ? 0 : ms / 2;
  return ms;
}

/** Seconds for `motion`, from a 1× duration in ms. */
export function seconds(ms: number, speed: Speed, reduced: boolean): number {
  if (reduced) return REDUCED_MS / 1000;
  return scaled(ms, speed) / 1000;
}

export function speedRank(speed: Speed): number {
  return speed === "1x" ? 0 : speed === "2x" ? 1 : 2;
}

export function speedFor(pending: number): Speed {
  if (pending > INSTANT_ABOVE) return "instant";
  if (pending > FAST_ABOVE) return "2x";
  return "1x";
}

export function slower(speed: Speed): Speed {
  return speed === "instant" ? "2x" : "1x";
}
