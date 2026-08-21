// Deterministic rule engine. A strategy is a rule the CUSTOMER wrote — an
// indicator, an operator, and a threshold — not a judgment call the model
// makes. That distinction is the whole point: this evaluates the same rule
// the same way every time given the same bars, so there is no undisclosed
// discretion happening on the customer's behalf. See CLAUDE.md / README for
// why that matters legally, not just technically.
const { compute } = require('./indicators');

const OPERATORS = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b
};

function newStrategy(fields) {
  return {
    id: fields.id || String(Date.now()) + Math.random().toString(36).slice(2, 8),
    symbol: (fields.symbol || '').toUpperCase().trim(),
    qty: Math.max(1, Math.floor(Number(fields.qty) || 1)),
    timeframe: fields.timeframe || '5Min',
    entryIndicator: fields.entryIndicator || 'rsi',
    entryPeriod: Math.max(2, Math.floor(Number(fields.entryPeriod) || 14)),
    entryOperator: OPERATORS[fields.entryOperator] ? fields.entryOperator : '<',
    entryValue: Number(fields.entryValue) || 30,
    takeProfitPct: Math.max(0.1, Number(fields.takeProfitPct) || 5),
    stopLossPct: Math.max(0.1, Number(fields.stopLossPct) || 2),
    enabled: !!fields.enabled,
    // Runtime state, not user-editable — tracks whether this rule currently holds a position.
    state: fields.state || { inPosition: false, entryPrice: null }
  };
}

// bars: [{c, ...}] oldest first. Returns true/false — no side effects.
function checkEntry(strat, bars) {
  const closes = bars.map((b) => b.c);
  const value = compute(strat.entryIndicator, closes, strat.entryPeriod);
  if (value === null) return false; // not enough bars yet
  return OPERATORS[strat.entryOperator](value, strat.entryValue);
}

// Returns { exit: bool, reason: 'take-profit'|'stop-loss'|null, pct }
function checkExit(strat, currentPrice) {
  const entry = strat.state.entryPrice;
  if (!entry) return { exit: false, reason: null, pct: 0 };
  const pct = ((currentPrice - entry) / entry) * 100;
  if (pct >= strat.takeProfitPct) return { exit: true, reason: 'take-profit', pct };
  if (pct <= -strat.stopLossPct) return { exit: true, reason: 'stop-loss', pct };
  return { exit: false, reason: null, pct };
}

module.exports = { newStrategy, checkEntry, checkExit, OPERATORS };
