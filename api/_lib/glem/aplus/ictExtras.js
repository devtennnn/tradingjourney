// ICT concepts not in Stage 1, built on its outputs. Every element is known from a confirmation time and never changes afterwards.
//   CISD (change in state of delivery): after a run of consecutive candles against the trade (bearish candles into a low for a buy), the first
//        CLOSE beyond the OPEN of the first candle of that run.
//   OTE: Fibonacci retracement of ONE confirmed impulse leg (extreme -> opposite extreme), levels configurable (default 0.62 / 0.705 / 0.79).
//   IFVG (inversion FVG): an FVG that a candle CLOSED through; from that close the zone acts the other way (bullish gap -> bearish IFVG).
//   Breaker block: an order block that a candle CLOSED through; it becomes a zone of the opposite direction from that close.
//   Mitigation block: an order block that price returned into without closing through (mitigated, still valid).
//   Inducement: a minor (2/2) swing formed after the structure shift and before the POI was reached, then traded through on the way to the POI.
'use strict';

/** CISD level for a setup whose sweep candle is `s`: open of the first candle of the run of opposite candles that ends at s (or just before it) */
function cisdLevel(c, s, dir, maxRun = 12) {
  const against = (b) => (dir === 'bullish' ? b.c < b.o : b.c > b.o);
  let k = s; if (!against(c[k]) && k > 0 && against(c[k - 1])) k--;
  if (!against(c[k])) return null;
  let first = k; while (first - 1 >= 0 && s - (first - 1) < maxRun && against(c[first - 1])) first--;
  return { level: c[first].o, from_index: first, to_index: k, from_time: c[first].t };
}

/** OTE zone of one impulse leg; dir bullish: leg from `low` up to `high`, retracement measured down from the high */
function oteZone(low, high, dir, levels = [0.62, 0.705, 0.79]) {
  const leg = high - low; if (!(leg > 0)) return null;
  const at = (f) => (dir === 'bullish' ? high - f * leg : low + f * leg);
  const [a, m, b] = levels;
  return { leg_low: low, leg_high: high, top: Math.max(at(a), at(b)), bottom: Math.min(at(a), at(b)), entry: at(m), levels: levels.map((f) => ({ f, price: at(f) })) };
}

/** IFVGs from Stage 1 FVGs (status invalidated): direction flips at the invalidating close */
function inversionFvgs(fvgs, step) {
  return fvgs.filter((g) => g.invalidated_at != null).map((g) => ({ type: g.type === 'bullish' ? 'bearish' : 'bullish', upper: g.upper, lower: g.lower,
    from_fvg_created_at: g.created_at, created_at: g.invalidated_at + step, timeframe: g.timeframe }));
}

/** breaker blocks (OB closed through) and mitigation blocks (OB revisited, still valid) from Stage 1 order blocks */
function breakerAndMitigation(obs, step) {
  const breakers = [], mitigations = [];
  for (const o of obs) {
    if (o.invalidated_at != null) breakers.push({ direction: o.direction === 'bullish' ? 'bearish' : 'bullish', top: o.top, bottom: o.bottom, created_at: o.invalidated_at + step, from_ob: o.candle_time, timeframe: o.timeframe });
    else if (o.mitigated_at != null) mitigations.push({ direction: o.direction, top: o.top, bottom: o.bottom, created_at: o.mitigated_at + step, from_ob: o.candle_time, timeframe: o.timeframe });
  }
  return { breakers, mitigations };
}

/** inducement between the MSS (index from) and the fill / now (index to): a 2/2 swing on the side of the POI, confirmed in that window and traded through */
function inducement(c, swings, from, to, dir) {
  const type = dir === 'bullish' ? 'low' : 'high';
  for (const s of swings) {
    if (s.type !== type || s.index <= from || s.confirmedIndex > to) continue;
    for (let k = s.confirmedIndex + 1; k <= to; k++) if (dir === 'bullish' ? c[k].l < s.price : c[k].h > s.price) return { price: s.price, swing_time: s.time, taken_at: c[k].t };
  }
  return null;
}

module.exports = { cisdLevel, oteZone, inversionFvgs, breakerAndMitigation, inducement };
