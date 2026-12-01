// AROM AI Signal Engine (Stage 2) · configuration. Every threshold is here and can be overridden per call.
// The engine reads the Stage 1 GLEM output; it never re-detects structure and never invents prices.
'use strict';
const { merge } = require('../config');

const SIGNAL_DEFAULTS = Object.freeze({
  engine: 'AROM_AI_SIGNAL_ENGINE',
  strategy: 'AROM_GLEM',
  version: '2.0.0',
  symbol: 'XAUUSD',
  tick: 0.01,
  contractSize: 100,                 // 1.00 lot XAUUSD = 100 oz: P/L per lot = price move x 100 (USD)
  entryTimeframe: 'M5',
  sweepTimeframes: ['M5', 'M15'],    // where a qualifying liquidity sweep may come from
  setupLookbackBars: 36,             // only sweeps from the last 36 closed M5 candles (3 h) start a new setup
  trackBars: 288,                    // setups from the last 24 h are rebuilt so an active trade is followed to its TP / SL
  maxBarsSweepToMss: 12,             // the M5 MSS must close within 12 M5 candles after the sweep
  maxBarsMssToFvg: 3,                // the displacement FVG must form within 3 M5 candles of the MSS
  expiryBars: 6,                     // an unfilled setup expires after 6 M5 candles (from ENTRY_READY)
  entryFraction: 0.5,                // entry at 50 % of the FVG
  minScore: 75,                      // BUY / SELL also need this confluence score (never a probability)
  bias: { h4ConflictBlocks: true },  // false: an H1 setup against H4 may still qualify (0 HTF points)
  allowDegraded: true,               // DEGRADED data (gaps, missing M1) is allowed when H1, M15 and M5 are OK
  risk: {
    minRR: 2,                        // minimum reward available to opposing liquidity, in R, after spread
    tp1R: 2,                         // exit model: TP1 at 2R (set 1.5 for the 1.5R model)
    tp2MinR: 2.5, tp2MaxR: 3,        // TP2: opposing liquidity, kept inside 2.5R .. 3R; 3R when no liquidity is mapped
    slAtrBuffer: 0.1,                // SL buffer beyond the sweep extreme: spread + 0.1 x ATR(M5)
    minRiskAtr: 0.3, maxRiskAtr: 6,  // structural stop must be 0.3 .. 6 ATR(M5) from entry
    maxChaseR: 0.5,                  // an active signal is flagged "entry no longer valid" once price runs 0.5R past entry
    maxDailyLosses: 2,               // daily risk limit: after 2 stop-losses in the trading day -> NO TRADE
    opposingLiquidity: ['H1:external', 'H1:internal', 'M15:external'],   // swing sets that count as opposing liquidity (+ PDH/PDL, PWH/PWL, sessions, EQH/EQL)
  },
  spread: { maxSpread: 0.6, assumedSpread: 0.3, requireLive: false },   // USD per oz; unknown live spread -> assumed, flagged
  volatility: { maxAtrRatio: 2.5, atrBaseBars: 288, maxBarRangeAtr: 5 },
  news: { windowMin: 30, impact: ['High'], currency: 'USD', blockWhenUnknown: true },
  sessions: { preferred: ['london', 'newYork'] },
  score: { htf: 15, sweep: 15, mss: 20, displacement: 15, fvg: 15, premiumDiscount: 10, orderBlock: 5, session: 5 },
});

const resolveSignalConfig = (over) => merge(SIGNAL_DEFAULTS, over || {});

module.exports = { SIGNAL_DEFAULTS, resolveSignalConfig };
