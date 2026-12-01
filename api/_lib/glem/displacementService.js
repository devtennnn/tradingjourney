// GLEM displacement: a strong, decisive candle. All thresholds are configurable (config.displacement).
//  body >= minBodyAtr x ATR(14) measured on the candles BEFORE it · body >= minBodyRange of its range
//  bullish closes in the top closeZone of its range, bearish in the bottom closeZone.
// Volume is only used when useVolume is true: XAUT / tick volume is not the centralised gold volume.
'use strict';
const { atrBefore } = require('./indicators');

function isDisplacement(c, i, A, d) {
  const b = c[i], a = atrBefore(A, i), range = b.h - b.l, body = Math.abs(b.c - b.o);
  if (a == null || range <= 0 || body === 0) return null;
  const dir = b.c > b.o ? 'bullish' : 'bearish';
  const loc = dir === 'bullish' ? (b.c - b.l) / range : (b.h - b.c) / range;   // 1 = closed at the extreme
  if (body < d.minBodyAtr * a || body < d.minBodyRange * range || loc < 1 - d.closeZone) return null;
  let relVol = null;
  if (d.useVolume) {
    const prev = c.slice(Math.max(0, i - d.volumeLookback), i).map((x) => x.v || 0).filter((v) => v > 0);
    if (prev.length < 5 || !(b.v > 0)) return null;
    relVol = b.v / (prev.reduce((s, v) => s + v, 0) / prev.length);
    if (relVol < d.minRelVolume) return null;
  }
  return { direction: dir, body_atr: body / a, body_range: body / range, close_location: loc, rel_volume: relVol };
}

function detectDisplacement(c, step, A, d, timeframe = null) {
  const out = [];
  for (let i = 1; i < c.length; i++) {
    const x = isDisplacement(c, i, A, d);
    if (x) out.push({ index: i, time: c[i].t, confirmed_at: c[i].t + step, timeframe, open: c[i].o, high: c[i].h, low: c[i].l, close: c[i].c, ...x, volume_used: !!d.useVolume });
  }
  return out;
}

module.exports = { detectDisplacement, isDisplacement };
