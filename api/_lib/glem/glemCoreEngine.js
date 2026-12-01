// AROM GLEM core engine (Stage 1): turns real, closed XAUUSD candles into one standard analysis object.
// It does NOT produce BUY / SELL signals, entries, stops or targets, and it never places trades.
// Every element carries the time it became known; with the same closed candles the output is always the same.
'use strict';
const { resolveConfig } = require('./config');
const { normalize, aggregate, synchronize, loadMarketData } = require('./candleDataService');
const { referenceLevels } = require('./liquidityDetectionService');
const { analyzeTimeframe } = require('./multiTimeframeAnalysisService');
const { goldClosed, stamp } = require('./time');

const TIME_KEYS = new Set(['time', 'created_at', 'createdAt', 'confirmed_at', 'confirmedAt', 'break_time', 'swing_time', 'swing_confirmed_at',
  'sweep_time', 'confirmation_timestamp', 'mitigated_at', 'invalidated_at', 'touched_at', 'from', 'to', 'candle_time', 'displacement_time',
  'candle1_time', 'first_open', 'last_close', 'lastClose']);
const DROP_KEYS = new Set(['index', 'confirmedIndex', 'break_index']);

/** output form: every time as {unix, utc, local(ICT)}, internal indexes removed, prices rounded to 3 dp */
function present(v, tz, key) {
  if (Array.isArray(v)) return key === 'swing_times' ? v.map((t) => stamp(t, tz)) : v.map((x) => present(x, tz));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) { if (DROP_KEYS.has(k)) continue; o[k] = TIME_KEYS.has(k) && (typeof x === 'number' || x == null) ? stamp(x, tz) : present(x, tz, k); }
    return o;
  }
  if (typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v)) return Math.round(v * 1000) / 1000;
  return v;
}
const newest = (arr, n) => arr.slice(-n).reverse();
const byTimeDesc = (key) => (a, b) => (b[key] || 0) - (a[key] || 0);

/** choose the finest timeframe whose history covers the previous trading week (session and daily levels need M5-level detail) */
function referenceSource(byTf, steps, cfg, analysisTf) {
  for (const tf of ['M5', 'M15', 'H1']) {
    const c = byTf[tf]; if (!c || !c.length) continue;
    const levels = referenceLevels(c, steps[tf], cfg);
    if (levels.some((l) => l.name === 'PWH')) return { tf, levels };
  }
  const c = byTf[analysisTf] || [];
  return { tf: c.length ? analysisTf : null, levels: c.length ? referenceLevels(c, steps[analysisTf], cfg) : [] };
}

/**
 * Analyse already-fetched candles.
 * @param input.candles { M1?, M5, M15, H1, H4? } raw arrays of {t,o,h,l,c,v} (H4 is built from H1 when absent)
 * @param input.now     unix seconds used to drop forming candles and judge staleness (defaults to the clock)
 * @param input.config  overrides of config.DEFAULTS
 */
function analyze({ candles = {}, now, config, sources = {}, fetchErrors = [] } = {}) {
  const cfg = resolveConfig(config), steps = cfg.timeframes, tz = cfg.displayTz;
  now = now != null ? now : Math.floor(Date.now() / 1000);
  const warnings = [], missing = [], quality = {};
  for (const e of fetchErrors) missing.push({ timeframe: e.timeframe, item: 'candles', reason: e.error });

  // 1. clean every provided timeframe
  const clean = {};
  for (const tf of ['M1', 'M5', 'M15', 'H1', 'H4']) {
    if (tf === 'M1' && !cfg.includeM1) continue;
    if (candles[tf] == null) continue;
    const { candles: cc, report } = normalize(candles[tf], steps[tf], { now, staleCandles: cfg.staleCandles });
    clean[tf] = cc; quality[tf] = report;
    if (report.invalid.length) warnings.push(`${tf}: ${report.invalid.length} invalid candle(s) dropped`);
    if (report.misaligned) warnings.push(`${tf}: ${report.misaligned} candle(s) off the ${tf} time grid dropped`);
    if (report.duplicates) warnings.push(`${tf}: ${report.duplicates} duplicate candle(s) removed (last kept)`);
    if (report.missingCandles) warnings.push(`${tf}: ${report.missingCandles} candle(s) missing during market hours (${report.gaps.length} gap(s)); gaps are not filled`);
    if (report.stale) warnings.push(`${tf}: last candle closed ${Math.round(report.ageSec / 60)} min ago while the market was open (stale)`);
  }
  // 2. H4 from H1 (no H4 feed exists)
  if (!clean.H4 && clean.H1 && clean.H1.length) {
    clean.H4 = aggregate(clean.H1, steps.H1, steps.H4);
    quality.H4 = { built_from: 'H1', candles: clean.H4.length, note: 'H4 candles aggregated from closed H1 candles on the 00/04/08/12/16/20 UTC grid' };
  }
  for (const tf of ['M5', 'M15', 'H1', 'H4', ...(cfg.includeM1 ? ['M1'] : [])]) if ((!clean[tf] || !clean[tf].length) && !missing.some((m) => m.timeframe === tf)) missing.push({ timeframe: tf, item: 'candles', reason: 'no closed candles available' });

  // 3. synchronise: no timeframe may know a candle that closed after the fast feeds' common last close
  const sync = synchronize(clean, steps);
  for (const [tf, n] of Object.entries(sync.trimmed)) if (n) warnings.push(`${tf}: ${n} candle(s) after the common as-of time ignored for synchronisation`);
  const byTf = sync.byTf;

  // 4. reference levels once (from the finest feed covering the previous week), then each timeframe
  const ref = referenceSource(byTf, steps, cfg, 'H1');
  if (!ref.levels.some((l) => l.name === 'PDH')) missing.push({ item: 'PDH/PDL', reason: 'no feed covers the whole previous trading day' });
  if (!ref.levels.some((l) => l.name === 'PWH')) missing.push({ item: 'PWH/PWL', reason: 'no feed covers the whole previous trading week' });
  const tfs = {};
  for (const tf of ['H4', 'H1', 'M15', 'M5', 'M1']) {
    if (!(tf in byTf)) { tfs[tf] = { timeframe: tf, status: 'MISSING', candles: 0 }; continue; }
    tfs[tf] = analyzeTimeframe(tf, byTf[tf], steps[tf], cfg, ref.levels);
    if (tfs[tf].status === 'INSUFFICIENT') missing.push({ timeframe: tf, item: 'history', reason: tfs[tf].reason });
  }
  const ok = (tf) => tfs[tf] && tfs[tf].status === 'OK';

  // 5. data status
  const staleTf = ['M5', 'M15', 'H1'].filter((tf) => quality[tf] && quality[tf].stale);
  let data_status;
  if (!ok('H1') || !ok('M5')) data_status = 'INSUFFICIENT';
  else if (staleTf.length) data_status = 'STALE';
  else if (goldClosed(now)) data_status = 'MARKET_CLOSED';
  else if (missing.length || ['H4', 'M15', 'M1'].some((tf) => tf in tfs && !ok(tf) && (tf !== 'M1' || cfg.includeM1)) || Object.values(quality).some((q) => q.missingCandles)) data_status = 'DEGRADED';
  else data_status = 'VALID';
  if (data_status === 'MARKET_CLOSED') warnings.push('Gold market is closed: the analysis describes the last closed candles');

  // 6. standard output
  const mx = cfg.maxOut, order = ['H4', 'H1', 'M15', 'M5', 'M1'].filter(ok);
  const trends = Object.fromEntries(order.map((tf) => [tf, tfs[tf].trend.external]));
  const htf = ['H4', 'H1'].filter(ok).map((tf) => trends[tf]), ltf = ['M15', 'M5'].filter(ok).map((tf) => trends[tf]);
  const dirs = [...htf, ...ltf].filter((t) => t !== 'NEUTRAL');
  const alignment = !dirs.length ? 'NEUTRAL' : dirs.every((d) => d === dirs[0]) && dirs.length === htf.length + ltf.length ? 'ALIGNED' : dirs.every((d) => d === dirs[0]) ? 'PARTIAL' : 'CONFLICTING';
  const allBreaks = order.flatMap((tf) => [...tfs[tf].breaks.internal, ...tfs[tf].breaks.external].map((b) => ({ ...b, timeframe: tf })));
  const pick = (kind) => allBreaks.filter((b) => b.kind === kind).sort(byTimeDesc('break_time')).slice(0, mx.breaks);
  const flat = (key, sortKey, n) => order.flatMap((tf) => tfs[tf][key]).sort(byTimeDesc(sortKey)).slice(0, n);

  const out = {
    engine: cfg.engine,
    version: cfg.version,
    symbol: cfg.symbol,
    timestamp: stamp(sync.asOf, tz),
    generated_at: stamp(now, tz),
    data_status,
    stage: 'STAGE_1_ANALYSIS_ONLY',
    disclaimer: 'Market structure analysis only. No BUY/SELL signal, entry, stop or target is produced. Not financial advice.',
    timeframes: Object.fromEntries(['H4', 'H1', 'M15', 'M5', 'M1'].map((tf) => {
      const t = tfs[tf] || { status: 'MISSING' };
      return [tf, { status: t.status, candles: t.candles || 0, first_open: t.first_open ?? null, last_close: t.last_close ?? null,
        last_price: t.last_price ?? null, atr: t.atr ?? null, trend: t.trend || null, reason: t.reason || null,
        source: sources[tf] || (tf === 'H4' ? { built_from: 'H1' } : null), quality: quality[tf] ? { ...quality[tf], invalid: quality[tf].invalid ? quality[tf].invalid.length : 0 } : null }];
    })),
    market_structure: {
      trend: { primary_timeframe: 'H1', primary: ok('H1') ? trends.H1 : null, by_timeframe: trends, alignment,
        note: 'Trend per timeframe from external (5/5) structure; timeframes are never forced to agree' },
      bos: pick('BOS'),
      mss: pick('MSS'),
      swings: Object.fromEntries(order.map((tf) => [tf, { internal: newest(tfs[tf].swings.internal, mx.swings), external: newest(tfs[tf].swings.external, mx.swings) }])),
    },
    liquidity: {
      reference_source: ref.tf,
      levels: [...ref.levels, ...['H4', 'H1', 'M15'].filter(ok).flatMap((tf) => tfs[tf].liquidity.swing_levels.map((l) => ({ ...l, timeframe: tf })))]
        .sort((a, b) => (b.createdAt || b.to || 0) - (a.createdAt || a.to || 0)).slice(0, mx.levels),
      equal_highs: order.flatMap((tf) => tfs[tf].liquidity.equal_highs.map((e) => ({ ...e, timeframe: tf }))).sort(byTimeDesc('createdAt')).slice(0, mx.equal),
      equal_lows: order.flatMap((tf) => tfs[tf].liquidity.equal_lows.map((e) => ({ ...e, timeframe: tf }))).sort(byTimeDesc('createdAt')).slice(0, mx.equal),
      sweeps: flat('sweeps', 'sweep_time', mx.sweeps),
    },
    displacement: flat('displacement', 'time', mx.displacement),
    fair_value_gaps: flat('fair_value_gaps', 'created_at', mx.fvg),
    order_blocks: flat('order_blocks', 'created_at', mx.ob),
    premium_discount: Object.fromEntries(order.map((tf) => [tf, tfs[tf].premium_discount])),
    warnings,
    missing_data: missing,
    config_used: cfg,
  };
  return present(out, tz);
}

/** fetch real candles from the site's provider route and analyse them */
async function runFromProvider(origin, { config, now, fetchFn } = {}) {
  const cfg = resolveConfig(config);
  const data = await loadMarketData(origin, cfg, { now, fetchFn });
  return analyze({ candles: data.raw, now: data.now, config, sources: data.sources, fetchErrors: data.errors });
}

module.exports = { analyze, runFromProvider };
