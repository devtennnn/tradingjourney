// GLEM market structure: BOS (break in the direction of the last break) and MSS (first break against it).
// Rules:
//  - only a swing already CONFIRMED before the breaking candle can be broken (confirmedIndex < k);
//  - the breaking candle must CLOSE beyond the swing by at least minBreakAtr x ATR (a wick alone never counts);
//  - each swing breaks once; the level watched is always the most recent unbroken confirmed swing on each side;
//  - internal structure uses the 2/2 swings, external structure the wider 5/5 swings (both reported, labelled).
'use strict';
const { atrBefore } = require('./indicators');

function detectBreaks(c, step, swings, A, { minBreakAtr = 0.05, scope = 'internal' } = {}) {
  const highs = swings.filter((s) => s.type === 'high'), lows = swings.filter((s) => s.type === 'low');
  const out = []; let lastDir = null, hi = -1, lo = -1, actH = null, actL = null;
  for (let k = 1; k < c.length; k++) {
    // newest confirmed swing on each side, as known at candle k
    while (hi + 1 < highs.length && highs[hi + 1].confirmedIndex < k) { hi++; actH = { ...highs[hi], broken: false }; }
    while (lo + 1 < lows.length && lows[lo + 1].confirmedIndex < k) { lo++; actL = { ...lows[lo], broken: false }; }
    const pad = (atrBefore(A, k) || 0) * minBreakAtr;
    for (const [sw, dir] of [[actH, 'bullish'], [actL, 'bearish']]) {
      if (!sw || sw.broken) continue;
      const beyond = dir === 'bullish' ? c[k].c > sw.price + pad : c[k].c < sw.price - pad;
      if (!beyond) continue;
      sw.broken = true;
      const kind = lastDir && lastDir !== dir ? 'MSS' : 'BOS';
      out.push({ kind, direction: dir, scope, level: sw.price, swing_time: sw.time, swing_confirmed_at: sw.confirmedAt,
        break_index: k, break_time: c[k].t, confirmed_at: c[k].t + step, close: c[k].c });
      lastDir = dir;
    }
  }
  return out;
}

/** trend from the latest external break, backed by the last two external swing labels; never forced */
function trendOf(extBreaks, labeled) {
  const last = extBreaks[extBreaks.length - 1];
  const hs = labeled.filter((s) => s.type === 'high' && s.label).slice(-1)[0], ls = labeled.filter((s) => s.type === 'low' && s.label).slice(-1)[0];
  const seqUp = hs && ls && hs.label === 'HH' && ls.label === 'HL', seqDn = hs && ls && hs.label === 'LH' && ls.label === 'LL';
  if (!last) return seqUp ? 'BULLISH' : seqDn ? 'BEARISH' : 'NEUTRAL';
  if (last.direction === 'bullish') return seqDn ? 'NEUTRAL' : 'BULLISH';
  return seqUp ? 'NEUTRAL' : 'BEARISH';
}

module.exports = { detectBreaks, trendOf };
