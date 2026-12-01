# Security policy

## Reporting a vulnerability

Use [GitHub Security Advisories](https://github.com/sametkabay/agent-council/security/advisories/new) for this repository. Do not open a public issue for a vulnerability that could expose user API keys.

## What this app stores

Agent Council is a static client. There is no backend and no server-side secret store.

- The API key for each provider lives in the current browser tab (`sessionStorage`) and is gone when the tab closes.
- **Remember on this device** copies one key to `localStorage`. Leave it unticked on a shared computer.
- Keys leave the machine only when the browser calls the provider you picked. Saved sessions, the model library, logs and exports never contain a key.
- Prefer **restricted, rotatable** keys. Clear site data on a shared computer.
- Anthropic calls send `anthropic-dangerous-direct-browser-access`. Treat that key as exposed to the origin that made the call, not as a server secret.
- A custom endpoint receives your key at the base URL you enter. Check the host before you paste a key.
- Do not paste keys into unofficial forks or lookalike sites of this app.

## Out of scope (expected for a BYOK client)

- Keys readable from browser storage by same-origin XSS, browser extensions, or anyone with access to the browser profile
- LLM prompt injection and jailbreaks (agents have no tools or code execution)
- Provider CORS limits when the app is hosted on a different origin
- Cost and quota use when many seats share one key
