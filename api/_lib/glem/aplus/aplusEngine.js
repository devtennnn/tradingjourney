// AROM A+ setup engine (ICT + CRT) for XAUUSD · H1 context · M15 execution · analysis only (never sends orders).
// aromICTCRTBullishEngine / aromICTCRTBearishEngine are the two directions of one rule set (exact mirror), run by buildSetup(dir).
// Sequence (bullish; bearish is the inverse):
//   A context   H1 external structure bullish at the time, OR (mode trend_or_reversal) the sweep happens in H1 discount
//   B CRT       a valid reference range (closed H1 candle by default); an M15 candle trades below its low by >= sweepAtr x ATR;
//               an M15 candle CLOSES back above the low within reclaimBars (a wick alone never qualifies)
//   C ICT       within confirmBars after the sweep: a bullish displacement candle, an MSS (close above the last M15 swing high formed before
//               the sweep) or a CISD (close above the open of the bearish run into the sweep), and a bullish FVG whose middle candle is a displacement
//   D entry     limit at the FVG midpoint (or OB 50 % / OTE 0.705 of the leg), only after the POI exists; filled when a later candle trades there and
//               closes back above the zone bottom; expires after expiryBars; late (price reached TP1 before the retrace) = expired
//   E risk      SL below the sweep extreme - (ATR buffer + spread); risk within [minRiskAtr, maxRiskAtr] ATR; net RR to TP2 >= minRR;
//               session (London / New York, DST aware), news blackout, spread, volatility and daily-loss filters at the fill
// Everything is computed from closed candles only, in time order, so a later run never changes an earlier event (no repaint).
'use strict';
const { resolveAplusConfig } = require('./config');
const { crtRanges, crtValid, crtLocation } = require('./crtEngine');
const { cisdLevel, oteZone, inducement } = require('./ictExtras');
const { atr } = require('../indicators');
const { detectSwings } = require('../swingDetectionService');
const { detectBreaks } = require('../marketStructureService');
const { isDisplacement } = require('../displacementService');
const { aggregate } = require('../candleDataService');
const { resolveConfig: coreConfig } = require('../config');
const { tradingDayStart, recentSessions, stamp } = require('../time');
const E2 = require('../signal/evaluators');

const H1S = 3600, rd = (x, t = 0.01) => (x == null ? null : Number((Math.round(x / t) * t).toFixed(2)));
function firstIdxAtOrAfter(c, t) { let lo = 0, hi = c.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m].t < t) lo = m + 1; else hi = m; } return lo; }
function lastClosedBefore(arr, step, t) { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].t + step <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }

/** everything that only depends on the candles: computed once per run */
function prepare(m15, h1, cfg) {
  const step = cfg.exec.step, A = atr(m15, 14), core = coreConfig();   // m15 = execution candles (M15 by default; H1 in the research variant)
  const sw15 = detectSwings(m15, step, cfg.swing);
  const A60 = atr(h1, 14), sw60 = detectSwings(h1, H1S, { left: cfg.context.h1Swing.left, right: cfg.context.h1Swing.right });
  const br60 = detectBreaks(h1, H1S, sw60, A60, { minBreakAtr: 0.05, scope: 'external' });
  const refTf = cfg.crt.refTf, refStep = refTf === 'H4' ? 14400 : refTf === 'M15' ? 900 : H1S;
  const ref = refTf === 'H4' ? aggregate(h1, H1S, 14400) : refTf === 'M15' ? m15 : h1;
  if (refStep < step) throw new Error('CRT reference timeframe must not be smaller than the execution timeframe');
  const refA = refTf === 'H1' ? A60 : atr(ref, 14);
  return { step, m15, h1, A, sw15, A60, sw60, br60, ref, refStep, refA, ranges: crtRanges(ref, refStep, cfg.crt), core };
}

/** H1 bias known at time t: last external break confirmed by t */
function biasAt(P, t) { let b = null; for (const x of P.br60) { if (x.confirmed_at <= t) b = x; else break; } return b ? b.direction : null; }
/** H1 dealing range known at t: last confirmed external swing high and low */
function dealingRange(P, t) {
  let H = null, L = null; for (const s of P.sw60) { if (s.confirmedAt > t) break; if (s.type === 'high') H = s; else L = s; }
  return H && L && H.price > L.price ? { high: H.price, low: L.price, eq: (H.price + L.price) / 2 } : null;
}
/** previous trading day high / low and today's Asian range, from M15 candles closed before t */
function dayLevels(P, t) {
  const c = P.m15, ds = tradingDayStart(t, P.core.tradingDay), pds = tradingDayStart(ds - 1, P.core.tradingDay);
  let ph = -Infinity, pl = Infinity, n = 0; for (let i = firstIdxAtOrAfter(c, pds); i < c.length && c[i].t + P.step <= ds; i++) { ph = Math.max(ph, c[i].h); pl = Math.min(pl, c[i].l); n++; }
  const w = recentSessions(P.core.sessions.asia, t, 1)[0]; let ah = -Infinity, al = Infinity, na = 0;
  if (w) for (let i = firstIdxAtOrAfter(c, w.start); i < c.length && c[i].t + P.step <= Math.min(w.end, t); i++) { ah = Math.max(ah, c[i].h); al = Math.min(al, c[i].l); na++; }
  return { pdh: n ? ph : null, pdl: n ? pl : null, asiaHigh: na ? ah : null, asiaLow: na ? al : null };
}

/**
 * Build one setup from CRT range r in direction dir ('bullish' | 'bearish'), walking closed M15 candles up to `lastIdx`.
 * Returns null when the range is never swept in its life. Every state change is an event with the close time of the candle that caused it.
 */
function buildSetup(P, r, dir, cfg, ctx) {
  const c = P.m15, A = P.A, buy = dir === 'bullish', sg = buy ? 1 : -1, last = ctx.lastIdx;
  const ev = [], push = (status, i, extra = {}) => ev.push({ status, at: c[i].t + P.step, ...extra });
  const S = { dir, side: buy ? 'BUY' : 'SELL', ref: r, events: ev, checks: {}, missing: [], reasons: [], status: null, score: null, entry: null };
  const fail = (status, i, why) => { S.status = status; S.reasons.push(why); if (i != null) push(status, i, { note: why }); return S; };
  const refA = P.refA[r.k]; const v = crtValid(r, refA, cfg.crt); S.crtValid = v;
  // B: sweep inside the range's life (candles that closed by expiresAt)
  const i0 = firstIdxAtOrAfter(c, r.createdAt); let s = -1;
  for (let i = i0; i <= last && c[i].t + P.step <= r.expiresAt; i++) { const a = A[i - 1] || A[i]; if (buy ? c[i].l < r.low - cfg.crt.sweepAtr * a : c[i].h > r.high + cfg.crt.sweepAtr * a) { s = i; break; } }
  if (s < 0) return null;
  S.sweepIdx = s; let extreme = buy ? c[s].l : c[s].h;
  push('SWEEP_DETECTED', s, { price: buy ? r.low : r.high, note: `CRT ${buy ? 'low' : 'high'} ${rd(buy ? r.low : r.high)} swept` });
  if (!v.valid) return fail('INVALIDATED', s, 'CRT reference range invalid: ' + v.reason);
  // A: context at the sweep
  const tS = c[s].t + P.step, bias = biasAt(P, tS), dr = dealingRange(P, tS);
  const pos = dr ? (c[s].c - dr.low) / (dr.high - dr.low) : null;
  const trendOk = bias === dir, revOk = cfg.context.mode === 'trend_or_reversal' && pos != null && (buy ? pos < 0.5 : pos > 0.5) && bias !== null;
  S.context = { bias: bias ? bias.toUpperCase() : 'UNKNOWN', mode: trendOk ? 'continuation' : revOk ? 'reversal' : null, pd_position: pos == null ? null : Math.round(pos * 1000) / 10 };
  if (!trendOk && !revOk) return fail('INVALIDATED', s, `no ${dir} H1 context (bias ${bias || 'unknown'}, ${pos == null ? 'no dealing range' : 'not in ' + (buy ? 'discount' : 'premium')})`);
  // reclaim: a close back inside within reclaimBars (the sweep candle itself counts)
  let j = -1;
  for (let i = s; i <= last && i <= s + cfg.crt.reclaimBars; i++) { extreme = buy ? Math.min(extreme, c[i].l) : Math.max(extreme, c[i].h); if (buy ? c[i].c > r.low : c[i].c < r.high) { j = i; break; } }
  if (j < 0) { if (s + cfg.crt.reclaimBars <= last) return fail('INVALIDATED', s + cfg.crt.reclaimBars, 'no closed reclaim inside the CRT range (acceptance beyond the boundary)'); S.status = 'SWEEP_DETECTED'; S.missing.push('closed reclaim back inside the CRT range'); return S; }
  S.reclaimIdx = j; push('RECLAIMED', j, { price: c[j].c });
  // C: displacement, MSS / CISD, FVG within confirmBars of the sweep; the sweep extreme must hold
  const end = Math.min(last, s + cfg.confirmBars);
  const prevSwing = P.sw15.filter((x) => x.type === (buy ? 'high' : 'low') && x.index < s && x.confirmedIndex <= s).pop() || null;
  const cisd = cisdLevel(c, s, dir);
  let d = -1, m = -1, mssKind = null, f = null;
  for (let i = s + 1; i <= end; i++) {
    if (buy ? c[i].l < extreme : c[i].h > extreme) return fail('INVALIDATED', i, 'sweep extreme breached before confirmation');
    const disp = isDisplacement(c, i, A, cfg.displacement); if (d < 0 && disp && disp.direction === dir) d = i;
    if (m < 0) { if (prevSwing && (buy ? c[i].c > prevSwing.price : c[i].c < prevSwing.price)) { m = i; mssKind = 'MSS'; } else if (cisd && (buy ? c[i].c > cisd.level : c[i].c < cisd.level)) { m = i; mssKind = 'CISD'; } }
    if (!f && i >= 2 && i - 1 > s - 1) {   // FVG: candle i is candle 3, i-1 the middle candle (a displacement), formed after the sweep began
      const c1 = c[i - 2], c3 = c[i], mid = isDisplacement(c, i - 1, A, cfg.displacement);
      if (mid && mid.direction === dir && (buy ? c3.l > c1.h : c3.h < c1.l)) f = { lower: buy ? c1.h : c3.h, upper: buy ? c3.l : c1.l, index: i, middle: i - 1, created_at: c3.t + P.step };
    }
    if (d >= 0 && m >= 0 && f) break;
  }
  S.displacementIdx = d; S.mssIdx = m; S.mssKind = mssKind; S.fvg = f; S.cisd = cisd; S.prevSwing = prevSwing;
  if (d < 0 || m < 0 || !f) {
    const miss = [d < 0 && `${dir} displacement`, m < 0 && `${dir} MSS or CISD (closed candle)`, !f && `${dir} FVG created by a displacement candle`].filter(Boolean);
    if (s + cfg.confirmBars <= last) return fail('INVALIDATED', s + cfg.confirmBars, 'missing ' + miss.join(', '));
    S.status = 'WAITING_CONFIRMATION'; S.missing.push(...miss); return S;
  }
  const R = Math.max(j, m, f.index), A0 = A[R];
  push('WAITING_CONFIRMATION', m, { note: `${mssKind} ${dir}` });
  // D: entry
  const ob = (() => { for (let k = d - 1; k >= Math.max(0, d - 5); k--) if (buy ? c[k].c < c[k].o : c[k].c > c[k].o) return { top: c[k].h, bottom: c[k].l, index: k }; return null; })();
  let legExt = buy ? -Infinity : Infinity; for (let k = s; k <= R; k++) legExt = buy ? Math.max(legExt, c[k].h) : Math.min(legExt, c[k].l);
  const ote = oteZone(buy ? extreme : legExt, buy ? legExt : extreme, dir, cfg.entry.ote);
  let entry, zoneTop, zoneBot, type = cfg.entry.method;
  if (type === 'ob' && ob) { entry = (ob.top + ob.bottom) / 2; zoneTop = ob.top; zoneBot = ob.bottom; }
  else if (type === 'ote' && ote) { entry = ote.entry; zoneTop = ote.top; zoneBot = ote.bottom; }
  else { type = 'fvg'; entry = (f.lower + f.upper) / 2; zoneTop = f.upper; zoneBot = f.lower; }
  entry = rd(entry);
  const spread = ctx.spread != null ? ctx.spread : cfg.filters.assumedSpread, cost = cfg.costs.spread + 2 * cfg.costs.slippage + cfg.costs.commission;
  const sl = rd(extreme - sg * (cfg.risk.slAtrBuffer * A0 + spread)), risk = Math.abs(entry - sl);
  S.ob = ob; S.ote = ote; S.extreme = extreme;
  S.entry = { type, price: entry, zone_low: rd(zoneBot), zone_high: rd(zoneTop), stop_loss: sl, risk };
  if (sg * (entry - sl) <= 0) return fail('INVALIDATED', R, 'invalid stop: not beyond the sweep extreme');
  if (risk < cfg.risk.minRiskAtr * A0 || risk > cfg.risk.maxRiskAtr * A0) return fail('INVALIDATED', R, `stop distance ${(risk / A0).toFixed(2)} ATR outside ${cfg.risk.minRiskAtr}-${cfg.risk.maxRiskAtr}`);
  // targets: TP1 = CRT opposite boundary (at least 1R), TP2 = tp2R x risk, capped by untaken opposing H1 liquidity
  const opp = buy ? r.high : r.low, tp1 = rd(sg * (opp - entry) >= risk ? opp : entry + sg * risk);
  let tp2 = entry + sg * cfg.risk.tp2R * risk, liq = null;
  for (const x of P.sw60) { if (x.confirmedAt > c[R].t + P.step) break; if (x.type !== (buy ? 'high' : 'low') || sg * (x.price - entry) <= 0) continue;
    let taken = false; for (let k = firstIdxAtOrAfter(c, x.confirmedAt); k <= R; k++) if (buy ? c[k].h >= x.price : c[k].l <= x.price) { taken = true; break; }
    if (!taken && (liq == null || sg * (x.price - liq) < 0)) liq = x.price; }
  if (liq != null && sg * (liq - tp2) < 0) tp2 = liq;
  tp2 = rd(tp2);
  const rrNet = (sg * (tp2 - entry) - cost) / risk;
  Object.assign(S.entry, { take_profit_1: tp1, take_profit_2: tp2, rr_net: Math.round(rrNet * 100) / 100, opposing_liquidity: liq, cost });
  if (rrNet < cfg.risk.minRR) return fail('INVALIDATED', R, `net RR ${rrNet.toFixed(2)} below 1:${cfg.risk.minRR}${liq != null ? ' (opposing H1 liquidity ' + rd(liq) + ')' : ''}`);
  // score at ENTRY_READY
  const dl = dayLevels(P, c[s].t), extLiq = buy ? [dl.pdl, dl.asiaLow].some((x) => x != null && extreme < x) : [dl.pdh, dl.asiaHigh].some((x) => x != null && extreme > x);
  const ses = E2.sessionAt(c[R].t + P.step, P.core.sessions, cfg.filters.sessions);
  const W = cfg.score, pdPos = dr ? (entry - dr.low) / (dr.high - dr.low) : null;
  const br = {
    context: { points: trendOk ? W.context : Math.round(W.context * 2 / 3), max: W.context, note: S.context.mode },
    crt: { points: W.crt, max: W.crt, note: `range ${v.size_atr} ATR (${cfg.crt.refTf})` },
    sweep: { points: extLiq ? W.sweep : Math.round(W.sweep * 2 / 3), max: W.sweep, note: extLiq ? 'also took PDH/PDL or Asian extreme' : 'CRT boundary only' },
    reclaim: { points: j - s <= 1 ? W.reclaim : Math.round(W.reclaim * 0.7), max: W.reclaim, note: `${j - s} candle(s) after the sweep` },
    mss: { points: mssKind === 'MSS' ? W.mss : Math.round(W.mss * 0.8), max: W.mss, note: mssKind },
    displacement: { points: W.displacement, max: W.displacement },
    poi: { points: ob && ob.top >= f.lower && ob.bottom <= f.upper ? W.poi : Math.round(W.poi * 0.7), max: W.poi, note: ob ? 'FVG + OB overlap' : 'FVG only' },
    pd: { points: pdPos == null ? 0 : (buy ? pdPos < 0.5 : pdPos > 0.5) ? W.pd : Math.abs(pdPos - 0.5) < 0.05 ? Math.round(W.pd / 2) : 0, max: W.pd, note: pdPos == null ? 'no dealing range' : `${Math.round(pdPos * 100)} % of H1 range` },
    session: { points: ses.preferred ? W.session : 0, max: W.session, note: ses.name },
    rr: { points: rrNet >= 3 ? W.rr : Math.round(W.rr * 0.6), max: W.rr, note: `net RR ${rrNet.toFixed(2)}` },
  };
  S.score = { total: Object.values(br).reduce((a, x) => a + x.points, 0), breakdown: br };
  S.grade = S.score.total >= cfg.grades.aPlus ? 'A+' : S.score.total >= cfg.grades.a ? 'A' : S.score.total >= cfg.grades.b ? 'B' : S.score.total >= cfg.grades.c ? 'C' : 'D';
  S.session = ses; S.readyIdx = R; S.dayLevels = dl; S.dealingRange = dr;
  push('ENTRY_READY', R, { price: entry, note: `${type} entry ${entry} · SL ${sl} · TP1 ${tp1} · TP2 ${tp2} · score ${S.score.total}` });
  S.status = 'ENTRY_READY';
  // fill: later candles only; late if price runs lateR x risk toward the target first; expiry after expiryBars
  let bars = 0;
  for (let i = R + 1; i <= last; i++) {
    const b = c[i]; bars++;
    if (buy ? b.l < extreme : b.h > extreme) { if (!(buy ? b.l <= entry : b.h >= entry)) return fail('INVALIDATED', i, 'sweep extreme breached before entry'); }
    if (buy ? b.l <= entry : b.h >= entry) {
      if (buy ? b.c < zoneBot : b.c > zoneTop) return fail('INVALIDATED', i, 'entry candle closed through the POI (no confirmation)');
      const blocks = ctx.filtersAt(i).filter((x) => !x.pass).map((x) => x.reason);
      if (cfg.filters.requireSession && !E2.sessionAt(b.t + P.step, P.core.sessions, cfg.filters.sessions).preferred) blocks.push('outside London / New York session');
      if (blocks.length) return fail('INVALIDATED', i, 'filters at entry: ' + blocks.join('; '));
      S.fillIdx = i; push('SIGNAL_ACTIVE', i, { price: entry }); S.status = 'SIGNAL_ACTIVE'; break;
    }
    if (buy ? b.h >= tp1 : b.l <= tp1) return fail('EXPIRED', i, 'price reached TP1 before the retrace (late entry refused)');
    if (bars >= cfg.entry.expiryBars) return fail('EXPIRED', i, `entry not reached within ${cfg.entry.expiryBars} M15 candles`);
  }
  if (S.fillIdx == null) { S.missing.push(`retrace to the ${type} entry ${entry} and a candle closing back on the setup side`); return S; }
  // manage: SL first on ambiguous candles; partial at TP1 then stop to entry; TP2; time stop
  const p = cfg.risk.partial, r1 = sg * (tp1 - entry) / risk, r2 = sg * (tp2 - entry) / risk, costR = cost / risk;
  let tp1Hit = false, stop = sl;
  for (let i = S.fillIdx; i <= last; i++) {
    const b = c[i];
    if (buy ? b.l <= stop : b.h >= stop) { const R0 = tp1Hit ? p * r1 + (1 - p) * sg * (stop - entry) / risk : -1; S.result = { r: +(R0 - costR).toFixed(3), outcome: tp1Hit ? 'breakeven_after_tp1' : 'loss', exit_at: b.t + P.step, tp1_hit: tp1Hit };
      push(tp1Hit ? 'BREAKEVEN_EXIT' : 'STOP_LOSS_HIT', i, { price: stop }); S.status = tp1Hit ? 'BREAKEVEN_EXIT' : 'STOP_LOSS_HIT'; return S; }
    if (!tp1Hit && (buy ? b.h >= tp1 : b.l <= tp1)) { tp1Hit = true; push('TP1_HIT', i, { price: tp1 }); if (cfg.risk.beAfterTp1) stop = entry; }
    if (tp1Hit && (buy ? b.h >= tp2 : b.l <= tp2)) { const R0 = p * r1 + (1 - p) * r2; S.result = { r: +(R0 - costR).toFixed(3), outcome: 'win', exit_at: b.t + P.step, tp1_hit: true }; push('TARGET_HIT', i, { price: tp2 }); S.status = 'TARGET_HIT'; return S; }
    if (i - S.fillIdx >= cfg.risk.maxHoldBars) { const mk = sg * (b.c - entry) / risk, R0 = tp1Hit ? p * r1 + (1 - p) * mk : mk; S.result = { r: +(R0 - costR).toFixed(3), outcome: 'time_exit', exit_at: b.t + P.step, tp1_hit: tp1Hit }; push('TIME_EXIT', i, { price: b.c }); S.status = 'TIME_EXIT'; return S; }
  }
  S.tp1Hit = tp1Hit; return S;
}

/** all setups from CRT ranges whose life started before the last closed M15 candle */
function scanSetups(m15, h1, opts = {}) {
  const cfg = resolveAplusConfig(opts.config), P = prepare(m15, h1, cfg), last = m15.length - 1;
  const news = opts.news === undefined ? [] : opts.news, spreadCheck = E2.spreadFilter(opts.spread || null, { maxSpread: cfg.filters.maxSpread, assumedSpread: cfg.filters.assumedSpread, requireLive: false });
  const filtersAt = (i) => [E2.newsFilter(news, m15[i].t + P.step, cfg.filters.news), E2.volatilityAt(m15, P.A, i, cfg.filters.volatility), spreadCheck];
  const ctx = { lastIdx: last, spread: spreadCheck.value, filtersAt }, out = [];
  const from = opts.fromTime || 0;
  for (const r of P.ranges) {
    if (r.createdAt > m15[last].t || r.expiresAt < from) continue;
    for (const dir of ['bullish', 'bearish']) { const s = buildSetup(P, r, dir, cfg, ctx); if (s) { s.id = `APLUS-${cfg.symbol}-${s.side}-${cfg.crt.refTf}-${r.t}`; out.push(s); } }
  }
  return { cfg, P, setups: out, spreadCheck, filtersAt };
}


const LIVE = ['SIGNAL_ACTIVE', 'ENTRY_READY', 'WAITING_CONFIRMATION', 'SWEEP_DETECTED'];
const MANDATORY = [['context', 'H1 directional or reversal context'], ['crt', 'valid CRT reference range'], ['sweep', 'liquidity sweep of the CRT boundary'],
  ['reclaim', 'closed reclaim inside the range'], ['mss', 'MSS or CISD by a closed candle'], ['displacement', 'displacement'], ['fvg', 'FVG created by displacement'],
  ['rr', 'net reward-to-risk >= 1:2'], ['entry', 'retrace into the POI with a confirming close'], ['filters', 'session, news, spread, volatility and risk-lock filters']];

/** status of every mandatory condition for one setup (true / false / null = not reached yet) */
function mandatoryOf(s) {
  const has = (x) => x != null && x >= 0, fin = ['INVALIDATED', 'EXPIRED'].includes(s.status), why = (s.reasons[0] || '');
  const v = { context: s.context && s.context.mode ? true : /context/.test(why) ? false : null, crt: s.crtValid ? s.crtValid.valid : null, sweep: has(s.sweepIdx),
    reclaim: has(s.reclaimIdx) ? true : /reclaim/.test(why) ? false : null, mss: has(s.mssIdx) ? true : /MSS/.test(why) ? false : null,
    displacement: has(s.displacementIdx) ? true : /displacement/.test(why) ? false : null, fvg: s.fvg ? true : /FVG/.test(why) ? false : null,
    rr: s.entry && s.entry.rr_net != null ? s.entry.rr_net >= 2 : null, entry: has(s.fillIdx) ? true : fin && s.score ? false : null,
    filters: /filters|session/.test(why) ? false : has(s.fillIdx) ? true : null };
  return MANDATORY.map(([id, label]) => ({ id, label, pass: v[id] }));
}

/**
 * Current A+ decision in the standard output object.
 * A_PLUS_BUY / A_PLUS_SELL only when a setup is filled (entry confirmed) with every mandatory condition passed, grade A+, data fresh and no risk lock.
 * WAIT when a setup is developing (or a limit-entry proposal is open). NO_TRADE otherwise, with the reasons.
 */
function analyze(m15, h1, opts = {}) {
  const now = opts.now != null ? opts.now : Math.floor(Date.now() / 1000);
  const run = scanSetups(m15, h1, { ...opts, fromTime: m15.length ? m15[m15.length - 1].t - 2 * 86400 : 0 }), cfg = run.cfg, P = run.P, tz = 'Asia/Phnom_Penh';
  const asOf = m15.length ? m15[m15.length - 1].t + P.step : null;
  const o = { module: cfg.module, symbol: cfg.symbol, status: 'NO_TRADE', grade: null, direction: 'NONE', strategy_version: cfg.version, generated_at: stamp(now, tz), as_of: asOf ? stamp(asOf, tz) : null,
    timeframes: { bias: 'H1', setup: cfg.exec.tf, entry_refinement: 'M5', crt_reference: cfg.crt.refTf },
    h1_context: { bias: 'UNKNOWN', structure: null, premium_discount: null },
    crt: { reference_timeframe: cfg.crt.refTf, reference_high: null, reference_low: null, midpoint: null, location: null, sweep: null, reclaim: null, valid: false },
    ict: { liquidity_sweep: null, mss: null, cisd: null, displacement: null, fvg: null, order_block: null, ote: null, inducement: null },
    entry: { type: null, price: null, stop_loss: null, take_profit_1: null, take_profit_2: null, risk_reward: null, zone_low: null, zone_high: null },
    confluence: { score: 0, breakdown: {}, mandatory_passed: false, passed: [], failed: [] },
    risk: { status: 'UNKNOWN', approved: false, losses_today: null }, news: { event_risk: 'UNKNOWN' }, spread: run.spreadCheck,
    lifecycle_status: 'SCANNING', lifecycle_events: [], invalidation: [], reasons: [], explanation: null, setup_id: null,
    disclaimer: 'Rule-based analysis only. The score is a confluence count, not a probability. No order is placed.' };
  const no = (r) => { if (!o.reasons.includes(r)) o.reasons.push(r); };
  // data freshness and context
  if (!m15.length || !h1.length) { no('market data unavailable'); o.explanation = 'NO_TRADE: ' + o.reasons.join('; '); return o; }
  if (now - asOf > 3 * P.step && !E2.sessionAt(now, P.core.sessions, ['asia', 'london', 'newYork']).in_session === false) no('market data is stale');
  const bias = biasAt(P, asOf), dr = dealingRange(P, asOf), px = m15[m15.length - 1].c;
  o.h1_context = { bias: bias ? bias.toUpperCase() : 'UNKNOWN', structure: P.br60.filter((b) => b.confirmed_at <= asOf).slice(-1).map((b) => ({ kind: b.kind, direction: b.direction, level: b.level, at: stamp(b.confirmed_at, tz) }))[0] || null,
    premium_discount: dr ? { range_high: dr.high, range_low: dr.low, equilibrium: dr.eq, position_pct: Math.round(1000 * (px - dr.low) / (dr.high - dr.low)) / 10 } : null };
  const rNow = P.ranges.filter((r) => r.createdAt <= asOf && asOf <= r.expiresAt).pop();
  if (rNow) Object.assign(o.crt, { reference_high: rNow.high, reference_low: rNow.low, midpoint: rNow.mid, location: crtLocation(px, rNow), valid: crtValid(rNow, P.refA[rNow.k], cfg.crt).valid, reference_time: stamp(rNow.t, tz), expires_at: stamp(rNow.expiresAt, tz) });
  // filters now
  const fNow = run.filtersAt(m15.length - 1), newsNow = E2.newsFilter(opts.news === undefined ? [] : opts.news, now, cfg.filters.news);
  o.news = { event_risk: newsNow.pass ? 'CLEAR' : 'BLOCKED', reason: newsNow.reason, events: newsNow.events };
  const losses = Number((opts.history || {}).lossesToday) || 0, lock = losses >= cfg.filters.maxDailyLosses;
  o.risk = { status: lock ? 'LOCKED' : 'OK', approved: !lock, losses_today: losses, limit: cfg.filters.maxDailyLosses, note: 'daily-loss lock (Stage 3 risk engine not present: Stage 2 rule used)' };
  if (!newsNow.pass) no(newsNow.reason); if (!run.spreadCheck.pass) no(run.spreadCheck.reason); if (lock) no(`risk lock: ${losses} stop-losses today`);
  const vol = fNow.find((x) => x.atr_ratio !== undefined); if (vol && !vol.pass) no('abnormal volatility: ' + vol.reason);
  // pick the setup to describe: most advanced live one, else one that finished within the last expiry window
  const rank = (s) => LIVE.indexOf(s.status), recentCut = asOf - cfg.entry.expiryBars * P.step;
  const live = run.setups.filter((s) => rank(s) >= 0 && (s.status !== 'SWEEP_DETECTED' || s.events[0].at >= recentCut)).sort((a, b) => rank(a) - rank(b) || b.events[0].at - a.events[0].at);
  const done = run.setups.filter((s) => rank(s) < 0 && s.events.length && s.events[s.events.length - 1].at >= recentCut).sort((a, b) => b.events[b.events.length - 1].at - a.events[a.events.length - 1].at);
  const s = live[0] || done[0] || null;
  if (s) {
    o.setup_id = s.id; o.direction = s.side; o.grade = s.score ? (mandatoryOf(s).every((x) => x.pass !== false) ? s.grade : 'INVALID') : null;
    const ts = (i) => (i != null && i >= 0 ? stamp(m15[i].t + P.step, tz) : null);
    o.crt.sweep = s.sweepIdx != null ? { at: ts(s.sweepIdx), extreme: s.extreme != null ? s.extreme : (s.side === 'BUY' ? m15[s.sweepIdx].l : m15[s.sweepIdx].h), boundary: s.side === 'BUY' ? s.ref.low : s.ref.high } : null;
    o.crt.reclaim = s.reclaimIdx != null ? { at: ts(s.reclaimIdx), close: m15[s.reclaimIdx].c } : null;
    o.ict = { liquidity_sweep: o.crt.sweep, mss: s.mssKind === 'MSS' ? { at: ts(s.mssIdx), level: s.prevSwing && s.prevSwing.price } : null, cisd: s.mssKind === 'CISD' ? { at: ts(s.mssIdx), level: s.cisd && s.cisd.level } : null,
      displacement: s.displacementIdx >= 0 ? { at: ts(s.displacementIdx) } : null, fvg: s.fvg ? { lower: s.fvg.lower, upper: s.fvg.upper, created_at: stamp(s.fvg.created_at, tz) } : null,
      order_block: s.ob ? { top: s.ob.top, bottom: s.ob.bottom } : null, ote: s.ote ? { top: s.ote.top, bottom: s.ote.bottom, entry: s.ote.entry } : null,
      inducement: s.mssIdx >= 0 ? inducement(m15, P.sw15, s.mssIdx, s.fillIdx != null ? s.fillIdx : m15.length - 1, s.dir) : null };
    if (s.entry) o.entry = { type: s.entry.type, price: s.entry.price, stop_loss: s.entry.stop_loss, take_profit_1: s.entry.take_profit_1 ?? null, take_profit_2: s.entry.take_profit_2 ?? null,
      risk_reward: s.entry.rr_net ?? null, zone_low: s.entry.zone_low, zone_high: s.entry.zone_high, proposal: s.status === 'ENTRY_READY' ? 'limit' : s.status === 'SIGNAL_ACTIVE' ? 'filled_at_confirmation' : null };
    const mand = mandatoryOf(s);
    o.confluence = { score: s.score ? s.score.total : 0, breakdown: s.score ? s.score.breakdown : {}, mandatory_passed: mand.every((x) => x.pass === true),
      passed: mand.filter((x) => x.pass === true).map((x) => x.label), failed: mand.filter((x) => x.pass === false).map((x) => x.label), pending: mand.filter((x) => x.pass === null).map((x) => x.label) };
    o.lifecycle_status = s.status; o.lifecycle_events = s.events.map((e) => ({ ...e, at: stamp(e.at, tz) }));
    if (s.extreme != null) o.invalidation.push(`${s.side === 'BUY' ? 'a trade below' : 'a trade above'} the sweep extreme ${rd(s.extreme)}`);
    if (s.entry && s.entry.zone_low != null) o.invalidation.push(`a candle closing ${s.side === 'BUY' ? 'below' : 'above'} the POI ${s.side === 'BUY' ? s.entry.zone_low : s.entry.zone_high}`);
    if (rank(s) < 0) no(`last setup ${s.status.toLowerCase()}: ${s.reasons.join('; ')}`);
  } else no('no CRT sweep with a closed reclaim in progress');
  // decision (safety first)
  if (o.reasons.length && !(s && rank(s) >= 0 && o.reasons.every((r) => /^last setup/.test(r)))) { o.status = 'NO_TRADE'; }
  else if (s && s.status === 'SIGNAL_ACTIVE' && o.grade === 'A+' && o.confluence.mandatory_passed) o.status = s.side === 'BUY' ? 'A_PLUS_BUY' : 'A_PLUS_SELL';
  else if (s && rank(s) >= 0) { o.status = s.status === 'SIGNAL_ACTIVE' ? 'NO_TRADE' : 'WAIT'; if (s.status === 'SIGNAL_ACTIVE') no(`filled setup graded ${o.grade} (A+ needs ${cfg.grades.aPlus})`); }
  const L = o.status === 'A_PLUS_BUY' || o.status === 'A_PLUS_SELL';
  o.explanation = L ? `${o.status}: CRT ${o.crt.reference_timeframe} ${o.direction === 'BUY' ? 'low' : 'high'} swept and reclaimed, ${s.mssKind}, displacement and FVG; entry ${o.entry.price}, SL ${o.entry.stop_loss}, TP1 ${o.entry.take_profit_1}, TP2 ${o.entry.take_profit_2}, net RR ${o.entry.risk_reward}. Score ${o.confluence.score}/100 (not a probability).`
    : o.status === 'WAIT' ? `WAIT: ${o.direction} setup ${o.lifecycle_status}. ${(s.missing || []).length ? 'Missing: ' + s.missing.join('; ') + '.' : ''}${o.entry.price != null ? ` Limit proposal ${o.entry.price}, SL ${o.entry.stop_loss}.` : ''}`
    : `NO_TRADE: ${o.reasons.join('; ')}.`;
  return o;
}

module.exports = { scanSetups, buildSetup, prepare, biasAt, dealingRange, analyze, mandatoryOf };
