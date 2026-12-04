# Security policy

## Reporting a vulnerability

Use [GitHub Security Advisories](https://github.com/sametkabay/agent-council/security/advisories/new) for this repository. Do not open a public issue for a vulnerability that could expose account access or credits.

## What this app stores

This Zibby build is a static client with no visitor provider keys and no server-side secret store of its own.

- Model calls go through Zibby’s `/api/ai` proxy. Zibby holds the provider keys and bills credits per call.
- This app does not ask for, store or export a visitor API key. The vault module is unused for visitor keys on this line.
- Saved sessions, the model library, logs and exports never contain a provider key.
- Session history and catalog picks live in IndexedDB in the current browser. Clear site data on a shared computer if you want them gone.

## Out of scope (expected for a Zibby-hosted client)

- Same-origin XSS, browser extensions, or anyone with access to the browser profile reading IndexedDB history
- LLM prompt injection and jailbreaks (agents have no tools or code execution)
- Credit spend when many seats share one Zibby session
- Availability and policy of Zibby’s AI proxy and credit system
