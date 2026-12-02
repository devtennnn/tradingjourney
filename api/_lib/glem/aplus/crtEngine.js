// aromCRTEngine · Candle Range Theory, model v1 "previous closed candle range" (documented, versioned in config.crt).
//   Reference candle = a CLOSED candle of the reference timeframe (H4 / H1 / M15). Its range is live from its close (createdAt)
//   for `validRefCandles` reference periods (expiresAt). Execution candles are judged only after they close.
//   Range = High - Low · Midpoint = (High + Low) / 2 · upper half / lower half split at the midpoint.
// A wick beyond a boundary is only a SWEEP; the A+ engine additionally needs a closed RECLAIM back inside the range.
'use strict';

const r2 = (x) => Math.round(x * 1000) / 1000;

/** one CRT range per closed reference candle */
function crtRanges(ref, refStep, cfg) {
  return ref.map((b, k) => {
    const range = b.h - b.l, mid = (b.h + b.l) / 2;
    return { k, t: b.t, high: b.h, low: b.l, mid, open: b.o, close: b.c, range, direction: b.c > b.o ? 'bullish' : b.c < b.o ? 'bearish' : 'doji',
      upper: { from: mid, to: b.h }, lower: { from: b.l, to: mid }, createdAt: b.t + refStep, expiresAt: b.t + refStep + cfg.validRefCandles * refStep };
  });
}

/** where a price sits relative to a CRT range (equilibrium = within `eqBand` x range of the midpoint) */
function crtLocation(px, r, eqBand = 0.05) {
  if (px > r.high) return 'above_high';
  if (px < r.low) return 'below_low';
  if (Math.abs(px - r.mid) <= eqBand * r.range) return 'equilibrium';
  return px > r.mid ? 'upper_half' : 'lower_half';
}

/** is the range usable: size within [minRangeAtr, maxRangeAtr] x ATR of the reference timeframe known at its close */
function crtValid(r, refAtr, cfg) {
  if (!refAtr) return { valid: false, reason: 'no reference ATR' };
  const s = r.range / refAtr;
  if (s < cfg.minRangeAtr) return { valid: false, reason: `range ${s.toFixed(2)} ATR below ${cfg.minRangeAtr}` };
  if (s > cfg.maxRangeAtr) return { valid: false, reason: `range ${s.toFixed(2)} ATR above ${cfg.maxRangeAtr}` };
  return { valid: true, size_atr: r2(s) };
}

/**
 * CRT events on CLOSED execution candles inside a range's life. Each event carries the candle index / time and the closing price.
 *   sweep_high / sweep_low      wick beyond the boundary by >= sweepAtr x ATR (exec)
 *   failed_breakout_high / _low a CLOSE beyond the boundary, then a close back inside within reclaimBars
 *   reclaim_high / reclaim_low  first close back inside after a sweep
 *   breakout_continuation_up / _down  two consecutive closes beyond the boundary (acceptance)
 *   rejection_high / rejection_low     touch of the boundary (<= 0.1 ATR) and a close in the opposite half
 *   midpoint_reaction_up / _down       wick through the midpoint and a close back on the side it came from, away by >= 0.1 ATR
 *   expansion_up / expansion_down      a close beyond the boundary by >= 0.5 x range (range expansion)
 */
function crtEvents(c, step, A, r, cfg) {
  const out = [], push = (type, i, extra = {}) => out.push({ type, index: i, time: c[i].t, confirmed_at: c[i].t + step, close: c[i].c, ...extra });
  const life = [];
  for (let i = 0; i < c.length; i++) if (c[i].t >= r.createdAt && c[i].t + step <= r.expiresAt) life.push(i);
  let swH = null, swL = null, outH = null, outL = null;
  for (const i of life) {
    const b = c[i], a = (i > 0 && A[i - 1]) || A[i] || 0, th = cfg.sweepAtr * a, prev = c[i - 1];
    if (b.h > r.high + th && swH == null) { swH = i; push('sweep_high', i, { extreme: b.h }); }
    if (b.l < r.low - th && swL == null) { swL = i; push('sweep_low', i, { extreme: b.l }); }
    if (swH != null && b.c < r.high && !out.some((e) => e.type === 'reclaim_high') && i - swH <= cfg.reclaimBars) push('reclaim_high', i);
    if (swL != null && b.c > r.low && !out.some((e) => e.type === 'reclaim_low') && i - swL <= cfg.reclaimBars) push('reclaim_low', i);
    if (b.c > r.high) { if (outH == null) outH = i; else if (i === outH + 1 && !out.some((e) => e.type === 'breakout_continuation_up')) push('breakout_continuation_up', i); }
    else if (outH != null && i - outH <= cfg.reclaimBars && !out.some((e) => e.type === 'failed_breakout_high')) push('failed_breakout_high', i);
    if (b.c < r.low) { if (outL == null) outL = i; else if (i === outL + 1 && !out.some((e) => e.type === 'breakout_continuation_down')) push('breakout_continuation_down', i); }
    else if (outL != null && i - outL <= cfg.reclaimBars && !out.some((e) => e.type === 'failed_breakout_low')) push('failed_breakout_low', i);
    if (Math.abs(b.h - r.high) <= 0.1 * a && b.c < r.mid && b.h <= r.high + th) push('rejection_high', i);
    if (Math.abs(b.l - r.low) <= 0.1 * a && b.c > r.mid && b.l >= r.low - th) push('rejection_low', i);
    if (prev && b.l < r.mid && b.h > r.mid) {
      if (prev.c > r.mid && b.c > r.mid + 0.1 * a) push('midpoint_reaction_up', i);
      if (prev.c < r.mid && b.c < r.mid - 0.1 * a) push('midpoint_reaction_down', i);
    }
    if (b.c > r.high + 0.5 * r.range && !out.some((e) => e.type === 'expansion_up')) push('expansion_up', i);
    if (b.c < r.low - 0.5 * r.range && !out.some((e) => e.type === 'expansion_down')) push('expansion_down', i);
  }
  return out;
}

module.exports = { crtRanges, crtLocation, crtValid, crtEvents };
