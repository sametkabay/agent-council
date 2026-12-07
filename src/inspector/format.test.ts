import { describe, expect, it } from "vitest";
import { LOCALES, translate } from "@/i18n";
import { sampleEvents } from "@/testing/sampleEvents";
import { eventSummary, formatClock, formatDuration, formatPercent, groupOf, LOG_GROUPS, phaseLabel, seatShort } from "./format";

const t = (locale: "en" | "tr") => (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(locale, key, vars);

describe("format", () => {
  it("writes durations by size and by locale, and a missing value as a dash", () => {
    expect(formatDuration(820, "en")).toBe("820 ms");
    expect(formatDuration(1200, "en")).toBe("1.2 s");
    expect(formatDuration(1200, "tr")).toBe("1,2 sn");
    expect(formatDuration(null, "en")).toBe("—");
    // AGE-202: a time that rounds to nothing is never "0 ms".
    expect(formatDuration(0.4, "en")).toBe("<1 ms");
    expect(formatDuration(6, "en")).toBe("6 ms");
    expect(formatDuration(999.6, "en")).toBe("1 s");
    expect(formatClock(37_412)).toBe("0:37.412");
    expect(formatClock(61_005)).toBe("1:01.005");
    expect(formatPercent(0.1234, "tr")).toBe("12%");
  });

  it("writes a second with the language's own separator and unit, in every language", () => {
    const sep = { en: ".", tr: ",", es: ",", zh: ".", pt: ",", fr: ",", de: ",", ja: ".", ko: ".", ru: "," } as const;
    for (const locale of LOCALES) {
      const text = formatDuration(1200, locale);
      expect(text, locale).toBe(`1${sep[locale]}2 ${translate(locale, "unitSeconds")}`);
      expect(formatDuration(820, locale), locale).toBe("820 ms");
    }
    expect(formatDuration(1200, "ru")).toBe("1,2 с");
    expect(formatDuration(1200, "ja")).toBe("1.2 秒");
  });

  it("names seats and phases", () => {
    expect(seatShort(1, t("tr"))).toBe("K2");
    expect(seatShort(1, t("en"))).toBe("S2");
    expect(seatShort("hakem", t("en"))).toBe("H");
    expect(seatShort(null, t("en"))).toBe("—");
    expect(phaseLabel("critique", t("tr"))).toBe("Eleştiri");
    expect(phaseLabel(null, t("en"))).toBe("—");
  });

  it("gives every event of the sample recording a one-line summary", () => {
    for (const event of sampleEvents()) {
      const line = eventSummary(event, t("en"), "en");
      expect(line).not.toContain("\n");
      expect(line.length).toBeLessThan(200);
    }
    const events = sampleEvents();
    const created = events.find((event) => event.type === "session.created")!;
    expect(eventSummary(created, t("en"), "en")).toBe("N=3 · R=2 · seed 7");
    const failed = events.find((event) => event.type === "call.failed")!;
    expect(eventSummary(failed, t("en"), "en")).toContain("simulated provider timeout");
    const ranking = events.find((event) => event.type === "ranking.final")!;
    expect(eventSummary(ranking, t("en"), "en")).toBe("1. S3 8.5");
  });

  it("groups types for the filter", () => {
    expect(groupOf("call.failed")).toBe("call");
    expect(groupOf("parse.repair")).toBe("parse");
    expect(groupOf("scores.computed")).toBe("protocol");
    expect(groupOf("log")).toBe("log");
    expect(groupOf("referee.summary.completed")).toBe("referee");
    expect(groupOf("control.paused")).toBe("control");
    expect(LOG_GROUPS).toContain("session");
  });
});
