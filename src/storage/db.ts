import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { parseConfig, type CouncilProfileConfig } from "@/core/config";
import { redactEvent, redactText } from "@/core/redact";
import type { CouncilEvent } from "@/core/types";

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
}

interface CouncilDb extends DBSchema {
  sessions: { key: string; value: SessionRecord; indexes: { createdAt: number } };
  settings: { key: string; value: unknown };
}

const CONFIG_KEY = "config";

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
  saveConfig(config: CouncilProfileConfig): Promise<void>;
  loadConfig(): Promise<CouncilProfileConfig | null>;
  close(): void;
}

export async function openSessionStore(name = "agent-council"): Promise<SessionStore> {
  const db: IDBPDatabase<CouncilDb> = await openDB<CouncilDb>(name, 1, {
    upgrade(upgrade) {
      const sessions = upgrade.createObjectStore("sessions", { keyPath: "sid" });
      sessions.createIndex("createdAt", "createdAt");
      upgrade.createObjectStore("settings");
    },
  });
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
      }));
    },
    deleteSession: (sid) => db.delete("sessions", sid),
    async saveConfig(config) {
      await db.put("settings", config, CONFIG_KEY);
    },
    async loadConfig() {
      const parsed = parseConfig(await db.get("settings", CONFIG_KEY));
      return parsed.ok ? parsed.config : null;
    },
    close: () => db.close(),
  };
}
