/** `⌘` on Apple systems, `Ctrl` elsewhere: the key that goes with Enter and the comma. */
export function modKeyLabel(platform: string = globalThis.navigator?.platform ?? ""): string {
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "⌘" : "Ctrl";
}

/** "⌘↵" or "Ctrl↵", for the start button. */
export function startShortcutLabel(platform?: string): string {
  return `${modKeyLabel(platform)}↵`;
}
