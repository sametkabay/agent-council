import { redactText } from "@/core/redact";
import type { ResultView } from "./resultView";

/** The technical text of a failure is cut here (ui-ux-v3 §4.6). */
export const TECHNICAL_LIMIT = 2048;
const CUT_MARK = "\n…";

/**
 * What the "Technical detail" box shows and what its Copy button copies (ui-ux-v3 §4.6, risk A): the HTTP
 * status and the messages the engine logged for the failed call and for the session, every line passed
 * through `redactText` with the keys in use. The text is redacted as a whole before it is cut, so a cut
 * can never leave half a key behind. Plain English field names: this is what a person pastes into a bug report.
 */
export function technicalText(view: ResultView, secrets: readonly string[]): string {
  const lines: string[] = [];
  const status = view.reason?.status ?? null;
  if (status !== null) lines.push(`status: HTTP ${status}`);
  const call = view.failedCall;
  if (call) {
    lines.push(`call: ${call.call || "?"}`);
    lines.push(`seat: ${call.seat + 1}`);
    if (call.phase !== null) lines.push(`phase: ${call.phase}${call.round === null ? "" : ` · round ${call.round}`}`);
    if (call.message) lines.push(`message: ${call.message}`);
  }
  const session = view.failure;
  // The session line usually repeats the call's own message; it is shown when it says something more.
  const repeats = session !== null && call !== null && call.message !== "" && session.message.includes(call.message);
  if (session && session.message && !repeats) lines.push(`session ${session.code}: ${session.message}`);
  const text = redactText(lines.join("\n"), secrets);
  return text.length <= TECHNICAL_LIMIT ? text : `${text.slice(0, TECHNICAL_LIMIT - CUT_MARK.length)}${CUT_MARK}`;
}
