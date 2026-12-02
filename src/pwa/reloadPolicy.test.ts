import { describe, expect, it } from "vitest";
import { decideApplyUpdate, decideControllingReload } from "./reloadPolicy.ts";

describe("reloadPolicy", () => {
  it("reloads only the tab that asked when the worker takes control", () => {
    expect(decideControllingReload(true)).toBe("reload");
    expect(decideControllingReload(false)).toBe("prompt");
  });

  it("reloads immediately when the new worker already controls this tab", () => {
    expect(decideApplyUpdate(true)).toBe("reload-now");
    expect(decideApplyUpdate(false)).toBe("skip-waiting");
  });
});
