# Architecture

Agent Council stays a single Vite package for the first milestone so the toolchain matches Agent Arena (`oxlint`, `simple-git-hooks`, Vitest, React 19, TypeScript). npm workspaces (`core`, `providers-http`, `providers-cli`, `cli`, `apps/web`) can split later without changing the event schema.

## Now

- `runCouncil` drives the protocol with any `ModelClient`.
- `createMockModel` is deterministic and is what the tests use.
- Events are in memory. `exportNdjson` redacts secrets before a recording leaves the process, and leaves out `trace` events unless asked.
- Event envelope v1: `v, sid, seq, ts, t, type, cls, lvl, round, phase, seat, call, att, parent, data`. `seq` is the only source of order. Parallel calls buffer their events and flush in seat order, so the log does not depend on which call finishes first. `ts` and `t` are read when an event is pushed to its buffer, so they say when it happened, not when the phase was flushed; call time lives in `call.completed` / `call.failed` `data.latencyMs`, which the inspector reads first (older recordings fall back to the `t` difference). `runCouncil(config, model, { sid, now, monotonic })` takes injected ids and clocks for deterministic recordings.
- Protocol events (`answer|critique|revision.submitted`, `scores.computed`, `ranking.final`, `referee.summary.*`) carry full text. `replaySession` rebuilds a session from `core` events alone and never calls a model.
- `src/providers-http` calls the providers straight from the browser (BYOK, no backend): OpenAI, Anthropic, Gemini, and an `openai-compatible` family (OpenRouter, Groq, Mistral, DeepSeek, xAI, Ollama, any custom endpoint). `providers.ts` is the preset registry (name, monogram, wire family, base URL, auth, lists models, experimental); `connection.ts` has `fetchModels` and `testConnection`, which return short codes and never a provider message. `createHttpModel` is a `ModelClient`: it maps a seat (or the referee) to a profile, builds the provider request (`wire.ts`), adds the per-phase output format and parses the reply (`format.ts`). Provider differences stay in this folder. Calls use a per-call timeout (240 s) and at most 4 in flight. Tests use a fake `fetch`; none touches the network.
- `src/vault` (`KeyVault`): a key sits under a `keyRef` (the provider id for a preset, `custom:<model id>` for a custom endpoint), so keys stored before the model library work unchanged. Extra header values are secrets too (`<keyRef>#h:<name>`); `secrets()` and `clearAll()` scan by prefix. Keys live in `sessionStorage`; "remember" also copies one key to `localStorage`. A key is never in a log, event, config, saved session or export. `core/redact` is the single scrubber: errors are redacted in the provider client, and `storage/db.ts` redacts every record with the vault's keys before it is written.
- `core/config.ts` is the `agent-council/config@1` schema (valibot). It rejects secret fields and key-shaped values, requires the `referee` block, and has no default model: a profile without a `model` is invalid. `referee.profileId: null` is the explicit "no referee".
- Setup (`hall/setup.ts`): N 2–6 (default 3), R 2–4 (default 2), provider and model per seat, all empty at start. The referee is a required choice (`unset` blocks the start, `none`, or a model). The draft is saved as a config in IndexedDB, never with keys.
- Referee summary (`core/summary.ts`, `core/why.ts`): when the winner is over 2400 characters, one call after `ranking.final` with the question and the full winning text. Gates in code: numbers and month names must come from the source, and the summary is at most 40% as long. One repair, then `referee.summary.failed` and the full text is shown. Other answers are summarized only when the user opens one (`shortenWithGates`, same gates, no event log). The session result never depends on the referee.
- `src/models` is the model library: `ModelEntry` (no key, no header value), `io.ts` (`agent-council/models` v1, keyless always, secrets refused on import), `migrate.ts` (one model per distinct profile of an old config, once). `toProfile` snapshots a model into a session profile (`keyRef` and header names only).
- `src/storage/db.ts` keeps session history, the saved config and the model library (`models` store, db v2) in IndexedDB (`idb`). `hall/resultView.ts` builds the result screen from `core` events alone, so a live run and a saved one render the same way. Model output is shown through `react-markdown` + `rehype-sanitize`.
- `runCouncil` accepts `onEvent` for live progress (log order, with `seq`) and `onProgress` for the same seat events the moment they happen (completion order, no `seq`). Events passed to either are raw: redact before storing. `runSession` redacts both; the replay controller plays a progress event in the hall at once and skips it when the log delivers the same event.
- The hall scene (`src/hall`) is a 2D SVG stage with an HTML overlay, animated with `motion/react` (transform and opacity only; no canvas, GSAP, Lottie, Rive or Three). It reads derived state only: `stage.ts` is a pure reducer from `core` events to what the hall shows (seat status, paper place, dealt decks, banner, referee, ranking). `beats.ts` turns events into beats; `stageDriver.ts` plays them at the stage's own pace. The engine never waits for it. More than 3 pending beats double the speed (ornaments such as the pen, gavel, shuffle sway and score count-up are dropped), more than 8 skip animation, and the speed steps back down after 300 ms of calm. A live run and a replay feed the same driver. `geometry.ts` holds the seat tables (ellipse for N 2–6, half-arc under 640 px, referee at 12 o'clock off the table).
- Paper and decks in the SVG are decoration (`aria-hidden`). Everything readable is HTML: seat buttons in clockwise order, chips, cards that expand to the seat's latest answer, a `role="status"` live region for phase changes (token text is never announced). Meaning is never colour alone: each agent has a glyph (● ▲ ■ ◆ ★ ⬟), seals are a shape plus a mark, states are words. `tokens.css` holds the light and dark themes; `index.html` sets `data-theme` before the first paint.
- `prefers-reduced-motion`: nothing flies, things fade in place for 150 ms, the pen and scan line are gone and the labels stay (`writing…`, `reading (k/m)`). The queue is not used. Tests cover this in `CouncilStage.test.tsx` and `stageDriver.test.ts`.
- Log events arrive in bursts (a phase is flushed at once), but the hall listens to `onProgress`: it marks a seat as writing from `phase.started` and as done the moment that seat's call is submitted, and a seat's reading progress stays at 0 until its call returns. The log and inspector panels still fill per phase. No progress is made up. When an adapter streams (`call.delta`), the paper's lines follow the characters; otherwise the lines fill on a timer and stop before the end.
- Keyless demo: the home screen plays an ambient loop, and **History → Sample record** opens `src/demo/sample-session.json` in replay. `hall/demo.ts` (the engine against the mock model with a pretend latency) is no longer reachable from the UI; only `DEMO_NAMES`/`DEMO_REFEREE` are still used.
- History (`src/history`): a hash-route drawer (`#history`) with search, grouping (today / last 6 days / older), the sample record and record import. Replay is where the inspector lives: a 480 px split panel at 1280 px and wider, a non-modal drawer from 768 to 1279 px, and tabs (Hall / Inspector / Log) under 768 px, with the playback toolbar pinned to the bottom.
- The production build is static and uses a relative base (`./`), so it runs from any folder or Pages path. `BASE_PATH=/agent-council/ npm run build` pins an absolute base. Dev server uses `/` on port 5175.

## Protocol (MVP)

1. N agents write answers in parallel (round 1) or revise (later rounds).
2. Answers are labelled anonymously.
3. Each agent scores the others. Self-scores are dropped. Rank is median, then Borda.
4. Critiques go back to the author with accept / partial / reject.
5. Repeat until T rounds. Every round ends with scoring.
6. The winner is first. A referee model runs only when the user set `hakemProfileId` and the winning text is longer than the threshold (default 2400). The summary must not introduce numbers and must be at most 40% as long. One repair call is allowed. If it fails, the full text stays.

The "why this won" line is a code template, not a model.

## Later (v0.2) — do not build these in the MVP

- User-facing CLI (`init`, `ask`, `config`) and a persisted config file.
- CLI agents as seats (`providers-cli`) and the localhost `agent-council serve` bridge.
- Hosted backend, hosted database, analytics, and npm publish are out of scope.

Motion (`motion/react`) is in for the hall scene; Tailwind is not. Arena's quality bar stays: oxlint and simple-git-hooks, not ESLint, Prettier, or Husky.
