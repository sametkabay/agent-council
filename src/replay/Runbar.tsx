import { ChevronDown, PanelRight, Quote } from "lucide-react";
import { useId, useState, type ReactElement, type Ref } from "react";
import type { Translate } from "@/inspector/format";
import { Button, IconButton } from "@/ui/Button";

/**
 * The bar above a live stage (ui-ux-v3 §4.3): the question, always in view on one line with a `⌄` that
 * opens all of it, the Inspector toggle, and a slot for "Stop" that a later step fills. On a phone the
 * inspector is a tab, so there is no toggle.
 */
export function Runbar({
  question,
  t,
  inspector,
  toggleRef,
}: {
  question: string;
  t: Translate;
  /** Absent on a phone, where the inspector is a tab. */
  inspector?: { open: boolean; onToggle: () => void };
  toggleRef?: Ref<HTMLButtonElement>;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const textId = useId();
  return (
    <div className="runbar" role="group" aria-label={t("run_question")}>
      <div className="runbar__q" data-open={open ? "true" : undefined}>
        <Quote className="runbar__mark" size={16} strokeWidth={1.75} aria-hidden="true" />
        <p className="runbar__text" id={textId} title={question}>
          {question}
        </p>
        <IconButton
          size="sm"
          label={open ? t("run_questionLess") : t("run_questionMore")}
          icon={<ChevronDown className="runbar__chevron" size={16} strokeWidth={1.75} />}
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => setOpen((value) => !value)}
        />
      </div>
      <div className="runbar__actions">
        {inspector ? (
          <Button
            ref={toggleRef}
            size="sm"
            variant={inspector.open ? "primary" : "secondary"}
            icon={<PanelRight size={16} strokeWidth={1.75} />}
            aria-pressed={inspector.open}
            aria-controls="rv-side"
            aria-keyshortcuts="Alt+I"
            onClick={inspector.onToggle}
          >
            {t("insToggle")}
          </Button>
        ) : null}
        {/* The Stop button goes here (WP4). The slot keeps its place so the bar does not move when it arrives. */}
        <span className="runbar__slot" data-slot="stop" />
      </div>
    </div>
  );
}
