const { app, BrowserWindow, ipcMain, globalShortcut, screen, session, shell, systemPreferences } = require('electron');
const path = require('path');
const store = require('./src/store');
const { captureScreenshot } = require('./src/screen');
const { createLLM, isRateLimited, describeError } = require('./src/llm');
const { MODES } = require('./src/prompts');
const { client: brokerClient } = require('./src/broker');
const { newStrategy, checkEntry, checkExit } = require('./src/strategy');

// Disable Chromium GPU acceleration before app readiness to avoid spawning a
// separate GPU helper process for this lightweight overlay.
app.disableHardwareAcceleration();

let win = null;

// -------- capture / signal state --------
const state = { watching: false, busy: false };
let activeRequest = null;
const signalLog = []; // { ts, text } — recent reads, feeds the next prompt so calls don't contradict each other
const SIGNAL_LOG_MAX = 20;
let watchTimer = null;

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

// -------- window position --------
const MARGIN = 6;
function computePosition(preset, w, h) {
  const { workArea } = screen.getPrimaryDisplay();
  const xLeft = workArea.x + MARGIN;
  const xCenter = Math.round(workArea.x + (workArea.width - w) / 2);
  const xRight = workArea.x + workArea.width - w - MARGIN;
  const yTop = workArea.y + MARGIN;
  const yCenter = Math.round(workArea.y + (workArea.height - h) / 2);
  const yBottom = workArea.y + workArea.height - h - MARGIN;

  switch (preset) {
    case 'top-left': return { x: xLeft, y: yTop };
    case 'top-right': return { x: xRight, y: yTop };
    case 'bottom-left': return { x: xLeft, y: yBottom };
    case 'bottom-center': return { x: xCenter, y: yBottom };
    case 'bottom-right': return { x: xRight, y: yBottom };
    case 'center': return { x: xCenter, y: yCenter };
    case 'top-center':
    default: return { x: xCenter, y: yTop };
  }
}

function setWindowPosition(preset) {
  if (!win) return;
  const [w, h] = win.getSize();
  const { x, y } = computePosition(preset, w, h);
  win.setPosition(x, y);
}

// -------- window --------
function createWindow() {
  const settings = store.getSettings();
  const W = 700, H = 780;
  const { x, y } = computePosition(settings.windowPosition, W, H);

  win = new BrowserWindow({
    width: W,
    height: H,
    minWidth: 420,
    minHeight: 420,
    maxWidth: 1000,
    maxHeight: 1100,
    x,
    y,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    // macOS custom non-activating configurations
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Invisibility + overlay behavior. Set BARLUME_NO_PROTECT=1 to disable for debugging.
  win.setContentProtection(!process.env.BARLUME_NO_PROTECT);
  // excluded from screen capture (best-effort)
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (typeof win.setHiddenInMissionControl === 'function') {
    win.setHiddenInMissionControl(true);
  }

  // Windows drops the capture-exclusion affinity when the window is shown again
  // after a hide, and showing is what every path here ends with (first load,
  // focus-input, re-create on activate). Re-assert all three overlay properties
  // in one place rather than trusting the one call in this function to stick.
  win.on('show', () => {
    if (!win || win.isDestroyed()) return;
    win.setContentProtection(!process.env.BARLUME_NO_PROTECT);
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => win.showInactive());
  win.webContents.on('render-process-gone', (_e, d) => console.log('[barlume] renderer gone', JSON.stringify(d)));
}

// -------- screenshot capture --------
async function captureOneScreenshot() {
  const access = process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted';
  if (access === 'denied') {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    send('status', { message: 'Screen capture needs permission — opening System Settings. Grant Screen Recording to barlume, then fully quit and reopen the app.' });
    return null;
  }
  // 'granted' or 'not-determined' — attempt the capture either way. When
  // not-determined (e.g. right after removing barlume from the Screen
  // Recording list), this is what actually triggers macOS's native
  // permission prompt; checking status alone never does.
  try {
    return await captureScreenshot();
  } catch (e) {
    send('status', { message: 'Screen capture failed: ' + (e && e.message ? e.message : e) });
    return null;
  }
}

// -------- watch loop: periodic auto-capture + read, while watching is on --------
function startWatchLoop() {
  if (watchTimer) return;
  const tick = () => { if (!state.busy) runFeature('watch', ''); };
  tick(); // immediate first read
  const intervalMs = Math.max(5, Number(store.getSettings().watchIntervalSec) || 20) * 1000;
  watchTimer = setInterval(tick, intervalMs);
}
function stopWatchLoop() {
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
}
function setWatching(active) {
  state.watching = active;
  if (active) startWatchLoop(); else stopWatchLoop();
  send('capture:state', { active });
  return active;
}

// -------- feature runner --------
async function runFeature(mode, userText) {
  if (state.busy) return;
  const def = MODES[mode];
  if (!def) return;
  state.busy = true;
  const request = { cancelled: false };
  activeRequest = request;
  try {
    const settings = store.getSettings();
    const llm = createLLM(settings);
    const userBubble = mode === 'ask' ? userText : null;
    const start = { userBubble, small: !!def.small, mode, text: userText || '', replayable: true };
    send('llm:start', start);

    if (!llm.ready) {
      send('llm:error', { message: 'Add your ' + settings.provider + ' API key in Settings (gear icon) to start. Model: ' + (llm.model || 'unset') + '.' });
      return;
    }

    let images = [];
    if (def.needsScreen) {
      const img = await captureOneScreenshot();
      if (img) images = [img];
      if (!images.length) { send('llm:error', { message: 'Could not capture the screen — check Screen Recording permission and try again.' }); return; }
    }

    const built = def.build({ signalLog, userText: userText || '' });

    // Idle timeout: resets on every token, so a long-but-flowing answer never
    // gets cut off — only a genuine stall (no tokens for 45s) trips it.
    const IDLE_TIMEOUT_MS = 45000;
    let hitRateLimit = false;
    async function attempt() {
      if (request.cancelled) return { text: '', stalled: false, cancelled: true };
      let acc = '';
      let abandoned = false;
      let resetIdle, idleTimer;
      const timedOut = new Promise((resolve) => {
        idleTimer = setTimeout(() => resolve({ timedOut: true }), IDLE_TIMEOUT_MS);
        resetIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => resolve({ timedOut: true }), IDLE_TIMEOUT_MS); };
      });
      const streamed = llm.stream({
        system: def.system,
        turns: [{ role: 'user', text: built }],
        imageDataUrls: images,
        onToken: (t) => { if (abandoned || request.cancelled) return; acc += t; send('llm:token', { text: t }); resetIdle(); },
        onRateLimit: (attempt, waitMs) => {
          if (request.cancelled) return;
          hitRateLimit = true;
          send('status', { message: `Rate limited by the API — retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt})…` });
        }
      }).then((full) => ({ timedOut: false, full }));
      streamed.catch(() => {});
      try {
        const result = await Promise.race([streamed, timedOut]);
        if (request.cancelled) return { text: '', stalled: false, cancelled: true };
        if (!result.timedOut) return { text: result.full, stalled: false };
        abandoned = true;
        return { text: acc, stalled: !!acc.trim() };
      } finally {
        clearTimeout(idleTimer);
      }
    }

    let { text: full, stalled } = await attempt();
    if (request.cancelled) return;
    // A handful of providers occasionally return a genuinely empty completion
    // with no error thrown — one silent retry clears most of these.
    if (!full || !full.trim()) {
      send('llm:start', start);
      ({ text: full, stalled } = await attempt());
      if (request.cancelled) return;
    }
    if (!full || !full.trim()) {
      send('llm:error', { message: `The model gave no response twice in a row (empty completion, or no reply after ${IDLE_TIMEOUT_MS / 1000}s each time) — check your network or API key access and try again.` });
    } else {
      if (mode === 'scan' || mode === 'watch') {
        signalLog.push({ ts: Date.now(), text: full });
        if (signalLog.length > SIGNAL_LOG_MAX) signalLog.shift();
      }
      if (hitRateLimit) send('status', { message: 'That read went through after a rate-limit retry.' });
      if (stalled) send('status', { message: 'Connection stalled after the answer came through — showing what was received.' });
      send('llm:done', {});
    }
  } catch (e) {
    console.log('[llm] error', e && e.message);
    send('llm:error', { message: describeError(e, store.getSettings().provider) });
  } finally {
    // A cancelled request keeps running to completion (there's no abort on the
    // underlying stream), so it must not clear the busy flag out from under the
    // request that replaced it — otherwise a second one starts alongside it.
    if (activeRequest === request) { activeRequest = null; state.busy = false; }
  }
}

// -------- rule-based auto-trading: customer-authored rules only, no LLM here --------
// Every strategy is a deterministic condition the user configured in Settings
// (indicator/operator/threshold). This loop evaluates it and, via the Alpaca
// API, acts on it — the model never makes a trading decision in this path.
// See CLAUDE.md and README for why that distinction is load-bearing, not
// just an implementation detail.
const tradeLog = []; // { ts, text }
const TRADE_LOG_MAX = 200;
function logTrade(text) {
  const entry = { ts: Date.now(), text };
  tradeLog.push(entry);
  if (tradeLog.length > TRADE_LOG_MAX) tradeLog.shift();
  send('trade:log', entry);
}

let strategyTimer = null;
function startStrategyLoop() {
  if (strategyTimer) return;
  const tick = () => runStrategies().catch((e) => logTrade('Strategy loop error: ' + (e && e.message ? e.message : e)));
  tick();
  const intervalMs = Math.max(15, Number(store.getSettings().strategyPollSec) || 60) * 1000;
  strategyTimer = setInterval(tick, intervalMs);
}
function stopStrategyLoop() {
  if (strategyTimer) { clearInterval(strategyTimer); strategyTimer = null; }
}

async function runStrategies() {
  const settings = store.getSettings();
  const list = settings.strategies || [];
  const enabled = list.filter((s) => s.enabled);
  if (!enabled.length) return;
  const broker = brokerClient(settings);
  if (!broker.ready) {
    logTrade('A strategy is enabled but no Alpaca API key is set in Settings — nothing will trade until one is added.');
    return;
  }
  let changed = false;
  for (const strat of enabled) {
    try {
      if (!strat.state.inPosition) {
        const bars = await broker.getBars(strat.symbol, strat.timeframe, Math.max(50, strat.entryPeriod * 3));
        if (checkEntry(strat, bars)) {
          const order = await broker.placeOrder(strat.symbol, strat.qty, 'buy');
          const quote = await broker.getLatestQuote(strat.symbol).catch(() => null);
          const price = (quote && quote.mid) || bars[bars.length - 1].c;
          strat.state = { inPosition: true, entryPrice: price, orderId: order.id };
          changed = true;
          logTrade(`BUY ${strat.qty} ${strat.symbol} @ ~${price.toFixed(2)} — ${strat.entryIndicator}(${strat.entryPeriod}) ${strat.entryOperator} ${strat.entryValue} triggered${broker.paper ? ' [paper]' : ''}`);
        }
      } else {
        const quote = await broker.getLatestQuote(strat.symbol);
        const price = quote && quote.mid;
        if (!price) continue;
        const { exit, reason, pct } = checkExit(strat, price);
        if (exit) {
          await broker.closePosition(strat.symbol);
          logTrade(`SELL ${strat.qty} ${strat.symbol} @ ~${price.toFixed(2)} — ${reason}, ${pct.toFixed(2)}%${broker.paper ? ' [paper]' : ''}`);
          strat.state = { inPosition: false, entryPrice: null, orderId: null };
          changed = true;
        }
      }
    } catch (e) {
      logTrade(`${strat.symbol}: ${describeError(e, 'Alpaca')}`);
    }
  }
  // strat objects here are the live store references (getSettings() returns the
  // loaded singleton, not a copy), so the mutations above are already applied —
  // this call just triggers the write to disk.
  if (changed) store.setSettings({ strategies: list });
}

// -------- IPC --------
ipcMain.handle('app:getVersion', () => app.getVersion());
ipcMain.handle('settings:get', () => store.getSettings());
ipcMain.handle('settings:set', (_e, patch) => store.setSettings(patch));
ipcMain.handle('signalLog:get', () => signalLog.map((s) => s.text).join('\n\n'));
ipcMain.handle('shortcuts:get', () => ({
  actions: Object.entries(SHORTCUT_ACTIONS).map(([id, d]) => ({ id, label: d.label })),
  shortcuts: store.getSettings().shortcuts || {},
  effective: effectiveShortcuts(),
  defaults: store.defaultShortcuts()
}));
ipcMain.handle('shortcuts:set', (_e, next) => {
  const saved = store.setSettings({ shortcuts: next || {} });
  return { shortcuts: saved.shortcuts, failed: registerShortcuts() };
});
// Global shortcuts outrank the focused window, so a rebind key would fire the
// old action instead of being recorded. Release them while the user is picking new keys.
ipcMain.handle('shortcuts:capture', (_e, on) => {
  if (on) globalShortcut.unregisterAll(); else registerShortcuts();
  return true;
});
ipcMain.handle('window:setPosition', (_e, preset) => {
  const saved = store.setSettings({ windowPosition: preset });
  setWindowPosition(preset);
  return saved;
});
ipcMain.on('app:quit', () => app.quit());
ipcMain.handle('watch:toggle', () => setWatching(!state.watching));
ipcMain.handle('watch:state', () => ({ active: state.watching }));
ipcMain.on('ask', (_e, payload) => runFeature(payload.mode, payload.text));
ipcMain.handle('ask:cancel', () => {
  if (!activeRequest) return false;
  activeRequest.cancelled = true;
  state.busy = false;
  return true;
});
ipcMain.on('mouse:ignore', (_e, v) => {
  if (win) win.setIgnoreMouseEvents(!!v, { forward: true });
});
ipcMain.on('open-pane', (_e, url) => {
  shell.openExternal(url).catch(() => {});
});
ipcMain.on('log', (_e, msg) => console.log('[renderer]', msg));

ipcMain.handle('strategy:list', () => store.getSettings().strategies || []);
ipcMain.handle('strategy:save', (_e, fields) => {
  const settings = store.getSettings();
  const list = settings.strategies || [];
  const idx = fields.id ? list.findIndex((s) => s.id === fields.id) : -1;
  // Editing an existing rule keeps its live position state — only a brand new
  // rule starts flat. Never let the renderer set state directly.
  const prevState = idx >= 0 ? list[idx].state : undefined;
  const strat = newStrategy({ ...fields, state: prevState });
  if (idx >= 0) list[idx] = strat; else list.push(strat);
  return store.setSettings({ strategies: list }).strategies;
});
ipcMain.handle('strategy:delete', (_e, id) => {
  const list = (store.getSettings().strategies || []).filter((s) => s.id !== id);
  return store.setSettings({ strategies: list }).strategies;
});
ipcMain.handle('strategy:toggle', (_e, id) => {
  const list = store.getSettings().strategies || [];
  const s = list.find((x) => x.id === id);
  if (s) s.enabled = !s.enabled;
  return store.setSettings({ strategies: list }).strategies;
});
ipcMain.handle('tradeLog:get', () => tradeLog);

// -------- panic: collapse the panel down to the toolbar, and bring it back --------
// The renderer owns the collapsed state (it's a CSS class), so main just pokes it
// and doesn't try to mirror it. Watching keeps running so a session in progress
// isn't interrupted.
function togglePanic() { send('overlay:panic'); }

// -------- shortcuts --------
// Order here is the order shown in Settings.
const SHORTCUT_ACTIONS = {
  panic: { label: 'Panic — collapse / bring back', run: () => togglePanic() },
  scan: { label: 'Scan the chart now', run: () => runFeature('scan', '') },
  toggleWatch: { label: 'Start / stop watching', run: () => setWatching(!state.watching) },
  scrollDown: { label: 'Scroll answer down', run: () => send('overlay:scroll', { direction: 'down' }) },
  scrollUp: { label: 'Scroll answer up', run: () => send('overlay:scroll', { direction: 'up' }) },
  focusInput: { label: 'Focus the input box', run: () => { if (win) { win.show(); win.focus(); } send('overlay:focus-input', {}); } },
  quit: { label: 'Quit barlume', run: () => app.quit() }
};

function effectiveShortcuts() {
  return { ...store.defaultShortcuts(), ...(store.getSettings().shortcuts || {}) };
}

// Returns the bindings that couldn't be claimed — an accelerator already taken
// by another app (or by another row here) silently does nothing otherwise, which
// looks identical to a broken feature.
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const saved = effectiveShortcuts();
  const failed = [];
  for (const [id, def] of Object.entries(SHORTCUT_ACTIONS)) {
    const accel = saved[id];
    if (!accel) continue; // blank = deliberately unbound
    let ok = false;
    try { ok = globalShortcut.register(accel, def.run); } catch { ok = false; }
    if (!ok) failed.push({ id, label: def.label, accel });
  }
  return failed;
}

// -------- lifecycle --------
if (process.platform === 'darwin' && app.dock) {
  app.dock.hide();
}

app.whenReady().then(() => {
  const allowMedia = (permission) => permission === 'display-capture';
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowMedia(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowMedia(permission));

  createWindow();
  registerShortcuts();
  startStrategyLoop(); // no-ops each tick when no strategy is enabled

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); stopWatchLoop(); stopStrategyLoop(); });

app.on('window-all-closed', () => app.quit());
