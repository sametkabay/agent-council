/** The part of `Storage` the vault uses, so tests can pass a plain map. */
export interface KeyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

const PREFIX = "agent-council:key:";
const HEADER_MARK = "#h:";
/** A vault slot name. No `#`, so a header slot (`<keyRef>#h:<name>`) can never alias a key. */
const KEY_REF = /^[a-z0-9][a-z0-9:_-]{0,60}$/;

function slot(keyRef: string): string {
  if (!KEY_REF.test(keyRef)) throw new Error("bad key reference");
  return PREFIX + keyRef;
}

function headerSlot(keyRef: string, name: string): string {
  // Header names are case-insensitive on the wire, so the slot is too.
  return `${slot(keyRef)}${HEADER_MARK}${name.toLowerCase()}`;
}

/** Every vault slot name in one storage. Collected first: removing while indexing skips items. */
function slotsIn(storage: KeyStorage, startsWith = PREFIX): string[] {
  const names: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const name = storage.key(index);
    if (name !== null && name.startsWith(startsWith)) names.push(name);
  }
  return names;
}

/**
 * BYOK keys. They live in `sessionStorage` and die with the tab. "Remember" also copies one key
 * to `localStorage`, only when the user asks. Keys are never logged, never put in an event,
 * a config or an export; `secrets()` hands them to `core/redact`, the one place that scrubs.
 *
 * A key sits under a `keyRef`: the provider id for a preset (so `agent-council:key:openai` from
 * before the model library still works as is), `custom:<model id>` for a custom endpoint. Extra
 * header values are secrets too and sit next to their key as `<keyRef>#h:<name>`.
 */
export class KeyVault {
  constructor(
    private readonly session: KeyStorage,
    private readonly local: KeyStorage,
  ) {}

  private read(name: string): string | null {
    const fromSession = this.session.getItem(name);
    if (fromSession) return fromSession;
    const remembered = this.local.getItem(name);
    if (remembered) this.session.setItem(name, remembered);
    return remembered || null;
  }

  private write(name: string, value: string, remember: boolean): void {
    this.session.setItem(name, value);
    if (remember) this.local.setItem(name, value);
    else this.local.removeItem(name);
  }

  private erase(name: string): void {
    this.session.removeItem(name);
    this.local.removeItem(name);
  }

  get(keyRef: string): string | null {
    return this.read(slot(keyRef));
  }

  has(keyRef: string): boolean {
    return this.get(keyRef) !== null;
  }

  /** True when the key, or any of its header values, is kept on this device. */
  isRemembered(keyRef: string): boolean {
    const base = slot(keyRef);
    return slotsIn(this.local, base).some(
      (name) => (name === base || name.startsWith(base + HEADER_MARK)) && Boolean(this.local.getItem(name)),
    );
  }

  /** An empty key clears the slot. */
  set(keyRef: string, key: string, remember: boolean): void {
    const value = key.trim();
    if (value === "") {
      this.erase(slot(keyRef));
      return;
    }
    this.write(slot(keyRef), value, remember);
  }

  /** The values held for `names`, in the same case the caller gave. A name with no value is left out. */
  getHeaders(keyRef: string, names: readonly string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const name of names) {
      const value = this.read(headerSlot(keyRef, name));
      if (value) out[name] = value;
    }
    return out;
  }

  /**
   * Replaces every header value under `keyRef` with `values`. A value that is empty, or a header
   * that is not listed any more, is forgotten.
   */
  setHeaders(keyRef: string, values: Readonly<Record<string, string>>, remember: boolean): void {
    this.clearHeaders(keyRef);
    for (const [name, raw] of Object.entries(values)) {
      const value = raw.trim();
      if (value !== "") this.write(headerSlot(keyRef, name), value, remember);
    }
  }

  clearHeaders(keyRef: string): void {
    const prefix = slot(keyRef) + HEADER_MARK;
    for (const storage of [this.session, this.local]) {
      for (const name of slotsIn(storage, prefix)) storage.removeItem(name);
    }
  }

  /** The key and every header value under `keyRef`. */
  clear(keyRef: string): void {
    this.erase(slot(keyRef));
    this.clearHeaders(keyRef);
  }

  /** Every slot, found by prefix, so a key for a model that no longer exists goes too. */
  clearAll(): void {
    for (const storage of [this.session, this.local]) {
      for (const name of slotsIn(storage)) storage.removeItem(name);
    }
  }

  /**
   * Every key and header value held now, remembered ones included. Pass this to `redactEvent` /
   * `exportNdjson` / `redactText`.
   */
  secrets(): string[] {
    const found = new Set<string>();
    for (const storage of [this.session, this.local]) {
      for (const name of slotsIn(storage)) {
        const value = storage.getItem(name);
        if (value) found.add(value);
      }
    }
    return [...found];
  }

  /** The distinct `keyRef`s that hold a key, for "N keys remembered". */
  keyRefs(): string[] {
    const found = new Set<string>();
    for (const storage of [this.session, this.local]) {
      for (const name of slotsIn(storage)) {
        const ref = name.slice(PREFIX.length);
        if (!ref.includes(HEADER_MARK)) found.add(ref);
      }
    }
    return [...found];
  }
}

export function createBrowserVault(): KeyVault {
  return new KeyVault(globalThis.sessionStorage, globalThis.localStorage);
}
