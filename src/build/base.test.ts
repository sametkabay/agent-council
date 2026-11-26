import { describe, expect, it } from "vitest";
import { resolveBase } from "../../vite.base.ts";

describe("build base", () => {
  it("is relative by default, so the static build runs from any folder or Pages path", () => {
    expect(resolveBase("build", undefined)).toBe("./");
    expect(resolveBase("build", "")).toBe("./");
    expect(resolveBase("build", "  ")).toBe("./");
    expect(resolveBase("build", "./")).toBe("./");
  });

  it("pins an absolute base when asked, with exactly one slash on each side", () => {
    expect(resolveBase("build", "/agent-council/")).toBe("/agent-council/");
    expect(resolveBase("build", "agent-council")).toBe("/agent-council/");
    expect(resolveBase("build", "//a/b//")).toBe("/a/b/");
  });

  it("serves from the root in development", () => {
    expect(resolveBase("serve", "/agent-council/")).toBe("/");
    expect(resolveBase("serve", undefined)).toBe("/");
  });
});
