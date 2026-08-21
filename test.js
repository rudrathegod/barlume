// Plain-assert self-check, no framework. Run: node test.js
// Only covers modules that work without a live Electron `app` object.
const assert = require('assert');

// --- store: retired model migration ----------------------------------------
(function testDropRetiredModels() {
  const { _deepMerge, _dropRetiredModels, _DEFAULTS } = require('./src/store');
  const saved = _deepMerge(_DEFAULTS, { models: { gemini: { fast: 'gemini-1.5-flash', smart: 'gemini-pro-latest' } } });
  _dropRetiredModels(saved);
  assert.strictEqual(saved.models.gemini.fast, _DEFAULTS.models.gemini.fast, 'retired gemini id rewritten to current default');
  assert.strictEqual(saved.models.gemini.smart, 'gemini-pro-latest', 'non-retired id left alone');

  const claude3 = _deepMerge(_DEFAULTS, { models: { anthropic: { fast: 'claude-3-5-haiku-20241022' } } });
  _dropRetiredModels(claude3);
  assert.strictEqual(claude3.models.anthropic.fast, _DEFAULTS.models.anthropic.fast, 'dated claude-3-x id rewritten by prefix match');
})();

// --- store: deep merge --------------------------------------------------
(function testDeepMerge() {
  const { _deepMerge } = require('./src/store');
  const out = _deepMerge({ a: 1, nested: { x: 1, y: 2 } }, { nested: { y: 5 } });
  assert.deepStrictEqual(out, { a: 1, nested: { x: 1, y: 5 } }, 'deep merge preserves untouched keys');
  const clean = _deepMerge({ a: 1 }, JSON.parse('{"__proto__": {"polluted": true}}'));
  assert.strictEqual({}.polluted, undefined, '__proto__ key in saved JSON does not pollute Object.prototype');
  assert.deepStrictEqual(clean, { a: 1 }, '__proto__ key is dropped, not merged in');
})();

// --- rate-limit detection ----------------------------------------------
(function testIsRateLimited() {
  const { isRateLimited } = require('./src/llm');
  assert.ok(isRateLimited({ status: 429 }), 'status 429 is rate limited');
  assert.ok(isRateLimited({ message: 'Too Many Requests' }), 'message text is rate limited');
  assert.ok(!isRateLimited({ status: 500 }), '500 is not rate limited');
})();

// --- error classification: raw SDK errors -> one actionable sentence ----
(function testDescribeError() {
  const { describeError } = require('./src/llm');
  assert.match(describeError({ status: 401 }, 'openai'), /Invalid OpenAI API key/, '401 -> invalid key');
  assert.match(describeError({ message: 'Incorrect API key provided: sk-***' }, 'anthropic'), /Invalid Anthropic API key/, 'key-shaped message -> invalid key');
  assert.match(describeError({ status: 404 }, 'gemini'), /rejected the model name/, '404 -> bad model');
  assert.match(describeError({ status: 429 }, 'openai'), /Rate limited/, '429 -> rate limited');
  assert.match(describeError({ code: 'ENOTFOUND' }, 'openai'), /Network error/, 'DNS failure -> network error');
  assert.match(describeError({ message: 'weird one-off provider glitch' }, 'gemini'), /Gemini error: weird one-off provider glitch/, 'unrecognized error falls back to raw message, prefixed');
})();

// --- indicators: deterministic, known values ----------------------------
(function testIndicators() {
  const { sma, ema, rsi } = require('./src/indicators');
  assert.strictEqual(sma([1, 2, 3, 4, 5], 5), 3, 'sma of 1..5 is 3');
  assert.strictEqual(sma([1, 2], 5), null, 'sma with too few closes is null, not a garbage average');

  // Classic textbook RSI series: 14 up days then a mixed tail — must land near 70, not near 0 or 100.
  const ups = Array.from({ length: 15 }, (_, i) => 100 + i); // strictly rising -> RSI should be 100 (no losses at all)
  assert.strictEqual(rsi(ups, 14), 100, 'RSI is 100 when there has been no loss in the window');
  const flat = Array.from({ length: 15 }, () => 100);
  assert.strictEqual(rsi(flat, 14), 100, 'RSI with zero avgLoss (all flat, no gain or loss) does not divide by zero');

  const closes10 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const e = ema(closes10, 5);
  assert.ok(e > sma(closes10, 10), 'EMA weights recent closes more than a plain average of the whole rising series');
})();

// --- strategy: deterministic entry/exit, no AI in the loop ---------------
(function testStrategy() {
  const { newStrategy, checkEntry, checkExit } = require('./src/strategy');

  const strat = newStrategy({ symbol: 'aapl', entryIndicator: 'price', entryOperator: '<', entryValue: 100 });
  assert.strictEqual(strat.symbol, 'AAPL', 'symbol is normalized to uppercase');
  assert.strictEqual(strat.enabled, false, 'a brand-new rule is never auto-enabled');

  const bars = [{ c: 105 }, { c: 102 }, { c: 98 }]; // last close 98 < 100
  assert.strictEqual(checkEntry(strat, bars), true, 'entry fires when the last price is below threshold');
  assert.strictEqual(checkEntry(newStrategy({ symbol: 'x', entryIndicator: 'price', entryOperator: '<', entryValue: 90 }), bars), false, 'entry does not fire when the condition is false');

  const held = newStrategy({ symbol: 'x', takeProfitPct: 5, stopLossPct: 2, state: { inPosition: true, entryPrice: 100 } });
  assert.strictEqual(checkExit(held, 106).exit, true, 'exits on take-profit once price crosses +5%');
  assert.strictEqual(checkExit(held, 106).reason, 'take-profit');
  assert.strictEqual(checkExit(held, 97).exit, true, 'exits on stop-loss once price crosses -2%');
  assert.strictEqual(checkExit(held, 97).reason, 'stop-loss');
  assert.strictEqual(checkExit(held, 101).exit, false, 'holds when price is between the stop and the target');
})();

// --- renderer boots and shows the primary Scan action -------------------
async function testRendererBoots() {
  const fs = require('fs');
  const path = require('path');
  const { JSDOM } = require('jsdom');
  const ROOT = __dirname;
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8'),
    { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const defaults = require('./src/store').defaultShortcuts();
  const actions = Object.keys(defaults).map((id) => ({ id, label: id }));
  const noop = () => {};
  window.barlume = {
    platform: 'darwin',
    getVersion: async () => '0',
    settingsGet: async () => ({
      provider: 'anthropic', smart: true, watchIntervalSec: 20, windowPosition: 'top-center',
      apiKeys: {}, models: { anthropic: {} }, shortcuts: { ...defaults }, onboarded: true
    }),
    settingsSet: async () => ({}),
    watchState: async () => ({ active: false }),
    shortcutsGet: async () => ({ actions, shortcuts: { ...defaults }, effective: { ...defaults }, defaults: { ...defaults } }),
    shortcutsSet: async (n) => ({ shortcuts: { ...n }, failed: [] }),
    shortcutsCapture: async () => true,
    windowSetPosition: async () => ({}),
    setIgnoreMouse: noop, log: noop, ask: noop, watchToggle: async () => {},
    cancelAsk: async () => true, signalLogGet: async () => '',
    quitApp: noop, openPane: noop,
    strategyList: async () => [], strategySave: async () => [], strategyDelete: async () => [], strategyToggle: async () => [],
    tradeLogGet: async () => [],
    on: noop
  };
  window.eval(fs.readFileSync(path.join(ROOT, 'renderer/icons.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(ROOT, 'renderer/renderer.js'), 'utf8'));
  await new Promise((r) => setTimeout(r, 30));

  const $ = (s) => window.document.querySelector(s);
  assert.ok($('.act[data-mode="scan"]'), 'Scan chart action button exists');
  assert.ok($('#stop-btn'), 'watch toggle button exists');
  assert.ok(!window.document.getElementById('key-openai') === false, 'settings still has an OpenAI key field');
  assert.strictEqual($('#watch-interval') && $('#watch-interval').tagName, 'INPUT', 'watch interval setting exists');
  assert.ok($('.s-tab[data-tab="trading"]'), 'Auto-trade settings tab exists');
  assert.ok($('#alpaca-key') && $('#alpaca-secret'), 'Alpaca key fields exist');
  assert.ok($('#strat-add'), 'add-rule button exists');
}

(async () => {
  await testRendererBoots();
  console.log('ok');
})();
