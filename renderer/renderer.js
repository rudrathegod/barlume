/* barlume renderer — UI state, IPC, streaming render. */
(function () {
  const { icon } = window.ICONS;
  const barlume = window.barlume; // exposed by preload
  const $ = (s) => document.querySelector(s);

  // ---- paint icons -------------------------------------------------------
  $('#logo-btn').innerHTML = icon('logo', { size: 18 });
  $('.tb-hide .chev').innerHTML = icon('chevron-down', { size: 14 });
  $('#stop-btn').innerHTML = icon('stop-square', { size: 15 });
  document.querySelector('.act[data-mode="scan"] .ic').innerHTML = icon('sparkles', { size: 16 });
  $('#smart-toggle .ic').innerHTML = icon('zap', { size: 14 });
  $('#panic-btn').innerHTML = icon('eye-off', { size: 15 });
  $('#more-btn').innerHTML = icon('more-horizontal', { size: 18 });
  $('#send-btn').innerHTML = icon('play', { size: 15 });
  $('#copy-answer').innerHTML = icon('copy', { size: 15 });
  $('#regenerate-answer').innerHTML = icon('refresh-cw', { size: 15 });
  $('#stop-answer').innerHTML = icon('stop-square', { size: 14 });
  $('#clear-answer').innerHTML = icon('trash', { size: 15 });

  // ---- state -------------------------------------------------------------
  let settings = null;
  let version = '';
  let busy = false;
  let aiEl = null;       // current streaming <div class="ai-text">
  let caretEl = null;
  let lastAnswerText = '';
  let lastRequest = null;
  let watching = false;

  const messages = $('#messages');

  function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // minimal, safe markdown: fenced code, bullets, numbered steps, inline code,
  // bold, paragraphs.
  const BULLET = /^\s*[-*]\s+/;
  const NUMBERED = /^\s*\d+[.)]\s+/;
  function renderMarkdown(text) {
    const lines = text.split('\n');
    let html = '', inCode = false, listTag = null, buf = [];
    const closeList = () => { if (listTag) { html += '</' + listTag + '>'; listTag = null; } };
    const flushP = () => { if (buf.length) { html += '<p>' + inline(buf.join(' ')) + '</p>'; buf = []; } };
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    for (const raw of lines) {
      const line = raw;
      if (/^```/.test(line.trim())) {
        if (!inCode) { flushP(); closeList(); html += '<pre><code>'; inCode = true; }
        else { html += '</code></pre>'; inCode = false; }
        continue;
      }
      if (inCode) { html += esc(line) + '\n'; continue; }
      const marker = BULLET.test(line) ? BULLET : (NUMBERED.test(line) ? NUMBERED : null);
      if (marker) {
        const tag = marker === BULLET ? 'ul' : 'ol';
        flushP();
        if (listTag !== tag) { closeList(); html += '<' + tag + '>'; listTag = tag; }
        html += '<li>' + inline(line.replace(marker, '')) + '</li>';
        continue;
      }
      if (line.trim() === '') { flushP(); closeList(); continue; }
      buf.push(line.trim());
    }
    flushP(); closeList(); if (inCode) html += '</code></pre>';
    return html;
  }

  function clearMessages() {
    messages.innerHTML = ''; aiEl = null; caretEl = null; lastAnswerText = '';
  }

  function addUserBubble(text) {
    const b = document.createElement('div');
    b.className = 'user-bubble';
    b.textContent = text;
    messages.appendChild(b);
  }

  function startAi(small) {
    aiEl = document.createElement('div');
    aiEl.className = 'ai-text' + (small ? ' small' : '');
    aiEl.dataset.raw = '';
    caretEl = document.createElement('span');
    caretEl.className = 'ai-caret';
    aiEl.appendChild(caretEl);
    messages.appendChild(aiEl);
  }

  function appendToken(t) {
    if (!aiEl) startAi(false);
    aiEl.dataset.raw += t;
    const span = document.createElement('span');
    span.className = 'w';
    span.textContent = t;
    aiEl.insertBefore(span, caretEl);
  }

  // `ok` false means the bubble holds an error message, which shouldn't become
  // the thing Copy hands you.
  function finalizeAi(ok) {
    if (!aiEl) return;
    const raw = aiEl.dataset.raw || '';
    lastAnswerText = ok === false ? '' : raw;
    aiEl.innerHTML = renderMarkdown(raw);
    aiEl = null; caretEl = null;
  }

  function setBusy(v) { busy = v; $('#send-btn').classList.toggle('busy', v); }
  function setRequestState(text, state) {
    const el = $('#request-state');
    el.textContent = text || '';
    el.dataset.state = state || '';
    $('#answer-tools').classList.toggle('visible', !!text || !!lastAnswerText);
  }
  function setToolbarStatus(text, state) {
    $('#toolbar-status-text').textContent = text;
    $('#toolbar-status').dataset.state = state;
  }
  function restoreToolbarStatus() {
    setToolbarStatus(watching ? 'Watching' : 'Ready', watching ? 'watching' : 'ready');
  }
  function showAnswerToolStatus(text) {
    const el = $('#answer-tool-status');
    el.textContent = text;
    clearTimeout(showAnswerToolStatus.timer);
    showAnswerToolStatus.timer = setTimeout(() => { el.textContent = ''; }, 1800);
  }

  // ---- actions -----------------------------------------------------------
  function runMode(mode, text) {
    if (busy) return;
    setBusy(true);
    setRequestState('Working', 'working');
    setToolbarStatus('Working', 'working');
    barlume.ask({ mode, text: text || '' });
  }

  document.querySelectorAll('.act').forEach((btn) => {
    btn.addEventListener('click', () => runMode(btn.dataset.mode, ''));
  });

  const input = $('#input');
  const placeholder = $('#placeholder');
  const composer = $('#composer');

  function syncPlaceholder() {
    placeholder.classList.toggle('hidden', input.value.length > 0 || document.activeElement === input);
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
  }
  function renderPlaceholderHint() {
    const kc = (id) => '<span class="keycap">' + prettyAccel(keyLive[id]) + '</span>';
    placeholder.innerHTML = 'Ask about the chart, or ' + kc('scan') + ' to scan now, or '
      + kc('toggleWatch') + ' to start/stop watching';
  }
  input.addEventListener('input', syncPlaceholder);
  input.addEventListener('focus', () => { composer.classList.add('focused'); placeholder.classList.add('hidden'); });
  input.addEventListener('blur', () => { composer.classList.remove('focused'); syncPlaceholder(); });
  $('#input-area').addEventListener('click', () => input.focus());

  function send() {
    const text = input.value.trim();
    if (!text) { runMode('scan', ''); return; }
    input.value = ''; syncPlaceholder();
    runMode('ask', text);
  }
  $('#send-btn').addEventListener('click', send);
  $('#copy-answer').addEventListener('click', async () => {
    if (!lastAnswerText) return showAnswerToolStatus('Nothing to copy');
    try {
      await navigator.clipboard.writeText(lastAnswerText);
      showAnswerToolStatus('Copied');
    } catch { showAnswerToolStatus('Copy unavailable'); }
  });
  $('#regenerate-answer').addEventListener('click', () => {
    if (lastRequest && !busy) runMode(lastRequest.mode, lastRequest.text);
  });
  $('#stop-answer').addEventListener('click', async () => {
    if (!busy) return;
    await barlume.cancelAsk();
    setBusy(false);
    finalizeAi(true);
    setRequestState('Stopped', 'stopped');
    restoreToolbarStatus();
    showAnswerToolStatus('Stopped');
  });
  $('#clear-answer').addEventListener('click', () => {
    clearMessages();
    setRequestState('', '');
    $('#answer-tools').classList.remove('visible');
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey) { e.preventDefault(); send(); }
    if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); runMode('scan', ''); }
  });

  // Smart toggle
  const smartBtn = $('#smart-toggle');
  smartBtn.addEventListener('click', async () => {
    settings.smart = !settings.smart;
    smartBtn.classList.toggle('on', settings.smart);
    await barlume.settingsSet({ smart: settings.smart });
  });

  function setCollapsed(collapsed) {
    $('#panel').classList.toggle('collapsed', collapsed);
    $('#hide-btn').classList.toggle('collapsed', collapsed);
    $('#live-dot').style.display = collapsed ? 'none' : '';
  }

  function scrollOverlay(direction) {
    const delta = direction === 'up' ? -180 : 180;
    messages.scrollBy({ top: delta, behavior: 'smooth' });
  }

  // Hide / collapse. Panic is the same collapse — it leaves the toolbar up rather
  // than hiding the window, so there's something visible to click to get back.
  const toggleCollapsed = () => setCollapsed(!$('#panel').classList.contains('collapsed'));
  $('#hide-btn').addEventListener('click', toggleCollapsed);
  $('#panic-btn').addEventListener('click', toggleCollapsed);
  barlume.on('overlay:panic', toggleCollapsed);

  // Stop-btn = start/stop watching the chart on a timer.
  $('#stop-btn').addEventListener('click', () => { barlume.watchToggle(); });

  // ---- events from main --------------------------------------------------
  barlume.on('capture:state', ({ active }) => {
    $('#live-dot').classList.toggle('off', !active);
    $('#stop-btn').classList.toggle('active', active);
    watching = active;
    if (!busy) restoreToolbarStatus();
  });
  barlume.on('overlay:scroll', ({ direction }) => scrollOverlay(direction));
  barlume.on('overlay:focus-input', () => input.focus());
  barlume.on('llm:start', ({ userBubble, small, mode, text, replayable }) => {
    // A watch tick keeps appending to the feed instead of wiping the panel, so
    // the running log of reads stays visible; every other mode replaces it.
    if (mode !== 'watch') clearMessages();
    if (userBubble) addUserBubble(userBubble);
    startAi(!!small);
    setBusy(true);
    setRequestState('Generating', 'working');
    setToolbarStatus('Working', 'working');
    lastRequest = replayable ? { mode, text: text || '' } : null;
    $('#regenerate-answer').classList.toggle('hidden', !lastRequest);
  });
  barlume.on('llm:token', ({ text }) => appendToken(text));
  barlume.on('llm:done', () => {
    finalizeAi(true); setBusy(false); setRequestState('', ''); restoreToolbarStatus();
  });
  barlume.on('llm:error', ({ message }) => {
    if (!aiEl) startAi(true);
    aiEl.dataset.raw = message; finalizeAi(false); setBusy(false);
    setRequestState('Something went wrong', 'error');
    restoreToolbarStatus();
  });
  let statusTimer = null;
  function showStatus(message) {
    let el = document.getElementById('barlume-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'barlume-status';
      const panel = document.getElementById('panel');
      panel.insertBefore(el, document.getElementById('action-row'));
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => el.classList.remove('show'), 11000);
  }
  barlume.on('status', ({ message }) => { barlume.log('[status] ' + message); showStatus(message); });

  // ---- settings ----------------------------------------------------------
  const scrim = $('#settings-scrim');
  function openSettings() { fillSettings(); scrim.classList.remove('hidden'); setIgnore(false); }
  function closeSettings() {
    // Closing mid-recording would otherwise leave every global shortcut released.
    if (recordingId) stopRecording(false);
    saveSettings();
    scrim.classList.add('hidden');
  }
  $('#more-btn').addEventListener('click', openSettings);
  $('#s-close').addEventListener('click', closeSettings);
  scrim.addEventListener('click', (e) => { if (e.target === scrim) closeSettings(); });

  function fillSettings() {
    document.querySelectorAll('#provider-seg button').forEach((b) => b.classList.toggle('on', b.dataset.provider === settings.provider));
    $('#key-openai').value = settings.apiKeys.openai || '';
    $('#key-anthropic').value = settings.apiKeys.anthropic || '';
    $('#key-gemini').value = settings.apiKeys.gemini || '';
    const m = settings.models[settings.provider] || { fast: '', smart: '' };
    $('#model-fast').value = m.fast; $('#model-smart').value = m.smart;
    $('#watch-interval').value = settings.watchIntervalSec || 20;
    $('#s-status').textContent = statusText();
    $('#s-version').textContent = 'barlume v' + version;
    document.querySelectorAll('#pos-grid button').forEach((b) => b.classList.toggle('on', b.dataset.pos === (settings.windowPosition || 'top-center')));
    const broker = settings.broker || {};
    $('#alpaca-key').value = broker.alpacaKeyId || '';
    $('#alpaca-secret').value = broker.alpacaSecret || '';
    $('#alpaca-paper').checked = broker.paper !== false;
    refreshStrategies();
    renderTradeLog(tradeLogCache);
  }

  // ---- settings: auto-trade rules -----------------------------------------
  // Deterministic only — the rule is whatever the user filled into this form.
  // Nothing here lets the AI choose what to trade; see main.js runStrategies.
  function describeStrategy(s) {
    const pos = s.state && s.state.inPosition
      ? ` <span class="strat-state">— in position @ ~${Number(s.state.entryPrice).toFixed(2)}</span>`
      : '';
    return `${s.qty}x ${s.symbol} (${s.timeframe}): buy when ${s.entryIndicator}(${s.entryPeriod}) ${s.entryOperator} ${s.entryValue}, TP ${s.takeProfitPct}% / SL ${s.stopLossPct}%${pos}`;
  }
  function renderStrategies(list) {
    const box = $('#strat-list');
    box.innerHTML = '';
    if (!list || !list.length) {
      box.innerHTML = '<div class="strat-row"><span class="strat-desc">No rules yet — add one above.</span></div>';
      return;
    }
    list.forEach((s) => {
      const row = document.createElement('div');
      row.className = 'strat-row';
      const desc = document.createElement('span');
      desc.className = 'strat-desc';
      desc.innerHTML = describeStrategy(s);
      const toggle = document.createElement('button');
      toggle.className = 'strat-btn' + (s.enabled ? ' on' : '');
      toggle.textContent = s.enabled ? 'On' : 'Off';
      toggle.addEventListener('click', async () => renderStrategies(await barlume.strategyToggle(s.id)));
      const del = document.createElement('button');
      del.className = 'strat-btn danger';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => renderStrategies(await barlume.strategyDelete(s.id)));
      row.append(desc, toggle, del);
      box.appendChild(row);
    });
  }
  async function refreshStrategies() { renderStrategies(await barlume.strategyList()); }
  $('#strat-add').addEventListener('click', async () => {
    const symbol = $('#strat-symbol').value.trim().toUpperCase();
    if (!symbol) { $('#strat-symbol').focus(); return; }
    const fields = {
      symbol,
      qty: $('#strat-qty').value,
      timeframe: $('#strat-timeframe').value,
      entryIndicator: $('#strat-indicator').value,
      entryPeriod: $('#strat-period').value,
      entryOperator: $('#strat-operator').value,
      entryValue: $('#strat-value').value,
      takeProfitPct: $('#strat-tp').value,
      stopLossPct: $('#strat-sl').value,
      enabled: false
    };
    renderStrategies(await barlume.strategySave(fields));
    $('#strat-symbol').value = '';
  });

  function renderTradeLog(entries) {
    const box = $('#trade-log');
    if (!entries || !entries.length) { box.innerHTML = '<div class="empty">No trades yet.</div>'; return; }
    box.innerHTML = entries.map((e) =>
      '<div>' + new Date(e.ts).toLocaleTimeString() + ' — ' + esc(e.text) + '</div>'
    ).join('');
    box.scrollTop = box.scrollHeight;
  }
  let tradeLogCache = [];
  barlume.tradeLogGet().then((entries) => { tradeLogCache = entries; if (!scrim.classList.contains('hidden')) renderTradeLog(tradeLogCache); });
  barlume.on('trade:log', (entry) => {
    tradeLogCache = [...tradeLogCache, entry].slice(-200);
    if (!scrim.classList.contains('hidden')) renderTradeLog(tradeLogCache);
  });

  // ---- settings: tabs -----------------------------------------------------
  document.querySelectorAll('.s-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.s-tab').forEach((t) => t.classList.toggle('on', t === tab));
      document.querySelectorAll('.s-panel').forEach((p) => p.classList.toggle('hidden', p.id !== 's-panel-' + tab.dataset.tab));
    });
  });

  // ---- settings: screen position -------------------------------------------
  document.querySelectorAll('#pos-grid button').forEach((b) => b.addEventListener('click', async () => {
    document.querySelectorAll('#pos-grid button').forEach((x) => x.classList.toggle('on', x === b));
    settings.windowPosition = b.dataset.pos;
    await barlume.windowSetPosition(b.dataset.pos);
  }));

  // ---- settings: keybinds ---------------------------------------------------
  // Electron wants accelerator strings ('CommandOrControl+Shift+H'); the user
  // presses keys. These two convert between that and something readable.
  const KEY_ALIASES = { Enter: 'Return', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', ' ': 'Space', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab' };
  function accelKey(e) {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return null;
    if (KEY_ALIASES[e.key]) return KEY_ALIASES[e.key];
    if (/^F\d{1,2}$/.test(e.key)) return e.key;
    // e.code so the printed key doesn't shift under Shift/Alt (⌥H must not become '˙').
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
    if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
    return e.key.length === 1 ? e.key.toUpperCase() : null;
  }
  function prettyAccel(accel) {
    if (!accel) return 'Not set';
    const mac = barlume.platform === 'darwin';
    return accel.split('+').map((p) => {
      if (p === 'CommandOrControl') return mac ? '⌘' : 'Ctrl';
      if (p === 'Shift') return mac ? '⇧' : 'Shift';
      if (p === 'Alt') return mac ? '⌥' : 'Alt';
      if (p === 'Return') return '↵';
      if (p === 'Up') return '↑';
      if (p === 'Down') return '↓';
      return p;
    }).join(mac ? '' : '+');
  }

  let keyActions = [], keyBinds = {}, keyFailed = [], recordingId = null;
  // What's actually bound right now.
  let keyLive = {};

  function renderKeys() {
    const list = $('#keys-list');
    list.innerHTML = '';
    keyActions.forEach((a) => {
      const row = document.createElement('div');
      row.className = 's-key-row';
      const name = document.createElement('span');
      name.textContent = a.label;
      const btn = document.createElement('button');
      btn.className = 's-key-btn';
      btn.dataset.id = a.id;
      if (recordingId === a.id) {
        btn.textContent = 'Press keys…';
        btn.classList.add('recording');
      } else {
        btn.textContent = prettyAccel(keyBinds[a.id]);
        if (!keyBinds[a.id]) btn.classList.add('unbound');
        if (keyFailed.some((f) => f.id === a.id)) btn.classList.add('conflict');
      }
      btn.addEventListener('click', () => startRecording(a.id));
      row.appendChild(name); row.appendChild(btn);
      list.appendChild(row);
    });
    const conflicts = keyFailed.map((f) => prettyAccel(f.accel)).join(', ');
    $('#keys-status').textContent = recordingId
      ? 'Press a combination with ⌘/Ctrl, Alt or Shift. Backspace clears it, Esc cancels.'
      : (conflicts ? 'In use by another app or duplicated here: ' + conflicts : 'Changes apply immediately.');
  }

  async function startRecording(id) {
    recordingId = id;
    await barlume.shortcutsCapture(true); // release globals so we can see the keys
    renderKeys();
  }
  async function commitKeys() {
    const res = await barlume.shortcutsSet(keyBinds);
    keyBinds = res.shortcuts; keyFailed = res.failed || [];
    keyLive = { ...keyLive, ...res.shortcuts };
    settings.shortcuts = res.shortcuts;
    renderKeys();
    renderPlaceholderHint();
  }
  async function stopRecording(save) {
    recordingId = null;
    if (save) await commitKeys();
    else { await barlume.shortcutsCapture(false); renderKeys(); }
  }

  // Capture phase so a recording press never reaches the app's own handlers.
  document.addEventListener('keydown', (e) => {
    if (!recordingId) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { stopRecording(false); return; }
    if (e.key === 'Backspace') { keyBinds[recordingId] = ''; stopRecording(true); return; }
    const key = accelKey(e);
    if (!key) return; // modifier alone — keep waiting
    const mods = [];
    if (e.metaKey || e.ctrlKey) mods.push('CommandOrControl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    // A global shortcut with no modifier would swallow that key everywhere.
    if (!mods.length) { $('#keys-status').textContent = 'Needs at least one modifier (⌘/Ctrl, Alt or Shift).'; return; }
    keyBinds[recordingId] = mods.concat(key).join('+');
    stopRecording(true);
  }, true);

  async function loadKeys() {
    const res = await barlume.shortcutsGet();
    keyActions = res.actions;
    keyBinds = { ...res.defaults, ...res.shortcuts };
    keyLive = { ...keyBinds, ...res.effective };
    renderKeys();
  }
  $('#keys-reset').addEventListener('click', async () => {
    const res = await barlume.shortcutsGet();
    keyBinds = { ...res.defaults };
    await commitKeys();
  });

  // ---- quit ------------------------------------------------------------
  $('#quit-btn').addEventListener('click', () => barlume.quitApp());
  function statusText() {
    const k = settings.apiKeys;
    const has = [k.openai && 'OpenAI', k.anthropic && 'Anthropic', k.gemini && 'Gemini'].filter(Boolean);
    return 'Analysis: ' + settings.provider + ' · keys: ' + (has.join(', ') || 'none set');
  }
  function syncCurrentModelFields() {
    if (!settings.models[settings.provider]) settings.models[settings.provider] = {};
    settings.models[settings.provider].fast = $('#model-fast').value.trim();
    settings.models[settings.provider].smart = $('#model-smart').value.trim();
  }
  document.querySelectorAll('#provider-seg button').forEach((b) => b.addEventListener('click', () => {
    syncCurrentModelFields();
    settings.provider = b.dataset.provider;
    document.querySelectorAll('#provider-seg button').forEach((x) => x.classList.toggle('on', x === b));
    const m = settings.models[settings.provider] || { fast: '', smart: '' };
    $('#model-fast').value = m.fast; $('#model-smart').value = m.smart;
    $('#s-status').textContent = statusText();
  }));
  async function saveSettings() {
    settings.apiKeys.openai = $('#key-openai').value.trim();
    settings.apiKeys.anthropic = $('#key-anthropic').value.trim();
    settings.apiKeys.gemini = $('#key-gemini').value.trim();
    settings.watchIntervalSec = Math.max(5, Number($('#watch-interval').value) || 20);
    settings.broker = settings.broker || {};
    settings.broker.alpacaKeyId = $('#alpaca-key').value.trim();
    settings.broker.alpacaSecret = $('#alpaca-secret').value.trim();
    settings.broker.paper = $('#alpaca-paper').checked;
    syncCurrentModelFields();
    await barlume.settingsSet(settings);
  }

  // ---- example message (shown before the first real scan) ----------------
  function showExample() {
    clearMessages();
    const ai = document.createElement('div');
    ai.className = 'ai-text';
    ai.innerHTML = renderMarkdown('**Call:** WAIT (—)\n\n**Levels:** n/a\n\n**Why:** Click **Scan chart** or start Watching to get a live read on whatever candlestick chart is on your screen.');
    messages.appendChild(ai);
  }

  // ---- global keys -------------------------------------------------------
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !scrim.classList.contains('hidden')) closeSettings();
    if (e.metaKey && e.key === ',') { e.preventDefault(); openSettings(); }
  });

  // ---- click-through: only the UI blocks the mouse; empty gaps pass to your screen ----
  let ignoring = null;
  function setIgnore(v) { if (v !== ignoring) { ignoring = v; barlume.setIgnoreMouse(v); } }
  document.addEventListener('mousemove', (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const overUI = !!(el && el.closest && el.closest('#toolbar, #panel-wrap, #settings-scrim, #onboard-scrim'));
    setIgnore(!overUI);
  });
  setIgnore(true); // start fully click-through; hovering the panel re-enables it

  // ---- onboarding / first-run tutorial -----------------------------------
  const obScrim = $('#onboard-scrim');
  const isMac = barlume.platform === 'darwin';
  const kbd = (id) => keyLive[id] ? '<span class="kbd">' + prettyAccel(keyLive[id]) + '</span>' : '<span class="kbd">unbound</span>';
  const OB_STEPS = [
    {
      icon: 'sparkles',
      title: 'Welcome to barlume',
      body: 'barlume is a private AI copilot that floats over your screen and reads whatever candlestick chart is in front of it — your broker, TradingView, anything. It calls out trend, structure, and a LONG / SHORT / HOLD read with entry, stop, and target — while staying hidden from most screen shares.<br><br>This quick guide gets you running in about a minute.<br><br><strong>barlume is not a licensed financial advisor. Nothing it says is financial advice — verify everything before you trade.</strong>'
    },
    {
      icon: 'shield',
      title: 'Allow barlume to see your screen',
      body: isMac
        ? 'barlume needs the <strong>Screen Recording</strong> macOS permission. Click the button, turn <strong>barlume</strong> ON in the window that opens, then come back here.'
        : 'When you first scan a chart, Windows will prompt for screen-share access — click <strong>Allow</strong>. No manual settings needed.',
      buttons: isMac ? [{ label: 'Open Screen Recording settings', action: () => barlume.openPane('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture') }] : []
    },
    {
      icon: 'key',
      title: 'Connect an AI provider',
      body: 'barlume uses <strong>your own</strong> API key — pick <span class="hl">OpenAI</span>, <span class="hl">Anthropic</span>, or <span class="hl">Google Gemini</span>. All three can read images, which is what chart analysis needs. Get a key from your provider, then paste it into barlume\'s Settings.',
      buttons: [{ label: 'Open barlume Settings', action: () => { finishOnboard(); openSettings(); } }]
    },
    {
      icon: 'eye-off',
      title: 'Stay hidden in Zoom',
      body: 'barlume is hidden from most screen shares automatically (Google Meet, Teams, QuickTime — nothing to do). <strong>Zoom needs one setting:</strong><br><br>Zoom → <span class="hl">Settings</span> → <span class="hl">Share Screen</span> → <span class="hl">Advanced</span> → <strong>Screen capture mode</strong> → choose <strong>“Advanced capture with window filtering.”</strong><br><br>Avoid “<strong>without</strong> window filtering” — that mode reveals barlume.'
    },
    {
      icon: 'check',
      title: 'You’re all set',
      body: () => `How to use barlume:<ul><li>${kbd('panic')} — <strong>Panic</strong>: collapse barlume instantly. Press again to bring it back.</li><li>${kbd('scan')} — <strong>Scan</strong> the chart on screen right now, one read.</li><li>${kbd('toggleWatch')} — <strong>Watch</strong>: keep reading the chart on a timer (interval in Settings) so it stays current as price moves.</li><li>${kbd('scrollUp')} / ${kbd('scrollDown')} — scroll the feed</li><li>${kbd('focusInput')} — jump to the input box to ask a question</li><li>Click <strong>▢</strong> in the top bar to start/stop watching</li></ul>Reopen this guide anytime by clicking the <strong>barlume logo</strong>. Quit with ${kbd('quit')}.`
    }
  ];
  let obIndex = 0;
  function renderOnboard() {
    const step = OB_STEPS[obIndex];
    $('#ob-icon').innerHTML = icon(step.icon, { size: 34 });
    $('#ob-title').textContent = step.title;
    $('#ob-body').innerHTML = typeof step.body === 'function' ? step.body() : step.body;
    const btns = $('#ob-buttons'); btns.innerHTML = '';
    (step.buttons || []).forEach((b) => { const el = document.createElement('button'); el.textContent = b.label; el.addEventListener('click', b.action); btns.appendChild(el); });
    const dots = $('#ob-dots'); dots.innerHTML = '';
    OB_STEPS.forEach((_, i) => { const d = document.createElement('span'); if (i === obIndex) d.className = 'on'; dots.appendChild(d); });
    $('#ob-back').style.visibility = obIndex === 0 ? 'hidden' : 'visible';
    $('#ob-next').textContent = obIndex === OB_STEPS.length - 1 ? 'Done' : 'Next';
    $('#ob-skip').style.visibility = obIndex === OB_STEPS.length - 1 ? 'hidden' : 'visible';
  }
  function showOnboard() { obIndex = 0; renderOnboard(); obScrim.classList.remove('hidden'); setIgnore(false); }
  async function finishOnboard() {
    obScrim.classList.add('hidden');
    if (settings && !settings.onboarded) { settings.onboarded = true; await barlume.settingsSet({ onboarded: true }); }
  }
  $('#ob-next').addEventListener('click', () => { if (obIndex === OB_STEPS.length - 1) finishOnboard(); else { obIndex++; renderOnboard(); } });
  $('#ob-back').addEventListener('click', () => { if (obIndex > 0) { obIndex--; renderOnboard(); } });
  $('#ob-skip').addEventListener('click', finishOnboard);
  $('#logo-btn').addEventListener('click', showOnboard);
  // Shortcuts don't rotate in barlume (unlike shadow's solve key), but Settings can
  // still change them live, so keep the guide in sync while it's open.
  barlume.on('shortcuts:changed', (d) => {
    keyLive = { ...keyLive, ...(d && d.effective) };
    if (!obScrim.classList.contains('hidden')) renderOnboard();
    renderPlaceholderHint();
  });

  // ---- boot --------------------------------------------------------------
  (async function boot() {
    settings = await barlume.settingsGet();
    version = await barlume.getVersion();
    smartBtn.classList.toggle('on', !!settings.smart);
    showExample();
    syncPlaceholder();
    const keys = await barlume.shortcutsGet();
    keyLive = { ...keys.defaults, ...keys.shortcuts, ...keys.effective };
    keyBinds = { ...keys.defaults, ...keys.shortcuts };
    keyActions = keys.actions;
    renderPlaceholderHint();
    const back = keys.shortcuts.panic || keys.defaults.panic;
    $('#panic-btn').setAttribute('aria-label', back
      ? 'Panic — collapse barlume (' + prettyAccel(back) + ' toggles it)'
      : 'Panic — collapse barlume');
    const st = await barlume.watchState();
    $('#live-dot').classList.toggle('off', !st.active);
    $('#stop-btn').classList.toggle('active', st.active);
    watching = st.active;
    restoreToolbarStatus();
    if (!settings.onboarded) showOnboard();
  })();
})();
