import { describe, expect, it } from "vitest";
import { shortenModelName } from "./modelName";

describe("shortenModelName (ui-ux-v3 §2.2, B23)", () => {
  it("leaves a name that fits as it is", () => {
    expect(shortenModelName("gpt-5", 26)).toBe("gpt-5");
    expect(shortenModelName("evren/gpt-5", 26)).toBe("evren/gpt-5");
  });

  it("drops the provider prefix first, so the model name stays whole", () => {
    expect(shortenModelName("evren/qwen3.8-flash-next", 22)).toBe("qwen3.8-flash-next");
  });

  it("cuts the middle with an ellipsis only when the bare name is still too long", () => {
    const cut = shortenModelName("evren/qwen3.8-flash-next-preview-2026", 16);
    expect(cut).toHaveLength(16);
    expect(cut).toContain("…");
    expect(cut.startsWith("qwen")).toBe(true);
    expect(cut.endsWith("2026")).toBe(true);
  });

  it("on a narrow phone column the provider goes first, and the model name stays whole when it fits (AGE-196)", () => {
    expect(shortenModelName("evren/gemma-4-31b", 12)).toBe("gemma-4-31b");
    expect(shortenModelName("evren/deepseek-v4.1-flash", 16)).toBe("deepseek-…-flash");
    expect(shortenModelName("evren/deepseek-v4.1-flash", 16, 0.4)).toBe("deepse…4.1-flash");
    for (const name of ["evren/gemma-4-31b", "evren/qwen3.8-flash-next", "evren/deepseek-v4.1-flash"]) {
      expect(shortenModelName(name, 12).length).toBeLessThanOrEqual(12);
      expect(shortenModelName(name, 12).includes("evren")).toBe(false);
    }
  });

  it("keeps the requested length and never returns more than the maximum", () => {
    for (const max of [2, 5, 9, 20]) {
      expect(shortenModelName("provider/a-very-long-model-identifier-v3", max).length).toBeLessThanOrEqual(max);
    }
    expect(shortenModelName("abc/def", 1)).toBe("…");
  });
});
