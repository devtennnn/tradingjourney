// GLEM order blocks (objective model):
//  Bullish OB = the last BEARISH candle before a bullish displacement that leads to a bullish structure break (BOS / MSS)
//  Bearish OB = the last BULLISH candle before a bearish displacement that leads to a bearish structure break
// The displacement must come at most maxBarsToBreak candles before (or on) the breaking candle, and the OB candle at most
// `lookback` candles before the displacement. An OB exists only from the close of the breaking candle (created_at),
// so it never appears before the break that qualifies it. Not every opposite candle is an OB.
// Status after creation: untouched · mitigated (price traded back into it) · invalidated (a candle closed beyond its far side)
'use strict';

function detectOrderBlocks(c, step, displacements, breaks, cfg, timeframe = null) {
  const o = cfg.ob, out = [], used = new Set();
  for (const br of breaks) {
    const d = displacements.filter((x) => x.direction === br.direction && x.index <= br.break_index && x.index >= br.break_index - o.maxBarsToBreak).pop();
    if (!d) continue;
    let obi = -1;
    for (let j = d.index - 1; j >= Math.max(0, d.index - o.lookback); j--) {
      const opposite = br.direction === 'bullish' ? c[j].c < c[j].o : c[j].c > c[j].o;
      if (opposite) { obi = j; break; }
    }
    if (obi < 0 || used.has(obi)) continue;
    used.add(obi);
    const b = c[obi], top = o.useBody ? Math.max(b.o, b.c) : b.h, bottom = o.useBody ? Math.min(b.o, b.c) : b.l;
    let status = 'untouched', mitigatedAt = null, invalidatedAt = null;
    for (let j = br.break_index + 1; j < c.length; j++) {
      const x = c[j];
      if (br.direction === 'bullish') { if (!mitigatedAt && x.l <= top) mitigatedAt = x.t; if (x.c < bottom) { invalidatedAt = x.t; break; } }
      else { if (!mitigatedAt && x.h >= bottom) mitigatedAt = x.t; if (x.c > top) { invalidatedAt = x.t; break; } }
    }
    if (invalidatedAt) status = 'invalidated'; else if (mitigatedAt) status = 'mitigated';
    out.push({ direction: br.direction, top, bottom, midpoint: (top + bottom) / 2, candle_time: b.t, timeframe,
      displacement_time: d.time, structure: { kind: br.kind, scope: br.scope, level: br.level, break_time: br.break_time },
      created_at: br.confirmed_at, status, mitigated_at: mitigatedAt, invalidated_at: invalidatedAt });
  }
  return out;
}

module.exports = { detectOrderBlocks };
