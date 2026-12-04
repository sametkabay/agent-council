/*
 * Strings of the v2 shell: top bar, Settings dialog and its General tab (UI v2, WP1).
 * English and Turkish side by side; `i18n.test.ts` checks both have the same keys and placeholders.
 */
export const shellEn = {
  navHome: "Agent Council, home",
  toastClose: "Dismiss",
  starCount: "stars",
  starHint: "Opens the repository in a new tab",
  credits: "Credits",
  creditsCount: "{count} cr",
  zibbyCapTitle: "Session spending cap reached",
  zibbyCapDetail: "Spent {spent} of {cap} credits this session.",
  zibbyCapBody: "Continue and allow more spend for this call?",
  zibbyCapConfirm: "Continue",
  settings: "Settings",
  settingsClose: "Close settings",
  settingsTabs: "Settings sections",
  tabGeneral: "General",
  tabModels: "Models",
  tabData: "Data",
  tabAbout: "About",

  genLanguage: "Language",
  genLanguageHelp: "Applies at once and is remembered on this device.",
  langTr: "Türkçe",
  langEn: "English",
  genTheme: "Theme",
  genThemeHelp: "System follows your device and switches with it.",
  themeLight: "Light",
  themeDark: "Dark",
  themeSystem: "System",
  genMotion: "Motion",
  genMotionHelp: "Reduce keeps the interface still even if your device does not ask for it.",
  motionSystem: "System",
  motionReduce: "Reduce",
  genShortcuts: "Keyboard shortcuts",
  genShortcutsHelp: "Single-key shortcuts. Shortcuts with Ctrl or ⌘ always work.",

  storageUnavailable: "This browser does not allow local storage. Models and history are lost when this tab closes.",

  storageBlocked:
    "Another Agent Council tab is open on an older version and is holding up the update of your saved data. Close that tab and this one finishes loading.",
  storageSuperseded:
    "A newer version of Agent Council opened in another tab. This tab can no longer save. Reload it to continue.",
  storageSupersededReload: "Reload",

  pwaOfflineTitle: "You are offline",
  pwaOfflineBody:
    "The app shell still works. History and saved settings stay available. A model call needs the network — Zibby’s AI proxy is not reachable offline.",
  pwaUpdateTitle: "A new version is ready",
  pwaUpdateBody: "Reload to use the new build. Old caches are cleared when you reload.",
  pwaUpdateBodyLive:
    "Reload to use the new build. Reloading will end the council session running in this window.",
  pwaUpdateReload: "Reload",
  pwaUpdateLater: "Later",

  chunkLoadTitle: "This screen failed to load",
  chunkLoadBody: "A part of the app is missing, often after an update. Reload to fetch the new build.",
  chunkLoadReload: "Reload",
} as const;

export const shellTr: Record<keyof typeof shellEn, string> = {
  navHome: "Ajan Kurulu, ana ekran",
  toastClose: "Kapat",
  starCount: "yıldız",
  starHint: "Depoyu yeni sekmede açar",
  credits: "Krediler",
  creditsCount: "{count} kr",
  zibbyCapTitle: "Oturum harcama limiti doldu",
  zibbyCapDetail: "Bu oturumda {cap} kredinin {spent} kadarı harcandı.",
  zibbyCapBody: "Devam edip bu çağrı için ek harcamaya izin verilsin mi?",
  zibbyCapConfirm: "Devam",
  settings: "Ayarlar",
  settingsClose: "Ayarları kapat",
  settingsTabs: "Ayar bölümleri",
  tabGeneral: "Genel",
  tabModels: "Modeller",
  tabData: "Veri",
  tabAbout: "Hakkında",

  genLanguage: "Dil",
  genLanguageHelp: "Hemen uygulanır ve bu cihazda hatırlanır.",
  langTr: "Türkçe",
  langEn: "English",
  genTheme: "Tema",
  genThemeHelp: "Sistem, cihazını izler ve onunla birlikte değişir.",
  themeLight: "Açık",
  themeDark: "Koyu",
  themeSystem: "Sistem",
  genMotion: "Hareket",
  genMotionHelp: "Azalt, cihazın istemese bile arayüzü durağan tutar.",
  motionSystem: "Sistem",
  motionReduce: "Azalt",
  genShortcuts: "Klavye kısayolları",
  genShortcutsHelp: "Tek tuşlu kısayollar. Ctrl veya ⌘ ile olanlar her zaman çalışır.",

  storageUnavailable: "Bu tarayıcı yerel kayda izin vermiyor. Modeller ve geçmiş bu sekme kapanınca kaybolur.",

  storageBlocked:
    "Başka bir Ajan Kurulu sekmesi eski sürümde açık ve kayıtlı verilerin güncellenmesini engelliyor. O sekmeyi kapat, bu sekme yüklenmeyi bitirir.",
  storageSuperseded:
    "Ajan Kurulu’nun yeni sürümü başka bir sekmede açıldı. Bu sekme artık kaydedemez. Devam etmek için yenile.",
  storageSupersededReload: "Yenile",

  pwaOfflineTitle: "Çevrimdışısın",
  pwaOfflineBody:
    "Kabuk hâlâ açılır. Geçmiş ve kayıtlı ayarlar durur. Model çağrısı ağ ister — Zibby AI vekili çevrimdışıyken ulaşılamaz.",
  pwaUpdateTitle: "Yeni sürüm hazır",
  pwaUpdateBody: "Yeni derlemeyi kullanmak için yenile. Yenileyince eski önbellekler temizlenir.",
  pwaUpdateBodyLive:
    "Yeni derlemeyi kullanmak için yenile. Yenilemek bu penceredeki kurul oturumunu keser.",
  pwaUpdateReload: "Yenile",
  pwaUpdateLater: "Sonra",

  chunkLoadTitle: "Bu ekran yüklenemedi",
  chunkLoadBody: "Uygulamanın bir parçası eksik; çoğu zaman bir güncellemeden sonra olur. Yeni derlemeyi almak için yenile.",
  chunkLoadReload: "Yeniden yükle",
};
