# Architecture

Agent Council stays a single Vite package for the first milestone so the toolchain matches Agent Arena (`oxlint`, `simple-git-hooks`, Vitest, React 19, TypeScript). npm workspaces (`core`, `providers-http`, `providers-cli`, `cli`, `apps/web`) can split later without changing the event schema.

## Now

- `runCouncil` drives the protocol with any `ModelClient`.
- `createMockModel` is deterministic and is what the tests use.
- Events are in memory. `exportNdjson` redacts secrets before a recording leaves the process, and leaves out `trace` events unless asked.
- Event envelope v1: `v, sid, seq, ts, t, type, cls, lvl, round, phase, seat, call, att, parent, data`. `seq` is the only source of order. Parallel calls buffer their events and flush in seat order, so the log does not depend on which call finishes first. `runCouncil(config, model, { sid, now, monotonic })` takes injected ids and clocks for deterministic recordings.
- Protocol events (`answer|critique|revision.submitted`, `scores.computed`, `ranking.final`, `referee.summary.*`) carry full text. `replaySession` rebuilds a session from `core` events alone and never calls a model.
- The web shell is a static hall, inspector slot, and replay slot. It does not call a provider.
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
