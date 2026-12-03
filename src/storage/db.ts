import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { parseConfig, parseLegacyConfig, type CouncilProfileConfig } from "@/core/config";
import { redactEvent, redactText } from "@/core/redact";
import type { CouncilEvent } from "@/core/types";
import { parseComposer, type ComposerRecord } from "@/models/composer";
import { entriesFromLegacyConfig } from "@/models/migrate";
import { MODEL_LIMIT, parseModelEntry, type ModelEntry } from "@/models/types";

export type LazySummary =
  | { ok: true; text: string; profileId: string }
  | { ok: false; reason: string };

/** One finished (or failed) session. Keys are never part of a record. */
export interface SessionRecord {
  sid: string;
  createdAt: number;
  question: string;
  status: "completed" | "failed";
  winnerSeat: number | null;
  config: CouncilProfileConfig;
  /** `core` events only, already redacted. */
  events: CouncilEvent[];
  /** Summaries of non-winning answers the user opened. Keyed by seat. */
  lazy: Record<string, LazySummary>;
}

export interface SessionListItem {
  sid: string;
  createdAt: number;
  question: string;
  status: SessionRecord["status"];
  winnerSeat: number | null;
  /** The winning model's name as the library had it when the session ran; null when there is none. */
  winnerLabel: string | null;
}

/** Label of the model in a seat, from the config the session was stored with. */
export function seatLabel(config: CouncilProfileConfig, seat: number | null): string | null {
  if (seat === null) return null;
  const id = config.defaults.seats[seat];
  const profile = config.profiles.find((candidate) => candidate.id === id);
  return profile?.label?.trim() || profile?.model || null;
}

/**
 * A session while it runs (v3). It is rewritten as events arrive and deleted when the session is saved, so
 * what is left is a run the tab did not outlive. Keys are never part of it. The shape holds what a later
 * "resume where it stopped" needs: the config, the question and the redacted `core` events so far.
 */
export interface CheckpointRecord {
  sid: string;
  createdAt: number;
  updatedAt: number;
  question: string;
  config: CouncilProfileConfig;
  /** `core` events so far, already redacted. */
  events: CouncilEvent[];
}

/** Older checkpoints than this many are dropped when a new one is written. */
export const CHECKPOINT_LIMIT = 5;

interface CouncilDb extends DBSchema {
  checkpoints: { key: string; value: CheckpointRecord; indexes: { updatedAt: number } };
  sessions: { key: string; value: SessionRecord; indexes: { createdAt: number } };
  settings: { key: string; value: unknown };
  /** The model library (ui-ux-v2 §4.3.3). Holds no key and no header value. */
  models: { key: string; value: ModelEntry; indexes: { createdAt: number } };
}

/** Bumped when a store is added. v1: sessions, settings. v2: models. v3: checkpoints. */
export const DB_VERSION = 3;

const CONFIG_KEY = "config";
const MIGRATED_KEY = "migratedV2";
const COMPOSER_KEY = "composer";

/** The library is full. The 31st model is refused, not silently dropped. */
export class ModelLimitError extends Error {
  constructor() {
    super(`The model library holds at most ${MODEL_LIMIT} models`);
    this.name = "ModelLimitError";
  }
}

/** The one place a record is scrubbed on its way to disk. */
export function redactRecord(record: SessionRecord, secrets: readonly string[]): SessionRecord {
  const lazy: Record<string, LazySummary> = {};
  for (const [seat, item] of Object.entries(record.lazy)) {
    lazy[seat] = item.ok
      ? { ...item, text: redactText(item.text, secrets) }
      : { ...item, reason: redactText(item.reason, secrets) };
  }
  return {
    ...record,
    question: redactText(record.question, secrets),
    events: record.events.filter((event) => event.cls === "core").map((e) => redactEvent(e, secrets)),
    lazy,
  };
}

export interface SessionStore {
  saveSession(record: SessionRecord, secrets: readonly string[]): Promise<void>;
  getSession(sid: string): Promise<SessionRecord | undefined>;
  listSessions(): Promise<SessionListItem[]>;
  deleteSession(sid: string): Promise<void>;
  /** Writes (or replaces) the running session's checkpoint, scrubbed of `secrets`. Keeps the newest few. */
  saveCheckpoint(record: CheckpointRecord, secrets: readonly string[]): Promise<void>;
  /** Newest first. */
  listCheckpoints(): Promise<CheckpointRecord[]>;
  deleteCheckpoint(sid: string): Promise<void>;
  saveConfig(config: CouncilProfileConfig): Promise<void>;
  loadConfig(): Promise<CouncilProfileConfig | null>;
  /** The composer's seats, rounds and referee choice (ui-ux-v2 §5.2). Never the question, never a key. */
  saveComposer(record: ComposerRecord): Promise<void>;
  /** `null` when nothing was saved or what is there does not fit the schema. */
  loadComposer(): Promise<ComposerRecord | null>;
  /** Oldest first. An unreadable record is left out rather than shown half-valid. */
  listModels(): Promise<ModelEntry[]>;
  /** Adds or replaces one model. Throws `ModelLimitError` when a new one would pass the limit. */
  putModel(entry: ModelEntry): Promise<void>;
  /** All or none: the whole batch is refused when it would pass the limit. */
  putModels(entries: readonly ModelEntry[]): Promise<void>;
  deleteModel(id: string): Promise<void>;
  clearModels(): Promise<void>;
  /** Every saved session. The model library and the settings stay. */
  clearSessions(): Promise<void>;
  /** Sessions, models and settings: everything this app keeps in IndexedDB. */
  resetAll(): Promise<void>;
  /**
   * Once per database: turns the profiles of a config saved before the library into models, and
   * records that it did (`settings.migratedV2`). Returns the models it made.
   */
  migrateLegacyConfig(now?: number): Promise<ModelEntry[]>;
  close(): void;
}

/** What the caller hears about a schema upgrade that involves another tab. */
export interface StoreOpenHooks {
  /** An open connection in another tab (an older build) holds up this tab's upgrade. The open stays pending and finishes when that tab lets go. */
  onBlocked?: () => void;
  /** This tab's connection was closed because a newer build in another tab needs to upgrade the database. */
  onSuperseded?: () => void;
}

export async function openSessionStore(name = "agent-council", hooks: StoreOpenHooks = {}): Promise<SessionStore> {
  const db: IDBPDatabase<CouncilDb> = await openDB<CouncilDb>(name, DB_VERSION, {
    blocked: () => hooks.onBlocked?.(),
    blocking: () => {
      // Let the newer tab upgrade instead of holding it up; this tab keeps running but can no longer save.
      db.close();
      hooks.onSuperseded?.();
    },
    upgrade(upgrade, oldVersion) {
      if (oldVersion < 1) {
        const sessions = upgrade.createObjectStore("sessions", { keyPath: "sid" });
        sessions.createIndex("createdAt", "createdAt");
        upgrade.createObjectStore("settings");
      }
      if (oldVersion < 2) {
        const models = upgrade.createObjectStore("models", { keyPath: "id" });
        models.createIndex("createdAt", "createdAt");
      }
      if (oldVersion < 3) {
        const checkpoints = upgrade.createObjectStore("checkpoints", { keyPath: "sid" });
        checkpoints.createIndex("updatedAt", "updatedAt");
      }
    },
  });

  /** Every valid stored model, oldest first. */
  const readModels = async (): Promise<ModelEntry[]> => {
    const all = await db.getAllFromIndex("models", "createdAt");
    const entries: ModelEntry[] = [];
    for (const raw of all) {
      const parsed = parseModelEntry(raw);
      if (parsed.ok) entries.push(parsed.value);
    }
    return entries;
  };

  /** Validates, then writes. A value that fails (a secret, a bad URL) never reaches the disk. */
  const writeModels = async (entries: readonly ModelEntry[]): Promise<void> => {
    const checked = entries.map((entry) => {
      const parsed = parseModelEntry(entry);
      if (!parsed.ok) throw new Error(`invalid model: ${parsed.issues.join("; ")}`);
      return parsed.value;
    });
    const tx = db.transaction("models", "readwrite");
    const known = new Set(await tx.store.getAllKeys());
    const added = new Set(checked.map((entry) => entry.id).filter((id) => !known.has(id)));
    if (known.size + added.size > MODEL_LIMIT) {
      await tx.done; // nothing was written; let the empty transaction finish
      throw new ModelLimitError();
    }
    await Promise.all([...checked.map((entry) => tx.store.put(entry)), tx.done]);
  };

  return {
    async saveSession(record, secrets) {
      await db.put("sessions", redactRecord(record, secrets));
    },
    getSession: (sid) => db.get("sessions", sid),
    async listSessions() {
      const all = await db.getAllFromIndex("sessions", "createdAt");
      return all.reverse().map((item) => ({
        sid: item.sid,
        createdAt: item.createdAt,
        question: item.question,
        status: item.status,
        winnerSeat: item.winnerSeat,
        winnerLabel: seatLabel(item.config, item.winnerSeat),
      }));
    },
    deleteSession: (sid) => db.delete("sessions", sid),
    async saveCheckpoint(record, secrets) {
      const clean: CheckpointRecord = {
        ...record,
        question: redactText(record.question, secrets),
        events: record.events.filter((event) => event.cls === "core").map((e) => redactEvent(e, secrets)),
      };
      const tx = db.transaction("checkpoints", "readwrite");
      await tx.store.put(clean);
      const keys = await tx.store.index("updatedAt").getAllKeys();
      for (const key of keys.slice(0, Math.max(0, keys.length - CHECKPOINT_LIMIT))) await tx.store.delete(key);
      await tx.done;
    },
    async listCheckpoints() {
      return (await db.getAllFromIndex("checkpoints", "updatedAt")).reverse();
    },
    deleteCheckpoint: (sid) => db.delete("checkpoints", sid),
    async saveConfig(config) {
      await db.put("settings", config, CONFIG_KEY);
    },
    async loadConfig() {
      const parsed = parseConfig(await db.get("settings", CONFIG_KEY));
      return parsed.ok ? parsed.config : null;
    },
    async saveComposer(record) {
      await db.put("settings", record, COMPOSER_KEY);
    },
    async loadComposer() {
      return parseComposer(await db.get("settings", COMPOSER_KEY));
    },
    listModels: readModels,
    putModel: (entry) => writeModels([entry]),
    putModels: (entries) => writeModels(entries),
    deleteModel: (id) => db.delete("models", id),
    clearModels: () => db.clear("models"),
    clearSessions: async () => {
      await Promise.all([db.clear("sessions"), db.clear("checkpoints")]);
    },
    async resetAll() {
      await Promise.all([db.clear("sessions"), db.clear("checkpoints"), db.clear("models"), db.clear("settings")]);
    },
    async migrateLegacyConfig(now = Date.now()) {
      if ((await db.get("settings", MIGRATED_KEY)) === true) return [];
      const parsed = parseLegacyConfig(await db.get("settings", CONFIG_KEY));
      const made = parsed.ok ? entriesFromLegacyConfig(parsed.config, await readModels(), now) : [];
      if (made.length > 0) await writeModels(made);
      await db.put("settings", true, MIGRATED_KEY);
      return made;
    },
    close: () => db.close(),
  };
}
