# Contributing to Agent Council

Thanks for taking the time to contribute. The [code of conduct](./CODE_OF_CONDUCT.md) applies to this project.

## Setup

1. Fork and clone the repository.
2. Use Node 24 (`engines` requires 24 or later).
3. Run `npm ci`. It runs `prepare`, which installs a **pre-commit** hook through [simple-git-hooks](https://github.com/toplenboren/simple-git-hooks). The hook runs `npm run lint && npm test`.
4. Run `npm run dev` and open the URL it prints.

The hook does **not** run `npm run build` (it is slower; CI still builds). Please do not skip it. In an emergency you can use `git commit --no-verify`; CI on the pull request will still run lint, tests, and build.

## Commit messages

- Write a short subject that describes the change a reader will see.
- Do not put internal ticket ids (`AGE-123`) or private host names in the subject or the body. A **commit-msg** hook rejects those ids.
- Name branches `feat/<slug>` or `fix/<slug>` without ticket prefixes.

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` | [oxlint](https://oxc.rs/docs/guide/usage/linter.html) over the repository, warnings fail the run |
| `npm test` | Vitest with v8 coverage. Lines and statements must stay at 80% or more, and the core engine, provider clients, vault and model library have stricter thresholds |
| `npm run build` | `tsc -b` and the Vite production build |
| `npm run e2e` | Playwright suite against the production build. Run it for changes that touch the UI |

Before opening a pull request, run `npm run lint`, `npm test` and `npm run build`. For a change a user can see, also check the screen in a real browser at 1440×900 and at 390×844, in light and dark, and say what you saw in the pull request.

## Pull requests

- Keep a pull request focused on one feature or fix. Name the branch `feat/<slug>` or `fix/<slug>`.
- Describe what changed, why, and which checks you ran.
- Keep the layers apart: provider differences stay in `src/providers-http`, the engine in `src/core` does not know about any provider or the UI.
- Never commit a `.env` file, an API key or personal data. Tests use obviously fake keys; keep it that way.
- Discuss larger features in an issue first. `ARCHITECTURE.md` lists what is out of scope for the first milestone.

## Translations

The interface has ten languages, listed once in `src/i18n/languages.ts` (English, Turkish, Spanish, Chinese, Portuguese, French, German, Japanese, Korean and Russian). UI strings live in one JSON file per language, `src/i18n/locales/<code>.json`, and the home-screen demo's sentences in `src/demo/ambient/text/<code>.json`. English is the source: when you add or change a string, add it to all ten files. `src/i18n/i18n.test.ts` checks that every language has the same keys, no empty value, matching `{placeholders}` and no English left over (a word that is the same in a language, such as a brand or a loan word, goes in the test's short allow list). The type checker also fails on a missing key. The council engine keeps its own `en`/`tr` setting; every other language maps to `en` there (`engineLang`).

To add a language: add it to `LANGUAGES`, to the loader tables in `src/i18n/index.ts` and `src/demo/ambient/script.ts`, to the `locales` list in the first-paint script in `index.html` (`src/build/firstPaint.test.ts` compares it), and write the two JSON files.

## Providers

A new provider is a preset in `src/providers-http/providers.ts` plus, if its wire format is new, an adapter next to the existing ones in `src/providers-http/wire.ts`. Add tests with a fake `fetch`; no test may reach the network.
