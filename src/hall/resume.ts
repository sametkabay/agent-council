import type { CouncilProfileConfig, ProviderId } from "@/core/config";
import type { CouncilEvent } from "@/core/types";
import { effectiveAuth, keyRefOf } from "@/providers-http";
import type { CheckpointRecord, SessionRecord, SessionStore } from "@/storage/db";

/** A key slot a resumed session needs and the vault does not have (a reload clears keys that were not remembered). */
export interface MissingKey {
  provider: ProviderId;
  keyRef: string;
  /** Names of the models that read the slot, for the prompt. */
  labels: string[];
}

/** Whether a record can be continued: a session that failed or was stopped, with a log to go on from. */
export function canResume(record: Pick<SessionRecord, "status" | "events">): boolean {
  return record.status === "failed" && record.events[0]?.type === "session.created";
}

/** The key slots the seats and the referee of `config` read that `hasKey` does not have. One entry per slot. */
export function missingKeys(config: CouncilProfileConfig, hasKey: (keyRef: string) => boolean): MissingKey[] {
  const used = new Set(config.defaults.seats);
  if (config.referee.profileId !== null) used.add(config.referee.profileId);
  const slots = new Map<string, MissingKey>();
  for (const profile of config.profiles) {
    if (!used.has(profile.id)) continue;
    if (effectiveAuth(profile.provider, profile.auth) === "none") continue;
    const keyRef = keyRefOf(profile);
    if (hasKey(keyRef)) continue;
    const label = profile.label?.trim() || profile.model;
    const found = slots.get(keyRef);
    if (found) {
      if (!found.labels.includes(label)) found.labels.push(label);
    } else {
      slots.set(keyRef, { provider: profile.provider, keyRef, labels: [label] });
    }
  }
  return [...slots.values()];
}

/** The code of the `session.failed` a run that was cut off by the page closing is given. */
export const INTERRUPTED = "interrupted";

/**
 * A checkpoint is a run the tab did not outlive. As a saved session it ends in a `session.failed` of its
 * own, so History lists it, the result screen offers "Continue", and resuming works the way it does
 * for any failed session.
 */
export function checkpointToRecord(checkpoint: CheckpointRecord): SessionRecord | null {
  const events = checkpoint.events;
  const last = events.at(-1);
  if (events[0]?.type !== "session.created" || last === undefined) return null;
  const ended = events.some((event) => event.type === "session.completed");
  if (ended) return null;
  const closed: CouncilEvent[] =
    last.type === "session.failed"
      ? [...events]
      : [
          ...events,
          {
            v: 1,
            sid: checkpoint.sid,
            seq: last.seq + 1,
            ts: checkpoint.updatedAt,
            t: last.t,
            type: "session.failed",
            cls: "core",
            lvl: "error",
            round: null,
            phase: null,
            seat: null,
            call: null,
            att: null,
            parent: null,
            data: { code: INTERRUPTED, message: "The page closed before the session finished" },
          },
        ];
  return {
    sid: checkpoint.sid,
    createdAt: checkpoint.createdAt,
    question: checkpoint.question,
    status: "failed",
    winnerSeat: null,
    config: checkpoint.config,
    events: closed,
    lazy: {},
  };
}

/**
 * Turns the checkpoints a closed tab left behind into saved, failed sessions, and removes them. A
 * session that is already saved under the same id (a later run of it finished) is left as it is.
 * Returns how many were turned. `busy` is true while another tab is running a session: its checkpoint is not an orphan.
 */
export async function recoverCheckpoints(
  store: Pick<SessionStore, "listCheckpoints" | "getSession" | "saveSession" | "deleteCheckpoint">,
  options: { busy: boolean; secrets: () => readonly string[] },
): Promise<number> {
  if (options.busy) return 0;
  let turned = 0;
  for (const checkpoint of await store.listCheckpoints()) {
    const saved = await store.getSession(checkpoint.sid);
    // A saved session that is further along (or done) wins over the checkpoint.
    const record = saved && saved.events.length >= checkpoint.events.length ? null : checkpointToRecord(checkpoint);
    if (record !== null) {
      await store.saveSession(record, options.secrets());
      turned += 1;
    }
    await store.deleteCheckpoint(checkpoint.sid);
  }
  return turned;
}

const BEAT_KEY = "agent-council.run-beat";
/** A run's beat older than this is a tab that is gone. */
export const BEAT_STALE_MS = 15_000;
export const BEAT_EVERY_MS = 5_000;

type BeatStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** True while a tab (this one or another) has beaten within the last few seconds: a run is going on. */
export function runIsLive(now: number, storage: BeatStorage | undefined = safeStorage()): boolean {
  try {
    const at = Number(storage?.getItem(BEAT_KEY));
    return Number.isFinite(at) && at > 0 && now - at < BEAT_STALE_MS;
  } catch {
    return false;
  }
}

/** Marks a run as live every few seconds until stopped, so another tab does not take its checkpoint for an orphan. */
export function beatWhileRunning(now: () => number = Date.now, storage: BeatStorage | undefined = safeStorage()): () => void {
  const beat = () => {
    try {
      storage?.setItem(BEAT_KEY, String(now()));
    } catch {
      // no storage: the other tab can only guess
    }
  };
  beat();
  const timer = setInterval(beat, BEAT_EVERY_MS);
  return () => {
    clearInterval(timer);
    try {
      storage?.removeItem(BEAT_KEY);
    } catch {
      // nothing to clean
    }
  };
}

function safeStorage(): BeatStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
