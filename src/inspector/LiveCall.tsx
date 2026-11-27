import { useLayoutEffect, useRef, type ReactElement } from "react";
import type { LiveStream } from "@/replay/controller";
import type { CallStatus } from "./calls";
import type { Translate } from "./format";
import { PhaseTag, SeatTag, StatusBadge, TextBlock } from "./ui";

/** A scrolling region that stays at its end while its text grows, unless the reader moved up. */
function useStick(text: string) {
  const box = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const pre = box.current?.querySelector<HTMLElement>(".ins-pre");
    if (!pre) return;
    const near = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 48;
    if (near) pre.scrollTop = pre.scrollHeight;
  }, [text]);
  return box;
}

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
  const status: CallStatus = stream.done ? "done" : "running";
  const reply = useStick(stream.text);
  const thought = useStick(stream.reasoning);
  return (
    <section className="ins-call-view ins-live" aria-label={t("insp_live_region")} data-live={stream.done ? "done" : "running"}>
      <header className="ins-call-head">
        <p className="ins-call-title">
          <SeatTag seat={stream.seat} t={t} />
          {seatName ? <span className="ins-name"> {seatName}</span> : null}
          {" · "}
          <PhaseTag phase={stream.phase} t={t} />
          {stream.round === null ? "" : ` · ${t("insp_roundN", { n: stream.round })}`}
          {` · ${t("insp_attempt", { n: stream.att })}`} <StatusBadge status={status} t={t} />
        </p>
      </header>
      <div className="ins-panel">
        {stream.reasoning !== "" ? (
          <details className="ins-thought" open>
            <summary>
              {t("insp_thought")} <span className="ins-note">· {t("insp_thoughtChars", { n: stream.reasoning.length })}</span>
            </summary>
            <div ref={thought} data-kind="thought">
              <TextBlock text={stream.reasoning} label={t("insp_thought")} t={t} limit={Number.MAX_SAFE_INTEGER} />
            </div>
          </details>
        ) : null}
        <h3 className="ins-h3">{t("insp_live_reply")}</h3>
        {stream.text === "" ? (
          <p className="ins-empty">{t("insp_live_waiting")}</p>
        ) : (
          <div ref={reply} data-kind="reply">
            <TextBlock text={stream.text} label={t("insp_live_reply")} t={t} limit={Number.MAX_SAFE_INTEGER} />
          </div>
        )}
        <p className="ins-note">{stream.done ? t("insp_live_noteDone") : t("insp_live_note")}</p>
      </div>
    </section>
  );
}
