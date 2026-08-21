<div align="center">

# barlume

**An invisible AI copilot that watches a candlestick chart on your screen and reads it like a day trader.**

Bring your own AI key (OpenAI · Anthropic · Google Gemini). Forked from [shadow](https://github.com/rudrathegod/shadow), the meeting/coding overlay, and repointed at chart reading instead of conversations.

</div>

---

> [!IMPORTANT]
> **Read this first.** barlume is not a licensed financial advisor, and nothing it outputs is financial advice — it's a vision model pattern-matching on a screenshot, and it will misread charts. You are responsible for every trade you place. Never risk money you can't afford to lose. It also tries to stay out of screen recordings/shares (see below), which is **best-effort, not guaranteed** — don't rely on it for anything where being seen has legal or contractual consequences.

---

## What it does

barlume floats a small glass panel on top of everything. It captures your **screen** and sends it to a vision-capable AI model, which reads the candlestick chart like a discretionary day trader would: trend, structure, support/resistance, candle patterns, momentum, and any indicators drawn on screen (EMA/VWAP/RSI/MACD/Bollinger).

| Feature | How to trigger | What it does |
|---|---|---|
| **Scan chart** | `⌘` `↵` or the *Scan chart* button | one read of whatever's on screen right now: LONG/SHORT/HOLD/WAIT + entry/stop/target |
| **Watch** | `⌘` `G` or the ▢ toolbar button | re-reads the chart on a timer (default 20s, configurable in Settings) so the call stays current as price moves, without repeating itself when nothing's changed |
| **Ask anything** | type + `↵` | free-form question, grounded in the chart + your recent reads |
| **Smart** toggle | pill in the box | switches to a smarter (slower) model |

It's designed to sit over your broker or TradingView tab during the trading day, and to be **invisible in screen shares** so it stays your private assistant.

---

## Install

### Option A — Install the built app (no terminal needed after this)

1. `npm install && npm run dist` builds **`dist/barlume-mac.zip`** — a universal (Intel + Apple Silicon) build.
2. Double-click the zip to unzip it. You'll get **`barlume.app`**.
3. Drag **`barlume.app`** into your **Applications** folder.
4. **First open (important):** barlume is ad-hoc signed, not signed with a paid Apple certificate, so macOS refuses to open it normally the first time:
   - **Right-click** `barlume.app` → **Open** → click **Open** in the dialog.
   - If macOS instead says **"barlume is damaged and can't be opened,"** open **Terminal** and run:
     ```bash
     xattr -cr /Applications/barlume.app
     ```
     Then double-click `barlume.app` again. (This just tells macOS "yes, I trust this app I built." It's safe.)

After that, barlume opens normally from Spotlight/Launchpad like any other app.

> **Rebuilding resets permissions.** macOS ties the Screen Recording grant to the exact signed build. If you rebuild and reinstall (`npm run dist` again, drag the new `barlume.app` over the old one), you'll need to re-grant Screen Recording once.

### Option B — Run from source (developers)

```bash
git clone <this-repo>
cd barlume
npm install
npm start
```

`npm run pack` builds an unpackaged `.app` into `dist/mac-arm64/` (fast, for local testing); `npm run dist` builds the distributable universal zip described above; `npm run dist:win` builds a Windows zip.

## First launch — the 1-minute setup

### Step 1 — Grant Screen Recording permission (macOS)
The first time barlume tries to capture your screen, macOS prompts for **Screen Recording** access. Grant it to barlume, then fully quit and reopen the app — macOS doesn't apply a freshly-granted permission to an already-running process.

### Step 2 — Add your AI key
Click the **⋯** (more) button → paste an API key for OpenAI, Anthropic, or Google Gemini. All three read images, which is what chart analysis needs. Pick **Smart** for the more capable (slower) tier, or leave it off for faster/cheaper reads.

### Step 3 — The Zoom setting (only if you screen-share)
barlume is hidden from most screen shares automatically. **Zoom needs one setting:** Zoom → Settings → Share Screen → Advanced → Screen capture mode → **"Advanced capture with window filtering."** Avoid "without window filtering" — that mode reveals barlume.

---

## How to use it

Default shortcuts (all rebindable in Settings → Keys):

| Key | Action |
|---|---|
| `⌘` `↵` | Scan the chart on screen right now |
| `⌘` `G` | Start / stop watching (auto re-scan on a timer) |
| `⌘` `\` | Panic — collapse barlume to just the toolbar; press again to bring it back |
| `⌘` `↑` / `⌘` `↓` | Scroll the feed |
| `⌘` `K` | Focus the input box to ask a question |
| `⌘` `,` | Open Settings |
| `⌘` `⇧` `X` | Quit |

### On Windows
Same shortcuts with `Ctrl` instead of `⌘`. The first scan prompts for screen-share access — click Allow.

---

## How it works (under the hood)

Electron, three pieces:

- **`main.js`** — window creation, global shortcuts, screenshot capture, the LLM feature runner, IPC.
- **`preload.js`** — the API surface between renderer and main, exposed as `window.barlume`.
- **`renderer/`** — the glass panel UI (vanilla JS, no framework, no bundler).
- **`src/`** — `llm.js` (OpenAI/Anthropic/Gemini behind one streaming interface), `prompts.js` (the trading-analyst system prompts and per-mode context builders), `store.js` (JSON settings file), `screen.js` (screenshot capture).

Every "read" (manual scan or a watch tick) is a screenshot + your last few reads sent to the model, so it doesn't contradict itself tick to tick. See `CLAUDE.md` for the full architecture notes.

**Invisibility** is `setContentProtection` + `alwaysOnTop('screen-saver')` + `type: 'panel'` on macOS + `setHiddenInMissionControl`. Best-effort, not a guarantee — see the warning at the top.

---

## Troubleshooting

- **Nothing happens on Scan / Watch** — check Screen Recording permission is granted (macOS) and that you've added an API key with a valid model in Settings.
- **"Add your ... API key" error** — the selected provider has no key set, or the model field is empty.
- **Stuck on "Working"** — a request times out after 45s of no tokens and retries once; a genuine outage will surface as an error.
- **barlume is visible in a screen share** — see the Zoom setting above; other apps should already exclude it.

## Privacy

Screenshots go directly from your machine to whichever AI provider you configured, using your own API key. barlume has no backend of its own and doesn't collect anything. Settings (including API keys) are stored locally in a JSON file in your OS's app-data directory.

## Credits & license

Forked from [shadow](https://github.com/rudrathegod/shadow). UNLICENSED — personal-use fork, not published.
