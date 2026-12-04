import { describe, expect, it } from "vitest";
import { translate, type Locale } from "@/i18n";
import { failureLabel, failureReasonText, noteText } from "./hallText";
import { classifyFailure } from "./failureReason";

const tr = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("tr" as Locale, key, vars);
const en = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en" as Locale, key, vars);

describe("failure words on a seat (ui-ux-v4 §4.1)", () => {
  it("names the cause the message names, in both languages", () => {
    const missing = { kind: "model_not_found", status: 400 } as const;
    expect(failureLabel(missing, en)).toBe("Error · model not found");
    expect(failureLabel(missing, tr)).toBe("Hata · model bulunamadı");
    expect(failureLabel({ kind: "provider_error", status: 503 }, en)).toBe("Error · provider returned 503");
    expect(failureLabel({ kind: "provider_error", status: 503 }, tr)).toBe("Hata · sağlayıcı 503 döndü");
    expect(failureLabel({ kind: "timeout", status: null }, tr)).toBe("Hata · zaman aşımı");
    // A 400 that does not name the model is a rejected request, never a missing model (AGE-182).
    const rejected = classifyFailure("answer.1.0 failed: HTTP 400: max_tokens is too large");
    expect(failureLabel(rejected, en)).toBe("Error · request rejected");
    expect(failureLabel(rejected, tr)).toBe("Hata · istek reddedildi");
    expect(failureLabel({ kind: "network", status: null }, en)).toBe("Error · connection lost");
    expect(failureLabel({ kind: "insufficient_credits", status: 402 }, en)).toBe(
      "Error · not enough credits — open Credits (/credits)",
    );
    expect(failureLabel({ kind: "insufficient_credits", status: 402 }, tr)).toBe(
      "Hata · yetersiz kredi — Krediler (/credits) sayfasını aç",
    );
  });

  it("invents no cause: an unknown error is plain 'Error'", () => {
    expect(failureLabel({ kind: "other", status: null }, en)).toBe("Error");
    expect(failureLabel({ kind: "other", status: null }, tr)).toBe("Hata");
    expect(failureReasonText({ kind: "other", status: null }, en)).toBeNull();
    expect(failureReasonText({ kind: "other", status: 422 }, en)).toBe("provider returned 422");
  });

  it("reads the reason from the engine's own message", () => {
    const reason = classifyFailure("answer.1.2 failed: HTTP 503: upstream");
    expect(failureReasonText(reason, tr)).toBe("sağlayıcı 503 döndü");
  });

  it("announces the failed seat with its cause, in both languages", () => {
    const names = ["Ada", "Bo", "Cy"];
    const note = { id: 1, kind: "seatError" as const, seat: 2, failure: { kind: "model_not_found" as const, status: 400 } };
    expect(noteText(note, names, "en", en)).toBe("■ Cy: error, model not found");
    expect(noteText(note, names, "tr", tr)).toBe("■ Cy: hata, model bulunamadı");
    expect(noteText({ ...note, failure: { kind: "other", status: null } }, names, "tr", tr)).toBe("■ Cy: hata");
  });
});
