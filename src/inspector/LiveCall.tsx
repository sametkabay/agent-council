import type { ReactElement } from "react";
import type { LiveStream } from "@/replay/controller";
import { FollowBox } from "@/stage/FollowBox";
import type { CallStatus } from "./calls";
import type { Translate } from "./format";
import { Marked, PhaseTag, SeatTag, StatusBadge } from "./ui";

interface LiveCallProps {
  stream: LiveStream;
  seatNames: readonly string[];
  t: Translate;
}

/**
 * A call that is running now (or has just ended, before the log has its phase). The reply grows in
 * one region and the thought in another that can be folded; they never mix. Nothing here is kept:
 * once the log has the call, the inspector shows it from there.
 */
export function LiveCall({ stream, seatNames, t }: LiveCallProps): ReactElement {
  const seatName = typeof stream.seat === "number" ? seatNames[stream.seat]?.trim() : "";
  const status: CallStatus = stream.ended ?? (stream.done ? "done" : "running");
  const note = stream.ended === "failed" ? "insp_live_noteFailed" : stream.ended === "cancelled" ? "insp_live_noteStopped" : stream.done ? "insp_live_noteDone" : "insp_live_note";
  // Both boxes follow their last line while the call runs; scrolling up stops it and offers "Jump to end" (§4.4).
  const following = !stream.done;
  return (
    <section className="ins-call-view ins-live" aria-label={t("insp_live_region")} data-live={stream.done ? "done" : "running"}>
      <header className="ins-call-head">
        <p className="ins-call-title">
          <SeatTag seat={stream.seat} t={t} />
          {seatName ? <span className="ins-name"> {seatName}</span> : null}
          {" · "}
          <PhaseTag phase={stream.phase} t={t} />
          {stream.round === null ? "" : ` · ${t("insp_roundN", { n: stream.round })}`}
          {` · ${t("insp_attempt", { n: stream.att })}`} <StatusBadge status={status} t={t} writing={stream.text !== ""} />
        </p>
      </header>
      <div className="ins-panel">
        {stream.reasoning !== "" ? (
          <details className="ins-thought" open>
            <summary>
              {t("insp_thought")} <span className="ins-note">· {t("insp_thoughtChars", { n: stream.reasoning.length })}</span>
            </summary>
            <FollowBox follow={following} jumpLabel={t("insp_jumpToEnd")} label={t("insp_thought")} className="ins-follow ins-follow--thought">
              <pre className="ins-pre ins-pre--flat" data-kind="thought">
                <Marked text={stream.reasoning} t={t} />
              </pre>
            </FollowBox>
          </details>
        ) : null}
        <h3 className="ins-h3">{t("insp_live_reply")}</h3>
        {stream.text === "" ? (
          <p className="ins-empty">{t(stream.ended === undefined ? "insp_live_waiting" : "insp_live_noReply")}</p>
        ) : (
          <FollowBox follow={following} jumpLabel={t("insp_jumpToEnd")} label={t("insp_live_reply")} className="ins-follow">
            <pre className="ins-pre ins-pre--flat" data-kind="reply">
              <Marked text={stream.text} t={t} />
            </pre>
          </FollowBox>
        )}
        <p className="ins-note">{t(note)}</p>
      </div>
    </section>
  );
}
