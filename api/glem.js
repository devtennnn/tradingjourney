// Vercel serverless function: GET /api/glem?symbol=XAUUSD[&m1=0]
// AROM GLEM core engine, Stage 1: multi-timeframe structure / liquidity / displacement / FVG / order-block analysis of real,
// closed XAUUSD candles from our own /api/candles route. Analysis only: no BUY / SELL signal, entry, stop or target, no trading.
// Cached 60 s on the CDN, so every viewer shares one run (and the candle route its own cache).
'use strict';
const { runFromProvider } = require('./_lib/glem/glemCoreEngine');

const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://aromx.trade').replace(/\/+$/, '');

module.exports = async (req, res) => {
  const q = req.query || {};
  res.setHeader('Access-Control-Allow-Origin', '*');
  const symbol = String(q.symbol || 'XAUUSD').toUpperCase();
  if (symbol !== 'XAUUSD') return res.status(400).json({ error: 'GLEM Stage 1 supports XAUUSD only' });
  try {
    const out = await runFromProvider(SITE_ORIGIN, { config: { includeM1: q.m1 !== '0' } });
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
    return res.status(200).json(out);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ engine: 'AROM_GLEM_CORE', symbol, data_status: 'INSUFFICIENT', error: String(e && e.message || e) });
  }
};
