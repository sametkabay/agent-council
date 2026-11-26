import { PROVIDER_IDS, type ProviderId } from "@/core/config";

/** The part of `Storage` the vault uses, so tests can pass a plain map. */
export interface KeyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = "agent-council:key:";

/**
 * BYOK keys. They live in `sessionStorage` and die with the tab. "Remember" also copies one key
 * to `localStorage`, only when the user asks. Keys are never logged, never put in an event,
 * a config or an export; `secrets()` hands them to `core/redact`, the one place that scrubs.
 */
export class KeyVault {
  constructor(
    private readonly session: KeyStorage,
    private readonly local: KeyStorage,
  ) {}

  get(provider: ProviderId): string | null {
    const name = PREFIX + provider;
    const fromSession = this.session.getItem(name);
    if (fromSession) return fromSession;
    const remembered = this.local.getItem(name);
    if (remembered) this.session.setItem(name, remembered);
    return remembered || null;
  }

  has(provider: ProviderId): boolean {
    return this.get(provider) !== null;
  }

  isRemembered(provider: ProviderId): boolean {
    return Boolean(this.local.getItem(PREFIX + provider));
  }

  /** An empty key clears the provider. */
  set(provider: ProviderId, key: string, remember: boolean): void {
    const name = PREFIX + provider;
    const value = key.trim();
    if (value === "") {
      this.clear(provider);
      return;
    }
    this.session.setItem(name, value);
    if (remember) this.local.setItem(name, value);
    else this.local.removeItem(name);
  }

  clear(provider: ProviderId): void {
    this.session.removeItem(PREFIX + provider);
    this.local.removeItem(PREFIX + provider);
  }

  clearAll(): void {
    for (const provider of PROVIDER_IDS) this.clear(provider);
  }

  /** Every key held now. Pass this to `redactEvent` / `exportNdjson` / `redactText`. */
  secrets(): string[] {
    const keys: string[] = [];
    for (const provider of PROVIDER_IDS) {
      const key = this.get(provider);
      if (key) keys.push(key);
    }
    return keys;
  }
}

export function createBrowserVault(): KeyVault {
  return new KeyVault(globalThis.sessionStorage, globalThis.localStorage);
}
