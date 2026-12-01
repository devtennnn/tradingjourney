// AROM GLEM (Gold Liquidity Execution Model) · Stage 1 core engine · configuration.
// Every threshold used by the detectors lives here and can be overridden per call: analyze({config: {...}}).
// Stage 1 is analytical only: nothing in this engine produces orders or BUY / SELL signals.
'use strict';

const DEFAULTS = Object.freeze({
  engine: 'AROM_GLEM_CORE',
  version: '1.0.0',
  symbol: 'XAUUSD',
  tick: 0.01,                                   // minimum price increment used for tolerances
  displayTz: 'Asia/Phnom_Penh',                 // every timestamp is also returned in this zone (ICT, UTC+7, no DST)
  timeframes: { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400 },
  includeM1: true,                              // M1 is optional precision analysis
  atrPeriod: 14,

  // swings: a fractal confirmed only after `right` candles have CLOSED (no repainting)
  swing: { left: 2, right: 2, externalLeft: 5, externalRight: 5 },
  // structure breaks need a CLOSE beyond the confirmed swing by at least minBreakAtr x ATR (0 = any close beyond)
  structure: { minBreakAtr: 0.05 },
  // equal highs / lows: swings within max(tolAtr x ATR, tolTicks x tick) of each other
  equal: { tolAtr: 0.1, tolTicks: 10, lookback: 150 },
  // a sweep: price trades through a level and closes back within maxBars candles (same candle counts)
  sweep: { maxBars: 3 },
  // displacement: body vs ATR(14) of the previous candles, body vs range, close location; volume off by default
  // (XAUT / tick volume is not centralised gold volume)
  displacement: { minBodyAtr: 1.2, minBodyRange: 0.65, closeZone: 0.25, useVolume: false, minRelVolume: 1.5, volumeLookback: 20 },
  fvg: { minSizeAtr: 0 },                        // ignore gaps smaller than this x ATR (0 = keep all)
  // order block: the last opposite candle before a displacement that leads to a structure break within maxBarsToBreak
  ob: { maxBarsToBreak: 5, lookback: 5, useBody: false },
  // dealing range for premium / discount: 'external' (5/5 swings) or 'internal' (2/2 swings)
  premiumDiscount: { source: 'external' },

  // sessions, each in its own city time so London / New York daylight saving is handled; reported in ICT
  sessions: {
    asia:    { tz: 'Asia/Phnom_Penh',   start: '07:00', end: '15:00' },
    london:  { tz: 'Europe/London',     start: '08:00', end: '16:30' },
    newYork: { tz: 'America/New_York',  start: '08:00', end: '17:00' },
  },
  // gold trading day / week: New York 17:00 rollover; market closed Fri 17:00 - Sun 18:00 NY and daily 17:00 - 18:00 NY
  tradingDay: { tz: 'America/New_York', rollover: '17:00' },

  // data quality
  staleCandles: 3,                              // last close older than this many candles (market open) = stale
  minCandles: { M1: 120, M5: 120, M15: 120, H1: 120, H4: 60 },
  // output limits (most recent first)
  maxOut: { swings: 30, breaks: 20, levels: 40, equal: 10, sweeps: 15, displacement: 15, fvg: 20, ob: 15 },
});

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
/** deep merge: values from `over` win, nested objects are merged key by key */
function merge(base, over) {
  const out = {}, o = isObj(over) ? over : {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(o)])) {
    if (isObj(base[k])) out[k] = merge(base[k], o[k]);
    else out[k] = o[k] !== undefined ? o[k] : base[k];
  }
  return out;
}
const resolveConfig = (over) => merge(DEFAULTS, over || {});

module.exports = { DEFAULTS, resolveConfig, merge };
