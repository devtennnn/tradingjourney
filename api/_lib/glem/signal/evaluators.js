// AROM AI Signal Engine · evaluators. Each one reads Stage 1 (GLEM) output or closed M5 candles and returns a plain verdict.
// Nothing here detects structure again: sweeps, MSS, displacement, FVG, order blocks, levels and premium/discount all come
// from Stage 1. Every check only uses what was known at the time `at` it is asked about (no look-ahead).
'use strict';
const { recentSessions } = require('../time');
const { atr } = require('../indicators');

const U = (x) => (x == null ? null : typeof x === 'number' ? x : x.unix ?? null);   // Stage 1 stamps -> unix
const STEP = 300;

/** 1. market bias AS KNOWN AT time t: the direction of the last H1 external (5/5) structure break confirmed by t, checked against
    the last H4 external break. Computed per time so a setup is judged with the bias of its own moment (no look-ahead, no repaint). */
function marketBias(core, t, opt = {}) {
  const brk = [...(core.market_structure.bos || []), ...(core.market_structure.mss || [])];
  const lastDir = (tf) => { let best = null; for (const b of brk) if (b.timeframe === tf && b.scope === 'external' && U(b.confirmed_at) <= t && (!best || U(b.break_time) > U(best.break_time))) best = b; return best ? (best.direction === 'bullish' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL'; };
  const h1 = lastDir('H1'), h4 = lastDir('H4');
  if (h1 === 'NEUTRAL') return { bias: 'NEUTRAL', h1, h4, direction: null, conflict: false, note: 'no confirmed H1 external structure break' };
  const opp = (h1 === 'BULLISH' && h4 === 'BEARISH') || (h1 === 'BEARISH' && h4 === 'BULLISH');
  if (opp && opt.h4ConflictBlocks !== false) return { bias: 'CONFLICTING', h1, h4, direction: null, conflict: true, note: `H1 ${h1} conflicts with H4 ${h4}` };
  // optional: trade the H1 direction against H4 (scored 0 for HTF alignment, so the rest of the confluence must carry it)
  if (opp) return { bias: h1, h1, h4, direction: h1 === 'BULLISH' ? 'bullish' : 'bearish', conflict: true, h4Agrees: false, note: `H1 ${h1} against H4 ${h4}` };
  return { bias: h1, h1, h4, direction: h1 === 'BULLISH' ? 'bullish' : 'bearish', conflict: false, h4Agrees: h4 === h1,
    note: h4 === h1 ? `H1 and H4 both ${h1}` : `H1 ${h1}, H4 neutral` };
}

/** 2. liquidity sweeps that can start a setup: reversal candidates in the bias direction, recent, on the sweep timeframes */
function candidateSweeps(core, dir, asOf, cfg) {
  // sweeps from the tracking window are rebuilt too, so a trade that is already active keeps being followed to TP / SL
  const want = dir === 'bullish' ? 'bullish_reversal_candidate' : 'bearish_reversal_candidate', from = asOf - Math.max(cfg.setupLookbackBars, cfg.trackBars) * STEP;
  return (core.liquidity.sweeps || []).filter((s) => cfg.sweepTimeframes.includes(s.timeframe) && s.sweep_type === want && U(s.sweep_time) >= from && U(s.sweep_time) < asOf)
    .sort((a, b) => U(a.sweep_time) - U(b.sweep_time));
}
const REF_NAMES = /^(PDH|PDL|PWH|PWL|Asian|London|New York|Equal)/;
/** a sweep is "meaningful" when it takes a reference level (day / week / session), equal highs / lows or external structure */
const meaningfulSweep = (s) => !!(s && s.liquidity_level && (REF_NAMES.test(s.liquidity_level.name || '') || s.liquidity_level.scope === 'external'));

/** 3. the first M5 MSS in the setup direction that closed after the sweep, within maxBarsSweepToMss */
function mssAfter(core, dir, sweep, cfg) {
  const t0 = U(sweep.sweep_time), t1 = t0 + cfg.maxBarsSweepToMss * STEP;
  return (core.market_structure.mss || []).filter((m) => m.timeframe === cfg.entryTimeframe && m.direction === dir && U(m.break_time) >= t0 && U(m.break_time) <= t1)
    .sort((a, b) => U(a.break_time) - U(b.break_time))[0] || null;
}

/** 4 + 5. displacement in the setup direction between the sweep and shortly after the MSS, and the FVG it created */
function displacementAndFvg(core, dir, sweep, mss, cfg) {
  const t0 = U(sweep.sweep_time), t1 = U(mss.break_time) + cfg.maxBarsMssToFvg * STEP;
  const disp = (core.displacement || []).filter((d) => d.timeframe === cfg.entryTimeframe && d.direction === dir && U(d.time) >= t0 && U(d.time) <= t1)
    .sort((a, b) => U(a.time) - U(b.time));
  for (const d of disp) {
    // the FVG's middle candle is the displacement candle: candle1 opened one M5 bar before it
    const g = (core.fair_value_gaps || []).find((f) => f.timeframe === cfg.entryTimeframe && f.type === dir && f.displacement === true && U(f.candle1_time) + STEP === U(d.time));
    if (g) return { displacement: d, fvg: g };
  }
  return { displacement: disp[0] || null, fvg: null };
}

/** 6. order-block confluence: a same-direction M5 / M15 OB known before `at` that overlaps the zone between the sweep and the FVG */
function obConfluence(core, dir, fvg, sweepExtreme, at) {
  const lo = Math.min(sweepExtreme, fvg.lower), hi = Math.max(sweepExtreme, fvg.upper);
  return (core.order_blocks || []).find((o) => ['M5', 'M15'].includes(o.timeframe) && o.direction === dir && U(o.created_at) <= at && o.bottom <= hi && o.top >= lo
    && !(U(o.invalidated_at) && U(o.invalidated_at) <= at)) || null;
}

/** 7. premium / discount of the entry inside the H1 dealing range (the range must have been confirmed before `at`) */
function premiumDiscountFit(core, dir, entry, at) {
  const pd = core.premium_discount && (core.premium_discount.H1 || core.premium_discount.M15);
  if (!pd || !pd.available || U(pd.range_high.confirmed_at) > at || U(pd.range_low.confirmed_at) > at) return { available: false, points: 0, zone: null, timeframe: pd ? pd.timeframe : null };
  const pos = (entry - pd.range_low.price) / (pd.range_high.price - pd.range_low.price);
  const zone = pos > 1 ? 'above_range' : pos < 0 ? 'below_range' : pos > 0.5 ? 'premium' : pos < 0.5 ? 'discount' : 'equilibrium';
  const good = dir === 'bullish' ? zone === 'discount' || zone === 'below_range' : zone === 'premium' || zone === 'above_range';
  return { available: true, timeframe: pd.timeframe, zone, position_pct: Math.round(pos * 1000) / 10, aligned: good, equilibrium: pd.equilibrium,
    range_low: pd.range_low.price, range_high: pd.range_high.price };
}

/** 8. session filter: London or New York window (each in its own city time, DST aware) */
function sessionAt(t, sessions, preferred) {
  for (const name of Object.keys(sessions)) {
    const w = recentSessions(sessions[name], t, 1)[0];
    if (w && w.start <= t && t < w.end && preferred.includes(name)) return { in_session: true, name, preferred: true };
  }
  const any = Object.keys(sessions).find((n) => { const w = recentSessions(sessions[n], t, 1)[0]; return w && w.start <= t && t < w.end; });
  return { in_session: !!any, name: any || null, preferred: false };
}

/** 9. news filter: high-impact USD events within ±windowMin of t; unknown calendar blocks when configured (safe side) */
function newsFilter(events, t, n) {
  if (!Array.isArray(events)) return { status: n.blockWhenUnknown ? 'BLOCKED' : 'UNKNOWN', pass: !n.blockWhenUnknown, reason: 'economic calendar unavailable', events: [] };
  const near = events.filter((e) => n.impact.includes(e.impact) && (!n.currency || e.currency === n.currency) && Math.abs(e.time - t) <= n.windowMin * 60);
  return near.length
    ? { status: 'BLOCKED', pass: false, reason: `high-impact news within ${n.windowMin} min`, events: near.map((e) => ({ title: e.title, time: e.time, impact: e.impact })) }
    : { status: 'CLEAR', pass: true, reason: null, events: [] };
}

/** 10a. spread filter: live broker bid/ask when available, otherwise the configured assumption (flagged) */
function spreadFilter(spread, s) {
  if (spread && Number.isFinite(spread.value) && spread.value >= 0) {
    const pass = spread.value <= s.maxSpread;
    return { status: pass ? 'OK' : 'BLOCKED', pass, live: true, value: spread.value, max: s.maxSpread, source: spread.source || 'broker', reason: pass ? null : `spread ${spread.value} above ${s.maxSpread}` };
  }
  if (s.requireLive) return { status: 'BLOCKED', pass: false, live: false, value: null, max: s.maxSpread, reason: 'live spread unavailable' };
  return { status: 'UNVERIFIED', pass: true, live: false, value: s.assumedSpread, max: s.maxSpread, source: 'assumed', reason: 'live spread unavailable: assumed spread used for risk' };
}

/** 10b. volatility filter on closed M5 candles up to index i: ATR vs its recent median, and the last candle's range vs ATR */
function volatilityAt(m5, A, i, v) {
  if (i < 15 || A[i] == null) return { status: 'UNKNOWN', pass: true, reason: 'not enough M5 history' };
  const base = A.slice(Math.max(0, i - v.atrBaseBars), i + 1).filter((x) => x != null).sort((a, b) => a - b), med = base[Math.floor(base.length / 2)];
  const ratio = A[i] / med, barR = (m5[i].h - m5[i].l) / (A[i - 1] || A[i]);
  const bad = ratio > v.maxAtrRatio || barR > v.maxBarRangeAtr;
  return { status: bad ? 'BLOCKED' : 'OK', pass: !bad, atr: A[i], atr_ratio: Math.round(ratio * 100) / 100, last_bar_atr: Math.round(barR * 100) / 100,
    reason: bad ? (ratio > v.maxAtrRatio ? `ATR ${ratio.toFixed(2)}x its median` : `last M5 candle ${barR.toFixed(1)}x ATR`) : null };
}

/** 11. levels: entry at a fraction of the FVG, structural stop beyond the sweep extreme + spread + ATR buffer, targets in R after spread */
function levels(dir, fvg, sweepExtreme, atrM5, spread, cfg) {
  const r = cfg.risk, buy = dir === 'bullish', sg = buy ? 1 : -1, round = (x) => Number((Math.round(x / cfg.tick) * cfg.tick).toFixed(2));
  const entry = round(buy ? fvg.lower + (fvg.upper - fvg.lower) * cfg.entryFraction : fvg.upper - (fvg.upper - fvg.lower) * cfg.entryFraction);
  const sl = round(sweepExtreme - sg * (spread + r.slAtrBuffer * atrM5));
  const risk = Math.abs(entry - sl) + spread;                        // worst-case loss per oz, spread included
  const at = (k) => round(entry + sg * (k * risk + spread));          // target where the net reward is exactly k R
  const rrTo = (price) => (sg * (price - entry) - spread) / risk;
  return { entry, sl, risk, spread, at, rrTo, structural_ok: sg * (entry - sl) > 0, risk_atr: atrM5 ? Math.abs(entry - sl) / atrM5 : null };
}

/** opposing liquidity as known at time t (nearest BSL above a buy entry / SSL below a sell entry):
    swings of the configured timeframes / scopes (default H1 + M15 external: minor M5 swings are not targets), reference levels and equal highs / lows that existed at t and had not been traded through by t.
    "Not traded through" is checked on the closed M5 candles up to t only; a level older than the M5 history counts as untaken
    (the nearer target is the conservative choice). */
function opposingLiquidity(core, dir, entry, t, m5, opposing = ['H1:external', 'H1:internal', 'M15:external']) {
  const buy = dir === 'bullish', sg = buy ? 1 : -1, side = buy ? 'BSL' : 'SSL', type = buy ? 'high' : 'low';
  const sw = core.market_structure.swings || {}, pool = [];
  for (const key of opposing) { const [tf, sc] = key.split(':'); for (const x of ((sw[tf] || {})[sc] || []))
    if (x.type === type) pool.push({ name: `${tf} ${sc} swing ${type}`, price: x.price, createdAt: U(x.confirmedAt), timeframe: tf, scope: sc }); }
  for (const l of core.liquidity.levels || []) if (l.side === side && !l.forming && !/swing/.test(l.name || '')) pool.push({ name: l.name, price: l.price, createdAt: U(l.createdAt), timeframe: l.timeframe || null, scope: l.scope || null });
  for (const e of (buy ? core.liquidity.equal_highs : core.liquidity.equal_lows) || []) pool.push({ name: e.type, price: buy ? e.zone_bottom : e.zone_top, createdAt: U(e.createdAt), timeframe: e.timeframe, scope: 'internal' });
  const untaken = (l) => { for (const c of m5) { if (c.t < l.createdAt) continue; if (c.t + STEP > t) break; if (buy ? c.h >= l.price : c.l <= l.price) return false; } return true; };
  const hit = pool.filter((l) => l.createdAt != null && l.createdAt <= t && sg * (l.price - entry) > 0 && untaken(l)).sort((a, b) => sg * (a.price - b.price));
  return hit[0] || null;
}

module.exports = { U, STEP, marketBias, candidateSweeps, meaningfulSweep, mssAfter, displacementAndFvg, obConfluence, premiumDiscountFit,
  sessionAt, newsFilter, spreadFilter, volatilityAt, levels, opposingLiquidity, atr };
