// AROM AI Signal Engine · data wiring. Loads real candles through Stage 1 (loadMarketData + analyze), the USD calendar from our own
// /api/news, and the live broker spread from the mt-price edge function. Anything unavailable is passed on as null, never invented.
'use strict';
const { loadMarketData, normalize } = require('../candleDataService');
const { analyze } = require('../glemCoreEngine');
const { evaluateSignal } = require('./signalEngine');

// Stage 1 is run without M1 and with wider output lists, so the M5 sweeps / MSS / FVGs a setup needs are never cut off
const CORE_OVERRIDES = { includeM1: false, maxOut: { swings: 300, breaks: 3000, levels: 300, equal: 60, sweeps: 400, displacement: 400, fvg: 400, ob: 200 } };
const SB_URL = (process.env.SUPABASE_URL || 'https://sksvwikfyrdhgjngekqp.supabase.co').replace(/\/$/, '');

// economic calendar: /api/market-news (this + next week, the feed the site's news page uses) first, the plain /api/news as fallback
async function loadNews(origin, fetchFn) {
  const get = async (url) => { try { const r = await fetchFn(url, { signal: AbortSignal.timeout(6000) }); return r.ok ? await r.json() : null; } catch (_) { return null; } };
  const [a, b] = await Promise.all([get(`${origin}/api/market-news?week=this`), get(`${origin}/api/market-news?week=next`)]);
  const ev = [a, b].filter((x) => x && Array.isArray(x.events)).flatMap((x) => x.events);
  if (a && Array.isArray(a.events)) {
    const seen = new Set();
    return ev.map((e) => ({ title: e.title, currency: String(e.country || '').toUpperCase(), impact: e.impact, time: Math.floor(Number(e.ms) / 1000) }))
      .filter((e) => Number.isFinite(e.time) && !seen.has(e.currency + e.title + e.time) && seen.add(e.currency + e.title + e.time));
  }
  const c = await get(`${origin}/api/news?week=this`);
  if (!Array.isArray(c)) return null;
  return c.map((e) => ({ title: e.title, currency: String(e.country || '').toUpperCase(), impact: e.impact, time: Math.floor(Date.parse(e.date) / 1000) })).filter((e) => Number.isFinite(e.time));
}
async function loadSpread(fetchFn, now) {
  try {
    const r = await fetchFn(`${SB_URL}/functions/v1/mt-price?symbol=XAUUSD`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const j = await r.json(), bid = Number(j.bid), ask = Number(j.ask), t = Number(j.time);
    if (!(bid > 0 && ask >= bid)) return null;
    if (Number.isFinite(t) && now - (t > 1e12 ? t / 1000 : t) > 180) return null;     // a quote older than 3 minutes is not a live spread
    return { value: Math.round((ask - bid) * 100) / 100, source: 'broker (mt-price)', bid, ask };
  } catch (_) { return null; }
}

async function runSignal(origin, { now = Math.floor(Date.now() / 1000), fetchFn = fetch, history = {}, config } = {}) {
  const data = await loadMarketData(origin, { includeM1: false }, { now, fetchFn });
  const [news, spread] = await Promise.all([loadNews(origin, fetchFn), loadSpread(fetchFn, now)]);
  const core = analyze({ candles: data.raw, now, config: CORE_OVERRIDES, sources: data.sources, fetchErrors: data.errors });
  const m5 = data.raw.M5 ? normalize(data.raw.M5, 300, { now }).candles : [];
  return evaluateSignal({ core, m5, now, news, spread, history, config });
}

module.exports = { runSignal, CORE_OVERRIDES, loadNews, loadSpread };
