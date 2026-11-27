import { Suspense, type ComponentProps } from "react";
import { HallSkeleton } from "@/hall/HallSkeleton";
import { LazyCouncilHall } from "@/hall/lazyScreens";
import type { MessageKey } from "@/i18n";
import { ImportButton } from "@/replay/ImportButton";
import type { UseStage } from "@/hall/useStage";
import { Composer } from "./Composer";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface HomeReadyProps {
  t: T;
  stage: UseStage;
  entering: boolean;
  seatNames: readonly string[];
  refereeName: string | null;
  refereePending: boolean;
  composer: ComponentProps<typeof Composer>;
  onPlayDemo: () => void;
  onDemoReplay: () => void;
  onImportFile: (file: File) => void;
}

/**
 * The home screen once there is a model (ui-ux-v2 §3.1, §5): the calm stage preview with the seats
 * the composer has chosen, then the composer. One column, so both share a width and a centre line.
 * The demo and import card is still here; it moves to History in a later step.
 */
export function HomeReady(props: HomeReadyProps) {
  const { t, stage } = props;
  return (
    <div className="home-ready" data-entering={props.entering ? "true" : undefined}>
      <Suspense fallback={<HallSkeleton count={stage.view.state.count} />}>
        <LazyCouncilHall stage={stage} locale={props.composer.locale} seatNames={props.seatNames} refereeName={props.refereeName} refereePending={props.refereePending} />
      </Suspense>
      <Composer {...props.composer} />
      <section className="panel demo">
        <p className="note">{t("demoHelp")}</p>
        <div className="demo-actions">
          <button type="button" onClick={props.onPlayDemo}>
            {t("demoStart")}
          </button>
          <button type="button" onClick={props.onDemoReplay}>
            {t("io_demoReplay")}
          </button>
          <ImportButton t={t} onFile={props.onImportFile} />
        </div>
        <p className="note">{t("io_demoReplayHelp")}</p>
      </section>
    </div>
  );
}
