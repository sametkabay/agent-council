import type { CouncilProfileConfig } from "@/core/config";
import type { CouncilEvent } from "@/core/types";
import type { CheckpointRecord, SessionStore } from "@/storage/db";

/**
 * Writes the running session to IndexedDB as it goes, so a reload or a tab the browser threw away does not
 * lose it. Events arrive already redacted; the store scrubs once more. The record is rewritten whole, at
 * most once per `intervalMs`, and at once when the tab hides. `finish()` deletes it: a saved session
 * replaces it. A write that fails is dropped: the run matters more than its checkpoint.
 */
export interface CheckpointWriter {
  push(event: CouncilEvent): void;
  /** Writes now (tab hiding, page leaving). */
  flush(): Promise<void>;
  /** Stops writing and removes the checkpoint (the session finished or was saved). */
  finish(): Promise<void>;
  /** Stops writing and keeps what was written. */
  dispose(): void;
}

export function createCheckpointWriter(input: {
  store: Pick<SessionStore, "saveCheckpoint" | "deleteCheckpoint">;
  config: CouncilProfileConfig;
  question: string;
  secrets: () => readonly string[];
  intervalMs?: number;
  now?: () => number;
  /** A session that is being resumed: the events it already has, so the checkpoint holds the whole log. */
  initial?: readonly CouncilEvent[];
  /** When the session was first created (a resumed session keeps its own). */
  createdAt?: number;
}): CheckpointWriter {
  const intervalMs = input.intervalMs ?? 1000;
  const now = input.now ?? Date.now;
  const createdAt = input.createdAt ?? now();
  const events: CouncilEvent[] = (input.initial ?? []).filter((event) => event.cls === "core");
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let closed = false;
  let writing: Promise<void> = Promise.resolve();

  const write = (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const first = events[0];
    if (closed || !dirty || first === undefined) return writing;
    dirty = false;
    const record: CheckpointRecord = {
      sid: first.sid,
      createdAt,
      updatedAt: now(),
      question: input.question,
      config: input.config,
      events: [...events],
    };
    writing = writing.then(() => input.store.saveCheckpoint(record, input.secrets())).catch(() => undefined);
    return writing;
  };

  return {
    push(event) {
      if (closed || event.cls !== "core") return;
      events.push(event);
      dirty = true;
      timer ??= setTimeout(() => void write(), intervalMs);
    },
    flush: write,
    async finish() {
      await writing;
      closed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      const sid = events[0]?.sid;
      if (sid !== undefined) await input.store.deleteCheckpoint(sid).catch(() => undefined);
    },
    dispose() {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
