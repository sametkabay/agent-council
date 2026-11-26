# Architecture

Agent Council stays a single Vite package for the first milestone so the toolchain matches Agent Arena (`oxlint`, `simple-git-hooks`, Vitest, React 19, TypeScript). npm workspaces (`core`, `providers-http`, `providers-cli`, `cli`, `apps/web`) can split later without changing the event schema.

## Now

- `runCouncil` drives the protocol with any `ModelClient`.
- `createMockModel` is deterministic and is what the tests use.
- Events are in memory. `exportNdjson` redacts secrets before a recording leaves the process, and leaves out `trace` events unless asked.
- Event envelope v1: `v, sid, seq, ts, t, type, cls, lvl, round, phase, seat, call, att, parent, data`. `seq` is the only source of order. Parallel calls buffer their events and flush in seat order, so the log does not depend on which call finishes first. `runCouncil(config, model, { sid, now, monotonic })` takes injected ids and clocks for deterministic recordings.
- Protocol events (`answer|critique|revision.submitted`, `scores.computed`, `ranking.final`, `referee.summary.*`) carry full text. `replaySession` rebuilds a session from `core` events alone and never calls a model.
- `src/providers-http` calls OpenAI, Anthropic, OpenRouter and Gemini straight from the browser (BYOK, no backend). `createHttpModel` is a `ModelClient`: it maps a seat (or the referee) to a profile, builds the provider request (`wire.ts`), adds the per-phase output format and parses the reply (`format.ts`). Provider differences stay in this folder. Calls use a per-call timeout (240 s) and at most 4 in flight. Tests use a fake `fetch`; none touches the network.
- `src/vault` (`KeyVault`): keys live in `sessionStorage`; "remember" also copies one key to `localStorage`. A key is never in a log, event, config, saved session or export. `core/redact` is the single scrubber: errors are redacted in the provider client, and `storage/db.ts` redacts every record with the vault's keys before it is written.
- `core/config.ts` is the `agent-council/config@1` schema (valibot). It rejects secret fields and key-shaped values, requires the `referee` block, and has no default model: a profile without a `model` is invalid. `referee.profileId: null` is the explicit "no referee".
- Setup (`hall/setup.ts`): N 2–6 (default 3), R 2–4 (default 2), provider and model per seat, all empty at start. The referee is a required choice (`unset` blocks the start, `none`, or a model). The draft is saved as a config in IndexedDB, never with keys.
- Referee summary (`core/summary.ts`, `core/why.ts`): when the winner is over 2400 characters, one call after `ranking.final` with the question and the full winning text. Gates in code: numbers and month names must come from the source, and the summary is at most 40% as long. One repair, then `referee.summary.failed` and the full text is shown. Other answers are summarized only when the user opens one (`shortenWithGates`, same gates, no event log). The session result never depends on the referee.
- `src/storage/db.ts` keeps session history and the saved config in IndexedDB (`idb`). `hall/resultView.ts` builds the result screen from `core` events alone, so a live run and a saved one render the same way. Model output is shown through `react-markdown` + `rehype-sanitize`.
- `runCouncil` accepts `onEvent` for live progress. Events passed to it are raw: redact before storing.
- The hall scene (writing, passing papers, reading) is still a static stub; it arrives in the next step of M2.
- Production builds use base path `/agent-council/` for a later GitHub Pages deploy. Dev server uses `/` on port 5175.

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

Tailwind and Motion are not in this scaffold. The hall scene should add them when the writing / passing-paper / reading animations are real. Arena's quality bar stays: oxlint and simple-git-hooks, not ESLint, Prettier, or Husky.
