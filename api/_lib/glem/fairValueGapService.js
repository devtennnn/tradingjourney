// GLEM fair value gaps (3-candle imbalance).
//  Bullish: candle 3 low > candle 1 high (gap = candle 1 high .. candle 3 low)
//  Bearish: candle 3 high < candle 1 low (gap = candle 3 high .. candle 1 low)
// An FVG exists from the CLOSE of candle 3 (created_at); its displacement flag looks only at candle 2 (known then).
// Mitigation / invalidation are followed with the candles AFTER creation:
//  untouched · partially_mitigated (price entered the gap) · fully_mitigated (price traded through the far edge)
//  invalidated (a candle CLOSED beyond the far edge)
'use strict';
const { atrBefore } = require('./indicators');

function detectFvgs(c, step, A, displacementIdx, cfg, timeframe = null) {
  const dispAt = new Map(displacementIdx.map((d) => [d.index, d.direction]));
  const out = [];
  for (let k = 2; k < c.length; k++) {
    const c1 = c[k - 2], c3 = c[k];
    let type = null, upper, lower;
    if (c3.l > c1.h) { type = 'bullish'; lower = c1.h; upper = c3.l; }
    else if (c3.h < c1.l) { type = 'bearish'; lower = c3.h; upper = c1.l; }
    if (!type) continue;
    const a = atrBefore(A, k), size = upper - lower;
    if (a && size < cfg.fvg.minSizeAtr * a) continue;
    const g = { type, upper, lower, midpoint: (upper + lower) / 2, size, size_atr: a ? size / a : null, timeframe,
      candle1_time: c1.t, created_at: c3.t + step, index: k, displacement: dispAt.get(k - 1) === type };
    // follow later candles
    let deepest = null, status = 'untouched', mitigatedAt = null, invalidatedAt = null;
    for (let j = k + 1; j < c.length; j++) {
      const b = c[j];
      if (type === 'bullish') {
        if (b.l <= upper) { deepest = deepest == null ? b.l : Math.min(deepest, b.l); if (!mitigatedAt) mitigatedAt = b.t; }
        if (b.c < lower) { invalidatedAt = b.t; break; }
      } else {
        if (b.h >= lower) { deepest = deepest == null ? b.h : Math.max(deepest, b.h); if (!mitigatedAt) mitigatedAt = b.t; }
        if (b.c > upper) { invalidatedAt = b.t; break; }
      }
    }
    if (invalidatedAt) status = 'invalidated';
    else if (deepest != null) status = (type === 'bullish' ? deepest <= lower : deepest >= upper) ? 'fully_mitigated' : 'partially_mitigated';
    const filled = deepest == null ? 0 : Math.min(1, (type === 'bullish' ? upper - deepest : deepest - lower) / size);
    out.push({ ...g, status, filled_pct: Math.round(filled * 100), mitigated_at: mitigatedAt, invalidated_at: invalidatedAt });
  }
  return out;
}

module.exports = { detectFvgs };
