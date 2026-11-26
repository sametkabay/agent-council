// Relative imports only: `scripts/record-demo.ts` runs this file with plain Node, without the `@/` alias.
import { parseDemoRecording, type DemoRecording } from "../core/demoRecording.ts";
import { runCouncil } from "../core/engine.ts";
import { redactEvent, redactText } from "../core/redact.ts";
import { replaySession } from "../core/replay.ts";
import { validateEvents } from "../core/session.ts";
import type { ModelClient } from "../core/types.ts";

export const DEMO_QUESTION = "Should a small team try a four-day work week?";

export interface RecordOptions {
  /** The model client to record. The script passes a `cursor-agent` one; tests pass a stub. */
  model: ModelClient;
  /** Shown in the replay header, e.g. `cursor-agent composer-2.5`. */
  generatedWith: string;
  note: string;
  question?: string;
  seed?: number;
  agentCount?: number;
  rounds?: number;
  /** Referee threshold in characters. Low on purpose so a short demo answer still gets summarised. */
  summarizeOverChars?: number;
  maxRetries?: number;
  now?: () => number;
  monotonic?: () => number;
  sid?: string;
}

/** Things that must never end up in a committed recording. Returns one short label per hit. */
export function findLeaks(text: string): string[] {
  const leaks: string[] = [];
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(text)) leaks.push("email address");
  if (/\/Users\/|\/home\/[a-z]|[A-Za-z]:\\Users\\|\/private\/var\/|\/var\/folders\//.test(text)) leaks.push("local path");
  if (redactText(text) !== text) leaks.push("secret or home path the redactor would rewrite");
  return leaks;
}

/**
 * Runs one council session against `model`, keeps the `core` events, runs every event through the
 * redactor and checks the result. Throws, and never returns a recording, when the session did not
 * complete or when anything that looks like a key, e-mail or local path is left.
 */
export async function recordDemo(options: RecordOptions): Promise<DemoRecording> {
  const result = await runCouncil(
    {
      question: options.question ?? DEMO_QUESTION,
      agentCount: options.agentCount ?? 3,
      rounds: options.rounds ?? 2,
      seed: options.seed ?? 7,
      hakemProfileId: "demo-referee",
      summarizeOverChars: options.summarizeOverChars ?? 400,
    },
    options.model,
    {
      maxRetries: options.maxRetries ?? 1,
      ...(options.sid === undefined ? {} : { sid: options.sid }),
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.monotonic === undefined ? {} : { monotonic: options.monotonic }),
    },
  );
  const events = result.events.filter((event) => event.cls === "core").map((event) => redactEvent(event));
  const recording = parseDemoRecording({
    kind: "agent-council/demo-session",
    v: 1,
    generatedWith: options.generatedWith,
    note: options.note,
    events,
  });
  const checked = validateEvents(recording.events);
  if (!checked.ok) throw new Error(`recording is not a valid session: ${checked.issues.join("; ")}`);
  const state = replaySession(checked.events);
  if (state.status !== "completed") throw new Error(`recording did not complete (status ${state.status})`);
  const leaks = findLeaks(JSON.stringify(recording));
  if (leaks.length > 0) throw new Error(`recording is not clean: ${leaks.join(", ")}`);
  return recording;
}
