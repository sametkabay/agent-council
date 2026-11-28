import { Pause, Play, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { Button, IconButton } from "@/ui/Button.tsx";
import { Popover } from "@/ui/Popover.tsx";
import { useMediaQuery } from "@/ui/useMediaQuery.ts";
import { useReducedMotion } from "@/ui/reducedMotion.ts";
import { AmbientStage } from "./AmbientStage.tsx";
import { AMBIENT_SCENARIOS } from "./script";
import { ambientFrame, ambientPosition, scenarioDuration } from "./timeline";
import { useAmbientClock } from "./useAmbientClock";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Phones draw three seats on a stack of rows; from 640 px up the stage has four seats around a table. */
export const WIDE_QUERY = "(min-width: 640px)";
const PAUSE_KEY = "agent-council:ambient-paused";

function readPaused(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(PAUSE_KEY) === "1";
  } catch {
    return false;
  }
}

function writePaused(paused: boolean): void {
  try {
    if (paused) globalThis.sessionStorage?.setItem(PAUSE_KEY, "1");
    else globalThis.sessionStorage?.removeItem(PAUSE_KEY);
  } catch {
    // Private mode: the pause lasts until the page is left.
  }
}

/**
 * The home screen with no model (ui-ux-v2 §2.3): the ambient demo, a welcome card, and a pause
 * button. `once` is the same demo, opened on purpose by a user who has models: one pass, then
 * `onDone`, with a way to close it sooner.
 */
export function HomeAmbient({
  t,
  locale,
  once = false,
  leaving = false,
  onAddModel,
  onDone,
}: {
  t: T;
  locale: Locale;
  once?: boolean;
  /** The first model was saved: fade out and let the screen under it show. */
  leaving?: boolean;
  onAddModel: () => void;
  onDone: () => void;
}) {
  const wide = useMediaQuery(WIDE_QUERY);
  const reduced = useReducedMotion();
  const seats = wide ? 4 : 3;
  const root = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(readPaused);
  const [how, setHow] = useState(false);
  // Each load starts at a different scenario; they then play in order, for as long as the screen stays.
  const [start] = useState(() => Math.floor(Math.random() * AMBIENT_SCENARIOS.length));
  const elapsed = useAmbientClock({ paused, target: root });

  const at = useMemo(() => ambientPosition(AMBIENT_SCENARIOS, locale, elapsed, seats, start, reduced), [locale, elapsed, seats, start, reduced]);
  const scenario = AMBIENT_SCENARIOS[at.index] ?? AMBIENT_SCENARIOS[0]!;
  const frame = useMemo(() => ambientFrame(scenario, locale, at.local, seats, reduced), [scenario, locale, at.local, seats, reduced]);

  const passLength = scenarioDuration(AMBIENT_SCENARIOS[start]!, locale, seats, reduced);
  const finished = useRef(false);
  useEffect(() => {
    if (once && !finished.current && elapsed >= passLength) {
      finished.current = true;
      onDone();
    }
  }, [once, elapsed, passLength, onDone]);

  const toggle = () => {
    setPaused(!paused);
    writePaused(!paused);
  };

  return (
    <section
      ref={root}
      className="home-ambient"
      data-testid="home-ambient"
      data-once={once ? "true" : undefined}
      data-leaving={leaving ? "true" : undefined}
      data-paused={paused ? "true" : undefined}
      data-reduced={reduced ? "true" : undefined}
    >
      <div className="home-ambient__aurora" aria-hidden="true" />
      <AmbientStage frame={frame} layout={wide ? "wide" : "stack"} label={t("homeStageLabel")} paused={paused} locale={locale} t={t} />
      {once ? (
        <Button className="home-ambient__close" variant="secondary" size="sm" icon={<X size={16} strokeWidth={1.75} />} onClick={onDone}>
          {t("homeCloseDemo")}
        </Button>
      ) : (
        <div className="home-ambient__foot">
          <div className="home-ambient__welcome glass" data-testid="home-welcome">
            <div className="home-ambient__copy">
              <h2 className="home-ambient__title">{t("homeWelcomeTitle")}</h2>
              <p className="home-ambient__body">{t("homeWelcomeBody")}</p>
            </div>
            <div className="home-ambient__actions">
              <Button variant="primary" icon={<Plus size={18} strokeWidth={1.75} />} onClick={onAddModel}>
                {t("homeAddModel")}
              </Button>
              <Popover open={how} onOpenChange={setHow} label={t("homeHowTitle")} trigger={<Button variant="secondary">{t("homeHow")}</Button>}>
                <div className="home-ambient__how">
                  <strong>{t("homeHowTitle")}</strong>
                  <ol>
                    <li>{t("homeStep1")}</li>
                    <li>{t("homeStep2")}</li>
                    <li>{t("homeStep3")}</li>
                  </ol>
                </div>
              </Popover>
            </div>
          </div>
        </div>
      )}
      {/* The spot is positioned, not the button: the button sits inside its tooltip wrapper. */}
      <div className="home-ambient__pause">
        <IconButton
          tone="soft"
          label={t("homePause")}
          aria-pressed={paused}
          icon={paused ? <Play size={18} strokeWidth={1.75} /> : <Pause size={18} strokeWidth={1.75} />}
          tooltipAlign="end"
          data-testid="ambient-pause"
          onClick={toggle}
        />
      </div>
    </section>
  );
}
