# Agent Council — agent notes

Public origin: `https://github.com/sametkabay/agent-council`. Pushes and pull requests to `main` run CI; a push to `main` also deploys GitHub Pages at `https://sametkabay.github.io/agent-council/`.

- Work on `feat/<slug>` or `fix/<slug>` from local `main`, without internal ticket prefixes in the branch name.
- Open a review request (branch, head SHA, test evidence). Reviewer approval is bound to that SHA. Merge that SHA into `main` only after approval.
- Do not force-push `main`. Do not push, tag, release, or npm publish unless Samet asks.
- Do not put secrets, `.env`, or API keys in the tree, issues, or docs.
- Commit messages stay free of internal ticket ids (`AGE-123`), `Co-Authored-By` and `Made with Cursor` trailers, and private host names.
- Hooks run. Do not pass `--no-verify`.

## Checks

`npm run lint`, `npm test`, and `npm run build` must pass before a review request.

On machines where WebKit is unstable, `npm run e2e` runs one headless Chromium worker. The WebKit project is not loaded there. Do not pass `--project=webkit`. Trace, video, and screenshot filmstrips stay off. Do not start e2e while another Playwright run or `ui-shot.mjs` is already going.

## Layout

- `src/core` — headless council engine, fake model, redaction, demo-recording parser.
- `src/providers-http` — direct browser provider clients (BYOK). `src/vault` — key storage. `src/storage` — IndexedDB history and model library. `src/models` — model library types, import/export, migration.
- `src/hall` — setup, result screens and session runner. `src/history` — History drawer. `src/inspector`, `src/replay` — call inspector and replay view.
- `src/demo/sample-session.json` — `agent-council/demo-session` v1 fixture.

Specs live outside this repository.

## Visual UI check

Any change a user can see is checked in a real browser, not only in jsdom.

1. Serve the build on its own port. Never stop a preview you did not start.
   `npm run build && npx vite preview --port 4180 --strictPort`
   If Vite refuses because another preview holds the lock, build with `vite build --outDir /tmp/ac-dist` and add `--outDir /tmp/ac-dist --bypass-lock` to the preview.
2. Take a desktop (1440×900) and a mobile (390×844) screenshot with the workspace screenshot tool `ui-shot.mjs`:
   `ui-shot.mjs http://127.0.0.1:4180/ <outDir> [--click "selector"]...`
3. Open the PNGs and `report.json`. Look for console errors, horizontal overflow and CLS at or above 0.1, and fix what you find.
4. Stop your own preview when you are done. Put what you saw in the issue comment.

### Real-model pass

Run this when a change touches streaming, call timing, seat status, the hall or the inspector, and before a release. The mocks cannot show what a real provider does.

1. Run one full council session end to end with real models (LiteLLM at `http://localhost:4000/v1`, Bearer auth). Type the key only into the browser BYOK field.
2. Call and seat times are above zero and realistic. No `0ms` anywhere, in the call list or the metrics.
3. Per-seat transitions: each seat moves waiting → thinking → done on its own. A slow seat never holds the fast ones back.
4. Streaming: the reply text grows live in the seat cards and in the inspector's live call.
5. Reasoning/thinking tokens show live where the model emits them (card toggle, inspector "Thinking").
6. Header alignment: the top bar spans the window with no gap on the right at 1440×900.
7. Desktop scroll at 1440×900: the page and the table stay fixed; only the log panel scrolls.
8. Check desktop 1440×900 and mobile 390×844, in light and dark.

The optional spec covers 2–8 (mobile and dark as overflow and header checks plus screenshots):

```
LITELLM_KEY=... npm run e2e -- e2e/real-model.spec.ts --project=chromium
```

It is skipped without `LITELLM_KEY`. `LITELLM_URL` and `LITELLM_MODELS` (comma separated) override the gateway and the three seats. Never put the key in traces, reports, screenshots, file names or fixtures: the spec turns trace, video and automatic screenshots off and sets the key from the page, so keep it that way. Look at the screenshots it writes to `test-results/`; the spec does not judge how they look.
