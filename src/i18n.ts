import { composerEn, composerTr } from "./i18nComposer";
import { historyEn, historyTr } from "./i18nHistory";
import { homeEn, homeTr } from "./i18nHome";
import { inspectorEn, inspectorTr } from "./i18nInspector";
import { modelsEn, modelsTr } from "./i18nModels";
import { shellEn, shellTr } from "./i18nShell";
import { readerEn, readerTr } from "./i18nReader";
import { resultEn, resultTr } from "./i18nResult";
import { stageEn, stageTr } from "./i18nStage";

export type Locale = "en" | "tr";

const en = {
  title: "Agent Council",
  hall: "The council's round table.",
  inspector: "Inspector",

  navNew: "New session",
  navHistory: "History",

  setup: "Session setup",
  lead: "Agents answer in parallel, score everyone except themselves, then accept or reject critiques and revise.",
  question: "Question",
  questionPlaceholder: "What should the council decide?",
  agentCount: "Agents (2–6)",
  roundCount: "Rounds (2–4)",
  seat: "Seat {n}",
  provider: "Provider",
  providerPick: "Choose a provider",
  model: "Model",
  modelPlaceholder: "Type a model id",
  referee: "Referee model",
  refereeHelp:
    "Required. The referee only shortens a long winning answer; it never scores or changes the ranking. No model is preselected or suggested.",
  refereePick: "Choose…",
  refereeNone: "No referee (never shorten)",
  refereeModel: "Use a model",
  keys: "API keys",
  keysHelp:
    "Keys stay in this browser tab (sessionStorage) and go straight to the provider. Closing a standalone app window clears them the same way closing a tab does. They are never logged, saved in a session or exported.",
  keyFor: "{provider} key",
  keyRemember: "Remember on this device",
  keyRememberWarning:
    "Stored as plain text in this browser (localStorage). Anyone using this browser profile can read it. Leave it off on a shared computer.",
  keySessionOnlyHint:
    "Not remembered: the key is cleared when this tab or standalone app window closes.",
  keyForget: "Forget",
  keySet: "Key set",
  start: "Start session",
  running: "Council in session…",
  runningDetail: "Round {round} · {phase} · {calls} model calls",
  cost: "This makes about {n} model calls with your keys.",
  costReferee: "Plus one summary call if the winner is long.",
  tooFew: "A council needs at least two agents.",

  issueRefereeUnset: "Choose a referee model, or choose “no referee”.",
  issueRefereeProvider: "Pick a provider for the referee.",
  issueRefereeModel: "Type a model id for the referee.",
  issueSeatProvider: "Seat {n}: pick a provider.",
  issueSeatModel: "Seat {n}: type a model id.",
  issueKeyMissing: "Add an API key for {provider}.",

  phase_answer: "answering",
  phase_revise: "revising",
  phase_critique: "scoring",
  phase_score: "tallying",
  phase_referee: "referee",
  phase_idle: "starting",

  result: "Result",
  winner: "Winning answer",
  why: "Why it won",
  median: "median {n}",
  borda: "Borda {n}",
  aiSummary: "AI summary",
  aiSummaryHint: "Written by the referee model, not by the council.",
  summaryNotUsed: "Summary not used",
  summaryNotUsedBody: "The shortened version did not pass the fidelity checks, so the full text is shown.",
  noReferee: "No referee",
  noRefereeBody: "No referee model was chosen, so long answers are not shortened.",
  fullText: "Full text, not shortened",
  otherAnswers: "Other answers",
  otherRank: "#{rank} · seat {seat}",
  summarize: "Summarize with the referee",
  summarizing: "Summarizing…",
  summaryFailed: "Summary not used",
  failedTitle: "The session did not finish",
  newSession: "Start another session",
  back: "Back",

  storageError: "Saving to this browser failed. The result is still shown.",
  loading: "Loading…",

  hallMembers: "Council members",
  hallStage: "Council hall",
  hallReferee: "Referee",
  hallRefereeChip: "Referee · {model}",
  hallNoReferee: "No referee",
  hallRefereeUnset: "Referee not chosen",
  hallRefereeWriting: "Referee is shortening the answer…",
  hallKind_answer: "Answer",
  hallKind_critique: "Critique",
  hallKind_revision: "Revision",
  hallRound: "Round {round}/{rounds}",
  hallRoundNext: "Council moves to round {round}",
  hallSeatLabel: "Seat {n}, {glyph} {name}, {state}",
  hallShuffled: "shuffled",
  hallSkip: "Skip animation",
  hallSide: "Progress",
  hallCalls: "{n} model calls",
  hallBoard: "Standing",
  hallCardEmpty: "No answer yet.",
  hallDecisions: "✓ {accept} · ≈ {partial} · ✕ {reject}",
  hallNote_writing: "Round {round}: the council is writing",
  hallNote_revising: "Round {round}: the council is revising",
  hallNote_reading: "The council moved on to scoring",
  hallNote_phaseDone: "Phase finished",
  hallNote_scores: "Scores for round {round} are in",
  hallNote_referee: "Referee summary is ready",
  hallNote_refereeFailed: "Referee summary was not used",
  hallNote_winner: "Winner: {name}, median {median}",
  hallNote_seatFailed: "{name} failed",
  hallNote_seatError: "{name}: error, {reason}",
  hallNote_seatErrorPlain: "{name}: error",
  hallNote_sessionFailed: "The council did not finish",
  ...inspectorEn,
  ...stageEn,
  ...readerEn,
  ...resultEn,
  ...shellEn,
  ...homeEn,
  ...modelsEn,
  ...composerEn,
  ...historyEn,
} as const;

export type MessageKey = keyof typeof en;
type Messages = Record<MessageKey, string>;

const tr: Messages = {
  title: "Ajan Kurulu",
  hall: "Kurulun yuvarlak masası.",
  inspector: "Denetçi",

  navNew: "Yeni oturum",
  navHistory: "Geçmiş",

  setup: "Oturum kurulumu",
  lead: "Ajanlar paralel cevap yazar, kendileri dışında herkesi puanlar, sonra eleştiriyi kabul veya ret edip cevaplarını düzeltir.",
  question: "Soru",
  questionPlaceholder: "Kurul neye karar versin?",
  agentCount: "Ajan (2–6)",
  roundCount: "Tur (2–4)",
  seat: "Koltuk {n}",
  provider: "Sağlayıcı",
  providerPick: "Sağlayıcı seç",
  model: "Model",
  modelPlaceholder: "Model kimliğini yaz",
  referee: "Hakem modeli",
  refereeHelp:
    "Zorunlu. Hakem yalnız uzun kazanan cevabı kısaltır; puan vermez, sıralamayı değiştirmez. Hiçbir model önceden seçilmez ya da önerilmez.",
  refereePick: "Seç…",
  refereeNone: "Hakem yok (hiç kısaltma)",
  refereeModel: "Bir model kullan",
  keys: "API anahtarları",
  keysHelp:
    "Anahtarlar bu tarayıcı sekmesinde (sessionStorage) kalır ve doğrudan sağlayıcıya gider. Tek başına uygulama penceresini kapatmak, sekmeyi kapatmak gibi onları siler. Günlüğe yazılmaz, oturumla saklanmaz, dışa aktarılmaz.",
  keyFor: "{provider} anahtarı",
  keyRemember: "Bu cihazda hatırla",
  keyRememberWarning:
    "Bu tarayıcıda düz metin olarak saklanır (localStorage). Bu tarayıcı profilini kullanan herkes okuyabilir. Ortak bilgisayarda kapalı tut.",
  keySessionOnlyHint:
    "Hatırlanmıyor: bu sekme veya tek başına uygulama penceresi kapanınca anahtar silinir.",
  keyForget: "Unut",
  keySet: "Anahtar kayıtlı",
  start: "Oturumu başlat",
  running: "Kurul toplantıda…",
  runningDetail: "Tur {round} · {phase} · {calls} model çağrısı",
  cost: "Bu, anahtarlarınla yaklaşık {n} model çağrısı yapar.",
  costReferee: "Kazanan uzunsa bir özet çağrısı daha.",
  tooFew: "Bir kurul en az iki ajan ister.",

  issueRefereeUnset: "Bir hakem modeli seç ya da “hakem yok” de.",
  issueRefereeProvider: "Hakem için bir sağlayıcı seç.",
  issueRefereeModel: "Hakem için bir model kimliği yaz.",
  issueSeatProvider: "Koltuk {n}: sağlayıcı seç.",
  issueSeatModel: "Koltuk {n}: model kimliği yaz.",
  issueKeyMissing: "{provider} için API anahtarı ekle.",

  phase_answer: "cevap yazıyor",
  phase_revise: "düzeltiyor",
  phase_critique: "puanlıyor",
  phase_score: "sayıyor",
  phase_referee: "hakem",
  phase_idle: "başlıyor",

  result: "Sonuç",
  winner: "Kazanan cevap",
  why: "Neden kazandı",
  median: "medyan {n}",
  borda: "Borda {n}",
  aiSummary: "AI özet",
  aiSummaryHint: "Kurul değil, hakem model yazdı.",
  summaryNotUsed: "Kısaltma kullanılmadı",
  summaryNotUsedBody: "Kısaltılmış sürüm sadakat kapılarından geçmedi, bu yüzden tam metin gösteriliyor.",
  noReferee: "Hakem yok",
  noRefereeBody: "Hakem modeli seçilmedi, bu yüzden uzun cevaplar kısaltılmıyor.",
  fullText: "Tam metin, kısaltılmamış",
  otherAnswers: "Diğer cevaplar",
  otherRank: "#{rank} · koltuk {seat}",
  summarize: "Hakemle özetle",
  summarizing: "Özetleniyor…",
  summaryFailed: "Kısaltma kullanılmadı",
  failedTitle: "Oturum tamamlanamadı",
  newSession: "Yeni oturum başlat",
  back: "Geri",

  storageError: "Bu tarayıcıya kayıt başarısız oldu. Sonuç yine de gösteriliyor.",
  loading: "Yükleniyor…",

  hallMembers: "Kurul üyeleri",
  hallStage: "Kurul salonu",
  hallReferee: "Hakem",
  hallRefereeChip: "Hakem · {model}",
  hallNoReferee: "Hakem yok",
  hallRefereeUnset: "Hakem seçilmedi",
  hallRefereeWriting: "Hakem özeti hazırlanıyor…",
  hallKind_answer: "Cevap",
  hallKind_critique: "Eleştiri",
  hallKind_revision: "Revizyon",
  hallRound: "Tur {round}/{rounds}",
  hallRoundNext: "Kurul {round}. tura geçiyor",
  hallSeatLabel: "Koltuk {n}, {glyph} {name}, {state}",
  hallShuffled: "karıştırıldı",
  hallSkip: "Animasyonu atla",
  hallSide: "İlerleme",
  hallCalls: "{n} model çağrısı",
  hallBoard: "Sıralama",
  hallCardEmpty: "Henüz cevap yok.",
  hallDecisions: "✓ {accept} · ≈ {partial} · ✕ {reject}",
  hallNote_writing: "Tur {round}: kurul yazıyor",
  hallNote_revising: "Tur {round}: kurul düzeltiyor",
  hallNote_reading: "Kurul puanlamaya geçti",
  hallNote_phaseDone: "Faz bitti",
  hallNote_scores: "Tur {round} puanları geldi",
  hallNote_referee: "Hakem özeti hazır",
  hallNote_refereeFailed: "Hakem özeti kullanılmadı",
  hallNote_winner: "Kazanan: {name}, medyan {median}",
  hallNote_seatFailed: "{name} hata verdi",
  hallNote_seatError: "{name}: hata, {reason}",
  hallNote_seatErrorPlain: "{name}: hata",
  hallNote_sessionFailed: "Kurul tamamlanamadı",
  ...inspectorTr,
  ...stageTr,
  ...readerTr,
  ...resultTr,
  ...shellTr,
  ...homeTr,
  ...modelsTr,
  ...composerTr,
  ...historyTr,
};

export const messages: Record<Locale, Messages> = { en, tr };

/** `format("Seat {n}", { n: 2 })` → "Seat 2". Unknown names stay as written. */
export function format(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  return format(messages[locale][key], vars);
}
