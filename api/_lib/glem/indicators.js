// GLEM indicators. Every value at index i uses candles 0..i only (no look-ahead).
'use strict';

/** Wilder ATR; null until `period` candles exist */
function atr(c, period = 14) {
  const out = new Array(c.length).fill(null); let a = null, sum = 0;
  for (let i = 0; i < c.length; i++) {
    const tr = i === 0 ? c[i].h - c[i].l : Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    if (i < period) { sum += tr; if (i === period - 1) { a = sum / period; out[i] = a; } }
    else { a = (a * (period - 1) + tr) / period; out[i] = a; }
  }
  return out;
}
/** ATR known BEFORE candle i closes (value of i-1): used to judge candle i itself */
const atrBefore = (A, i) => (i > 0 && A[i - 1] != null ? A[i - 1] : null);
const round = (v, dp = 2) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp);

module.exports = { atr, atrBefore, round };
