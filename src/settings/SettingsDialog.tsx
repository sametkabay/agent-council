import { Cpu, Database, Info, SlidersHorizontal } from "lucide-react";
import type { MessageKey } from "@/i18n";
import type { Prefs } from "@/prefs";
import { Dialog } from "@/ui/Dialog.tsx";
import { EmptyState } from "@/ui/EmptyState.tsx";
import { isSettingsTab, type SettingsTab } from "@/ui/route.ts";
import { Tabs, type TabItem } from "@/ui/Tabs.tsx";
import { useMediaQuery } from "@/ui/useMediaQuery.ts";
import { GeneralTab } from "./GeneralTab.tsx";

/** The rail sits at the side from 1024 px; below that the tabs run along the top. */
export const RAIL_QUERY = "(min-width: 1024px)";

/**
 * Settings (ui-ux-v2 §4.1): a native dialog with four tabs. Only General exists in this release;
 * Models, Data and About arrive in later packages and show a placeholder.
 */
export function SettingsDialog({
  t,
  open,
  tab,
  onTab,
  onClose,
  prefs,
  onPrefs,
}: {
  t: (key: MessageKey) => string;
  open: boolean;
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
}) {
  const rail = useMediaQuery(RAIL_QUERY);
  const tabs: readonly TabItem[] = [
    { id: "general", label: t("tabGeneral"), icon: <SlidersHorizontal size={18} strokeWidth={1.75} /> },
    { id: "models", label: t("tabModels"), icon: <Cpu size={18} strokeWidth={1.75} /> },
    { id: "data", label: t("tabData"), icon: <Database size={18} strokeWidth={1.75} /> },
    { id: "about", label: t("tabAbout"), icon: <Info size={18} strokeWidth={1.75} /> },
  ];
  return (
    <Dialog open={open} onClose={onClose} title={t("settings")} closeLabel={t("settingsClose")} size="lg" sheetOnPhone flush className="settings">
      <Tabs
        tabs={tabs}
        selected={tab}
        onSelect={(id) => {
          if (isSettingsTab(id)) onTab(id);
        }}
        label={t("settingsTabs")}
        orientation={rail ? "vertical" : "horizontal"}
      >
        {(id) =>
          id === "general" ? (
            <GeneralTab t={t} prefs={prefs} onChange={onPrefs} />
          ) : (
            <EmptyState icon={<Info size={24} strokeWidth={1.75} />} title={t("tabSoonTitle")} description={t("tabSoonText")} />
          )
        }
      </Tabs>
    </Dialog>
  );
}
