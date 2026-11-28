/*
 * Strings of the v2 shell: top bar, Settings dialog and its General tab (UI v2, WP1).
 * English and Turkish side by side; `i18n.test.ts` checks both have the same keys and placeholders.
 */
export const shellEn = {
  navHome: "Agent Council, home",
  navBusy: "Session in progress",
  toastClose: "Dismiss",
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
} as const;

export const shellTr: Record<keyof typeof shellEn, string> = {
  navHome: "Ajan Kurulu, ana ekran",
  navBusy: "Oturum sürüyor",
  toastClose: "Kapat",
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
};
