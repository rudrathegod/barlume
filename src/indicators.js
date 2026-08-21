// Pure technical-indicator functions over an array of closing prices,
// oldest first. No I/O, no state — deterministic so a strategy rule
// evaluates the same way every time given the same bars.

function sma(closes, period) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

function ema(closes, period) {
  if (closes.length < period) return null;
  const k = 2 / (period + 1);
  let val = closes.slice(0, period).reduce((a, b) => a + b, 0) / period; // seed with SMA
  for (let i = period; i < closes.length; i++) val = closes[i] * k + val * (1 - k);
  return val;
}

// Wilder's RSI (the standard definition — same as what most charting platforms show).
function rsi(closes, period = 14) {
  if (closes.length < period + 1) return null;
  let gainSum = 0, lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff; else lossSum -= diff;
  }
  let avgGain = gainSum / period, avgLoss = lossSum / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

const INDICATORS = {
  sma: (closes, period) => sma(closes, period),
  ema: (closes, period) => ema(closes, period),
  rsi: (closes, period) => rsi(closes, period || 14),
  price: (closes) => closes.length ? closes[closes.length - 1] : null
};

function compute(name, closes, period) {
  const fn = INDICATORS[name];
  if (!fn) throw new Error('unknown indicator: ' + name);
  return fn(closes, period);
}

module.exports = { sma, ema, rsi, compute, INDICATORS };
