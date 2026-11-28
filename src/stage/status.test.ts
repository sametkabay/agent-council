import { describe, expect, it } from "vitest";
import { messages, translate } from "@/i18n";
import { THINK_LONG_MS } from "@/ui/motion";
import { statusText, thinkingSeconds, type StatusKey } from "./status";

const ALL: StatusKey[] = ["waiting", "thinking", "thinkingLong", "writing", "reading", "done", "failed", "stopped"];

describe("status vocabulary (ui-ux-v3 §3.4)", () => {
  it("names every state in Turkish and English, the words of the spec", () => {
    const tr = (status: StatusKey, vars?: Record<string, number>) => statusText(status, (key, v) => translate("tr", key, v), vars);
    const en = (status: StatusKey, vars?: Record<string, number>) => statusText(status, (key, v) => translate("en", key, v), vars);
    expect(ALL.map((s) => tr(s, { s: 45 }))).toEqual(["Bekliyor", "Düşünüyor", "Uzun düşünüyor · 45 sn", "Yazıyor", "Okuyor", "Bitti", "Hata", "Durduruldu"]);
    expect(ALL.map((s) => en(s, { s: 45 }))).toEqual(["Waiting", "Thinking", "Still thinking · 45 s", "Writing", "Reading", "Done", "Error", "Stopped"]);
  });

  it("is the only place the status words are defined: every state has a message in both languages", () => {
    for (const locale of ["en", "tr"] as const) {
      for (const key of ["status_waiting", "status_thinking", "status_thinkingLong", "status_writing", "status_reading", "status_done", "status_failed", "status_stopped"] as const) {
        expect(messages[locale][key].trim(), `${locale} ${key}`).not.toBe("");
      }
    }
  });

  it("counts whole seconds for the long-thinking chip, never negative", () => {
    expect(thinkingSeconds(THINK_LONG_MS)).toBe(20);
    expect(thinkingSeconds(45_999)).toBe(45);
    expect(thinkingSeconds(-5)).toBe(0);
  });
});
