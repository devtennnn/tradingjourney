// GLEM multi-timeframe analysis: runs every detector on one timeframe's closed, synchronised candles.
// Each timeframe is analysed on its own; nothing from a lower timeframe is pushed up or forced to agree.
'use strict';
const { atr } = require('./indicators');
const { detectSwings, labelSwings } = require('./swingDetectionService');
const { detectBreaks, trendOf } = require('./marketStructureService');
const { equalLevels, swingLiquidity, levelStatus } = require('./liquidityDetectionService');
const { detectSweeps } = require('./liquiditySweepService');
const { detectDisplacement } = require('./displacementService');
const { detectFvgs } = require('./fairValueGapService');
const { detectOrderBlocks } = require('./orderBlockService');
const { premiumDiscount } = require('./premiumDiscountService');

/**
 * @param tf        'M1' | 'M5' | 'M15' | 'H1' | 'H4'
 * @param c         closed candles, oldest first
 * @param step      seconds per candle
 * @param cfg       resolved config
 * @param refLevels reference levels (PDH / PDL, PWH / PWL, sessions) shared by every timeframe; status re-checked on this TF
 */
function analyzeTimeframe(tf, c, step, cfg, refLevels = []) {
  const min = (cfg.minCandles && cfg.minCandles[tf]) || 0;
  const base = { timeframe: tf, candles: c.length, first_open: c.length ? c[0].t : null, last_close: c.length ? c[c.length - 1].t + step : null };
  if (c.length < Math.max(min, cfg.atrPeriod + cfg.swing.externalLeft + cfg.swing.externalRight + 1)) {
    return { ...base, status: c.length ? 'INSUFFICIENT' : 'MISSING', reason: `${c.length} closed candles, need ${min}` };
  }
  const A = atr(c, cfg.atrPeriod);
  const intSw = labelSwings(detectSwings(c, step, { left: cfg.swing.left, right: cfg.swing.right }));
  const extSw = labelSwings(detectSwings(c, step, { left: cfg.swing.externalLeft, right: cfg.swing.externalRight }));
  const intBreaks = detectBreaks(c, step, intSw, A, { minBreakAtr: cfg.structure.minBreakAtr, scope: 'internal' });
  const extBreaks = detectBreaks(c, step, extSw, A, { minBreakAtr: cfg.structure.minBreakAtr, scope: 'external' });
  const disp = detectDisplacement(c, step, A, cfg.displacement, tf);
  const eq = equalLevels(c, step, intSw, A, cfg);
  const swLiqAll = swingLiquidity(c, step, intSw, extSw, { all: true });
  // reference levels: status judged on this timeframe's candles; forming session ranges carry no createdAt and are skipped
  const refs = refLevels.map((lv) => (lv.forming ? lv : { ...lv, ...levelStatus(c, step, lv) }));
  const sweepLevels = [...refs, ...eq.highs.map((e) => ({ ...e, name: 'Equal highs', price: e.zone_top, scope: 'internal' })),
    ...eq.lows.map((e) => ({ ...e, name: 'Equal lows', price: e.zone_bottom, scope: 'internal' })), ...swLiqAll];
  // one level per side and price (a swing can be both internal and external: keep the first, external wins over internal)
  const seen = new Set(), uniq = sweepLevels.filter((l) => { const k = l.side + '|' + l.price; if (seen.has(k)) return false; seen.add(k); return true; });
  const sweeps = detectSweeps(c, step, uniq, { maxBars: cfg.sweep.maxBars, timeframe: tf });
  const fvgs = detectFvgs(c, step, A, disp, cfg, tf);
  const obs = detectOrderBlocks(c, step, disp, [...intBreaks, ...extBreaks].sort((a, b) => a.break_index - b.break_index), cfg, tf);
  const pd = premiumDiscount(c, cfg.premiumDiscount.source === 'internal' ? intSw : extSw, cfg.premiumDiscount.source);
  const last = c[c.length - 1];
  return {
    ...base, status: 'OK',
    last_price: last.c, atr: A[A.length - 1],
    trend: { external: trendOf(extBreaks, extSw), internal: trendOf(intBreaks, intSw) },
    swings: { internal: intSw, external: extSw },
    breaks: { internal: intBreaks, external: extBreaks },
    liquidity: { swing_levels: swLiqAll.filter((l) => l.status === 'untouched'), equal_highs: eq.highs, equal_lows: eq.lows },
    sweeps, displacement: disp, fair_value_gaps: fvgs, order_blocks: obs, premium_discount: { ...pd, timeframe: tf },
  };
}

module.exports = { analyzeTimeframe };
