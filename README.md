<p align="center">
  <img src="docs/readme/banner.jpg" alt="Agent Council banner" width="100%">
</p>

<h1 align="center">Agent Council</h1>

<p align="center">
  An open-source council for Zibby. Several agents answer the same question in parallel, score each other anonymously, and revise. Zibby holds the model keys and bills credits per call — no visitor API keys.
</p>

<p align="center">
  <a href="https://github.com/sametkabay/agent-council/actions/workflows/ci.yml"><img src="https://github.com/sametkabay/agent-council/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://sametkabay.github.io/agent-council/">Live demo</a> · <a href="#quick-start">Run it locally</a> · <a href="ARCHITECTURE.md">Architecture</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.gif">
    <img src="docs/readme/hero.gif" alt="The council hall on the home screen: four seats write, read each other and revise in the built-in demo" width="900">
  </picture>
</p>

## Why it's interesting

- **Parallel answers.** Two to six seats (three by default) answer the same question at once.
- **Anonymous peer scoring.** After each round every agent scores the others' answers without knowing who wrote them. An agent never scores its own answer.
- **Revision rounds.** Critiques go back to their authors, who accept, partly accept or reject them. Two to four rounds (two by default).
- **Ranking is code, not a model.** Scores are combined by median, then Borda count. The winner is shown first, with a short line on why it won.
- **Zibby credits, no visitor keys.** Model calls go through Zibby's `/api/ai` proxy. Credits are billed on the host; this app never asks for a provider API key.
- **Replay and inspect.** Every call, its timing and its text can be read in the inspector. A sample recording replays without any key.

## Quick start

Requires Node 24.

```bash
npm ci
npm run build && npm run preview   # production build, served locally
npm run dev                        # development server
```

Open the URL the command prints (`npm run preview` normally uses <http://localhost:4173/>).

- **No key needed.** Open **History** (clock icon, or `H`) and pick **Sample record (demo replay)**. It steps through a recorded three-seat, two-round session and calls no provider. **Import a record (.json)** opens an exported session the same way.
- **Catalog models.** The library seeds Zibby's text catalog. Pick a model for every seat and for the referee, then start. Session history stays in this browser.

`dist/index.html` does not open from `file://`. Use `npm run preview` or any static host.

## Features

- **Setup.** 2–6 seats and 2–4 rounds. A provider and a model per seat. The referee is a required choice: no referee, or a model that shortens a long winning answer.
- **Models.** Claude, GPT, Grok, GLM and Kimi from the Zibby catalog. Visitor keys and custom endpoints are not used on this line.
- **Model library.** Save catalog picks once and reuse them across sessions. Import and export never include secrets.
- **Live hall.** Each seat moves from waiting to thinking to done on its own. Answers stream as they arrive, and reasoning is shown where the model emits it.
- **Result.** The ranking with the winner first, the reason it won, and a referee summary for long answers. The full text is always available.
- **History.** Saved sessions with search, grouped by date. Export a record as JSON and import it again.
- **Inspector and replay.** Every call with its timing, prompt and reply. Replay never calls a provider.
- **Privacy.** There are no visitor provider keys to store. Stored records are scrubbed before they are saved.
- **GitHub star count.** The top bar asks the public GitHub API for the repository's star count, without a token, cookie or referrer. If that fails, only the number is missing.
- **Language and theme.** English and Turkish. Light, dark or system theme, set in **Settings → General**. Reduced motion follows the system setting.

## Gallery

| | |
| --- | --- |
| ![Sample record replay opened from History, with the inspector beside the hall](docs/screenshot-history-replay.png) | ![Call inspector showing one critique call, its votes and the judge × answer matrix](docs/screenshot-inspector.png) |
| History → **Sample record**: a recorded three-seat session replays step by step, with no provider calls. | Inspector: one critique call with its votes, and the judge × answer matrix with median, Borda count and rank. |
| ![Result screen with the podium, the winning answer and why it won](docs/screenshot-result.png) | ![Settings, adding an OpenAI model with an empty API key field](docs/screenshot-settings.png) |
| Result: the podium, the winning answer with why it won, and the other answers. | Settings → Models: adding a model. The API key field is empty until you paste your own. |
| ![The home screen on a 390 px wide phone](docs/screenshot-mobile.png) | ![Short animation of the home screen demo: seats write, read each other and revise](docs/readme/demo.webp) |
| A phone, 390 px wide: the seats stack in one column. | The home screen demo: seats write, read each other and revise. |

## Architecture

The app is a single Vite package. The engine is headless and the UI sits on top of it. [ARCHITECTURE.md](ARCHITECTURE.md) has the details. In short:

- `src/core`: the council engine (`runCouncil`), the event log, redaction and the configuration schema.
- `src/providers-http`: browser clients for each provider. Provider differences stay in this folder.
- `src/vault`: kept for shared types with the BYOK `main` line; unused for visitor keys here.
- `src/storage`: IndexedDB for session history and the model library.
- `src/hall`, `src/history`, `src/inspector`, `src/replay`: the screens.

## Configuration

| Setting | Where | Purpose |
| --- | --- | --- |
| `BASE_PATH` | build | Pins an absolute base path, for example `BASE_PATH=/agent-council/ npm run build`. The default is a relative base, so the build runs from any folder. |
| `PREVIEW_ALLOWED_HOSTS` | `vite preview` | Comma-separated extra host names the preview server accepts besides localhost. |

This Zibby build does not take visitor provider keys. Do not put secrets in the repository.

## Scripts

```bash
npm run dev       # development server
npm run build     # type-check and build the static site into dist/
npm run preview   # serve dist/
npm test          # Vitest with coverage
npm run lint      # oxlint
npm run e2e       # Playwright end-to-end suite
```

Git hooks (`prepare` / `simple-git-hooks`) are not installed on this Zibby line: the host zip scan rejects setup scripts (same decision as Agent Arena). Run `npm run lint` and `npm test` yourself before a review request. `scripts/commit-msg-check.mjs` rules still apply to commit messages.

### End-to-end tests

`npm run e2e` builds the app, serves it on port 4183 and runs the Playwright suite on headless Chromium (one worker on macOS; WebKit is disabled there). Every test is offline: a request that leaves the preview is aborted, and `window.__zibbyAiMock` drives the kit mock. The first time, install the browser with `npx playwright install chromium`.

`e2e/real-model.spec.ts` is an optional exception. It runs one full session against an OpenAI-compatible gateway and is skipped unless `LITELLM_KEY` is set. `LITELLM_URL` and `LITELLM_MODELS` (comma-separated) override the gateway and the seats. The key is read from the environment only.

### Fonts and demo recording

Inter and JetBrains Mono (SIL Open Font License) ship in the build, each with a small Turkish subset. Rebuild the subsets with `node scripts/subset-fonts.ts` after changing the font packages or the character set.

`src/demo/sample-session.json` is a recorded session. Re-record it with `node scripts/record-demo.ts [--model <name>]`. The script drives a locally installed, signed-in `cursor-agent` CLI, reads no key or `.env` file, redacts the events, and refuses to write a file that holds a key, an e-mail address or a local path. Replay never calls a provider.

## FAQ

**Where do my keys go?** Only to the provider you picked, straight from your browser. They stay in this tab unless you tick **Remember on this device**, and they are never saved in a session, a record or an export.

**Is there a backend?** No. The app is static. History lives in IndexedDB in your browser.

**Why is the model not preselected?** You choose the models. Nothing is chosen for you, so you always see which model answered.

**Does it cost anything?** Calls to a provider are billed by that provider, to your account. The sample record costs nothing.

**Can I use a local model?** Use the Ollama preset or a custom OpenAI-compatible endpoint. The endpoint must allow browser requests from the app's origin (CORS).

## Roadmap and known limitations

Planned for v0.2, not built yet: a command-line tool (`init`, `ask`, `config`), CLI-backed seats, and a localhost `agent-council serve` bridge. See [ARCHITECTURE.md](ARCHITECTURE.md).

Known limitations today:

- Calls run in the browser, so each provider must allow browser requests (CORS). Some providers are marked experimental.
- Keys live in browser storage. Anyone with access to this origin or this browser profile can read them. See [SECURITY.md](SECURITY.md).
- A hidden tab can still freeze an open stream; the client ends a silent stream when the tab returns so the engine can retry.
- iOS has no install prompt; use Share → Add to Home Screen. Browser storage for an unused installed app may be cleared after about seven days on iOS.
- Keys that you did not choose to remember live in `sessionStorage` and are cleared when a standalone app window closes, just like closing a tab.
- The service worker precaches only this origin's build output. It never caches provider requests or API keys.
- If a referee summary fails, the full winning answer is shown instead.
- History is per browser. There is no sync between devices.

## Deploying

Pushes to `main` run [CI](./.github/workflows/ci.yml) and [deploy](./.github/workflows/deploy.yml) to GitHub Pages at [sametkabay.github.io/agent-council](https://sametkabay.github.io/agent-council/). Production builds use `BASE_PATH=/agent-council/`. To deploy a fork, enable **Settings → Pages → Source: GitHub Actions** and change that base if your repository has another name.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and the review flow, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations. To report a security problem, follow [SECURITY.md](SECURITY.md).

## License and credits

MIT. Copyright (c) 2026 Samet Kabay. See [LICENSE](LICENSE).

Inter and JetBrains Mono are licensed under the SIL Open Font License 1.1. This package is private and is not published to npm.
