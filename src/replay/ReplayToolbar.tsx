import type { ReactElement, ReactNode } from "react";
import type { Translate } from "@/inspector/format";
import { phaseLabel } from "@/inspector/format";
import { REPLAY_SPEEDS, type ReplayController, type ReplaySnapshot, type ReplaySpeed } from "./controller";
import { SPEED_KEYS } from "./speed";
import type { StripInfo } from "./status";

function Icon({ children }: { children: ReactNode }): ReactElement {
  return (
    <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true" focusable="false" className="rp-icon">
      {children}
    </svg>
  );
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

interface ReplayToolbarProps {
  snapshot: ReplaySnapshot;
  controller: ReplayController;
  strip: StripInfo;
  t: Translate;
  /** Under 640 px: icons only, the long controls move into the menu. */
  narrow: boolean;
  menu?: ReactNode;
}

/** `role="toolbar"`: start, step, play, step, end, speed and the `Step n / total` position (steps, not event seq). */
export function ReplayToolbar({ snapshot, controller, strip, t, narrow, menu }: ReplayToolbarProps): ReactElement {
  const { cursor, playing, speed, atLive, live, behind, position, total } = snapshot;
  const atEndOfReplay = !live && position >= total && total > 0;
  const showPlay = !(live && atLive);
  const playLabel = playing ? t("rp_pause") : atEndOfReplay ? t("rp_restart") : t("rp_play");
  const endLabel = live && !atLive ? t("rp_backToLive") : live ? t("rp_backToLive") : t("rp_end");
  const text = (label: string) => (narrow ? <span className="ins-sr">{label}</span> : <span className="rp-label">{label}</span>);
  // Same unit as `total` and the progress bar: applied steps out of steps. The event `seq` is not shown here.
  const positionText = live && atLive ? t("rp_positionLive", { n: position, total }) : t("rp_position", { n: position, total });
  const progress = total === 0 ? 0 : Math.round((position / total) * 100);
  return (
    <div className="rp-toolbar" role="toolbar" aria-label={t("rp_toolbar")} data-narrow={narrow}>
      {!narrow ? (
        <button type="button" onClick={() => controller.toStart()} disabled={position === 0}>
          <Icon>
            <path {...stroke} d="M-5 -5 V5 M5 -5 L-2 0 L5 5 Z" />
          </Icon>
          {text(t("rp_start"))}
        </button>
      ) : null}
      <button type="button" onClick={() => controller.stepBack()} disabled={position === 0}>
        <Icon>
          <path {...stroke} d="M4 -5 L-3 0 L4 5 Z" />
        </Icon>
        {text(t("rp_stepBack"))}
      </button>
      {showPlay ? (
        <button type="button" className="rp-play" onClick={() => controller.togglePlay()} disabled={total === 0}>
          <Icon>{playing ? <path {...stroke} d="M-3 -5 V5 M3 -5 V5" /> : atEndOfReplay ? <path {...stroke} d="M5 -2 A5 5 0 1 0 4 3 M5 -6 V-2 H1" /> : <path {...stroke} d="M-3 -5 L5 0 L-3 5 Z" />}</Icon>
          {text(playLabel)}
        </button>
      ) : null}
      <button type="button" onClick={() => controller.stepForward()} disabled={cursor.seq >= (snapshot.steps.at(-1)?.seq ?? 0)}>
        <Icon>
          <path {...stroke} d="M-4 -5 L3 0 L-4 5 Z" />
        </Icon>
        {text(t("rp_stepForward"))}
      </button>
      {!narrow ? (
        <button type="button" onClick={() => controller.toEnd()} disabled={total === 0 || (atLive && live)}>
          <Icon>
            <path {...stroke} d="M5 -5 V5 M-5 -5 L2 0 L-5 5 Z" />
          </Icon>
          {text(endLabel)}
        </button>
      ) : null}
      <span className="rp-position">
        <span aria-live="off">{positionText}</span>
        <span className="rp-context">
          {" · "}
          {t("insp_roundN", { n: strip.round })} · {phaseLabel(strip.phase, t)}
        </span>
        {behind > 0 && live ? <span className="rp-behind"> · {t("rp_behind", { n: behind })}</span> : null}
      </span>
      {!narrow ? (
        <label className="rp-speed">
          <span>{t("rp_speed")}</span>
          <select value={speed} onChange={(event) => controller.setSpeed(event.target.value as ReplaySpeed)}>
            {REPLAY_SPEEDS.map((option) => (
              <option key={option} value={option}>
                {t(SPEED_KEYS[option])}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {menu}
      <span className="rp-progress" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </span>
    </div>
  );
}

