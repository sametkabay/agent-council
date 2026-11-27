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

describe("KeyVault: key references and header values", () => {
  it("a key stored before the model library (agent-council:key:openai) works as is, with no migration", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    session.setItem("agent-council:key:openai", "legacy-session-key");
    local.setItem("agent-council:key:gemini", "legacy-local-key");
    const vault = new KeyVault(session, local);
    expect(vault.get("openai")).toBe("legacy-session-key");
    expect(vault.has("openai")).toBe(true);
    expect(vault.get("gemini")).toBe("legacy-local-key");
    expect(vault.isRemembered("gemini")).toBe(true);
    expect(vault.isRemembered("openai")).toBe(false);
    vault.set("openai", "rotated-key", false);
    expect(session.getItem("agent-council:key:openai")).toBe("rotated-key");
  });

  it("a custom endpoint has its own slot and never shares a preset's key", () => {
    const { vault } = setup();
    vault.set("openai", "key-for-openai", false);
    vault.set("custom:m-01abc", "key-for-custom", false);
    expect(vault.get("custom:m-01abc")).toBe("key-for-custom");
    expect(vault.get("custom:m-01abd")).toBeNull();
    expect(vault.get("openai")).toBe("key-for-openai");
  });

  it("header values sit next to their key, follow the remember rule, and are case-insensitive", () => {
    const { vault, session, local } = setup();
    vault.set("custom:m-1", "the-api-key", false);
    vault.setHeaders("custom:m-1", { "X-Tenant": "tenant-secret-1", "x-team": "team-secret-22" }, false);
    expect(session.dump()).toContain("agent-council:key:custom:m-1#h:x-tenant");
    expect(local.dump()).not.toContain("tenant-secret-1");
    expect(vault.getHeaders("custom:m-1", ["x-tenant", "X-TEAM", "x-none"])).toEqual({
      "x-tenant": "tenant-secret-1",
      "X-TEAM": "team-secret-22",
    });
    vault.setHeaders("custom:m-1", { "X-Tenant": "tenant-secret-1" }, true);
    expect(local.dump()).toContain("tenant-secret-1");
    expect(vault.isRemembered("custom:m-1")).toBe(true);
    // The key itself was set without "remember"; the header is what makes the slot remembered.
    expect(vault.getHeaders("custom:m-1", ["x-team"])).toEqual({});
  });

  it("setHeaders replaces: a dropped or empty header is forgotten everywhere", () => {
    const { vault, session, local } = setup();
    vault.setHeaders("openrouter", { a: "value-aaaaaaa", b: "value-bbbbbbb" }, true);
    vault.setHeaders("openrouter", { a: "  ", b: "value-b2b2b2b" }, false);
    expect(session.dump() + local.dump()).not.toContain("value-aaaaaaa");
    expect(session.dump() + local.dump()).not.toContain("value-bbbbbbb");
    expect(local.dump()).not.toContain("value-b2b2b2b");
    expect(vault.getHeaders("openrouter", ["a", "b"])).toEqual({ b: "value-b2b2b2b" });
  });

  it("secrets() returns keys and header values, remembered-only ones too; keyRefs() counts slots", () => {
    const session = memoryStorage();
    const local = memoryStorage();
    local.setItem("agent-council:key:xai", "remembered-elsewhere");
    local.setItem("unrelated", "not-a-vault-entry");
    const vault = new KeyVault(session, local);
    vault.set("openai", "key-one-123", false);
    vault.set("custom:m-9", "key-two-456", true);
    vault.setHeaders("custom:m-9", { "x-a": "hdr-value-1" }, false);
    expect(vault.secrets().sort()).toEqual(["hdr-value-1", "key-one-123", "key-two-456", "remembered-elsewhere"]);
    expect(vault.keyRefs().sort()).toEqual(["custom:m-9", "openai", "xai"]);
  });

  it("clear(keyRef) drops the key and its headers only; clearAll() sweeps every slot by prefix", () => {
    const { vault, session, local } = setup();
    local.setItem("unrelated", "keep-me");
    vault.set("openai", "key-aaaaaa", true);
    vault.set("custom:m-1", "key-bbbbbb", true);
    vault.setHeaders("custom:m-1", { x: "hdr-cccccc" }, true);
    vault.set("custom:m-2", "key-dddddd", false);
    vault.clear("custom:m-1");
    expect(vault.secrets().sort()).toEqual(["key-aaaaaa", "key-dddddd"]);
    // A slot for a model that was deleted is still found and swept.
    session.setItem("agent-council:key:custom:m-gone", "orphan-key-1");
    vault.clearAll();
    expect(vault.secrets()).toEqual([]);
    expect(session.dump() + local.dump()).not.toMatch(/key-|hdr-|orphan/);
    expect(local.getItem("unrelated")).toBe("keep-me");
  });

  it("a key reference cannot alias a header slot or escape the prefix", () => {
    const { vault } = setup();
    for (const bad of ["", "open#h:x", "Upper", "a b", "-x", "x".repeat(70)]) {
      expect(() => vault.get(bad), bad).toThrow("bad key reference");
      expect(() => vault.set(bad, "key-xxxxxxxx", false)).toThrow();
    }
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
