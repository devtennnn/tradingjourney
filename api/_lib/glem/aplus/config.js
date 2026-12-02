// AROM A+ setup engine (ICT + CRT) · strategy AROM_A_PLUS_ICT_CRT · configuration. Every rule threshold is here, versioned.
// Analysis only: no order is ever sent. Reuses Stage 1 (GLEM) detectors and the Stage 2 filters.
'use strict';
const { merge } = require('../config');

const APLUS_DEFAULTS = Object.freeze({
  module: 'AROM_ICT_CRT_A_PLUS',
  strategy: 'AROM_A_PLUS_ICT_CRT',
  version: '1.0',
  symbol: 'XAUUSD',
  tick: 0.01,
  contractSize: 100,                        // 1 lot = 100 oz
  // CRT model v1 ("previous closed candle range"): the reference candle is the last CLOSED candle of refTf. Its high / low / 50 % are the
  // range for the next `validRefCandles` reference periods. Execution is on M15 closed candles only.
  crt: { refTf: 'H1', validRefCandles: 2, minRangeAtr: 0.6, maxRangeAtr: 4, sweepAtr: 0.05, reclaimBars: 3 },
  exec: { tf: 'M15', step: 900 },
  // after the reclaim: displacement + (MSS or CISD) + FVG must appear within confirmBars M15 candles
  confirmBars: 8,
  swing: { left: 2, right: 2 },
  displacement: { minBodyAtr: 1.2, minBodyRange: 0.65, closeZone: 0.25, useVolume: false, minRelVolume: 1.5, volumeLookback: 20 },
  // context: 'trend' = H1 external structure in the trade direction; 'trend_or_reversal' also accepts a sweep taken in H1 discount (buys) / premium (sells)
  context: { mode: 'trend_or_reversal', h1Swing: { left: 5, right: 5 } },
  // entry: 'fvg' midpoint · 'ob' OB 50 % · 'ote' Fibonacci retracement of the impulse leg (sweep extreme -> high after the MSS)
  entry: { method: 'fvg', ote: [0.62, 0.705, 0.79], expiryBars: 8, lateR: 1.0 },
  risk: { slAtrBuffer: 0.1, minRiskAtr: 0.4, maxRiskAtr: 4, minRR: 2, tp1: 'crt', tp2R: 3, partial: 0.5, beAfterTp1: true, maxHoldBars: 96 },
  // costs per trade, USD per oz: spread (typical 0.26 - 0.35 on the user's broker) + slippage on entry and exit; no commission
  costs: { spread: 0.3, slippage: 0.05, commission: 0 },
  filters: { sessions: ['london', 'newYork'], requireSession: true, maxSpread: 0.6, assumedSpread: 0.4, news: { windowMin: 30, impact: ['High'], currency: 'USD', blockWhenUnknown: true },
    volatility: { maxAtrRatio: 2.5, atrBaseBars: 288, maxBarRangeAtr: 5 }, maxDailyLosses: 2 },
  score: { context: 15, crt: 10, sweep: 15, reclaim: 10, mss: 15, displacement: 10, poi: 10, pd: 5, session: 5, rr: 5 },
  grades: { aPlus: 85, a: 75, b: 65, c: 50 },
});
const resolveAplusConfig = (over) => merge(APLUS_DEFAULTS, over || {});
module.exports = { APLUS_DEFAULTS, resolveAplusConfig };
