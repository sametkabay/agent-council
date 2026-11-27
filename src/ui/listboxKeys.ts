/** Keyboard rules of the select-only combobox (WAI-ARIA APG). Pure, so they test without a DOM. */

export interface OptionLike {
  disabled?: boolean | undefined;
  label: string;
}

const enabled = (option: OptionLike | undefined): boolean => option !== undefined && !option.disabled;

/** First enabled index at or after `from`, walking by `step`; -1 when there is none. */
function seek(options: readonly OptionLike[], from: number, step: 1 | -1): number {
  for (let i = from; i >= 0 && i < options.length; i += step) if (enabled(options[i])) return i;
  return -1;
}

/** Index after Up, Down, Home or End. It stays put at the ends (no wrap) and skips disabled rows. */
export function moveActive(key: string, active: number, options: readonly OptionLike[]): number {
  let next = -1;
  if (key === "Home") next = seek(options, 0, 1);
  else if (key === "End") next = seek(options, options.length - 1, -1);
  else if (key === "ArrowDown") next = seek(options, active + 1, 1);
  else if (key === "ArrowUp") next = seek(options, active - 1, -1);
  return next === -1 ? active : next;
}

export interface TypeaheadState {
  buffer: string;
  at: number;
}

export const TYPEAHEAD_RESET_MS = 500;

/**
 * Letter jump. Letters typed within 500 ms build one prefix; the same letter typed again cycles
 * through the options that start with it. Returns the new active index (or `active` if nothing matches).
 */
export function typeahead(
  state: TypeaheadState,
  key: string,
  now: number,
  active: number,
  options: readonly OptionLike[],
): { state: TypeaheadState; index: number } {
  const fresh = now - state.at > TYPEAHEAD_RESET_MS;
  const buffer = (fresh ? "" : state.buffer) + key.toLowerCase();
  const next: TypeaheadState = { buffer, at: now };
  const cycling = buffer.length > 1 && [...buffer].every((char) => char === buffer[0]);
  const prefix = cycling ? (buffer[0] ?? "") : buffer;
  const start = cycling || buffer.length === 1 ? active + 1 : active;
  const order = [...options.keys()];
  const rotated = [...order.slice(start % Math.max(1, options.length)), ...order.slice(0, start % Math.max(1, options.length))];
  const hit = rotated.find((i) => enabled(options[i]) && options[i]?.label.toLowerCase().startsWith(prefix));
  return { state: next, index: hit ?? active };
}

/** A printable single character that is not a shortcut. */
export function isTypeaheadKey(event: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
  return event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Index to show as active when the list opens: the selected row, else the first enabled one. */
export function initialActive(options: readonly OptionLike[], selected: number): number {
  return enabled(options[selected]) ? selected : seek(options, 0, 1);
}
