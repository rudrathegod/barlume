<div align="center">

# barlume

**An open-source AI copilot that floats over your screen, watches a candlestick chart, and reads it like a day trader — while staying hidden from screen shares.**

Bring your own AI key (OpenAI · Anthropic · Google Gemini).

</div>

---

> [!IMPORTANT]
> **Please read this first.** barlume is not a licensed financial advisor, and nothing it outputs is financial advice — it's a vision model pattern-matching on a chart screenshot, and it **will** misread charts sometimes. You are responsible for every trade you place; never risk money you can't afford to lose. Separately, barlume tries to stay out of screen recordings/shares, but this is **best-effort, not guaranteed** — on macOS 15.4+ Apple can let modern capture tools see it anyway, and a phone camera always can. **You are responsible for how you use it.**

---

## What it does

barlume floats a small glass panel on top of everything. It captures your **screen**, sends it to a vision-capable AI model, and reads the candlestick chart like a discretionary day trader would: trend, structure, support/resistance, candle patterns, momentum, and any indicators drawn on screen (EMA/VWAP/RSI/MACD/Bollinger).

| Feature | How to trigger | What it uses |
|---|---|---|
| **Scan chart** | `⌘` `↵` or the *Scan chart* button | your screen right now — one read: LONG/SHORT/HOLD/WAIT + entry/stop/target |
| **Watch** | `⌘` `G` or the `▢` toolbar button | re-reads the chart on a timer (default 20s, configurable) so the call stays current, without repeating itself when nothing's changed |
| **Ask anything** | type + `↵` | your screen + your recent reads |
| **Smart** toggle | pill in the box | switches to a smarter (slower) model |

It's designed to sit over your broker or TradingView tab during the trading day, and to be **invisible in screen shares** so it stays your private assistant.

---

## Auto-trade (Settings → Auto-trade)

barlume can also place real orders on its own, on a timer — but only for rules **you** write, never for the AI's chart reads. In Settings → Auto-trade, you define a rule like *"buy 1 share of AAPL when RSI(14) < 30, take profit at +5%, stop loss at -2%"*; barlume evaluates that exact rule against real market data every `strategyPollSec` (default 60s) and executes it through your **Alpaca** account.

**Why the LLM is never involved here:** a company that lets an AI decide what to buy/sell and executes it on a customer's behalf is doing discretionary trading for them — in the US that requires SEC/state **Investment Adviser registration** under the Investment Advisers Act of 1940, real compliance obligations, and fiduciary duty. A tool that mechanically runs a rule *you* wrote, on *your own* account, with *your own* API key, doesn't cross that line — you're trading your own account with a tool, the same as any spreadsheet-driven order you'd place by hand. That's the entire reason Auto-trade only accepts deterministic indicator/operator/threshold rules and will never accept "let the model decide."

**Why Alpaca, not your broker's app:** Robinhood (and most retail broker apps) don't publish a real API for third-party software — the only way to automate them is reverse-engineered access using your actual login and MFA, which is against most brokers' Terms of Service and means handing a third-party app your real credentials. [Alpaca](https://alpaca.markets) has a genuine public trading API (a scoped key/secret, not your password), which is why it's what Auto-trade connects to.

- **Paper trading is on by default.** Toggle it off in Settings only when you're ready to risk real money.
- **Equities only, for now.** Options need contract (strike/expiry) selection, which is real added complexity that hasn't been built yet.
- **Every fill is logged** in the Trade log at the bottom of the Auto-trade tab.
- This is still not financial advice, and a rule that worked yesterday can lose money today — you are responsible for every rule you enable.

---

## Install

There are two ways to install barlume. **If you're not a developer, use Option A.**

### Option A — Download the app (easiest)

**macOS:**
1. Go to the [**Releases**](../../releases) page and download **`barlume-mac.zip`**.
2. Double-click the zip to unzip it. You'll get **`barlume.app`**.
3. Drag **`barlume.app`** into your **Applications** folder.
4. **First open (important):** because barlume is a free app without a paid Apple certificate, macOS will refuse to open it normally the first time. Do this once:
   - **Right-click** `barlume.app` → **Open** → click **Open** in the dialog.
   - If macOS instead says **"barlume is damaged and can't be opened,"** open the **Terminal** app and paste this line, then press Return:
     ```bash
     xattr -cr /Applications/barlume.app
     ```
     Then double-click barlume.app again. (This just tells macOS "yes, I trust this app I downloaded." It's safe.)

After that, barlume opens normally forever.

**Windows:**
1. Go to the [**Releases**](../../releases) page and download **`barlume-win.zip`**.
2. Right-click the zip → **Extract All...** to unzip it. You'll get a `barlume-win-unpacked` folder with `barlume.exe` inside.
3. Move that folder wherever you want to keep the app (e.g. `C:\Program Files\barlume`), then run **`barlume.exe`**.
4. **First open:** Windows Defender SmartScreen will likely say *"Windows protected your PC"* because the app isn't code-signed. Click **More info** → **Run anyway**. (This just means no paid certificate was used — the app itself is open source, see the code yourself.)

After that, barlume opens normally forever. No installer, no admin rights needed — it's a portable app.

### Option B — Run from source (developers)

You need [Node.js](https://nodejs.org) 18+ installed. No Xcode required.

```bash
git clone https://github.com/rudrathegod/barlume.git
cd barlume
npm install
npm start
```

To build your own app:
```bash
npm run pack          # creates dist/mac-arm64/barlume.app (on macOS)
npm run dist           # creates dist/barlume-mac.zip (universal, mac)
npm run dist:win      # creates dist/barlume-win.zip (on Windows, or via CI)
```
> Note: the packaged mac app is **ad-hoc signed** (no paid Apple certificate). macOS ties permission grants to the exact build, so **rebuilding resets the Screen Recording permission** — you'll grant it again. For everyday use, build once and keep it. The Windows build is unsigned too, so each rebuild re-triggers the SmartScreen warning.

---

## First launch — the 1-minute setup

When barlume opens the first time, a **built-in tutorial** walks you through everything below. You can reopen it anytime by clicking the **barlume logo** (top-left of the pill). Here's the same thing in writing.

### Step 1 — Grant permissions

**macOS:** barlume can't read a chart until macOS lets it see your screen. When you first Scan or Watch, macOS will prompt you — click **Allow**. If a prompt doesn't appear, add barlume manually:

- **Screen Recording:** System Settings → **Privacy & Security** → **Screen Recording** → turn on **barlume**. macOS may ask you to **quit & reopen** barlume — let it.

**Windows:** the first time you use a feature, a **"Share your screen or window"** picker will appear — choose the screen or window with your chart and click **Allow/Share**. There's no manual settings toggle to hunt down.

### Step 2 — Add your AI key (bring your own)

barlume uses **your own** API key, so it's free to run (you only pay your AI provider for what you use). Click the **`⋯`** button in the input box (or press `⌘` `,`) to open **Settings**, pick a provider, and paste your key:

| Provider | Get a key | Notes |
|---|---|---|
| **OpenAI** | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | Needs a vision-capable model (e.g. `gpt-4o`, `gpt-4o-mini`) — the defaults already are. |
| **Anthropic (Claude)** | [console.anthropic.com](https://console.anthropic.com) | Claude models read images natively — the default works out of the box. |
| **Google Gemini** | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | Also reads images natively. |

Your key is stored **only on your computer** (in `barlume-data.json`) and is sent **only** to that provider. barlume has no server and collects nothing. If a key is missing, invalid, or the model name is wrong, barlume tells you exactly what's wrong (e.g. *"Invalid Anthropic API key — check it in Settings"*) instead of a raw error.

### Step 3 — The Zoom setting (only needed for Zoom)

barlume is hidden from most screen-share tools automatically — **Google Meet, Microsoft Teams, and QuickTime need nothing.** **Zoom** has a specific setting that decides whether it respects barlume's "don't capture me" flag:

> **Zoom → Settings → Share Screen → Advanced → Screen capture mode → choose "Advanced capture with window filtering."**

**Why:** the *"...with window filtering"* modes tell Zoom to leave out windows that mark themselves as private — which is exactly what barlume does. The **"Advanced capture without window filtering"** mode grabs the raw screen and **will show barlume**, so avoid it.

---

## How to use it

- **`⌘` `↵` — Scan chart.** Reads whatever candlestick chart is on screen right now and gives a LONG/SHORT/HOLD/WAIT call with entry, stop, and target.
- **`⌘` `G` — Start/stop Watch.** Re-scans the chart on a timer (interval set in Settings) so the call stays current as price moves, without repeating a full explanation when nothing's meaningfully changed.
- **`⌘` `\` — Panic.** Collapses barlume instantly down to just the top bar if someone walks over. Press again to bring it back.
- **`⌘` `↓` / `⌘` `↑` — Scroll the feed** down / up without clicking it.
- **`⌘` `K` — Focus the input box** to ask a free-form question about the chart.
- **The `▢` button** (top bar) — same as `⌘` `G`: start/stop Watch. The green dot means it's live.
- **Smart** — flip it on for a smarter, more thorough model; off for fast and cheap.
- **Hide** collapses the panel to just the top bar. Drag barlume around by the **top pill**. Quit with `⌘` `⇧` `X`.

The panel is see-through and click-through — the empty space around it never blocks the app behind it.

### On Windows

Same shortcuts, with `Ctrl` instead of `⌘`. The first Scan or Watch prompts for screen-share access — click **Allow**.

---

## How it works (under the hood)

barlume is an [Electron](https://www.electronjs.org/) app, forked from [shadow](https://github.com/rudrathegod/shadow) (a meeting/coding overlay) and repointed at chart reading. Everything runs locally except the calls to your chosen AI provider — there's no microphone or system-audio capture at all, only the screen.

- **`main.js`** — window creation, global shortcuts, screenshot capture, the Watch timer loop, the LLM feature runner, the auto-trade strategy loop, IPC.
- **`preload.js`** — the API surface between renderer and main, exposed as `window.barlume`.
- **`renderer/`** — the glass panel UI (vanilla JS, no framework, no bundler).
- **`src/`** — `llm.js` (OpenAI/Anthropic/Gemini behind one streaming interface, plus friendly error classification), `prompts.js` (the trading-analyst system prompts and per-mode context builders), `store.js` (JSON settings file), `screen.js` (screenshot capture via `desktopCapturer`), `broker.js` (Alpaca REST client), `strategy.js` (deterministic rule evaluation — no LLM), `indicators.js` (pure SMA/EMA/RSI).

Every chart read — a manual Scan or a Watch tick — is a fresh screenshot plus your last few reads sent back to the model, so it doesn't contradict itself tick to tick. Responses **stream** into the panel word-by-word. Auto-trade rules run on a **completely separate loop** that never touches the LLM — see the Auto-trade section above for why that separation is deliberate.

```
main process ──┬─ overlay window (frameless, transparent, always-on-top, content-protected)
               ├─ screenshot capture (desktopCapturer)
               ├─ Watch loop (re-scan on a timer while active) ─┐
               ├─ LLM streaming (OpenAI / Anthropic / Gemini) ──┘ fed the last few reads for context
               └─ Auto-trade loop (independent timer) ── your rules ── Alpaca API ── never the LLM
renderer ──────┴─ the glass UI + Settings + onboarding
```

**The invisibility** is a single Electron window flag: `setContentProtection(true)`, plus `alwaysOnTop('screen-saver')` and `setHiddenInMissionControl` on macOS. On macOS this sets `NSWindowSharingNone`, asking the window server to exclude barlume from screen-capture streams — the same mechanism DRM apps and Zoom's own toolbar use. On Windows it maps to `WDA_EXCLUDEFROMCAPTURE`, the equivalent for Desktop Duplication / Windows Graphics Capture (used by most screen-share and recording tools since Windows 10 2004). Neither is a GPU trick or a special overlay layer — and on both platforms, some capture tools can still see the window anyway, which is why it's best-effort (see the disclaimer at the top).

---

## Troubleshooting

**"It says grant access, but I already granted it."**
You probably granted an older build. Because the app is ad-hoc signed, a rebuild changes its identity and macOS stops honoring the old grant (the checkmark can linger). Toggle barlume **off and on** in System Settings → Screen Recording, or remove and re-add it.

**Scan / Watch does nothing.**
Check Screen Recording permission is granted (macOS) and that Settings shows a valid API key and model for your selected provider. barlume surfaces the specific problem instead of a raw error — e.g. an invalid key, a bad model name, a rate limit, or a network error each get their own plain-English message.

**"Add your ... API key" error.**
The selected provider has no key set, or the model field is empty — open Settings (`⌘` `,`) and fill both in.

**barlume shows up in my Zoom share.**
Set Zoom's **Screen capture mode** to *"Advanced capture with window filtering"* (see Step 3). And remember: on macOS 15.4+ this can still fail — it's best-effort.

**"barlume is damaged and can't be opened."**
Run `xattr -cr /Applications/barlume.app` in Terminal once (see Install → Option A).

**A rule is enabled but nothing trades.**
Check Settings → Auto-trade has a valid Alpaca Key ID and Secret — the Trade log says so if it doesn't. Otherwise, the rule's condition simply hasn't been true yet since you enabled it (or there aren't enough bars for the indicator's period on a symbol that just started trading) — the Trade log only records fills and errors, not every silent check, so no entry yet doesn't mean it's broken.

**Windows: "Windows protected your PC."**
Click **More info** → **Run anyway**. This is SmartScreen flagging the app because it isn't code-signed (no paid certificate) — it happens once per build (see Install → Option A, Windows).

**Windows: no screen-share picker appears / feature does nothing.**
Some versions of Windows require enabling screen-capture access for the app under **Settings → Privacy & security → Screen capture / App permissions**. Also confirm your antivirus isn't silently blocking the unsigned `.exe`.

---

## Privacy

- No accounts, no servers, no telemetry. barlume collects nothing.
- Your API keys live in a local file (`barlume-data.json`) and are sent only to the provider you chose.
- Screenshots are sent to your AI provider only when Scan or Watch runs, and are not stored by barlume beyond the current session's read history (kept in memory, cleared on quit).

## Contributing

Issues and PRs welcome. barlume is intentionally small and readable — `main.js` (app + capture + AI), `renderer/` (the UI), `src/` (providers, prompts, settings). No build step for the source (plain HTML/CSS/JS).

## Credits & license

Forked from [shadow](https://github.com/rudrathegod/shadow) — itself an open-source study of how tools like Cluely work — and repointed from meeting/coding help at reading candlestick charts.

**License: All Rights Reserved — see [LICENSE](LICENSE). No redistribution, modification, or rebranding without permission.**
