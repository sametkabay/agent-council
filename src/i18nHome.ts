/*
 * Strings of the home screen's ambient demo and the modes around it (UI v2, WP4).
 * English and Turkish side by side; `i18n.test.ts` checks both have the same keys and placeholders.
 */
export const homeEn = {
  homeStageLabel: "Demo: four agents think, write, read each other and revise their answers to a question.",
  homeWelcomeTitle: "Ask a question, let the council debate.",
  homeWelcomeBody: "Agents write in parallel, read each other and revise. Zibby holds the model keys and bills credits per call.",
  homeAddModel: "Add a model",
  homeHow: "How does it work?",
  homeHowTitle: "How it works",
  homeStep1: "Add a model in Settings.",
  homeStep2: "Write your question and pick a model for each seat.",
  homeStep3: "The council writes, scores each other and revises; the best answer wins.",
  homePause: "Pause the demo",
  homeCloseDemo: "Close the demo",
  navNewNeedsModel: "Add a model first",
  settingsNeedModel: "At least one model is needed for a session.",
  mdlAddedFirst: "Model added: {name}. You are ready to open a session.",
  mdlCreateSession: "Create a session",
} as const;

export const homeTr: Record<keyof typeof homeEn, string> = {
  homeStageLabel: "Demo: dört ajan bir soruyu düşünüyor, yazıyor, birbirini okuyor ve cevaplarını revize ediyor.",
  homeWelcomeTitle: "Bir soru sor, kurul tartışsın.",
  homeWelcomeBody: "Ajanlar paralel yazar, birbirini okur, revize eder. Model anahtarlarını Zibby tutar; çağrılar krediden düşülür.",
  homeAddModel: "Model ekle",
  homeHow: "Nasıl çalışır?",
  homeHowTitle: "Nasıl çalışır",
  homeStep1: "Ayarlar'dan model ekle.",
  homeStep2: "Soruyu yaz, koltuklara model seç.",
  homeStep3: "Kurul yazar, puanlar, revize eder; en iyi cevap kazanır.",
  homePause: "Demoyu duraklat",
  homeCloseDemo: "Demoyu kapat",
  navNewNeedsModel: "Önce bir model ekle",
  settingsNeedModel: "Oturum için en az bir model gerekli.",
  mdlAddedFirst: "Model eklendi: {name}. Oturum açmaya hazırsın.",
  mdlCreateSession: "Oturum oluştur",
};
