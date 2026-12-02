import { describe, expect, it } from "vitest";
import { buildUpdatePrompt, updateCutsLiveSession } from "./updatePrompt.ts";

const copy = {
  pwaUpdateTitle: "A new version is ready",
  pwaUpdateBody: "Reload to use the new build.",
  pwaUpdateBodyLive: "Reload will end the council session.",
  pwaUpdateReload: "Reload",
  pwaUpdateLater: "Later",
} as const;

const t = (key: keyof typeof copy) => copy[key];

describe("update prompt", () => {
  it("warns that a live session will be cut, and stays quiet when idle", () => {
    expect(updateCutsLiveSession(true)).toBe(true);
    expect(updateCutsLiveSession(false)).toBe(false);
    expect(buildUpdatePrompt(false, t).body).toBe(copy.pwaUpdateBody);
    expect(buildUpdatePrompt(true, t).body).toBe(copy.pwaUpdateBodyLive);
    expect(buildUpdatePrompt(true, t).title).toBe(copy.pwaUpdateTitle);
  });
});
