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
- `src/hall` — setup, result screens and session runner. `src/history` — History drawer. `src/inspector`, `src/replay` — call inspector and replay view.
- `src/demo/sample-session.json` — `agent-council/demo-session` v1 fixture.

Specs live outside the repo, in `~/Projects/agentic/docs/agent-council/`.

## Visual UI check

Any change a user can see is checked in a real browser, not only in jsdom.

1. Serve the build on its own port. Never stop the preview on 4173; it is not yours.
   `npm run build && npx vite preview --port 4180 --strictPort`
   If Vite refuses because 4173 holds the lock, build with `vite build --outDir /tmp/ac-dist` and add `--outDir /tmp/ac-dist --bypass-lock` to the preview.
2. Take a desktop (1440×900) and a mobile (390×844) screenshot:
   `node ~/Projects/agentic/tools/ui-shot.mjs http://127.0.0.1:4180/ <outDir> [--click "selector"]...`
3. Open the PNGs and `report.json`. Look for console errors, horizontal overflow and CLS at or above 0.1, and fix what you find.
4. Stop your own preview when you are done. Put what you saw in the issue comment.
