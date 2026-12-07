# Changelog

All notable changes to Agent Council are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Ten interface languages: English, Türkçe, Español, 简体中文, Português, Français, Deutsch, 日本語, 한국어 and Русский. Each loads only when you pick it.

### Changed

- The language is chosen from a dropdown in **Settings → General** (each language in its own name) instead of a two-button switch. It applies at once and is remembered on this device.
- A first visit is always in English. The app no longer picks Turkish from the browser's language; a language you saved before keeps working.

## [0.1.0] - 2026-12-07

First tagged release. It records what was on `main` and live on [GitHub Pages](https://sametkabay.github.io/agent-council/) when the version was set to `0.1.0`.

### Added

#### Council

- A headless council engine (`runCouncil`) that runs entirely in the browser, with an event log, a configuration schema and a fake model for tests.
- Two to six seats answer the same question in parallel (three by default).
- Anonymous peer scoring after each round. An agent never scores its own answer.
- Two to four revision rounds (two by default). Critiques go back to their authors, who accept, partly accept or reject them.
- Ranking is code, not a model: scores are combined by median, then Borda count. The winner is shown first with a short reason.
- An optional referee that shortens a long winning answer. If the referee fails, the full winning answer is shown.
- Failed model calls are retried up to three times when the failure looks transient.
- A failed, stopped or interrupted session can be continued from where it stopped.
- A live checkpoint, a screen wake lock and a dead-stream check help a session survive a hidden tab. A short notice tells you when calls were retried after the tab came back.

#### Providers and keys

- Direct browser clients for OpenAI, Anthropic and Gemini, and for any OpenAI-compatible endpoint (OpenRouter, Groq, Mistral, DeepSeek, xAI, Ollama or a custom base URL). Providers marked experimental are labelled in the app.
- Bring your own key. Keys stay in the current tab (`sessionStorage`) unless you choose **Remember on this device**, and go only to the provider you picked. There is no backend, account or analytics.
- A model library: save models once and reuse them across sessions. Import and export never include keys.
- Keys are redacted from logs, saved sessions and exports, including keys split across streamed chunks.
- Provider token usage is recorded per call and shown in the inspector.

#### Screens

- A council hall where each seat moves from waiting to thinking to done on its own. Replies stream as they arrive, and reasoning is shown where the model emits it.
- Per-call and per-seat timing, a status line that counts live calls, and a stop control that cuts open streams.
- A result screen with the ranking, the reason the winner won, an agreement badge and per-agent statistics. Answers are rendered as GitHub-flavoured Markdown and wide content no longer widens the page.
- A History drawer with search and grouping by date, JSON export and import of a session record, and an empty state that offers the sample record.
- An inspector that shows every call with its prompt, reply, timing, votes and a judge-by-answer matrix, plus a replay view that never calls a provider.
- A recorded sample session that replays without a key.
- A Settings screen for general options, models, data and about.
- A home screen with a looping demo of the council.
- A GitHub star count in the top bar, fetched from the public GitHub API without a token, cookie or referrer. If the request fails, only the number is missing.

#### App

- Installable as a PWA. The app shell works offline; model calls still need the network. A prompt appears when a new build is ready.
- English and Turkish interface, light, dark or system theme, and reduced motion that follows the system setting.
- Inter and JetBrains Mono ship in the build with Turkish subsets.
- A warning banner when browser storage is unavailable, and a message when an older tab blocks the database upgrade.

#### Project

- README with a live demo link and screenshots, plus `ARCHITECTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md` and an MIT `LICENSE`.
- GitHub Actions CI (lint, tests and build) and a GitHub Pages deploy on every push to `main`.
- Vitest unit tests, a Playwright end-to-end suite that runs offline, and an optional real-model end-to-end spec that is skipped unless a gateway key is set.

### Notes

- Planned for a later version and not part of `0.1.0`: a command-line tool, CLI-backed seats and a local bridge. See [ARCHITECTURE.md](ARCHITECTURE.md).
- Known limitations are listed in the [README](README.md#roadmap-and-known-limitations).

[Unreleased]: https://github.com/sametkabay/agent-council/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/sametkabay/agent-council/releases/tag/v0.1.0
