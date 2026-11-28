/** The provider prefix of a model id: `evren/` in `evren/qwen3.8-flash-next`. */
const PROVIDER_PREFIX = /^[^/]+\//;

/**
 * A model name for a narrow place (ui-ux-v3 §2.2, B23). The provider prefix goes first; if the name
 * is still too long, the middle is cut with "…" and the end, where the model name is, stays. The
 * full name belongs in a `title` next to it. `max` counts characters, the ellipsis included.
 */
export function shortenModelName(name: string, max: number): string {
  if (name.length <= max) return name;
  const bare = name.replace(PROVIDER_PREFIX, "");
  if (bare.length <= max) return bare;
  if (max < 2) return "…";
  const room = max - 1;
  const head = Math.ceil(room * 0.6);
  const tail = room - head;
  return `${bare.slice(0, head)}…${bare.slice(bare.length - tail)}`;
}
