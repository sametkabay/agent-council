import { phaseLabel } from "@/inspector/format";
import { finishedSeats, stageStopped } from "@/stage/liveView";
import type { Translate } from "./hallText";
import type { StageState } from "./stage";

/**
 * The one status line of a live session (ui-ux-v3 §4.3): "Round 1/2 · Critique · 2/3 seats done".
 * The seat's own state is on its chip and the call's detail is in the inspector; this line is only
 * the total. While answering, revising or critiquing it counts the seats that finished their part.
 */
export function liveStatusText(state: StageState, t: Translate): string {
  if (state.status === "failed" || state.phase === "failed") return t(stageStopped(state) ? "live_statusStopped" : "live_statusFailed");
  if (state.status === "completed" || state.phase === "done") return t("live_statusDone");
  if (state.phase === "idle") return t("live_statusIdle");
  const common = { round: Math.max(1, state.round), rounds: state.rounds, phase: phaseLabel(state.phase, t) };
  if (state.phase === "answer" || state.phase === "revise" || state.phase === "critique") {
    return t("live_status", { ...common, done: finishedSeats(state), total: state.count });
  }
  return t("live_statusPhase", common);
}
