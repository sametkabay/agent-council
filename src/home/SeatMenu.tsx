import type { MessageKey } from "@/i18n";
import { ActionMenu, type ActionMenuItem } from "@/ui/ActionMenu.tsx";

type T = (key: MessageKey) => string;

/**
 * The quick actions of the seat row (ui-ux-v2 §5.3), behind a labelled ghost button next to the seat
 * count rather than an unnamed "…" (ui-ux-v3 §4.2, B28). Each is one deliberate click that fills or
 * empties several seats; none of them runs on its own.
 */
export function SeatMenu({
  t,
  canSame,
  canSpread,
  canClear,
  onSame,
  onSpread,
  onClear,
}: {
  t: T;
  canSame: boolean;
  canSpread: boolean;
  canClear: boolean;
  onSame: () => void;
  onSpread: () => void;
  onClear: () => void;
}) {
  const items: ActionMenuItem[] = [
    ...(canSame ? [{ label: t("cmpSame"), onSelect: onSame }] : []),
    ...(canSpread ? [{ label: t("cmpSpread"), onSelect: onSpread }] : []),
    { label: t("cmpClear"), onSelect: onClear, disabled: !canClear },
  ];
  return <ActionMenu label={t("cmpActions")} text={t("cmpActions")} items={items} className="seat-menu" />;
}
