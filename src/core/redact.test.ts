import { describe, expect, it } from "vitest";
import { redactText } from "./redact.ts";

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
