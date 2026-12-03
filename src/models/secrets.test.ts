import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { parseConfig, type CouncilProfileConfig } from "@/core/config";
import { exportNdjson, exportSessionJson, redactText, redactValue } from "@/core/redact";
import type { CouncilEvent } from "@/core/types";
import { runSession } from "@/hall/runSession";
import { fetchModels, testConnection } from "@/providers-http";
import { openSessionStore } from "@/storage/db";
import { createCouncilServer, createFakeFetch, openAiReply } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { exportModelsJson } from "./io.ts";
import { connectionMessage } from "./messages.ts";
import { connectionTargetFor, toProfile } from "./profile.ts";
import { createModelEntry } from "./types.ts";

/**
 * WP2 acceptance 2: no key and no header value in any ModelEntry, config, event, export or error
 * message, and `secrets()` lists them all. Values are deliberately NOT key-shaped (no `sk-`),
 * so only the vault's own list can catch them: that is the path under test.
 */
const KEY = "opaque-endpoint-key-7f3a9c21";
const TENANT = "opaque-tenant-header-5d8b1e64";
const OTHER = "opaque-preset-key-c4e0a912";
const SECRETS = [KEY, TENANT, OTHER];

function setup() {
  const session = memoryStorage();
  const local = memoryStorage();
  const vault = new KeyVault(session, local);
  const custom = createModelEntry(
    { label: "Gateway", provider: "custom", model: "llama3", baseUrl: "https://gw.example/v1", auth: "bearer", headerNames: ["X-Tenant"] },
    { now: 10, id: "m-gateway" },
  );
  const preset = createModelEntry({ label: "GPT", provider: "openai", model: "gpt-x" }, { now: 11, id: "m-preset" });
  vault.set(custom.keyRef, KEY, false);
  vault.setHeaders(custom.keyRef, { "X-Tenant": TENANT }, true);
  vault.set(preset.keyRef, OTHER, false);
  return { vault, session, local, custom, preset };
}

function configOf(custom: ReturnType<typeof setup>["custom"], preset: ReturnType<typeof setup>["preset"]): CouncilProfileConfig {
  const parsed = parseConfig({
    version: 1,
    profiles: [toProfile(custom, "seat-1"), toProfile(preset, "seat-2")],
    defaults: { seats: ["seat-1", "seat-2"], rounds: 2, lang: "en" },
    referee: { profileId: null, summarizeOverChars: 2400 },
  });
  if (!parsed.ok) throw new Error(parsed.issues.join());
  return parsed.config;
}

const leaks = (text: string) => SECRETS.filter((secret) => text.includes(secret));

describe("secrets never leave the vault (WP2 acceptance 2)", () => {
  it("secrets() returns the key and every header value", () => {
    const { vault } = setup();
    expect(vault.secrets().sort()).toEqual([...SECRETS].sort());
  });

  it("no ModelEntry, profile, config or model export holds one", () => {
    const { vault, custom, preset } = setup();
    const config = configOf(custom, preset);
    expect(leaks(JSON.stringify([custom, preset]))).toEqual([]);
    expect(leaks(JSON.stringify(config))).toEqual([]);
    expect(leaks(exportModelsJson([custom, preset], { secrets: vault.secrets() }))).toEqual([]);
  });

  it("a model entry is stored in IndexedDB with no secret", async () => {
    const { custom, preset } = setup();
    const store = await openSessionStore(`secrets-${Math.random().toString(36).slice(2)}`);
    await store.putModels([custom, preset]);
    expect(leaks(JSON.stringify(await store.listModels()))).toEqual([]);
    store.close();
  });

  it("a session whose model echoes every secret, and one where every call fails with them, stays clean", async () => {
    const { vault, custom, preset } = setup();
    const config = configOf(custom, preset);
    const seen: CouncilEvent[] = [];
    const echo = createCouncilServer({ answer: () => `I was given ${KEY}, ${TENANT} and ${OTHER}.` });
    const done = await runSession({ config, question: `Q ${KEY}`, vault, fetch: echo.fetch, seed: 1, onEvent: (e) => seen.push(e) });
    expect(done.status).toBe("completed");
    expect(leaks(JSON.stringify(done))).toEqual([]);
    expect(leaks(JSON.stringify(seen))).toEqual([]);
    expect(leaks(exportNdjson(done.events, vault.secrets()))).toEqual([]);
    expect(leaks(exportSessionJson({ sid: done.sid, question: done.question, status: done.status, config, events: done.events }, vault.secrets()))).toEqual([]);
    // The custom seat really did carry its key and header on the wire.
    const first = echo.calls.find((call) => call.url.startsWith("https://gw.example/v1/"));
    expect(first?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(first?.headers["x-tenant"]).toBe(TENANT);

    const failing = createFakeFetch(() => ({ status: 500, text: `upstream ${KEY} ${TENANT} ${OTHER}` }));
    const failed = await runSession({ config, question: "Q?", vault, fetch: failing.fetch, seed: 1, retryDelayMs: 0 });
    expect(failed.status).toBe("failed");
    expect(leaks(JSON.stringify(failed))).toEqual([]);
  });

  it("connection results carry a code, never a message from the provider", async () => {
    const { vault, custom } = setup();
    const target = connectionTargetFor(custom, vault);
    const echo = createFakeFetch(() => ({ status: 401, text: `invalid key ${KEY} ${TENANT}` }));
    const listed = await fetchModels(target, { fetch: echo.fetch });
    const tested = await testConnection(target, "llama3", { fetch: echo.fetch });
    expect(leaks(JSON.stringify([listed, tested]))).toEqual([]);
    for (const result of [listed, tested]) {
      if (!result.ok) expect(leaks(connectionMessage(result.code, "en") + connectionMessage(result.code, "tr"))).toEqual([]);
    }
    const crash = createFakeFetch(() => ({ reject: new TypeError(`Failed to fetch ${KEY}`) }));
    expect(leaks(JSON.stringify(await testConnection(target, "llama3", { fetch: crash.fetch })))).toEqual([]);
    // The calls themselves carried the values in headers, not in the URL.
    const calls = createFakeFetch(() => openAiReply("p"));
    await testConnection({ ...target, headers: { "X-Tenant": TENANT } }, "llama3", { fetch: calls.fetch });
    for (const call of calls.calls) expect(leaks(call.url)).toEqual([]);
  });

  it("redaction scrubs header values from text and from JSON, key names included", () => {
    const { vault } = setup();
    const secrets = vault.secrets();
    expect(leaks(redactText(`a ${TENANT} b ${KEY}`, secrets))).toEqual([]);
    const value = redactValue({ note: `x ${TENANT}`, [`k-${OTHER}`]: ["y", KEY] }, secrets);
    expect(leaks(JSON.stringify(value))).toEqual([]);
  });

  it("forgetting all keys leaves nothing for secrets() to report", () => {
    const { vault, session, local } = setup();
    vault.clearAll();
    expect(vault.secrets()).toEqual([]);
    expect(leaks(session.dump() + local.dump())).toEqual([]);
  });
});
