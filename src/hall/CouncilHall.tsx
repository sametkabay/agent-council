import { HallStage } from "./HallStage";
import type { Locale } from "@/i18n";
import type { UseStage } from "./useStage";
import { useHallLayout } from "./useStage";

interface CouncilHallProps {
  stage: UseStage;
  locale: Locale;
  seatNames: readonly string[];
  refereeName: string | null;
  refereePending?: boolean;
  calls?: number;
  demo?: boolean;
  /** Offer "skip animation" while a session plays. */
  skippable?: boolean;
  /** Without the side panel: the replay shell shows progress and standing. */
  bare?: boolean;
}

/** The hall for the app: picks the layout for the viewport and wires the beat queue to the scene. */
export function CouncilHall({ stage, locale, seatNames, refereeName, refereePending, calls, demo, skippable, bare }: CouncilHallProps) {
  const layout = useHallLayout();
  return (
    <HallStage
      state={stage.view.state}
      speed={stage.view.speed}
      reduced={stage.reduced}
      locale={locale}
      layout={layout}
      seatNames={seatNames}
      refereeName={refereeName}
      {...(refereePending ? { refereePending } : {})}
      {...(calls === undefined ? {} : { calls })}
      {...(demo === undefined ? {} : { demo })}
      {...(skippable ? { onSkip: stage.skip } : {})}
      {...(bare ? { bare } : {})}
    />
  );
}
