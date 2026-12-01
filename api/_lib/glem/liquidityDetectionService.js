// GLEM liquidity: reference levels (PDH/PDL, PWH/PWL, Asian / London / New York highs and lows), equal highs / lows,
// and the untaken swing levels (buy-side above, sell-side below), each labelled internal or external.
// A level exists from `createdAt` (the moment it is fully known); its status is followed only with later candles.
'use strict';
const { tradingDayStart, tradingWeekStart, recentSessions } = require('./time');
const { atrBefore } = require('./indicators');

/** high / low of the candles inside [from, to); null when the data does not reach back to `from` */
function rangeOf(c, step, from, to) {
  if (!c.length || c[0].t > from) return null;        // the data must cover the whole window, or the level would be wrong
  let h = -Infinity, l = Infinity, n = 0;
  for (const b of c) if (b.t >= from && b.t + step <= to) { h = Math.max(h, b.h); l = Math.min(l, b.l); n++; }
  return n ? { h, l, n } : { h: null, l: null, n: 0 };   // covered but empty (market closed): n = 0
}
/** status of a level after it became known: untouched / swept (traded through, closed back) / broken (closed beyond) */
function levelStatus(c, step, lv) {
  for (const b of c) {
    if (lv.createdAt == null || b.t < lv.createdAt) continue;
    const through = lv.side === 'BSL' ? b.h > lv.price : b.l < lv.price;
    if (!through) continue;
    const closedBeyond = lv.side === 'BSL' ? b.c > lv.price : b.c < lv.price;
    return { status: closedBeyond ? 'broken' : 'swept', touched_at: b.t };
  }
  return { status: 'untouched', touched_at: null };
}

/** PDH/PDL, PWH/PWL and the last completed + current session ranges, from the candles of one timeframe */
function referenceLevels(c, step, cfg, now) {
  if (!c.length) return [];
  const last = c[c.length - 1].t, out = [];
  const push = (name, side, price, from, to, scope, forming) => out.push({ name, side, price, from, to, createdAt: forming ? null : to, scope, forming: !!forming });
  // previous trading day / week (NY 17:00 rollover); days or weeks with no candles at all (weekend, holiday) are skipped
  const prevWindow = (start, stepBack) => {
    let to = start;
    for (let k = 0; k < 6; k++) {
      const from = stepBack(to - 1), r = rangeOf(c, step, from, to);
      if (r === null) return null;                     // history does not reach back that far
      if (r.n) return { ...r, from, to };
      to = from;
    }
    return null;
  };
  const pd = prevWindow(tradingDayStart(last, cfg.tradingDay), (t) => tradingDayStart(t, cfg.tradingDay));
  if (pd) { push('PDH', 'BSL', pd.h, pd.from, pd.to, 'external'); push('PDL', 'SSL', pd.l, pd.from, pd.to, 'external'); }
  const pw = prevWindow(tradingWeekStart(last, cfg.tradingDay), (t) => tradingWeekStart(t, cfg.tradingDay));
  if (pw) { push('PWH', 'BSL', pw.h, pw.from, pw.to, 'external'); push('PWL', 'SSL', pw.l, pw.from, pw.to, 'external'); }
  // sessions: the most recent completed window that traded and, if running, the current one (forming: no createdAt yet)
  const names = { asia: ['Asian High', 'Asian Low'], london: ['London High', 'London Low'], newYork: ['New York High', 'New York Low'] };
  for (const [key, sess] of Object.entries(cfg.sessions)) {
    const ws = recentSessions(sess, last + step, 6);
    const cur = ws.find((w) => w.start <= last && w.end > last + step);
    const done = ws.filter((w) => w.end <= last + step).map((w) => ({ w, r: rangeOf(c, step, w.start, w.end) })).find((x) => x.r && x.r.n);
    if (done) { push(names[key][0], 'BSL', done.r.h, done.w.start, done.w.end, 'internal'); push(names[key][1], 'SSL', done.r.l, done.w.start, done.w.end, 'internal'); }
    const r = cur && rangeOf(c, step, cur.start, last + step);
    if (r && r.n) { push(names[key][0] + ' (current)', 'BSL', r.h, cur.start, cur.end, 'internal', true); push(names[key][1] + ' (current)', 'SSL', r.l, cur.start, cur.end, 'internal', true); }
  }
  return out.map((lv) => ({ ...lv, ...(lv.forming ? { status: 'forming', touched_at: null } : levelStatus(c, step, lv)) }));
}

/** equal highs / lows: consecutive confirmed swings of one type within max(tolAtr x ATR, tolTicks x tick) */
function equalLevels(c, step, swings, A, cfg) {
  const out = { highs: [], lows: [] }, from = c.length - cfg.equal.lookback;
  for (const type of ['high', 'low']) {
    const sw = swings.filter((s) => s.type === type && s.index >= from);
    for (let i = 1; i < sw.length; i++) {
      const a = sw[i - 1], b = sw[i], tol = Math.max((atrBefore(A, b.confirmedIndex) || 0) * cfg.equal.tolAtr, cfg.tick * cfg.equal.tolTicks);
      if (Math.abs(a.price - b.price) > tol) continue;
      // nothing between the two touches may have traded beyond the pair (otherwise they are not resting equal levels)
      const between = c.slice(a.index + 1, b.index);
      if (type === 'high' ? between.some((x) => x.h > Math.max(a.price, b.price)) : between.some((x) => x.l < Math.min(a.price, b.price))) continue;
      const lv = { type: type === 'high' ? 'EQH' : 'EQL', side: type === 'high' ? 'BSL' : 'SSL', price: (a.price + b.price) / 2,
        zone_top: Math.max(a.price, b.price), zone_bottom: Math.min(a.price, b.price), tolerance: tol, swing_times: [a.time, b.time], createdAt: b.confirmedAt };
      const st = levelStatus(c, step, { ...lv, price: type === 'high' ? lv.zone_top : lv.zone_bottom });
      (type === 'high' ? out.highs : out.lows).push({ ...lv, status: st.status, mitigated: st.status !== 'untouched', touched_at: st.touched_at });
    }
  }
  return out;
}

/** swing liquidity: BSL at swing highs, SSL at swing lows; external from the wide swings, internal from the 2/2 swings.
    Returns the untaken levels unless { all: true } (sweep detection needs the taken ones too). */
function swingLiquidity(c, step, intSwings, extSwings, { all = false } = {}) {
  const mk = (s, scope) => {
    const lv = { name: (scope === 'external' ? 'External ' : 'Internal ') + (s.type === 'high' ? 'swing high' : 'swing low'), side: s.type === 'high' ? 'BSL' : 'SSL', price: s.price, from: s.time, to: s.confirmedAt, createdAt: s.confirmedAt, scope };
    return { ...lv, ...levelStatus(c, step, lv) };
  };
  return [...extSwings.map((s) => mk(s, 'external')), ...intSwings.map((s) => mk(s, 'internal'))].filter((l) => all || l.status === 'untouched');
}

module.exports = { referenceLevels, equalLevels, swingLiquidity, levelStatus, rangeOf };
