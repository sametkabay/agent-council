import { describe, expect, it } from "vitest";
import { byLocale, DEFAULT_LOCALE, format, intlTag, isLocale, LANGUAGES, LOCALES, messages, translate, type Locale, type MessageKey } from "./index.ts";

const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const keysOf = (locale: Locale) => Object.keys(messages[locale]) as MessageKey[];
const others = LOCALES.filter((locale) => locale !== "en");

describe("language list", () => {
  it("has the ten languages in order, with their own names", () => {
    expect(LANGUAGES.map((language) => `${language.code} ${language.label}`)).toEqual([
      "en English",
      "tr Türkçe",
      "es Español",
      "zh 简体中文",
      "pt Português",
      "fr Français",
      "de Deutsch",
      "ja 日本語",
      "ko 한국어",
      "ru Русский",
    ]);
    expect(LANGUAGES.map((language) => language.englishName)).toEqual([
      "English", "Turkish", "Spanish", "Chinese", "Portuguese", "French", "German", "Japanese", "Korean", "Russian",
    ]);
  });

  it("derives the locale list, the check and the default from it", () => {
    expect([...LOCALES]).toEqual(LANGUAGES.map((language) => language.code));
    expect(DEFAULT_LOCALE).toBe("en");
    for (const locale of LOCALES) expect(isLocale(locale)).toBe(true);
    for (const value of ["EN", "en-US", "tr-TR", "", "xx", null, undefined, 3]) expect(isLocale(value)).toBe(false);
  });

  it("has a dictionary for every language and nothing else", () => {
    expect(Object.keys(messages).sort()).toEqual([...LOCALES].sort());
    expect(Object.keys(byLocale(() => 0)).sort()).toEqual([...LOCALES].sort());
  });

  it("gives every language a valid Intl tag", () => {
    for (const locale of LOCALES) {
      expect(() => new Intl.NumberFormat(intlTag(locale))).not.toThrow();
      expect(intlTag(locale).toLowerCase().startsWith(locale)).toBe(true);
    }
  });
});

describe("i18n", () => {
  it("every language has exactly the keys of English, none empty", () => {
    const english = keysOf("en").sort();
    expect(english.length).toBeGreaterThan(800);
    for (const locale of LOCALES) {
      expect(keysOf(locale).sort(), locale).toEqual(english);
      for (const [key, text] of Object.entries(messages[locale])) {
        expect(typeof text, `${locale}.${key}`).toBe("string");
        expect(text.trim(), `${locale}.${key}`).not.toBe("");
      }
    }
  });

  it("placeholders match English in every language", () => {
    for (const locale of others) {
      for (const key of keysOf("en")) {
        expect(names(messages[locale][key]), `${locale}.${key}`).toEqual(names(messages.en[key]));
      }
    }
  });

  it("leaves no English copy text in another language", () => {
    for (const locale of others) {
      const leftover = keysOf("en").filter((key) => {
        const text = messages.en[key];
        if (messages[locale][key] !== text) return false;
        if (!/[A-Za-z]/.test(text.replace(/\{\w+\}/g, ""))) return false;
        return !SHARED_WITH_ENGLISH[key]?.split(" ").includes(locale);
      });
      expect(leftover, `${locale} still holds English copy`).toEqual([]);
    }
  });

  it("every allowed identical value is still identical (the list does not rot)", () => {
    for (const [key, list] of Object.entries(SHARED_WITH_ENGLISH)) {
      for (const locale of list.split(" ") as Locale[]) {
        expect(messages[locale][key as MessageKey], `${locale}.${key}`).toBe(messages.en[key as MessageKey]);
      }
    }
  });

  it("fills placeholders and leaves unknown ones", () => {
    expect(format("Seat {n} of {m}", { n: 2 })).toBe("Seat 2 of {m}");
    expect(translate("tr", "seat", { n: 3 })).toBe("Koltuk 3");
    expect(translate("en", "aiSummary")).toBe("AI summary");
    expect(translate("tr", "aiSummary")).toBe("AI özet");
    for (const locale of LOCALES) expect(translate(locale, "seat", { n: 3 }), locale).toContain("3");
  });

  it("states that the referee has no default, in English and Turkish", () => {
    expect(messages.en.refereeHelp).toMatch(/No model is preselected/);
    expect(messages.tr.refereeHelp).toMatch(/önceden seçilmez/);
  });

  it("keeps the key and connection words complete: seat names, units, connection codes", () => {
    for (const locale of LOCALES) {
      const seatNames = [1, 2, 3, 4, 5, 6].map((n) => messages[locale][`agentName${n}` as MessageKey]);
      expect(new Set(seatNames).size, `${locale} seat names are distinct`).toBe(6);
      expect(messages[locale].unitSeconds.length, locale).toBeLessThanOrEqual(3);
    }
  });
});

/** Words that are the same in English and in the listed languages: a brand, a protocol, a loan word or a cognate. */
const SHARED_WITH_ENGLISH: Record<string, string> = {
  model: "tr",
  borda: "tr es zh pt fr de ja ko",
  insp_tab_json: "tr es zh pt fr de ja ko ru",
  insp_stderr: "tr es zh pt fr de ja ko ru",
  insp_sc_borda: "tr es zh pt fr de ja ko",
  log_col_seq: "tr es pt fr ja ko ru",
  result_failedStatus: "tr es pt fr de ko ru",
  provSub_anthropic: "tr es zh pt fr de ja ko ru",
  provSub_gemini: "tr es zh pt fr de ja ko ru",
  provSub_deepseek: "tr es zh pt fr de ja ko ru",
  provSub_xai: "tr es zh pt fr de ja ko ru",
  mdlBaseUrl: "tr ko ru",
  mdlAuthBearer: "tr es zh pt fr de ja ko ru",
  mdlAuthApiKey: "tr es zh pt fr de ja ko ru",
  mdlModel: "tr",
  stageVersion: "tr es zh pt fr de ja ko ru",
  title: "es zh pt fr de ja ko ru",
  inspector: "es",
  hallNote_seatError: "es",
  hallNote_seatErrorPlain: "es",
  insp_shell_inspector: "es",
  insp_tab_prompt: "es pt fr de",
  insp_m_tokens: "es pt de",
  log_level_info: "es pt fr",
  log_level_error: "es",
  log_levelShort_info: "es pt fr de ja ko ru",
  log_levelShort_error: "es pt fr de ja ko ru",
  log_group_control: "es",
  status_failed: "es",
  hallState_failed: "es",
  stage_errorCount_one: "es",
  result_duration: "es pt fr",
  result_durationShort: "es pt fr de",
  result_statsTokens: "es pt de",
  result_seatFailed: "es",
  tabGeneral: "es",
  provExperimental: "es pt",
  insToggle: "es",
  unitSeconds: "es pt fr de",
  agentName5: "es pt",
  rp_bannerHead: "pt",
  rp_toolbar: "pt",
  insp_tab_stream: "pt de",
  log_level_debug: "pt fr",
  log_levelShort_debug: "pt fr de ja ko ru",
  dataResetWord: "pt de ja",
  hsReplay: "pt",
  question: "fr",
  agentCount: "fr de",
  hallKind_critique: "fr",
  rp_pause: "fr de",
  insp_phase_critique: "fr",
  insp_seatShort: "fr ko",
  insp_selPhase: "fr de",
  insp_tab_scores: "fr",
  insp_sc_badges: "fr",
  insp_m_usage: "fr",
  log_type: "fr",
  log_col_type: "fr",
  log_group_session: "fr",
  log_group_phase: "fr de",
  log_typeCount: "fr",
  log_votes: "fr",
  stage_scoreLabel: "fr",
  run_question: "fr",
  reader_noteScore: "fr",
  result_podium: "fr de",
  result_statsSeat: "fr de",
  result_statsScore: "fr",
  dataSessions: "fr",
  aboutVersion: "fr de",
  cmpAgents: "fr de",
  stepCritique: "fr",
  hsCount: "fr",
  agentName4: "fr",
  insp_sc_median: "de",
  insp_m_adapter: "de",
  log_levelShort_warn: "de ja ko ru",
  log_group_parse: "de",
  log_group_log: "de",
  failedDetails: "de",
  stage_actionDetail: "de",
  themeSystem: "de",
  motionSystem: "de",
  mdlTestShort: "de",
  mdlTestConnectionShort: "de",
  runFailedDetails: "de",
};

describe("plain-text key warning", () => {
  it("is shown in English and Turkish and names the storage it warns about", () => {
    expect(messages.en.keyRememberWarning).toMatch(/plain text/);
    expect(messages.tr.keyRememberWarning).toMatch(/düz metin/);
  });

  it("names the storage in every language", () => {
    for (const locale of LOCALES) expect(messages[locale].keyRememberWarning, locale).toMatch(/localStorage/);
  });

  it("says unremembered keys die with a standalone window", () => {
    expect(messages.en.keySessionOnlyHint).toMatch(/standalone/i);
    expect(messages.tr.keySessionOnlyHint).toMatch(/tek başına/i);
    expect(messages.en.aboutKeys).toMatch(/standalone/i);
    expect(messages.tr.aboutKeys).toMatch(/tek başına/i);
  });
});

describe("Turkish glossary (ui-ux-v3 §9 WP1, B27)", () => {
  it("does not leave the English words Replay, Log, Redakte, trace, Composer or endpoint in Turkish", () => {
    for (const [key, text] of Object.entries(messages.tr)) {
      expect(text, key).not.toMatch(/\bReplay\b|\bLog\b|Redakte|\btrace\b|\bComposer|\bendpoint/i);
    }
  });
});
