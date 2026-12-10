# QA Desk app

A tester's re-skinned Jira. The product is the page in `web/` published as a **Claude artifact**
(`node artifact/build.mts`, see `artifact/README.md`); testers install only the extension and helper in `auto-qa/`.
The analysis lives in `web/core/` (shared, no Node or browser APIs) and the judgment in skills (the `qa-tools` plugin, `plugins/qa-tools/skills/`).

`server/` is development tooling now: its connectors feed `artifact/build.mts` (the snapshot), and its routes are a
CLI-style way to run `build-test-cases` and keep approved tests in the repo (`data/testcases/`). The page no longer
calls it. Preview the built page with any static server on `artifact/dist/`.

```
cd app
npm install
npm start            # http://127.0.0.1:4200/
npm test             # tsc --noEmit (npm run typecheck), then the unit tests
```

The server bundles the page's code (`web/main.ts` and `web/core/`, with esbuild) into `/app.js` on every request, so an
edit shows on reload. Node runs the server's `.ts` files directly (Node 22.18 or later).

## Connectors (`qadesk.config.json`)

Every outside tool is a swappable connector:

| Kind | Now | Notes |
|---|---|---|
| Tracker | `jira-mcp`, or `snapshot` as a fallback (`auto` picks one) | QA Desk's server is an MCP client of the Atlassian MCP with OAuth. No API tokens. |
| Code | `github-gh` | Uses your own `gh auth`. Finds commits, PRs and branches that mention the ticket key, plus the files they changed. |
| Flags | `growthbook-stub` | Reads GrowthBook-style payloads per environment from local files. Real GrowthBook comes later. |

### Jira sign-in (one time)

```
npm run jira:login            # opens the Atlassian consent page, then tests a call
npm run jira:login -- --check
npm run jira:login -- --logout
```

QA Desk's Atlassian sign-in is saved in `~/.qa-desk/atlassian-oauth.json`, readable only by you. Until you sign in,
QA Desk shows `data/snapshots/KAN.json`, a saved Atlassian MCP response, with a banner saying so.

## Safety

- The server listens on 127.0.0.1 only and rejects other `Host` headers (DNS-rebinding guard).
- The API is read-only for now; writing back to Jira comes in QAD-20.
- Jira text is untrusted: the UI escapes everything before rendering its small markdown subset.

## Testing QA Desk itself

`node artifact/build.mts && node app/dogfood/serve.ts` serves the built page at http://127.0.0.1:4203/?helper=1 with
a stand-in for claude.ai, Jira and the helper: nothing reaches a real Jira, and Jira calls are logged in the page
(`window.__calls`). `?scenario=<name>` plays a scripted walk-through (see `app/dogfood/stand-in.js`); `?history=1`
also loads Auto QA results saved on this computer.

QA Desk's own test cases are in `.qa/cases/qa-desk.json` (QAD-65). Auto QA runs them in Chrome, from the terminal:

```
env -u ANTHROPIC_API_KEY node auto-qa/scripts/run-case.mts .qa/cases/qa-desk.json [--only QAD-65-TC3]
```

About 30-60 s and $0.40-0.70 a case. 4203 is an allowed target in `auto-qa/config/allowed-urls.json`, not a page that
may start runs.
