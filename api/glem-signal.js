// Vercel serverless function: AROM AI Signal Engine (Stage 2), XAUUSD only.
//   GET /api/glem-signal                      current decision (BUY / SELL / WAIT / NO TRADE) with reasons, levels and score; CDN cache 60 s
//   GET /api/glem-signal?key=<cron_secret>    same run, and stores every setup + lifecycle event in glem_signals (cron every 5 minutes)
//   GET /api/glem-signal?engine=aplus         A+ ICT + CRT (M15 CRT variant) current decision; CDN cache 60 s
//   The cron run also stores the A+ M15-CRT setups (strategy AROM_APLUS_M15CRT) as a shadow forward test: never posted to Telegram.
// Rule-based: numbers come from the engine only. No orders are placed anywhere.
'use strict';
const { runSignal } = require('./_lib/glem/signal/signalService');
const { applyFrozen } = require('./_lib/glem/signal/signalEngine');
const { tradingDayStart } = require('./_lib/glem/time');
const { SB_URL, SB_ANON } = require('./_lib/spot');
const { runAplus } = require('./_lib/glem/aplus/aplusService');

const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://aromx.trade').replace(/\/+$/, '');
const rpc = (fn, body, ms = 8000) => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });

// A+ shadow forward test: own daily-loss count, own rows; a failure here never blocks the GLEM run
async function aplusCron(key, since) {
  const losses = await rpc('aplus_losses_since', { p_since: since }, 4000).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const { decision, rows } = await runAplus(SITE_ORIGIN, { history: { lossesToday: Number.isFinite(losses) ? losses : 0 } });
  const put = await rpc('glem_signal_put', { p_key: key, p_rows: rows, p_data_ref: { as_of: decision.as_of, engine: decision.module, version: decision.strategy_version, variant: 'M15_CRT' } }, 10000);
  return { ok: put.ok, saved: await put.json().catch(() => ({})), status: decision.status, lifecycle_status: decision.lifecycle_status, setups: rows.length };
}

module.exports = async (req, res) => {
  const q = req.query || {}, key = String((req.headers && req.headers['x-cron-key']) || q.key || '');   // header first: a query key ends up in request logs
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (String(q.symbol || 'XAUUSD').toUpperCase() !== 'XAUUSD') return res.status(400).json({ error: 'AROM AI Signal Engine supports XAUUSD only' });
  if (key) {
    const ok = await rpc('spot_secret_ok', { p_key: key }).then((r) => r.json()).catch(() => false);
    if (ok !== true) { res.setHeader('Cache-Control', 'no-store'); return res.status(401).json({ error: 'unauthorized' }); }
  }
  const now = Math.floor(Date.now() / 1000);
  const since = new Date(tradingDayStart(now, { tz: 'America/New_York', rollover: '17:00' }) * 1000).toISOString();
  if (!key && String(q.engine || '') === 'aplus') {
    try {
      const losses = await rpc('aplus_losses_since', { p_since: since }, 4000).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const { decision } = await runAplus(SITE_ORIGIN, { now, history: { lossesToday: Number.isFinite(losses) ? losses : 0 } });
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
      return res.status(200).json(decision);
    } catch (e) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ module: 'AROM_ICT_CRT_A_PLUS', status: 'NO_TRADE', reasons: ['engine error: ' + String(e && e.message || e)] });
    }
  }
  const aplus = key ? aplusCron(key, since).catch((e) => ({ ok: false, error: String(e && e.message || e) })) : null;
  try {
    const lossesToday = await rpc('glem_losses_since', { p_since: since }, 4000).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    // calendar store: the cron saves the last good weekly calendar; every run can fall back to it when Forex Factory rate-limits
    const calendar = { get: () => rpc('glem_calendar_get', {}, 4000).then((r) => (r.ok ? r.json() : null)) };
    if (key) calendar.put = (events) => rpc('glem_calendar_put', { p_key: key, p_events: events }, 4000);
    const out = await runSignal(SITE_ORIGIN, { now, calendar, history: { lossesToday: Number.isFinite(lossesToday) ? lossesToday : 0 } });
    if (!Number.isFinite(lossesToday)) out.daily_risk.history = 'unavailable (counted from the engine only)';
    // levels as recorded when the setup reached ENTRY_READY (if the cron has stored it): never re-priced afterwards
    if (out.signal_id && out.entry.price != null) {
      const snap = await rpc('glem_snapshot', { p_id: out.signal_id }, 4000).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      applyFrozen(out, snap);
    }
    if (key) {
      const put = await rpc('glem_signal_put', { p_key: key, p_rows: out.setups, p_data_ref: { as_of: out.timestamp, data_status: out.data_status, engine: out.engine, version: out.version } }, 10000);
      const saved = await put.json().catch(() => ({}));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(put.ok ? 200 : 502).json({ ok: put.ok, saved, signal: out.signal, lifecycle_status: out.lifecycle_status, signal_id: out.signal_id, setups: out.setups.length, aplus: await aplus });
    }
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
    return res.status(200).json(out);
  } catch (e) {
    if (aplus) await aplus;
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ engine: 'AROM_AI_SIGNAL_ENGINE', symbol: 'XAUUSD', signal: 'NO TRADE', data_status: 'INSUFFICIENT', rejection_reasons: ['engine error: ' + String(e && e.message || e)] });
  }
};
