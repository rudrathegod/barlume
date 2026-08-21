// Minimal Alpaca REST client — the broker chosen because it's the one with a
// real, public, third-party trading API (a documented API key, not a login
// scrape). Robinhood has no equivalent; see README for why that rules it out.
// Equities only for now — options contracts (strike/expiry selection) are a
// meaningfully bigger feature, deliberately not built yet.

const TRADE_BASE = { paper: 'https://paper-api.alpaca.markets', live: 'https://api.alpaca.markets' };
const DATA_BASE = 'https://data.alpaca.markets';

function client(settings) {
  const b = settings.broker || {};
  const keyId = b.alpacaKeyId || '';
  const secret = b.alpacaSecret || '';
  const paper = b.paper !== false; // default true — live trading is opt-out, not opt-in
  const tradeBase = paper ? TRADE_BASE.paper : TRADE_BASE.live;
  const headers = { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secret, 'Content-Type': 'application/json' };

  async function req(base, path, opts) {
    const res = await fetch(base + path, { ...opts, headers });
    const text = await res.text();
    let body; try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
    if (!res.ok) {
      const err = new Error((body && (body.message || body.raw)) || `Alpaca ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  return {
    ready: !!keyId && !!secret,
    paper,

    getAccount: () => req(tradeBase, '/v2/account'),

    // Recent bars, oldest first, as { t, o, h, l, c, v }[]. timeframe e.g. '5Min', '1Hour', '1Day'.
    async getBars(symbol, timeframe, limit = 100) {
      const q = new URLSearchParams({ timeframe, limit: String(limit), adjustment: 'raw' });
      const data = await req(DATA_BASE, `/v2/stocks/${encodeURIComponent(symbol)}/bars?${q}`);
      return (data.bars || []).map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
    },

    getLatestQuote: async (symbol) => {
      const data = await req(DATA_BASE, `/v2/stocks/${encodeURIComponent(symbol)}/quotes/latest`);
      const q = data.quote || {};
      return { bid: q.bp, ask: q.ap, mid: q.bp && q.ap ? (q.bp + q.ap) / 2 : null };
    },

    getPosition: async (symbol) => {
      try { return await req(tradeBase, `/v2/positions/${encodeURIComponent(symbol)}`); }
      catch (e) { if (e.status === 404) return null; throw e; }
    },

    // Market order, simplest and most predictable fill behavior for a rule-based loop.
    placeOrder: (symbol, qty, side) => req(tradeBase, '/v2/orders', {
      method: 'POST',
      body: JSON.stringify({ symbol, qty, side, type: 'market', time_in_force: 'day' })
    }),

    closePosition: (symbol) => req(tradeBase, `/v2/positions/${encodeURIComponent(symbol)}`, { method: 'DELETE' })
  };
}

module.exports = { client };
