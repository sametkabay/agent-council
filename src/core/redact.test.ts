import { describe, expect, it } from "vitest";
import { createStreamRedactor, redactText } from "./redact.ts";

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

  it("ignores secrets that are too short to be told apart from words", () => {
    expect(run(["a sk b"], ["sk"]).join("")).toBe("a sk b");
  });
});
