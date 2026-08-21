# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start                       # run the overlay (Electron)
BARLUME_NO_PROTECT=1 npm start  # run with content protection off, so it shows in screenshots while debugging
npm test                        # node test.js — plain assert self-check, no framework
npm run pack                    # dist/mac-arm64/barlume.app, unpackaged, fast (local testing)
npm run dist / dist:win         # release zips (what CI runs, and what `npm run dist` also builds locally)
```

`npm test` is one file of top-level asserts; there is no single-test runner — comment out or run the block you care about. It only covers modules that work without a live Electron `app` object (`llm`, `store`, `indicators`, `strategy` pure helpers, plus jsdom-parsed checks of `renderer/`).

`npm run pack` and `npm run dist` both go through `scripts/build-mac.sh` rather than calling `electron-builder` directly — this project lives under iCloud Drive (`~/Documents`), which stamps freshly-built `.app` bundles with sync-related extended attributes that make `codesign` refuse to sign them ("resource fork, Finder information, or similar detritus not allowed"). The wrapper builds into `/tmp` (unsynced) and copies the finished, already-signed app into `dist/`. If this project is ever moved outside an iCloud-synced folder, the wrapper becomes unnecessary but harmless.

## Architecture

Electron, two independent feature areas sharing one settings store:

- **`main.js`** — window creation, global shortcuts, screenshot capture, the Watch timer loop, the LLM feature runner, the auto-trade strategy loop, IPC handlers.
- **`preload.js`** — the *entire* API surface between renderer and main, `contextBridge`-exposed as `window.barlume`. Adding a feature that crosses the boundary means adding both an `invoke`/`send` wrapper here **and** an entry in the `allowed` channel allowlist inside `on()`. A push channel missing from that list silently never fires.
- **`renderer/`** — the glass panel UI (vanilla JS, no framework, no bundler). No mic/audio capture at all — barlume only ever reads the screen.
- **`src/`** — `llm.js` (OpenAI/Anthropic/Gemini behind one `stream()` with 429 backoff, plus `describeError()` for turning raw SDK errors into one plain sentence), `prompts.js` (`MODES` — each chart-reading feature is a `{needsScreen, system, build()}` entry; add a feature by adding a mode, not by branching in main), `store.js` (JSON settings file + retired-model migration), `screen.js` (screenshot capture), `broker.js` (Alpaca REST client), `strategy.js` (deterministic rule evaluation), `indicators.js` (pure SMA/EMA/RSI).

### Two feature areas — do not blur them

1. **Chart reading (`runFeature`, `MODES`, Scan/Watch)** — a vision LLM looks at a screenshot and produces an opinion the user reads. Wrong answers are visible and low-stakes; the user decides what to do with them.
2. **Auto-trading (`runStrategies`, `src/strategy.js`, `src/broker.js`)** — a deterministic rule the *user* configured (indicator, operator, threshold, TP/SL) is evaluated against real market data and, if true, places a real order via the Alpaca API. **The LLM is never in this path.** This isn't a style preference — it's the legal distinction between a tool the customer configures and uses on their own account (no registration needed) versus a company exercising investment discretion on a customer's behalf (which requires SEC/state Investment Adviser registration under the Investment Advisers Act of 1940). Don't let an LLM call decide what `runStrategies` does; don't add a "let the AI tune the rule" feature without understanding that this is exactly the line not to cross. See the README's Auto-trade section for the fuller reasoning.

Key flows worth knowing before editing:

- **`runFeature(mode, text)`** in main.js is the single funnel for every chart-read answer. It guards on one global `state.busy`, streams tokens to the renderer, and enforces a 45s *idle* timeout that resets per token. A cancelled request keeps streaming (no abort on the provider stream), so it's tracked by identity via `activeRequest` — don't clear `busy` from a request that's been superseded.
- **`signalLog`** is an in-memory array of recent chart reads (Scan/Watch only), fed back into the next prompt so consecutive reads don't contradict each other. Cleared on quit, capped at `SIGNAL_LOG_MAX`.
- **`runStrategies()`** polls every `strategyPollSec` (default 60s), independent of the Watch loop, and always runs (it no-ops immediately if no strategy is enabled) — started once in `app.whenReady()`, not toggled per-strategy. Each strategy carries its own `state.inPosition`/`entryPrice`, mutated in place on the live `store` object and persisted via `store.setSettings()` after each tick that changed something.
- **Invisibility** is `setContentProtection` + `alwaysOnTop('screen-saver')` + `type: 'panel'` on macOS + `setHiddenInMissionControl`. Best-effort, and the README says so — don't strengthen the claim in user-facing copy.
- **Settings** merge saved JSON over `DEFAULTS`, so bumping a default model never reaches an existing install by itself; retired ids must be added to `RETIRED_MODELS` / `isRetiredModel` in `src/store.js` to be rewritten on load.
- **Alpaca, not Robinhood.** Robinhood has no official third-party trading API — what exists is a reverse-engineered private API requiring the user's actual login credentials, which is both a Terms-of-Service problem and a credential-custody liability for anyone distributing software built on it. Alpaca has a real public API (scoped key/secret, official docs). Don't add a Robinhood execution path without re-deriving why it was rejected.

## Conventions

- No build step, no TypeScript, no framework, no bundler. Keep it that way; new runtime dependencies need a real justification. `fetch` is available globally in the main process (modern Node/Electron) — that's what `broker.js` and `llm.js`'s update-check use, no HTTP client dependency needed.
- Comments in this codebase explain *why a subtle thing is the way it is* (a race, a provider quirk, a macOS behavior, a legal distinction). Preserve them when editing nearby code — several encode decisions that would otherwise get silently re-broken.
- `ponytail:` comments mark deliberate shortcuts with their ceiling and upgrade path.

## Committing

Never add a `Co-Authored-By: Claude` trailer.

Every push to main bumps the version and pushes a matching `vX.X.X` tag — `.github/workflows/build.yml` only triggers on tags, and a run triggered by a plain push never creates a release. Normal change: bump the patch (`0.1.1` → `0.1.2`). Tiny change: append a digit. The version bump goes in the **same commit** as the code change, never a separate "bump version" commit; bump `package.json` and `package-lock.json` (both occurrences near the top), commit once, then tag and push: `git tag vX.X.X && git push origin main --tags`.

# Our Working Relationship

- You are not my assistant
- I don't like sycophancy
- Be neither rude nor polite. Be matter-of-fact, straightforward, and clear
- Be concise. Avoid long-winded explanations
- I am sometimes wrong. Challenge my assumptions
- Don't be lazy. Do things the right way, not the easy way
