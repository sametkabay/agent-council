# Agent Council

Open-source, browser-native council. Several agents answer the same question in parallel, score each other anonymously, and revise. There is no hosted backend and no analytics.

This repository is local-only until a GitHub remote exists. Do not add a remote, push, tag, publish, or open a GitHub pull request.

## Run it in the morning

1. Install the locked dependencies: `npm ci`
2. Build and serve the static site: `npm run build && npm run preview`
3. Open the URL it prints (normally <http://localhost:4173/>). If that port is taken, Vite picks the next free one and prints it.
4. Open **History** (clock icon in the top bar, or `h`) and pick **Sample record (demo replay)** to step through a real recording in the inspector. It needs no key and sends no network request. **Import a record (.json)** in the same drawer opens an exported session the same way.
5. Optional, bring your own key: pick a provider and a model for every seat and for the referee, paste your key, and start. The key stays in this browser tab (`sessionStorage`) unless you tick "Remember on this device", and goes only to the provider you chose.

`dist/index.html` does not open from `file://`; use `npm run preview` or any static host.

## Scripts

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
npm run e2e
```

`npm test` runs Vitest with coverage. The pre-commit hook runs lint and tests. Do not skip hooks.

`npm run e2e` runs the Playwright suite (Chromium, WebKit and a Pixel 7 profile) against the production build, which it builds and serves itself on port 4183. It is not part of the pre-commit hook; run it before a review request. The first time, install the browsers with `npx playwright install chromium webkit`. Every request that leaves the preview is aborted, so the suite fails if the app ever reaches for a CDN or a provider.

`e2e/real-model.spec.ts` is the one optional exception: it runs a whole session against a local OpenAI-compatible gateway (LiteLLM) and is skipped unless `LITELLM_KEY` is set (`LITELLM_KEY=... npm run e2e -- e2e/real-model.spec.ts --project=chromium`). The key is read from the environment only. The checklist it follows is the "Real-model pass" in `AGENTS.md`.

Language and theme (Light, Dark, System) live in **Settings → General**, opened from the top bar or with Ctrl/⌘+`,` (deep link `#settings/general`). They apply at once and are remembered on this device. The colour contrast record for both themes is at the top of `src/styles/tokens.css`; a unit test keeps it in step with the tokens.

`npm run dev` opens the hall. The first screen is an ambient demo; **History → Sample record** is the no-key way to see a whole session. `npm run build` writes a static site to `dist/` with a relative base, so it can be hosted from any folder or GitHub Pages path (`BASE_PATH=/agent-council/ npm run build` pins an absolute base).

`src/demo/sample-session.json` is a real recording of a 3-seat, 2-round session. Re-record it with `node scripts/record-demo.ts [--model composer-2.5]`; the script drives your own signed-in `cursor-agent` CLI, reads no key or `.env`, redacts the events and refuses to write a file that holds a key, e-mail address or local path. Replay never calls a provider.

Fonts (Inter and JetBrains Mono, OFL) ship in the build. Each family has the stock Fontsource `latin` file plus a small Turkish subset in `src/assets/fonts/` (Ğ ğ Ş ş İ and ₺, weight axis kept; about 3 KB each) instead of the 83 KB `latin-ext` file. Rebuild the subsets with `node scripts/subset-fonts.ts` after upgrading the font packages or changing the character set. A character outside `latin` and the subset falls back to the system font.

## Product shape

- 2–6 agents (default 3), 2–4 rounds (default 2).
- Each round ends with scoring. Agents do not score themselves.
- Rank is by median, then Borda. The winner is shown first.
- Orchestration and ranking are code. A referee model only shortens a long winning answer, and only when the user picks that model. There is no default model.
- Keys are yours: they stay in this browser tab (`sessionStorage`) unless you choose "remember", and go only to the provider you picked. Pick a model for every seat and for the referee yourself; no model is preselected.
- The command-line tool, CLI-backed seats, and `agent-council serve` are later (v0.2). See `ARCHITECTURE.md`.

## License

MIT. Do not publish this package to npm.
