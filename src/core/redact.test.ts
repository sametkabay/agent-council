import { describe, expect, it } from "vitest";
import type { CouncilEvent } from "./types.ts";
import { createStreamRedactor, MAX_HELD_CHARS, redactEvent, redactText } from "./redact.ts";

describe("redactText: provider key shapes", () => {
  it("masks the key shapes of every provider the app can call, with no vault list at all", () => {
    const keys = [
      "sk-proj-abcdefghijklmnop",
      "sk-ant-api03-abcdefghij",
      "sk-or-v1-abcdefghijklmnop",
      "xai-abcdefghijklmnop",
      "gsk_abcdefghijklmnop1234",
      "AIzaSyabcdefghijklmnopqrstu",
      "Bearer abcdefghijklmnop",
    ];
    for (const key of keys) {
      const out = redactText(`error from provider: ${key} was rejected`);
      expect(out, key).toContain("[REDACTED]");
      expect(out, key).not.toContain(key.replace("Bearer ", ""));
    }
  });

  it("leaves ordinary words alone", () => {
    expect(redactText("gsk is a short word; so is ask-me")).toBe("gsk is a short word; so is ask-me");
  });
});

describe("createStreamRedactor", () => {
  const KEY = "sk-live-ABCDEFGH12345678";

  function run(chunks: string[], secrets: string[] = [KEY]): string[] {
    const guard = createStreamRedactor(secrets);
    return [...chunks.map((chunk) => guard.push(chunk)), guard.flush()];
  }

  it("passes ordinary text through, holding only the word still being written", () => {
    expect(run(["Hello ", "big wor", "ld. "])).toEqual(["Hello ", "big ", "world. ", ""]);
  });

  it("never releases half of a key, however the chunks cut it", () => {
    const text = `before ${KEY} after`;
    for (let cut = 1; cut < text.length; cut += 1) {
      const out = run([text.slice(0, cut), text.slice(cut)]);
      expect(out.join("")).toBe("before [REDACTED] after");
      for (const piece of out) expect(piece).not.toMatch(/sk-|ABCD/);
    }
  });

  it("holds a key back one character at a time", () => {
    const out = run([..."use sk-live-ABCDEFGH12345678 now"]);
    expect(out.join("")).toBe("use [REDACTED] now");
    for (const piece of out) expect(piece).not.toContain("sk-");
  });

  it("catches a key by its shape, with no secret list", () => {
    const out = run(["token sk-ant-api03-abcdef", "ghijkl-1234 ok"], []);
    expect(out.join("")).toBe("token [REDACTED] ok");
  });

  it("holds a Bearer header and a --api-key flag until their value is complete", () => {
    expect(run(["Authorization: Bearer ", "abcdefghijkl123 done"], []).join("")).toBe("Authorization: [REDACTED] done");
    expect(run(["run --api-key ", "abcdefgh123 now"], []).join("")).toBe("run --api-key [REDACTED] now");
    expect(run(["run --api-key=", "abcdefgh123 now"], []).join("")).toBe("run --api-key=[REDACTED] now");
    const early = run(["go Bear", "er ", "abcdefghijkl123 z"], []);
    expect(early.join("")).toBe("go [REDACTED] z");
  });

  it("holds back the start of a secret that contains characters a key shape does not", () => {
    const odd = "pass word:with spaces!";
    const out = run(["say pass wor", "d:with spaces! ok"], [odd]);
    expect(out.join("")).toBe("say [REDACTED] ok");
    expect(out[0]).toBe("say ");
  });

  it("does not stall on text with no breaks (a long run is released in the end)", () => {
    const run400 = "a".repeat(400);
    const guard = createStreamRedactor([KEY]);
    const first = guard.push(run400);
    expect(first.length).toBeGreaterThan(0);
    expect(first + guard.flush()).toBe(run400);
  });

  it("does not cut a whole secret that lies across the hold-back limit", () => {
    const long = `${"x".repeat(300)}`;
    const text = `${long}${KEY}${long}`;
    const guard = createStreamRedactor([KEY]);
    const out = guard.push(text) + guard.flush();
    expect(out).not.toContain("sk-live");
    expect(out).toContain("[REDACTED]");
  });

  it("keeps an open secret that never ends cheap, and shows none of it", () => {
    // A 64 KB token in 16-byte pieces: rescanning everything held on each piece was O(n²).
    const token = `eyJ${"A".repeat(32 * 1024)}.${"B".repeat(32 * 1024)}`;
    const guard = createStreamRedactor([]);
    const pieces: string[] = [guard.push("auth ")];
    const started = performance.now();
    for (let at = 0; at < token.length; at += 16) pieces.push(guard.push(token.slice(at, at + 16)));
    const elapsed = performance.now() - started;
    pieces.push(guard.push(" then plain text"), guard.flush());
    expect(elapsed).toBeLessThan(1000);
    const out = pieces.join("");
    expect(out).toBe("auth [REDACTED] then plain text");
    for (const piece of pieces) expect(piece).not.toMatch(/eyJ|AAAA|BBBB/);
  });

  it("drops the rest of an over-long run even when it ends inside a later piece", () => {
    const guard = createStreamRedactor([]);
    const head = guard.push(`x sk-${"k".repeat(MAX_HELD_CHARS + 10)}`);
    expect(head).toBe("x [REDACTED]");
    expect(guard.push("kkkk")).toBe("");
    expect(guard.push("kk tail") + guard.flush()).toBe(" tail");
  });

  function streamed(text: string, size: number, secrets: string[] = []): string[] {
    const guard = createStreamRedactor(secrets);
    const pieces: string[] = [];
    for (let at = 0; at < text.length; at += size) pieces.push(guard.push(text.slice(at, at + size)));
    pieces.push(guard.flush());
    return pieces;
  }

  it("does not let a token through when the limit is hit in the gap after Bearer or --api-key", () => {
    const token = "SECRETTOKENVALUE123456";
    const gap = " ".repeat(MAX_HELD_CHARS + 50);
    const cases = [`run --api-key${gap}${token} end`, `auth Bearer${gap}${token} end`, `auth Bearer\n${gap}${token} end`];
    for (const text of cases) {
      for (const size of [1, 7, 16]) {
        const out = streamed(text, size).join("");
        expect(out).not.toMatch(/SECRET|TOKEN|VALUE|123456/);
        expect(out).toMatch(/\[REDACTED\] end$/);
      }
    }
  });

  it("drops the value after a dropped run that ends with Bearer, --api-key or --token", () => {
    const run = "A".repeat(MAX_HELD_CHARS + 50);
    const cases = [
      `--api-key=${run}Bearer TOPSECRETVALUE123 after`,
      `sk-${run}.Bearer TOPSECRETVALUE123 after`,
      `sk-${run}.--api-key TOPSECRETVALUE123 after`,
      `sk-${run}.x--token TOPSECRETVALUE123 after`,
      `sk-${run}.Bearer\n\n  TOPSECRETVALUE123 after`,
    ];
    for (const vault of [[], ["vault secret with spaces 123"]]) {
      for (const text of cases) {
        for (const size of [1, 7, 16, 4096]) {
          // Small pieces only around the end of the run, where the prefix, the gap and the token arrive.
          const head = size === 4096 ? "" : text.slice(0, MAX_HELD_CHARS + 30);
          const guard = createStreamRedactor(vault);
          const pieces = head === "" ? [] : [guard.push(head)];
          const tail = text.slice(head.length);
          for (let at = 0; at < tail.length; at += size) pieces.push(guard.push(tail.slice(at, at + size)));
          pieces.push(guard.flush());
          for (const piece of pieces) expect(piece).not.toMatch(/TOP|SECRET|VALUE123/);
          expect(pieces.join("")).toMatch(/ after$/);
        }
      }
    }
  });

  it("drops the rest of a vault secret with a space that starts inside a dropped run", () => {
    const vault = "abc defSECRETTOKENVALUE123456";
    const text = `x sk-${"k".repeat(MAX_HELD_CHARS + 20)}${vault} ok`;
    for (const size of [1, 7, 16, 4096]) {
      const out = streamed(text, size, [vault]).join("");
      expect(out).not.toMatch(/def|SECRET|123456/);
      expect(out).toMatch(/^x (\[REDACTED\])+ ok$/);
    }
  });

  it("drops a vault secret that is still arriving when the stream ends after a dropped run", () => {
    const vault = "abc defSECRETTOKENVALUE123456";
    const out = streamed(`x sk-${"k".repeat(MAX_HELD_CHARS + 20)}abc defSECR`, 3, [vault]).join("");
    expect(out).toBe("x [REDACTED]");
  });

  it("shows text after a dropped run that only looks like the start of a vault secret", () => {
    const vault = "abc defSECRETTOKENVALUE123456";
    const out = streamed(`x sk-${"k".repeat(MAX_HELD_CHARS + 20)}abc dog ok`, 5, [vault]).join("");
    expect(out).toBe("x [REDACTED] dog ok");
  });

  it("holds an open secret just under the limit and redacts it as usual", () => {
    const body = "k".repeat(MAX_HELD_CHARS - 10);
    const out = run([`x sk-${body}`, " ok"], []);
    expect(out.join("")).toBe("x [REDACTED] ok");
  });

  it("scrubs the home directory too, across a boundary", () => {
    const before = process.env.HOME;
    process.env.HOME = "/Users/someone";
    try {
      const out = run(["see /Users/some", "one/project ok"], []);
      expect(out.join("")).toBe("see ~/project ok");
    } finally {
      if (before === undefined) delete process.env.HOME;
      else process.env.HOME = before;
    }
  });

  /** Every chunk size from 1 to 40: the text is released as one unit per size, nothing raw leaks. */
  function everyChunkSize(text: string, secrets: string[], forbidden: RegExp, expected: string): void {
    for (let size = 1; size <= 40; size += 1) {
      const chunks: string[] = [];
      for (let at = 0; at < text.length; at += size) chunks.push(text.slice(at, at + size));
      const out = run(chunks, secrets);
      expect(out.join(""), `chunk size ${size}`).toBe(expected);
      for (const piece of out) expect(piece, `chunk size ${size}`).not.toMatch(forbidden);
    }
  }

  it("masks a JWT longer than the hold-back limit at every chunk size", () => {
    const header = `eyJ${"h".repeat(37)}`;
    const payload = "p".repeat(400);
    const signature = "s".repeat(50);
    const jwt = `${header}.${payload}.${signature}`;
    expect(jwt.length).toBeGreaterThan(256);
    everyChunkSize(`token ${jwt} done`, [], /eyJ|hhhh|pppp|ssss/, "token [REDACTED] done");
    everyChunkSize(`${jwt}`, [], /eyJ|hhhh|pppp|ssss/, "[REDACTED]");
  });

  it("masks a long key with a known prefix, and a long Bearer token, at every chunk size", () => {
    const anthropic = `sk-ant-api03-${"A1b2".repeat(100)}`;
    everyChunkSize(`use ${anthropic} ok`, [], /sk-|A1b2/, "use [REDACTED] ok");
    const bearer = `Bearer ${"Zy9x".repeat(100)}`;
    everyChunkSize(`Authorization: ${bearer} ok`, [], /Zy9x|Bearer/, "Authorization: [REDACTED] ok");
  });

  it("masks a --api-key / --token value that contains punctuation, at every chunk size", () => {
    everyChunkSize("run --api-key abc!defghij now", [], /abc|defg|ghij/, "run --api-key [REDACTED] now");
    everyChunkSize("run --token=ab,cd:ef/gh.ij;kl now", [], /ab,|cd:|ef\/|gh\.|ij;|kl/, "run --token=[REDACTED] now");
    everyChunkSize("run --api-key a!b@c#d$e%f^g&h now", [], /a!b|c#d|e%f|g&h/, "run --api-key [REDACTED] now");
  });

  it("still lets ordinary words through while a prefix lookalike is only a word", () => {
    const out = run(["the task-list and a risk-free --tokens list arrive. ", "ok "], []);
    expect(out.join("")).toBe("the task-list and a risk-free --tokens list arrive. ok ");
    expect(out[0]).toBe("the task-list and a risk-free --tokens list arrive. ");
  });

  it("ignores secrets that are too short to be told apart from words", () => {
    expect(run(["a sk b"], ["sk"]).join("")).toBe("a sk b");
  });
});

describe("redactEvent: the partial reply of a call cut short", () => {
  it("masks a provider key and a literal secret inside partialText and partialReasoning", () => {
    const event = {
      v: 1,
      sid: "01TEST",
      seq: 4,
      ts: 1,
      t: 40,
      type: "call.failed",
      cls: "core",
      lvl: "error",
      round: 1,
      phase: "answer",
      seat: 0,
      call: "answer.1.0",
      att: 1,
      parent: 2,
      data: {
        class: "error",
        message: "Cancelled",
        latencyMs: 12,
        partialText: "use sk-ant-api03-AbCdEf_1234567890 or LITERALKEY12345 here",
        partialReasoning: "weighing LITERALKEY12345",
      },
    } as CouncilEvent;
    const clean = redactEvent(event, ["LITERALKEY12345"]);
    const text = JSON.stringify(clean);
    expect(text).not.toContain("sk-ant-api03");
    expect(text).not.toContain("LITERALKEY12345");
    expect(clean.data.partialText).toBe("use [REDACTED] or [REDACTED] here");
    expect(clean.data.partialReasoning).toBe("weighing [REDACTED]");
    expect(clean.data.message).toBe("Cancelled");
    expect(event.data.partialText).toContain("sk-ant-api03");
  });
});
