// GLEM swing detection: fractal swing highs / lows.
// A swing at candle i needs `left` candles before it and `right` candles after it that have CLOSED.
// It is confirmed at the close of candle i + right (confirmedAt), never earlier: no repainting.
// Ties: strictly above the left side, at least as high as the right side (a double top yields one swing, the first).
'use strict';

function detectSwings(c, step, { left = 2, right = 2 } = {}) {
  const out = [];
  for (let i = left; i + right < c.length; i++) {
    let hi = true, lo = true;
    for (let k = 1; k <= left; k++) { if (!(c[i].h > c[i - k].h)) hi = false; if (!(c[i].l < c[i - k].l)) lo = false; }
    for (let k = 1; k <= right; k++) { if (!(c[i].h >= c[i + k].h)) hi = false; if (!(c[i].l <= c[i + k].l)) lo = false; }
    const ci = i + right, meta = { index: i, time: c[i].t, confirmedIndex: ci, confirmedAt: c[ci].t + step };
    if (hi) out.push({ type: 'high', price: c[i].h, ...meta });
    if (lo) out.push({ type: 'low', price: c[i].l, ...meta });
  }
  return out.sort((a, b) => a.index - b.index || (a.type === 'high' ? -1 : 1));
}

/** HH / LH for highs and HL / LL for lows, each against the previous swing of the same type ('EQ' when equal) */
function labelSwings(swings) {
  let ph = null, pl = null;
  return swings.map((s) => {
    let label = null;
    if (s.type === 'high') { if (ph) label = s.price > ph.price ? 'HH' : s.price < ph.price ? 'LH' : 'EQH'; ph = s; }
    else { if (pl) label = s.price > pl.price ? 'HL' : s.price < pl.price ? 'LL' : 'EQL'; pl = s; }
    return { ...s, label };
  });
}

module.exports = { detectSwings, labelSwings };
