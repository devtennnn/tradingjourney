// GLEM liquidity sweeps. A sweep is a reversal CANDIDATE, never a trading signal on its own.
//  Bearish candidate: price trades ABOVE known buy-side liquidity, then a candle closes back below it within maxBars.
//  Bullish candidate: price trades BELOW known sell-side liquidity, then a candle closes back above it within maxBars.
// The level must be known (createdAt) before the sweeping candle opens. Only the first trade through each level is judged.
// status: confirmed · pending (traded through, the window is still open) · failed (no close back within maxBars: acceptance, not a sweep)
'use strict';

function detectSweeps(c, step, levels, { maxBars = 3, timeframe = null } = {}) {
  const out = [];
  for (const lv of levels) {
    if (lv.createdAt == null) continue;
    const buySide = lv.side === 'BSL';
    const k = c.findIndex((b) => b.t >= lv.createdAt && (buySide ? b.h > lv.price : b.l < lv.price));
    if (k < 0) continue;
    let ext = buySide ? c[k].h : c[k].l, conf = null;
    // the sweeping candle itself or one of the next maxBars candles must close back on the original side
    for (let j = k; j < c.length && j <= k + maxBars; j++) {
      ext = buySide ? Math.max(ext, c[j].h) : Math.min(ext, c[j].l);
      if (buySide ? c[j].c < lv.price : c[j].c > lv.price) { conf = j; break; }
    }
    const windowOpen = conf == null && k + maxBars >= c.length;
    out.push({
      sweep_type: buySide ? 'bearish_reversal_candidate' : 'bullish_reversal_candidate',
      liquidity_level: { name: lv.name || lv.type, side: lv.side, price: lv.price, scope: lv.scope || null },
      sweep_extreme: ext,
      sweep_time: c[k].t,
      confirmation_price: conf != null ? c[conf].c : null,
      confirmation_timestamp: conf != null ? c[conf].t + step : null,
      timeframe,
      status: conf != null ? 'confirmed' : windowOpen ? 'pending' : 'failed',
    });
  }
  return out.sort((a, b) => a.sweep_time - b.sweep_time);
}

module.exports = { detectSweeps };
