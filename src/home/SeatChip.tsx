import { ChevronDown } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { agentColor } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { shortenModelName } from "@/stage/modelName";
import type { MessageKey } from "@/i18n";
import type { ModelEntry } from "@/models/types";
import { cx } from "@/ui/cx.ts";
import { Popover } from "@/ui/Popover.tsx";
import type { KeyVault } from "@/vault/keyVault";
import { ModelListbox } from "./ModelListbox";
import { seatChipState } from "./seatChipState";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Characters of a model name a seat chip shows; the full name is in its `title` and its label. */
const SEAT_MODEL_MAX = 26;

/**
 * One seat in the composer: the agent's glyph and colour, "Seat 2", and the model sitting there.
 * The colour belongs to the seat, not to the model. It opens a list of the library; it never takes text.
 */
export function SeatChip({
  t,
  seat,
  modelId,
  models,
  vault,
  onSelect,
  onAdd,
}: {
  t: T;
  seat: number;
  modelId: string | null;
  models: readonly ModelEntry[];
  vault: KeyVault;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const state = seatChipState(modelId, models, vault);
  const model = models.find((entry) => entry.id === modelId);
  const name = t("seat", { n: seat + 1 });
  const value =
    state === "removed" ? t("cmpRemoved") : model ? model.label : t("cmpPick");
  const aria =
    model || state === "removed"
      ? t("cmpSeatAria", { n: seat + 1, model: value })
      : t("cmpSeatAriaEmpty", { n: seat + 1, pick: t("cmpPick") });
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t("cmpModelsFor", { n: seat + 1 })}
      trigger={
        <button
          type="button"
          id={`seat-chip-${seat}`}
          className={cx("seat-chip", `seat-chip--${state}`)}
          style={{ "--seat": agentColor(seat) } as CSSProperties}
          data-state={state}
          aria-label={aria}
        >
          <span className="seat-chip__glyph" aria-hidden="true">
            <GlyphIcon seat={seat} size={16} />
          </span>
          <span className="seat-chip__seat">{name}</span>
          {/* A real space between the two words: a name that must match the visible text (WCAG 2.5.3) reads "Seat 1 gpt-x". */}{" "}
          <span
            className="seat-chip__model"
            lang={model ? "en" : undefined}
            translate={model ? "no" : undefined}
            title={model ? value : undefined}
          >
            {model ? shortenModelName(value, SEAT_MODEL_MAX) : value}
          </span>
          {state === "nokey" ? <span className="seat-chip__dot" role="img" aria-label={t("cmpKeyMissing")} /> : null}
          <ChevronDown className="seat-chip__chevron" size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      }
    >
      <ModelListbox
        t={t}
        seat={seat}
        models={models}
        vault={vault}
        selectedId={modelId}
        onSelect={(id) => {
          setOpen(false);
          onSelect(id);
        }}
        onAdd={() => {
          setOpen(false);
          onAdd();
        }}
      />
    </Popover>
  );
}
