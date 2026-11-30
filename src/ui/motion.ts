/**
 * Motion tokens (ui-ux-v2 §7.7). The hall shares `ease` and `spring` through `hall/tokens.ts`.
 * The CSS twins live in `styles/tokens.css` (`--dur-*`, `--ease-*`).
 */
export const dur = { instant: 80, fast: 140, base: 220, slow: 360, slower: 560, stage: 480, pass: 840 } as const;

/** Milliseconds a seat may think without a first token before its chip says it is still thinking (ui-ux-v3 §3.4). */
export const THINK_LONG_MS = 20_000;

/**
 * Milliseconds a seat may keep the others waiting before the status line names it ("Sedir bekleniyor · 0:15").
 * The count starts when every other seat of the phase has finished (ui-ux-v4 §4.1, K-0019).
 */
export const SLOW_SEAT_MS = 15_000;

export const ease = {
  /** Arrival: slows down to a stop. */
  out: [0.22, 1, 0.36, 1],
  /** Soft at both ends; things that move place to place. */
  inOut: [0.65, 0, 0.35, 1],
  /** Speeds up before leaving. */
  in: [0.5, 0, 0.75, 0],
  /** Dialogs and pages. */
  emph: [0.2, 0, 0, 1],
} as const;

export const spring = {
  snap: { type: "spring", stiffness: 420, damping: 32, mass: 0.8 },
  layout: { type: "spring", stiffness: 300, damping: 32 },
  settle: { type: "spring", stiffness: 260, damping: 28 },
  /** Composer entry and drawers. */
  gentle: { type: "spring", stiffness: 220, damping: 26 },
} as const;

/** Playback pace multipliers of the beat queue (used from WP4 and WP5). */
export const PACE = { live: 1.25, ambient: 1.75 } as const;
/** Characters per second of the ambient writing effect. */
export const AMBIENT_CPS = 32;
