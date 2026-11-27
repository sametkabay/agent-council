# Agent Council — agent notes

Local git repository. There is no `origin`.

- Work on `feat/*` or `fix/*` from local `main`.
- Open a Paperclip review request (branch, head SHA, test evidence). Do not open a GitHub pull request.
- Reviewer approval is bound to that SHA. Tech Lead merges that SHA into local `main` only after approval. No force push.
- Do not add a remote, tag, release, or npm publish.
- Do not put secrets, `.env`, or API keys in the tree, issues, or docs.
- Commit messages stay free of `Co-Authored-By` and `Made with Cursor` trailers.
- Hooks run. Do not pass `--no-verify`.

## Checks

`npm run lint`, `npm test`, and `npm run build` must pass before a review request.

## Layout

- `src/core` — headless council engine, fake model, redaction, demo-recording parser.
- `src/providers-http` — direct browser provider clients (BYOK). `src/vault` — key storage. `src/storage` — IndexedDB history and model library. `src/models` — model library types, import/export, migration.
- `src/hall` — setup, result screens and session runner. `src/inspector`, `src/replay` — milestone stubs.
- `src/demo/sample-session.json` — `agent-council/demo-session` v1 fixture.

Specs live outside the repo, in `~/Projects/agentic/docs/agent-council/`.
