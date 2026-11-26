# Agent Council

Open-source, browser-native council. Several agents answer the same question in parallel, score each other anonymously, and revise. There is no hosted backend and no analytics.

This repository is local-only until a GitHub remote exists. Do not add a remote, push, tag, publish, or open a GitHub pull request.

## Scripts

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
```

`npm test` runs Vitest with coverage. The pre-commit hook runs lint and tests. Do not skip hooks.

`npm run dev` opens the hall. "Play the demo (no keys)" runs a full session against the mock model in your tab: no keys, no network. `npm run build` writes a static site to `dist/` with a relative base, so it can be hosted from any folder or GitHub Pages path (`BASE_PATH=/agent-council/ npm run build` pins an absolute base).

`src/demo/sample-session.json` is a real recording of a 3-seat, 2-round session. Re-record it with `node scripts/record-demo.ts [--model composer-2.5]`; the script drives your own signed-in `cursor-agent` CLI, reads no key or `.env`, redacts the events and refuses to write a file that holds a key, e-mail address or local path. Replay never calls a provider.

## Product shape

- 2–6 agents (default 3), 2–4 rounds (default 2).
- Each round ends with scoring. Agents do not score themselves.
- Rank is by median, then Borda. The winner is shown first.
- Orchestration and ranking are code. A referee model only shortens a long winning answer, and only when the user picks that model. There is no default model.
- Keys are yours: they stay in this browser tab (`sessionStorage`) unless you choose "remember", and go only to the provider you picked. Pick a model for every seat and for the referee yourself; no model is preselected.
- The command-line tool, CLI-backed seats, and `agent-council serve` are later (v0.2). See `ARCHITECTURE.md`.

## License

MIT. Do not publish this package to npm.
