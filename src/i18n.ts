export type Locale = "en" | "tr";

const en = {
  eyebrow: "Open source · no hosted backend",
  title: "Agent Council",
  light: "Light",
  dark: "Dark",
  hall: "Round table — writing, passing papers, and reading arrive with the scene.",
  inspector: "Inspector",
  inspectorBody: "Call inspector, filtered event log, and step replay are scaffolded for the next milestone.",
  replay: "Replay",
  replayBody: "Demo recordings use agent-council/demo-session v1. A cheap-model fixture can replace the sample later.",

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
    "Keys stay in this browser tab (sessionStorage) and go straight to the provider. They are never logged, saved in a session or exported.",
  keyFor: "{provider} key",
  keyRemember: "Remember on this device",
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

  historyTitle: "Saved sessions",
  historyEmpty: "No saved sessions yet.",
  historyOpen: "Open",
  historyDelete: "Delete",
  historyFailed: "failed",
  historyWinner: "winner: seat {seat}",
  storageError: "Saving to this browser failed. The result is still shown.",
} as const;

export type MessageKey = keyof typeof en;
type Messages = Record<MessageKey, string>;

const tr: Messages = {
  eyebrow: "Açık kaynak · barındırılan backend yok",
  title: "Ajan Kurulu",
  light: "Aydınlık",
  dark: "Koyu",
  hall: "Yuvarlak masa — yazma, kâğıt uzatma ve okuma sahnede gelecek.",
  inspector: "Denetçi",
  inspectorBody: "Çağrı denetçisi, filtreli olay günlüğü ve adım adım oynatma sonraki kilometre taşı için iskelette.",
  replay: "Oynatma",
  replayBody: "Demo kayıtları agent-council/demo-session v1 kullanır. Ucuz model kaydı örneğin yerine sonra konabilir.",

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
    "Anahtarlar bu tarayıcı sekmesinde (sessionStorage) kalır ve doğrudan sağlayıcıya gider. Günlüğe yazılmaz, oturumla saklanmaz, dışa aktarılmaz.",
  keyFor: "{provider} anahtarı",
  keyRemember: "Bu cihazda hatırla",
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

  historyTitle: "Kayıtlı oturumlar",
  historyEmpty: "Henüz kayıtlı oturum yok.",
  historyOpen: "Aç",
  historyDelete: "Sil",
  historyFailed: "başarısız",
  historyWinner: "kazanan: koltuk {seat}",
  storageError: "Bu tarayıcıya kayıt başarısız oldu. Sonuç yine de gösteriliyor.",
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
