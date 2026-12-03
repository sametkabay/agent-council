import { FastForward, Pause, Play, RotateCcw, SkipBack, SkipForward, StepBack, StepForward, type LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import type { Translate } from "@/inspector/format";
import { REPLAY_SPEEDS, type ReplayController, type ReplaySnapshot, type ReplaySpeed } from "./controller";
import { SPEED_KEYS } from "./speed";

function Glyph({ icon: Icon, filled = false }: { icon: LucideIcon; filled?: boolean }): ReactElement {
  return <Icon className="rp-icon" size={18} strokeWidth={1.75} aria-hidden="true" focusable="false" {...(filled ? { fill: "currentColor" } : {})} />;
}

interface ReplayToolbarProps {
  snapshot: ReplaySnapshot;
  controller: ReplayController;
  t: Translate;
  /** On a phone: three icon buttons (Previous, Play, Next); Start, End and Speed are in the "⋯" menu. */
  narrow: boolean;
  menu?: ReactNode;
  /** A failed or stopped session: goes on from where it stopped. Left out for any other replay. */
  onResume?: () => void;
}

/**
 * The transport bar of a replay (ui-ux-v3 §4.7): `role="toolbar"`, 56 px, always the same size. Start, step
 * back, Play/Pause, step forward, End, then `Step n / total` and the speed. Play/Pause has one fixed width
 * for both its words, and each button has its own icon, so nothing moves when it is pressed. A live
 * session has no transport: it has the run bar and the status bar.
 */
export function ReplayToolbar({ snapshot, controller, t, narrow, menu, onResume }: ReplayToolbarProps): ReactElement {
  const { cursor, playing, speed, position, total } = snapshot;
  const atEndOfReplay = position >= total && total > 0;
  const playLabel = playing ? t("rp_pause") : atEndOfReplay ? t("rp_restart") : t("rp_play");
  const playIcon = playing ? <Glyph icon={Pause} filled /> : atEndOfReplay ? <Glyph icon={RotateCcw} /> : <Glyph icon={Play} filled />;
  // The words go: a phone shows icons only, and so does a stage too narrow for them (the stylesheet).
  const text = (label: string) => (narrow ? <span className="ins-sr">{label}</span> : <span className="rp-label">{label}</span>);
  // Steps, not event seqs: the same unit as `total` and the progress line.
  const positionText = t("rp_position", { n: position, total });
  const progress = total === 0 ? 0 : Math.round((position / total) * 100);
  return (
    <div className="rp-toolbar" role="toolbar" aria-label={t("rp_toolbar")} data-narrow={narrow} {...(onResume ? { "data-resume": "" } : {})}>
      <div className="rp-transport">
        {!narrow ? (
          <button type="button" onClick={() => controller.toStart()} disabled={position === 0}>
            <Glyph icon={SkipBack} />
            {text(t("rp_start"))}
          </button>
        ) : null}
        <button type="button" onClick={() => controller.stepBack()} disabled={position === 0}>
          <Glyph icon={StepBack} />
          {text(t("rp_stepBack"))}
        </button>
        <button type="button" className="rp-play" onClick={() => controller.togglePlay()} disabled={total === 0}>
          {playIcon}
          {text(playLabel)}
        </button>
        <button type="button" onClick={() => controller.stepForward()} disabled={cursor.seq >= (snapshot.steps.at(-1)?.seq ?? 0)}>
          <Glyph icon={StepForward} />
          {text(t("rp_stepForward"))}
        </button>
        {!narrow ? (
          <button type="button" onClick={() => controller.toEnd()} disabled={total === 0}>
            <Glyph icon={SkipForward} />
            {text(t("rp_end"))}
          </button>
        ) : null}
      </div>
      <span className="rp-position" aria-live="off">
        {positionText}
      </span>
      {!narrow ? (
        <label className="rp-speed">
          <span className="rp-speed__label">{t("rp_speed")}</span>
          <select value={speed} onChange={(event) => controller.setSpeed(event.target.value as ReplaySpeed)}>
            {REPLAY_SPEEDS.map((option) => (
              <option key={option} value={option}>
                {t(SPEED_KEYS[option])}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {onResume ? (
        <button type="button" className="rp-resume" onClick={onResume} title={t("result_resumeHint")}>
          <Glyph icon={FastForward} />
          {text(t("result_resume"))}
        </button>
      ) : null}
      {menu}
      <span className="rp-progress" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </span>
    </div>
  );
}
