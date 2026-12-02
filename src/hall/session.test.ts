import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { exportNdjson } from "@/core/redact";
import type { CouncilProfileConfig } from "@/core/config";
import type { CouncilEvent, EventType, LiveEvent } from "@/core/types";
import { openSessionStore, redactRecord, type SessionRecord } from "@/storage/db";
import { createCouncilServer, type CouncilServerOptions } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { buildResultView } from "./resultView.ts";
import { runSession, summarizeAnswer } from "./runSession.ts";
import { testConfig, type ModelSpec } from "@/testing/testConfig";

const LONG = "The report lists 42 findings across 7 sections. ".repeat(60);
const SHORT = "The report lists 42 findings.";

const withReferee: ModelSpec = { provider: "openrouter", model: "ref" };

function configFor(referee: "none" | ModelSpec = withReferee): CouncilProfileConfig {
  return testConfig({
    seats: [0, 1, 2].map((index) => ({ provider: index % 2 === 0 ? "openai" : "openrouter", model: `typed-${index}` }) as ModelSpec),
    referee,
  });
}

function vaultWith(...keys: string[]): KeyVault {
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  vault.set("openai", keys[0] ?? "key-openai-aaaaaaaa", false);
  vault.set("openrouter", keys[1] ?? "key-router-bbbbbbbb", false);
  return vault;
}

function types(events: readonly CouncilEvent[], type: EventType): CouncilEvent[] {
  return events.filter((event) => event.type === type);
}

async function run(options: Partial<CouncilServerOptions>, config = configFor(), vault = vaultWith()) {
  const server = createCouncilServer({ answer: () => LONG, referee: () => SHORT, ...options });
  const record = await runSession({ config, question: "What did the report find?", vault, fetch: server.fetch, seed: 5, retryDelayMs: 0 });
  return { record, server, vault };
}

describe("a council over fake providers", () => {
  it("runs every phase, shortens a long winner once, and shows the winner first", async () => {
    const { record, server } = await run({});
    expect(record.status).toBe("completed");
    expect(server.calls).toHaveLength(2 * 3 * 2 + 1);
    expect(types(record.events, "referee.summary.started")).toHaveLength(1);
    expect(types(record.events, "referee.summary.completed")).toHaveLength(1);
    const view = buildResultView(record.events);
    expect(view.summary).toEqual({ state: "completed", text: SHORT });
    expect(view.winner?.rank).toBe(1);
    expect(view.winner?.text).toBe(LONG.trim());
    expect(view.others).toHaveLength(2);
    expect(view.others.map((answer) => answer.rank)).toEqual([2, 3]);
    expect(view.why).toMatchObject({ kind: "ranked", rank: 2 });
    expect(view.winner?.long).toBe(true);
  });

  it("the referee sees the question and the full winning text, and no scores or other answers", async () => {
    const { server } = await run({});
    const last = server.calls.at(-1)!;
    const user = (last.body as { messages: Array<{ role: string; content: string }> }).messages[1]!.content;
    expect(user).toContain("Question: What did the report find?");
    expect(user.endsWith(LONG.trim())).toBe(true);
    expect(user).not.toMatch(/score|Label [A-Z]/i);
  });

  it("a summary that breaks a gate is repaired once", async () => {
    const { record, server } = await run({
      referee: (_source, repair) => (repair ? SHORT : "The report lists 43 findings."),
    });
    expect(server.calls).toHaveLength(2 * 3 * 2 + 2);
    expect(types(record.events, "parse.repair").some((event) => event.phase === "referee")).toBe(true);
    expect(buildResultView(record.events).summary.state).toBe("completed");
  });

  it("when the repair fails too, there is no summary and the result stays whole", async () => {
    const { record, server } = await run({ referee: () => "invented 9999" });
    expect(server.calls).toHaveLength(2 * 3 * 2 + 2);
    expect(record.status).toBe("completed");
    const failed = types(record.events, "referee.summary.failed")[0]!;
    expect(failed.data.reason).toBe("number_not_in_source");
    const view = buildResultView(record.events);
    expect(view.summary).toEqual({ state: "failed", reason: "number_not_in_source" });
    expect(view.winner?.text).toBe(LONG.trim());
    expect(record.winnerSeat).toBe(view.winner?.seat);
  });

  it("a referee that errors out never costs the session its result", async () => {
    const { record } = await run({
      override: (_call, user) =>
        user.includes("Shorten the answer below") ? { status: 500, text: "down" } : undefined,
    });
    expect(record.status).toBe("completed");
    expect(types(record.events, "referee.summary.failed")[0]!.data.reason).toBe("call_failed");
    expect(buildResultView(record.events).winner).not.toBeNull();
  });

  it("with no referee there is no summary call: the long text stays whole", async () => {
    const { record, server } = await run({}, configFor("none"));
    expect(server.calls).toHaveLength(2 * 3 * 2);
    const view = buildResultView(record.events);
    expect(view.summary).toEqual({ state: "skipped", reason: "no_model" });
    expect(view.winner?.long).toBe(true);
  });

  it("a short winner is not summarized even when a referee is set", async () => {
    const { record, server } = await run({ answer: () => "A short answer." });
    expect(server.calls).toHaveLength(2 * 3 * 2);
    expect(buildResultView(record.events).summary).toEqual({ state: "skipped", reason: "under_threshold" });
  });

  it("a council that cannot finish is saved as failed, with what happened", async () => {
    const { record } = await run({ override: () => ({ status: 500, text: "down" }) });
    expect(record.status).toBe("failed");
    expect(record.winnerSeat).toBeNull();
    const view = buildResultView(record.events);
    expect(view.status).toBe("failed");
    expect(view.winner).toBeNull();
    expect(view.failure?.message).toContain("HTTP 500");
  });

  it("an error with no events is rethrown (bad config, not a council failure)", async () => {
    const config = configFor();
    config.defaults.rounds = 9;
    await expect(runSession({ config, question: "Q?", vault: vaultWith(), fetch: createCouncilServer({ answer: () => "a" }).fetch })).rejects.toThrow("rounds");
  });

  it("reports live progress through onEvent in seq order", async () => {
    const seen: number[] = [];
    const server = createCouncilServer({ answer: () => "short" });
    await runSession({
      config: configFor("none"),
      question: "Q?",
      vault: vaultWith(),
      fetch: server.fetch,
      onEvent: (event) => seen.push(event.seq),
    });
    expect(seen.length).toBeGreaterThan(20);
    expect(seen).toEqual(seen.map((_, index) => index + 1));
  });

  it("reports each seat's events through onProgress before the log has them, without a seq", async () => {
    const order: string[] = [];
    const server = createCouncilServer({ answer: () => "short" });
    await runSession({
      config: configFor("none"),
      question: "Q?",
      vault: vaultWith(),
      fetch: server.fetch,
      onProgress: (event) => order.push(`progress:${event.type}`),
      onEvent: (event) => order.push(`log:${event.type}`),
    });
    expect(order.indexOf("progress:answer.submitted")).toBeGreaterThan(-1);
    expect(order.indexOf("progress:answer.submitted")).toBeLessThan(order.indexOf("log:answer.submitted"));
    expect(order.filter((item) => item === "progress:phase.started")).toHaveLength(0);
  });
});

describe("answers the user opens (lazy summaries)", () => {
  it("shorten one answer with the same gates, only when asked", async () => {
    const server = createCouncilServer({ answer: () => LONG, referee: () => SHORT });
    const outcome = await summarizeAnswer({
      config: configFor(),
      question: "Q?",
      text: LONG.trim(),
      vault: vaultWith(),
      fetch: server.fetch,
    });
    expect(outcome).toMatchObject({ ok: true, text: SHORT, profileId: "referee", calls: 1 });
    expect(server.calls).toHaveLength(1);
  });

  it("gives a failure value, not an exception, when the gates fail twice", async () => {
    const server = createCouncilServer({ answer: () => LONG, referee: () => "made up 31337" });
    const outcome = await summarizeAnswer({
      config: configFor(),
      question: "Q?",
      text: LONG.trim(),
      vault: vaultWith(),
      fetch: server.fetch,
    });
    expect(outcome).toMatchObject({ ok: false, reason: "number_not_in_source", calls: 2 });
  });

  it("makes no call at all when no referee was chosen", async () => {
    const server = createCouncilServer({ answer: () => LONG });
    const outcome = await summarizeAnswer({
      config: configFor("none"),
      question: "Q?",
      text: LONG,
      vault: vaultWith(),
      fetch: server.fetch,
    });
    expect(outcome).toMatchObject({ ok: false, calls: 0, profileId: null });
    expect(server.calls).toHaveLength(0);
  });
});

describe("a key never leaves the vault", () => {
  const PLAIN = "plainkey-NotAKnownPrefix-1234567890";
  const PREFIXED = "sk-live-ABCDEFGH1234567890";

  /** Everything the app could write somewhere: events, export, the IndexedDB records, the config. */
  async function everything(record: SessionRecord, vault: KeyVault): Promise<string> {
    const store = await openSessionStore(`leak-${Math.random()}`);
    await store.saveSession(record, vault.secrets());
    await store.saveConfig(record.config);
    const saved = await store.getSession(record.sid);
    const listed = await store.listSessions();
    const config = await store.loadConfig();
    store.close();
    const scrubbed = redactRecord(record, vault.secrets());
    return JSON.stringify([saved, listed, config, scrubbed, exportNdjson(scrubbed.events, vault.secrets())]);
  }

  it("not in events, exports, saved sessions or the saved config, even if a model echoes it", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const { record } = await run(
      {
        answer: (n) => `Answer ${n}. My notes: ${PLAIN} and ${PREFIXED}. ${LONG}`,
        referee: () => SHORT,
      },
      configFor(),
      vault,
    );
    // runSession hands back a scrubbed record: nothing raw reaches the result screen.
    expect(JSON.stringify(record.events)).not.toContain(PLAIN);
    const dump = await everything(record, vault);
    expect(dump).not.toContain(PLAIN);
    expect(dump).not.toContain(PREFIXED);
    expect(dump).toContain("[REDACTED]");
    expect(JSON.stringify(record.config)).not.toContain(PLAIN);
  });

  it("not in an error: a provider that echoes the key in its failure body", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const { record } = await run(
      { override: () => ({ status: 500, text: `upstream saw ${PLAIN} / ${PREFIXED}` }) },
      configFor(),
      vault,
    );
    expect(record.status).toBe("failed");
    const raw = JSON.stringify(record.events);
    expect(raw).not.toContain(PLAIN);
    expect(raw).not.toContain(PREFIXED);
    const dump = await everything(record, vault);
    expect(dump).not.toContain(PLAIN);
    expect(dump).not.toContain(PREFIXED);
  });

  it("not in a live event, a failed call or the record, whatever the provider echoes (§8.4)", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const live: CouncilEvent[] = [];
    const progress: LiveEvent[] = [];
    let n = 0;
    const server = createCouncilServer({
      answer: () => `echo ${PLAIN} ${PREFIXED}`,
      // The first answer call fails with the key in its body; the retry then succeeds and the
      // run goes on, so both a call.failed and model text that echoes the key go through.
      override: () => (n++ === 0 ? { status: 500, text: `upstream saw ${PLAIN}` } : undefined),
    });
    const record = await runSession({
      config: configFor(),
      question: "Q?",
      vault,
      fetch: server.fetch,
      seed: 5,
      onEvent: (event) => live.push(event),
      onProgress: (event) => progress.push(event),
      retryDelayMs: 0,
    });
    expect(progress.some((event) => event.type === "call.failed")).toBe(true);
    expect(progress.some((event) => event.type === "answer.submitted")).toBe(true);
    expect(types(live, "call.failed").length).toBeGreaterThan(0);
    expect(types(live, "answer.submitted").length).toBeGreaterThan(0);
    for (const dump of [JSON.stringify(live), JSON.stringify(progress), JSON.stringify(record)]) {
      expect(dump).not.toContain(PLAIN);
      expect(dump).not.toContain(PREFIXED);
      expect(dump).toContain("[REDACTED]");
    }
  });

  it("not in a 401 body, and not in the question the user typed", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const server = createCouncilServer({
      answer: () => "x",
      override: () => ({ status: 401, text: `bad key ${PLAIN}` }),
    });
    const record = await runSession({
      config: configFor(),
      question: `Is ${PLAIN} safe to paste?`,
      vault,
      fetch: server.fetch,
      retryDelayMs: 0,
    });
    const dump = await everything(record, vault);
    expect(dump).not.toContain(PLAIN);
    expect(dump).toContain("rejected the API key");
  });

  it("not in the prompts the providers receive other than the auth header", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const { server } = await run({}, configFor(), vault);
    for (const call of server.calls) {
      expect(JSON.stringify(call.body)).not.toContain(PLAIN);
      expect(call.url).not.toContain(PLAIN);
    }
    expect(server.calls.some((call) => call.headers.authorization === `Bearer ${PLAIN}`)).toBe(true);
  });

  it("lazy summaries are scrubbed on the way to disk too", async () => {
    const vault = vaultWith(PLAIN, PREFIXED);
    const { record } = await run({}, configFor(), vault);
    record.lazy = {
      "1": { ok: true, text: `summary with ${PLAIN}`, profileId: "referee" },
      "2": { ok: false, reason: `failed near ${PLAIN}` },
    };
    const dump = await everything(record, vault);
    expect(dump).not.toContain(PLAIN);
  });
});
