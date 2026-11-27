import { CONFIG_VERSION, parseConfig, type CouncilProfileConfig } from "@/core/config";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, LiveEvent, ModelClient } from "@/core/types";
import type { Locale } from "@/i18n";
import type { SessionRecord } from "@/storage/db";

/**
 * The keyless demo: the real engine against the deterministic mock model, in this tab. No key,
 * no network. A demo session is never saved to history.
 */

export const DEMO_NAMES = ["Mock Amber", "Mock Birch", "Mock Cedar", "Mock Dune", "Mock Ember", "Mock Fjord"] as const;
export const DEMO_REFEREE = "Mock Referee";
export const DEMO_REFEREE_ID = "demo-referee";

const QUESTIONS: Record<Locale, string> = {
  en: "Should a small team try a four-day work week?",
  tr: "Küçük bir ekip dört günlük çalışma haftasını denemeli mi?",
};

/** Answers are short, so the summary threshold is low enough for the referee to take part. */
const DEMO_SUMMARY_OVER = 60;

export function demoQuestion(locale: Locale): string {
  return QUESTIONS[locale];
}

/** Pretend latency so the hall has something to show. Deterministic from the seed. */
export function demoLatency(seed: number, round: number, seat: number | "hakem"): number {
  const lane = seat === "hakem" ? 5 : seat;
  return 700 + ((Math.abs(seed) + lane * 131 + round * 17) % 800);
}

export function withLatency(model: ModelClient, seed: number, sleep: (ms: number) => Promise<void>): ModelClient {
  return {
    async complete(request) {
      await sleep(demoLatency(seed, request.round, request.seat));
      return model.complete(request);
    },
  };
}

export function demoConfig(agentCount: number, rounds: number, lang: Locale): CouncilProfileConfig {
  const profiles = Array.from({ length: agentCount }, (_, seat) => ({
    id: `seat-${seat + 1}`,
    kind: "http" as const,
    provider: "openai" as const,
    model: "mock",
  }));
  const parsed = parseConfig({
    version: CONFIG_VERSION,
    profiles,
    defaults: { seats: profiles.map((profile) => profile.id), rounds, lang },
    referee: { profileId: null, summarizeOverChars: DEMO_SUMMARY_OVER },
  });
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  return parsed.config;
}

export interface DemoInput {
  agentCount: number;
  rounds: number;
  locale: Locale;
  seed?: number;
  onEvent?: (event: CouncilEvent) => void;
  onProgress?: (event: LiveEvent) => void;
  /** Tests pass an instant sleep. */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function runDemo(input: DemoInput): Promise<SessionRecord> {
  const seed = input.seed ?? Math.floor(Math.random() * 1_000_000);
  const question = demoQuestion(input.locale);
  const model = withLatency(createMockModel(seed), seed, input.sleep ?? realSleep);
  const createdAt = Date.now();
  const result = await runCouncil(
    {
      question,
      agentCount: input.agentCount,
      rounds: input.rounds,
      seed,
      hakemProfileId: DEMO_REFEREE_ID,
      summarizeOverChars: DEMO_SUMMARY_OVER,
    },
    model,
    {
      ...(input.onEvent === undefined ? {} : { onEvent: input.onEvent }),
      ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
    },
  );
  return {
    sid: result.sid,
    createdAt,
    question,
    status: "completed",
    winnerSeat: result.winnerSeat,
    config: demoConfig(input.agentCount, input.rounds, input.locale),
    events: result.events,
    lazy: {},
  };
}
