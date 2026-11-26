import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@/testing/memoryStorage";
import { createBrowserVault, KeyVault } from "./keyVault.ts";

function setup() {
  const session = memoryStorage();
  const local = memoryStorage();
  return { session, local, vault: new KeyVault(session, local) };
}

describe("KeyVault", () => {
  it("keeps a key in session storage only, by default", () => {
    const { vault, session, local } = setup();
    vault.set("openai", "  key-one  ", false);
    expect(vault.get("openai")).toBe("key-one");
    expect(vault.has("openai")).toBe(true);
    expect(vault.isRemembered("openai")).toBe(false);
    expect(session.dump()).toContain("key-one");
    expect(local.dump()).not.toContain("key-one");
  });

  it("'remember' also writes to local storage, and un-remembering removes it", () => {
    const { vault, local } = setup();
    vault.set("gemini", "key-two", true);
    expect(vault.isRemembered("gemini")).toBe(true);
    expect(local.dump()).toContain("key-two");
    vault.set("gemini", "key-two", false);
    expect(local.dump()).not.toContain("key-two");
    expect(vault.get("gemini")).toBe("key-two");
  });

  it("a new tab (empty session storage) restores a remembered key", () => {
    const { vault, local } = setup();
    vault.set("anthropic", "key-three", true);
    const fresh = new KeyVault(memoryStorage(), local);
    expect(fresh.get("anthropic")).toBe("key-three");
    expect(fresh.get("openrouter")).toBeNull();
    expect(fresh.has("openrouter")).toBe(false);
  });

  it("an empty key clears the provider everywhere", () => {
    const { vault, session, local } = setup();
    vault.set("openai", "key-four", true);
    vault.set("openai", "   ", false);
    expect(vault.get("openai")).toBeNull();
    expect(session.dump() + local.dump()).not.toContain("key-four");
  });

  it("secrets() lists the keys held, and clearAll() forgets them", () => {
    const { vault, session, local } = setup();
    vault.set("openai", "key-a", false);
    vault.set("gemini", "key-b", true);
    expect(vault.secrets().sort()).toEqual(["key-a", "key-b"]);
    vault.clearAll();
    expect(vault.secrets()).toEqual([]);
    expect(session.dump() + local.dump()).not.toContain("key-");
  });
});

describe("createBrowserVault", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses sessionStorage by default and localStorage only for 'remember'", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("localStorage", local);
    const vault = createBrowserVault();
    vault.set("openai", "browser-key-1", false);
    expect(session.dump()).toContain("browser-key-1");
    expect(local.dump()).not.toContain("browser-key-1");
  });
});
