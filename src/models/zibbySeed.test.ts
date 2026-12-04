import { describe, expect, it } from "vitest";
import { createModelEntry } from "./types.ts";
import { sanitizeZibbyModels } from "./zibbySeed.ts";

describe("sanitizeZibbyModels", () => {
  it("remaps legacy model ids onto the catalog in place", () => {
    const legacy = createModelEntry(
      { label: "gemini-2.0-flash", provider: "gemini", model: "gemini-2.0-flash" },
      { now: 10, id: "m-legacy1" },
    );
    const [row] = sanitizeZibbyModels([legacy], 20);
    expect(row?.id).toBe("m-legacy1");
    expect(row?.model).toBe("gpt-5");
    expect(row?.provider).toBe("openai");
    expect(row?.label).toBe("GPT-5");
  });

  it("keeps a custom label and lastTest when remapping", () => {
    const legacy = {
      ...createModelEntry(
        { label: "My Gemini", provider: "gemini", model: "gemini-2.0-flash" },
        { now: 10, id: "m-legacy2" },
      ),
      lastTest: { ok: true, at: 5, ms: 12 },
    };
    const [row] = sanitizeZibbyModels([legacy], 20);
    expect(row?.label).toBe("My Gemini");
    expect(row?.model).toBe("gpt-5");
    expect(row?.lastTest).toEqual({ ok: true, at: 5, ms: 12 });
  });
});
