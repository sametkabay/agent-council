import { parseDemoRecording } from "@/core/demoRecording";
import { validateEvents } from "@/core/session";
import type { CouncilEvent } from "@/core/types";
import { appliedCount, createCursor, play, type PlayOptions } from "./cursor";

export interface DemoPlayback {
  events: CouncilEvent[];
  generatedWith: string;
  note: string;
}

/** Checks a `agent-council/demo-session` v1 recording and its events. Throws on junk. */
export function loadDemoRecording(raw: unknown): DemoPlayback {
  const recording = parseDemoRecording(raw);
  const checked = validateEvents(recording.events);
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  if (checked.events.length === 0) throw new Error("demo recording has no events");
  return { events: checked.events, generatedWith: recording.generatedWith, note: recording.note };
}

export interface DemoPlayOptions extends Omit<PlayOptions, "onStep"> {
  onEvent?: (event: CouncilEvent) => void;
}

/**
 * Plays a recording from the first event to the last. The hall gets the same `onEvent` calls a
 * live session makes. There is no model client here and nothing to fetch with: a replay cannot
 * spend a call.
 */
export async function playDemoRecording(raw: unknown, options: DemoPlayOptions = {}): Promise<DemoPlayback> {
  const playback = loadDemoRecording(raw);
  const { onEvent, ...pacing } = options;
  await play(createCursor(playback.events, { at: "start" }), {
    ...pacing,
    onStep: (cursor) => {
      const event = cursor.events[appliedCount(cursor) - 1];
      if (event) onEvent?.(event);
    },
  });
  return playback;
}

/**
 * Names for the seats of a recorded demo. A recording made with `cursor-agent <model>` shows that
 * model on every seat. Any other recording has no model name to show, so it returns `null`.
 */
export function recordedNames(generatedWith: string, count: number): { seats: string[]; referee: string } | null {
  const match = /^cursor-agent\s+(\S+)$/.exec(generatedWith.trim());
  const model = match?.[1];
  if (model === undefined) return null;
  return { seats: Array.from({ length: count }, (_, seat) => `${model} #${seat + 1}`), referee: model };
}
