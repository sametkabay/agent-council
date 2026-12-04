import { describe, expect, it } from "vitest";
import { format, messages, translate } from "./i18n.ts";

describe("i18n", () => {
  it("Turkish and English have exactly the same keys, none empty", () => {
    expect(Object.keys(messages.tr).sort()).toEqual(Object.keys(messages.en).sort());
    for (const locale of ["en", "tr"] as const) {
      for (const text of Object.values(messages[locale])) expect(text.trim()).not.toBe("");
    }
  });

  it("placeholders match across languages", () => {
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(messages.en) as Array<keyof typeof messages.en>) {
      expect(names(messages.tr[key]), key).toEqual(names(messages.en[key]));
    }
  });

  it("fills placeholders and leaves unknown ones", () => {
    expect(format("Seat {n} of {m}", { n: 2 })).toBe("Seat 2 of {m}");
    expect(translate("tr", "seat", { n: 3 })).toBe("Koltuk 3");
    expect(translate("en", "aiSummary")).toBe("AI summary");
    expect(translate("tr", "aiSummary")).toBe("AI özet");
  });

  it("states that the referee has no default, in both languages", () => {
    expect(messages.en.refereeHelp).toMatch(/No model is preselected/);
    expect(messages.tr.refereeHelp).toMatch(/önceden seçilmez/);
  });
});

describe("plain-text key warning", () => {
  it("is shown in both languages and names the storage it warns about", () => {
    expect(messages.en.keyRememberWarning).toMatch(/plain text/);
    expect(messages.tr.keyRememberWarning).toMatch(/düz metin/);
    for (const locale of ["en", "tr"] as const) expect(messages[locale].keyRememberWarning).toMatch(/localStorage/);
  });

  it("says unremembered keys die with a standalone window", () => {
    expect(messages.en.keySessionOnlyHint).toMatch(/standalone/i);
    expect(messages.tr.keySessionOnlyHint).toMatch(/tek başına/i);
  });

  it("About says Zibby holds keys and bills credits", () => {
    expect(messages.en.aboutKeys).toMatch(/Zibby/i);
    expect(messages.en.aboutKeys).toMatch(/credits/i);
    expect(messages.tr.aboutKeys).toMatch(/Zibby/i);
    expect(messages.tr.aboutKeys).toMatch(/kredi/i);
  });
});

describe("Turkish glossary (ui-ux-v3 §9 WP1, B27)", () => {
  it("does not leave the English words Replay, Log, Redakte, trace, Composer or endpoint in Turkish", () => {
    for (const [key, text] of Object.entries(messages.tr)) {
      expect(text, key).not.toMatch(/\bReplay\b|\bLog\b|Redakte|\btrace\b|\bComposer|\bendpoint/i);
    }
  });
});
