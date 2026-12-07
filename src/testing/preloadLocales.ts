import { loadAllLocales } from "@/localeLoader";

// In the app only English is bundled and the other nine languages load on demand. Tests read any
// language straight away (`translate("tr", …)`), so every test file starts with all ten in memory.
await loadAllLocales();
