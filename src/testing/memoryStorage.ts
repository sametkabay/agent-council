import type { KeyStorage } from "@/vault/keyVault";

/** A `Storage` stand-in. `dump()` shows everything it holds, for leak checks. */
export function memoryStorage(): KeyStorage & { dump(): string } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    dump: () => JSON.stringify([...map]),
  };
}
