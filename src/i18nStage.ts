/*
 * Strings of the seat and call status vocabulary (ui-ux-v3 §3.4, WP1). One word per state, the same
 * in the seat chip, the inspector's call list and the screen-reader announcements.
 * English and Turkish side by side; `i18n.test.ts` checks both have the same keys and placeholders.
 */
export const stageEn = {
  status_waiting: "Waiting",
  status_thinking: "Thinking",
  status_thinkingLong: "Still thinking · {s} s",
  status_writing: "Writing",
  status_reading: "Reading",
  status_done: "Done",
  status_failed: "Error",
  status_stopped: "Stopped",
  status_readProgress: "{k} of {m} read",
  hallState_retry: "Retrying · {n}",
} as const;

export const stageTr: Record<keyof typeof stageEn, string> = {
  status_waiting: "Bekliyor",
  status_thinking: "Düşünüyor",
  status_thinkingLong: "Uzun düşünüyor · {s} sn",
  status_writing: "Yazıyor",
  status_reading: "Okuyor",
  status_done: "Bitti",
  status_failed: "Hata",
  status_stopped: "Durduruldu",
  status_readProgress: "{k}/{m} okudu",
  hallState_retry: "Yeniden deneniyor · {n}",
};
