// SYNTHETIC test fixtures for the GLEM unit tests. These candles are hand-built shapes, NOT market data:
// they live only under tools/ (never deployed) and are never used by the engine or any API route.
'use strict';

const T0 = 1795996800;   // 2026-11-30 00:00 UTC (a Monday): every fixture starts on the grid of every timeframe

/** candles from [o,h,l,c] rows, step seconds apart */
function bars(rows, step = 300, t0 = T0) {
  return rows.map(([o, h, l, c], i) => ({ t: t0 + i * step, o, h, l, c, v: 0 }));
}
/** n calm candles oscillating around `base` (range 1, alternating colour) to warm ATR up */
function calm(n, base = 100, step = 300, t0 = T0) {
  return bars(Array.from({ length: n }, (_, i) => (i % 2 ? [base + 0.2, base + 0.5, base - 0.5, base - 0.2] : [base - 0.2, base + 0.5, base - 0.5, base + 0.2])), step, t0);
}
/** append rows after an existing series */
function then(series, rows, step = 300) {
  const t = series.length ? series[series.length - 1].t + step : T0;
  return series.concat(bars(rows, step, t));
}
/** a zig-zag path through the given pivot prices, `legBars` candles per leg (each candle moves a straight step) */
function zigzag(pivots, legBars = 4, step = 300, t0 = T0) {
  const rows = [];
  for (let p = 1; p < pivots.length; p++) {
    const a = pivots[p - 1], b = pivots[p], d = (b - a) / legBars;
    for (let k = 0; k < legBars; k++) {
      const o = a + d * k, c = a + d * (k + 1);
      rows.push([o, Math.max(o, c) + 0.1, Math.min(o, c) - 0.1, c]);
    }
  }
  return bars(rows, step, t0);
}

module.exports = { T0, bars, calm, then, zigzag };

/** deterministic pseudo-random walk (seeded LCG): a long SYNTHETIC series for look-ahead / repaint checks */
function walk(n, step = 60, seed = 7, t0 = T0, base = 2000) {
  let s = seed >>> 0, p = base;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = p, drift = Math.sin(i / 90) * 0.15, c = o + (rnd() - 0.5) * 2 + drift;
    const h = Math.max(o, c) + rnd() * 0.8, l = Math.min(o, c) - rnd() * 0.8;
    out.push({ t: t0 + i * step, o: +o.toFixed(3), h: +h.toFixed(3), l: +l.toFixed(3), c: +c.toFixed(3), v: 0 });
    p = c;
  }
  return out;
}
module.exports.walk = walk;
