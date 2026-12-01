// Stage 2 (AROM AI Signal Engine) tests. Run: node --test tools/glem/signal.test.js
// Synthetic: hand-built Stage 1-shaped objects + M5 candles (only under tools/, never deployed or used by the engine).
// Historical: tools/glem/fixtures/xau_real_setup.json = real provider candles (saved 30 Nov 2026) containing one full BUY lifecycle.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const G = (m) => require(path.join(__dirname, '../../api/_lib/glem', m));
const { evaluateSignal } = G('signal/signalEngine');
const { CORE_OVERRIDES } = G('signal/signalService');
const { analyze } = G('glemCoreEngine');
const { normalize } = G('candleDataService');
const { stamp } = G('time');
const { T0 } = require('./fixtures');

const S = 300, t = (i) => T0 + i * S, st = (x) => stamp(x, 'Asia/Phnom_Penh');

// ---------------------------------------------------------------- synthetic bullish scenario (mirrored for SELL)
// i=60 sweep of 1998 (low 1996.5, close back 1999) · i=62 displacement + MSS through 2002 · FVG 2000.6-2002.5 (entry 2001.55) · i=65 retrace + confirm
function bars(extra = [], over = {}) {
  const c = [];
  for (let i = 0; i < 60; i++) { const b = 2000, up = i % 2 === 0; c.push({ t: t(i), o: up ? b - 0.2 : b + 0.2, h: b + 0.5, l: b - 0.5, c: up ? b + 0.2 : b - 0.2, v: 0 }); }
  const rows = [[2000, 2000.3, 1996.5, 1999], [1999, 2000.6, 1998.8, 2000.5], [2000.4, 2004.2, 2000.3, 2004], [2004, 2004.8, 2002.5, 2004.5], [2004.5, 2005, 2003.8, 2004.2], [2004.2, 2004.3, 2001.4, 2003], ...extra];
  rows.forEach((r, k) => { const row = over[60 + k] || r; c.push({ t: t(60 + k), o: row[0], h: row[1], l: row[2], c: row[3], v: 0 }); });
  return c;
}
function core(asOf, o = {}) {
  const fvgOk = o.fvgDisplacement !== false;
  return {
    engine: 'AROM_GLEM_CORE', timestamp: st(asOf), data_status: o.status || 'VALID',
    timeframes: { H4: { status: 'OK' }, H1: { status: 'OK' }, M15: { status: o.m15 || 'OK' }, M5: { status: 'OK' } },
    market_structure: {
      trend: { by_timeframe: {} },
      bos: [
        { timeframe: 'H1', scope: 'external', kind: 'BOS', direction: 'bullish', level: 1990, break_time: st(T0 - 7200), confirmed_at: st(T0 - 3600) },
        ...(o.h4 === 'neutral' ? [] : [{ timeframe: 'H4', scope: 'external', kind: 'BOS', direction: o.h4 === 'bearish' ? 'bearish' : 'bullish', level: 1980, break_time: st(T0 - 14400 * (o.h4 === 'bearish' ? 0.5 : 3)), confirmed_at: st(T0 - (o.h4 === 'bearish' ? 3600 : 28800)) }]),
      ],
      mss: o.noMss ? [] : [{ timeframe: 'M5', scope: 'internal', kind: 'MSS', direction: 'bullish', level: 2002, break_time: st(t(62)), confirmed_at: st(t(62) + S), close: 2004 }],
      swings: { H1: { external: [{ type: 'high', price: o.oppHigh || 2030, confirmedAt: st(T0 - 3600) }], internal: [] } },
    },
    liquidity: {
      levels: [], equal_highs: [], equal_lows: [],
      sweeps: o.noSweep ? [] : [
        { sweep_type: 'bullish_reversal_candidate', liquidity_level: { name: o.sweepName || 'Asian Low', side: 'SSL', price: 1998, scope: o.sweepScope || 'internal' }, sweep_extreme: 1996.5,
          sweep_time: st(t(60)), confirmation_price: 1999, confirmation_timestamp: st(t(60) + S), timeframe: 'M5', status: 'confirmed' },
        ...(o.dupSweep ? [{ sweep_type: 'bullish_reversal_candidate', liquidity_level: { name: 'Internal swing low', side: 'SSL', price: 1997.9, scope: 'internal' }, sweep_extreme: 1996.5,
          sweep_time: st(t(60)), confirmation_price: 1999, confirmation_timestamp: st(t(60) + S), timeframe: 'M5', status: 'confirmed' }] : []),
      ],
    },
    displacement: [{ timeframe: 'M5', direction: 'bullish', time: st(t(62)), confirmed_at: st(t(62) + S), body_atr: 3, body_range: 0.9, close_location: 0.95 }],
    fair_value_gaps: [{ timeframe: 'M5', type: 'bullish', lower: 2000.6, upper: 2002.5, midpoint: 2001.55, size: 1.9, size_atr: 1.5, candle1_time: st(t(61)), created_at: st(t(63) + S), displacement: fvgOk, status: 'partially_mitigated' }],
    order_blocks: [],
    premium_discount: { H1: { available: true, timeframe: 'H1', range_high: { price: o.pdHigh || 2030, confirmed_at: st(T0 - 3600) }, range_low: { price: o.pdLow || 1990, confirmed_at: st(T0 - 3600) }, equilibrium: ((o.pdHigh || 2030) + (o.pdLow || 1990)) / 2 } },
  };
}
// mirror prices around 2000 to turn the bullish scenario into a bearish one
const M = (p) => 4000 - p;
function mirrorBars(c) { return c.map((b) => ({ t: b.t, o: M(b.o), h: M(b.l), l: M(b.h), c: M(b.c), v: 0 })); }
function mirrorCore(k) {
  const flip = (d) => (d === 'bullish' ? 'bearish' : d === 'bearish' ? 'bullish' : d);
  const x = JSON.parse(JSON.stringify(k));
  for (const b of [...x.market_structure.bos, ...x.market_structure.mss]) { b.direction = flip(b.direction); b.level = M(b.level); if (b.close) b.close = M(b.close); }
  x.market_structure.swings.H1.external = x.market_structure.swings.H1.external.map((s) => ({ ...s, type: 'low', price: M(s.price) }));
  for (const s of x.liquidity.sweeps) { s.sweep_type = 'bearish_reversal_candidate'; s.liquidity_level.side = 'BSL'; s.liquidity_level.price = M(s.liquidity_level.price); s.sweep_extreme = M(s.sweep_extreme); s.confirmation_price = M(s.confirmation_price); }
  for (const d of x.displacement) d.direction = 'bearish';
  for (const g of x.fair_value_gaps) { const lo = M(g.upper), hi = M(g.lower); g.type = 'bearish'; g.lower = lo; g.upper = hi; g.midpoint = M(g.midpoint); }
  const pd = x.premium_discount.H1, hi = M(pd.range_low.price), lo = M(pd.range_high.price);
  pd.range_high.price = hi; pd.range_low.price = lo; pd.equilibrium = M(pd.equilibrium);
  return x;
}
const asOfAt = (i) => t(i) + S;   // as of the close of candle i
const run = (o = {}) => {
  const m5 = o.m5 || bars(o.extra, o.over), last = m5.length - 1, asOf = o.asOf || asOfAt(last);
  return evaluateSignal({ core: o.core || core(asOf, o), m5, now: o.now || asOf + 30, news: 'news' in o ? o.news : [], spread: 'spread' in o ? o.spread : { value: 0.3, source: 'test' }, history: o.history || {}, config: o.config });
};
const has = (arr, re) => arr.some((x) => re.test(x));

// ---------------------------------------------------------------- tests
test('valid BUY: every mandatory condition, score >= 75, levels from the FVG and the sweep extreme', () => {
  const o = run();
  assert.equal(o.signal, 'BUY');
  assert.equal(o.lifecycle_status, 'SIGNAL_ACTIVE');
  assert.ok(o.mandatory_conditions.every((c) => c.pass), JSON.stringify(o.mandatory_conditions.filter((c) => !c.pass)));
  assert.equal(o.mandatory_conditions.length, 12);
  assert.equal(o.entry.price, 2001.55);
  assert.deepEqual([o.entry.zone_low, o.entry.zone_high], [2000.6, 2002.5]);
  assert.ok(o.stop_loss < 1996.5, 'stop below the sweep extreme');
  assert.equal(o.invalidation_price, 1996.5);
  assert.equal(o.risk_reward.tp1, 2); assert.equal(o.risk_reward.tp2, 3);
  assert.ok(o.take_profit_1 > o.entry.price && o.take_profit_2 > o.take_profit_1);
  assert.ok(o.confidence_score >= 75);
  assert.deepEqual(o.lifecycle_events.map((e) => e.status), ['SETUP_DETECTED', 'WAITING_CONFIRMATION', 'ENTRY_READY', 'SIGNAL_ACTIVE']);
  assert.ok(o.signal_id && o.signal_id.startsWith('GLEM-XAUUSD-BUY-'));
  assert.ok(o.explanation.startsWith('BUY XAUUSD') && o.explanation_km.length > 20);
});
test('valid SELL (mirror): levels mirror the BUY exactly', () => {
  const b = run(), m5 = mirrorBars(bars()), asOf = asOfAt(m5.length - 1);
  const s = run({ m5, core: mirrorCore(core(asOf)), asOf });
  assert.equal(s.signal, 'SELL');
  assert.equal(s.entry.price, M(b.entry.price));
  assert.equal(s.stop_loss, M(b.stop_loss));
  assert.equal(s.take_profit_2, M(b.take_profit_2));
  assert.ok(s.stop_loss > 2003.5);
});
test('missing MSS -> WAIT with the MSS listed as missing (never BUY)', () => {
  const o = run({ noMss: true, extra: [] });
  assert.equal(o.signal, 'WAIT');
  assert.equal(o.lifecycle_status, 'SETUP_DETECTED');
  assert.ok(has(o.missing_conditions, /MSS/));
  assert.equal(o.mandatory_conditions.find((c) => c.id === 'mss').pass, false);
});
test('missing liquidity sweep -> NO TRADE', () => {
  const o = run({ noSweep: true });
  assert.equal(o.signal, 'NO TRADE');
  assert.ok(has(o.rejection_reasons, /no qualifying setup/));
  assert.ok(has(o.missing_conditions, /liquidity sweep/));
});
test('invalid FVG (not created by displacement) -> no BUY', () => {
  const o = run({ fvgDisplacement: false });
  assert.notEqual(o.signal, 'BUY');
  assert.equal(o.mandatory_conditions.find((c) => c.id === 'fvg').pass, false);
});
test('sweep extreme breached before entry -> INVALIDATED, NO TRADE', () => {
  const o = run({ over: { 61: [1999, 2000.6, 1996.0, 2000.5] } });
  assert.equal(o.signal, 'NO TRADE');
  assert.ok(has(o.rejection_reasons, /sweep extreme breached/));
});
test('RR below 1:2 (opposing liquidity too close) -> NO TRADE', () => {
  const o = run({ oppHigh: 2008 });
  assert.equal(o.signal, 'NO TRADE');
  assert.ok(has(o.rejection_reasons, /too close/));
  assert.equal(o.mandatory_conditions.find((c) => c.id === 'rr').pass, false);
});
test('stale data and missing timeframe -> NO TRADE before anything else', () => {
  const a = run({ status: 'STALE' });
  assert.equal(a.signal, 'NO TRADE'); assert.ok(has(a.rejection_reasons, /stale/)); assert.equal(a.entry.price, null);
  const b = run({ m15: 'MISSING' });
  assert.equal(b.signal, 'NO TRADE'); assert.ok(has(b.rejection_reasons, /missing required timeframe data: M15/));
  const c = evaluateSignal({ core: null, m5: [], now: T0 });
  assert.equal(c.signal, 'NO TRADE'); assert.equal(c.timestamp, null);
});
test('excessive spread -> NO TRADE; unknown spread -> assumed and flagged', () => {
  const a = run({ spread: { value: 1.2, source: 'broker' } });
  assert.equal(a.signal, 'NO TRADE'); assert.ok(has(a.rejection_reasons, /spread 1.2 above/));
  const b = run({ spread: null });
  assert.equal(b.spread_filter.status, 'UNVERIFIED'); assert.equal(b.spread_filter.live, false); assert.equal(b.signal, 'BUY');
});
test('high-impact news -> NO TRADE; unknown calendar -> NO TRADE (safe side); news at the entry candle invalidates the setup', () => {
  const now = asOfAt(65) + 30;
  const a = run({ news: [{ time: now + 600, impact: 'High', currency: 'USD', title: 'CPI' }] });
  assert.equal(a.signal, 'NO TRADE'); assert.ok(has(a.rejection_reasons, /high-impact news/));
  const b = run({ news: null });
  assert.equal(b.signal, 'NO TRADE'); assert.ok(has(b.rejection_reasons, /calendar unavailable/));
  const c = run({ news: [{ time: asOfAt(65), impact: 'High', currency: 'USD', title: 'NFP' }], now: now + 7200 });
  assert.equal(c.lifecycle_status, 'INVALIDATED');
  const d = run({ news: [{ time: now, impact: 'Low', currency: 'USD', title: 'minor' }] });
  assert.equal(d.signal, 'BUY');
});
test('conflicting market bias (H1 vs H4) -> NO TRADE', () => {
  const o = run({ h4: 'bearish' });
  assert.equal(o.signal, 'NO TRADE');
  assert.equal(o.market_bias, 'CONFLICTING');
  assert.ok(has(o.rejection_reasons, /conflicting market bias/));
});
test('duplicates: two sweeps of the same move give ONE setup with a stable id', () => {
  const a = run({ dupSweep: true });
  assert.equal(a.setups.length, 1);
  const b = run({ dupSweep: true, extra: [[2003, 2004, 2002.8, 2003.5]] });
  assert.equal(b.setups.length, 1); assert.equal(a.signal_id, b.signal_id);
});
test('expiry: entry not reached within 6 M5 candles -> EXPIRED; WAIT with entry levels before that', () => {
  const high = [2004.2, 2004.6, 2003.9, 2004.3];
  const waiting = run({ over: { 65: high } });
  assert.equal(waiting.signal, 'WAIT'); assert.equal(waiting.lifecycle_status, 'ENTRY_READY'); assert.equal(waiting.entry.price, 2001.55);
  assert.ok(has(waiting.missing_conditions, /retrace/));
  const expired = run({ over: { 65: high }, extra: [high, high, high, high] });
  assert.equal(expired.lifecycle_status, 'EXPIRED');
  assert.ok(expired.setups[0].events.some((e) => e.status === 'EXPIRED'));
  assert.equal(expired.signal, 'NO TRADE');
});
test('confidence score: transparent breakdown, sums to the total, low score blocks the signal', () => {
  const o = run();
  const sum = Object.values(o.confidence_breakdown).reduce((a, x) => a + x.points, 0);
  assert.equal(sum, o.confidence_score);
  assert.equal(Object.values(o.confidence_breakdown).reduce((a, x) => a + x.max, 0), 100);
  assert.equal(o.confidence_breakdown.mss.points, 20); assert.equal(o.confidence_breakdown.htf_alignment.points, 15);
  assert.equal(o.confidence_breakdown.premium_discount.points, 10);
  // weak: H4 neutral, internal (non-reference) sweep, entry in premium -> all mandatory pass but score < 75 -> no signal
  const w = run({ h4: 'neutral', sweepName: 'Internal swing low', sweepScope: 'internal', pdHigh: 2002, pdLow: 1980 });
  assert.ok(w.setups[0].score < 75, 'score ' + w.setups[0].score);
  assert.notEqual(w.signal, 'BUY');
  assert.ok(has(w.setups[0].reasons, /confluence score/));
  assert.ok(!/probab/i.test(JSON.stringify(o.confidence_breakdown)));
});
test('lifecycle: TP1 then TARGET_HIT; STOP_LOSS_HIT; a candle hitting SL and TP counts as SL', () => {
  const up = [[2003, 2009, 2002.8, 2008.5], [2008.5, 2016, 2008, 2015.5], [2015.5, 2025, 2015, 2024]];
  const a = run({ extra: up });
  const ev = a.setups[0].events.map((e) => e.status);
  assert.deepEqual(ev.slice(-3), ['SIGNAL_ACTIVE', 'TP1_HIT', 'TARGET_HIT']);
  assert.equal(a.setups[0].result.outcome, 'win'); assert.equal(a.setups[0].result.r, 3);
  const b = run({ extra: [[2003, 2003.2, 1995, 1995.5]] });
  assert.equal(b.setups[0].status, 'STOP_LOSS_HIT'); assert.equal(b.setups[0].result.r, -1);
  const c = run({ extra: [[2003, 2030, 1990, 2000]] });
  assert.equal(c.setups[0].status, 'STOP_LOSS_HIT');
  for (const x of [a, b]) for (let i = 1; i < x.setups[0].events.length; i++) assert.ok(x.setups[0].events[i].at >= x.setups[0].events[i - 1].at);
});
test('daily risk limit reached -> NO TRADE', () => {
  const o = run({ history: { lossesToday: 2 } });
  assert.equal(o.signal, 'NO TRADE'); assert.ok(has(o.rejection_reasons, /daily risk limit/));
});
test('no look-ahead / no repaint: events known at each step never change later', () => {
  const extra = [[2003, 2009, 2002.8, 2008.5], [2008.5, 2016, 2008, 2015.5], [2015.5, 2025, 2015, 2024]];
  const full = bars(extra), final = run({ m5: full, asOf: asOfAt(full.length - 1) }).setups[0].events;
  for (let i = 60; i < full.length; i++) {
    const m5 = full.slice(0, i + 1), o = run({ m5, asOf: asOfAt(i) });
    const ev = o.setups[0] ? o.setups[0].events : o.lifecycle_events.map((e) => ({ ...e, at: e.at.unix }));
    assert.deepEqual(ev, final.slice(0, ev.length), `step ${i}`);
    for (const e of ev) assert.ok(e.at <= asOfAt(i), 'no event after the as-of time');
  }
});
test('numbers are deterministic: same input, same output; prices on the 0.01 tick', () => {
  const a = JSON.stringify(run()), b = JSON.stringify(run());
  assert.equal(a, b);
  const o = run();
  for (const p of [o.entry.price, o.stop_loss, o.take_profit_1, o.take_profit_2]) assert.equal(Math.round(p * 100) / 100, p);
});

// ---------------------------------------------------------------- historical (real candles)
const FIX = require('./fixtures/xau_real_setup.json');
const unpack = (a) => a.map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 }));
const REAL = { M5: unpack(FIX.M5), M15: unpack(FIX.M15), H1: unpack(FIX.H1) };
const ID = 'GLEM-XAUUSD-BUY-1794282000-1794284700';
function realAt(T) {
  const cut = (a, s) => a.filter((c) => c.t + s <= T);
  const raw = { M5: cut(REAL.M5, 300), M15: cut(REAL.M15, 900), H1: cut(REAL.H1, 3600) };
  const c = analyze({ candles: raw, now: T + 5, config: CORE_OVERRIDES });
  return evaluateSignal({ core: c, m5: normalize(raw.M5, 300, { now: T + 5 }).candles, now: T + 5, news: [], spread: null });
}
test('historical: real XAUUSD candles replayed with only past data, full lifecycle, BUY only with all mandatory conditions', () => {
  const ready = realAt(1794284700);
  assert.equal(ready.lifecycle_status, 'ENTRY_READY'); assert.equal(ready.signal, 'WAIT'); assert.equal(ready.signal_id, ID);
  const fill = realAt(1794286200);
  assert.equal(fill.signal, 'BUY'); assert.equal(fill.signal_id, ID);
  assert.ok(fill.mandatory_conditions.every((c) => c.pass));
  assert.equal(fill.entry.price, ready.entry.price); assert.equal(fill.stop_loss, ready.stop_loss);   // levels fixed at ENTRY_READY
  const end = realAt(1794301500).setups.find((s) => s.signal_id === ID);
  assert.equal(end.status, 'STOP_LOSS_HIT');
  // the later run reports exactly the earlier events first (no repaint)
  const early = fill.setups.find((s) => s.signal_id === ID).events;
  assert.deepEqual(end.events.slice(0, early.length), early);
  // safety property over a stretch of real decisions: BUY / SELL never without every mandatory condition
  for (let T = 1794270000; T <= 1794300000; T += 1800) { const o = realAt(T); if (o.signal === 'BUY' || o.signal === 'SELL') assert.ok(o.mandatory_conditions.every((c) => c.pass) && o.confidence_score >= 75); }
});

// ---------------------------------------------------------------- display fixes
test('a setup that finished long ago is not described as the current one', () => {
  // retrace never comes; expire, then let 8 more quiet candles pass (beyond the expiryBars display window)
  const high = [2004.2, 2004.6, 2003.9, 2004.3];
  const recent = run({ over: { 65: high }, extra: [high, high, high, high] });
  assert.equal(recent.lifecycle_status, 'EXPIRED'); assert.ok(recent.signal_id);
  const old = run({ over: { 65: high }, extra: Array(13).fill(high) });
  assert.equal(old.signal, 'NO TRADE');
  assert.equal(old.lifecycle_status, 'SCANNING');
  assert.equal(old.signal_id, null); assert.equal(old.confidence_score, 0);
  assert.deepEqual(old.confidence_breakdown, {}); assert.deepEqual(old.liquidity_sweep, {});
  assert.ok(has(old.rejection_reasons, /no qualifying setup/));
});
test('levels recorded at ENTRY_READY are shown instead of a re-priced recalculation (feed shift)', () => {
  const { applyFrozen } = G('signal/signalEngine');
  const o = run();
  const snap = { signal_id: o.signal_id, entry: o.entry.price + 1.5, stop_loss: o.stop_loss + 1.5, take_profit_1: o.take_profit_1 + 1.5, take_profit_2: o.take_profit_2 + 1.5, created_at: '2026-11-30T05:20:00Z' };
  const zl = o.entry.zone_low, inv = o.invalidation_price;
  applyFrozen(o, snap);
  assert.equal(o.entry.price, snap.entry); assert.equal(o.stop_loss, snap.stop_loss); assert.equal(o.take_profit_2, snap.take_profit_2);
  assert.equal(o.entry.zone_low, Math.round((zl + 1.5) * 1000) / 1000); assert.equal(o.invalidation_price, Math.round((inv + 1.5) * 1000) / 1000);
  assert.equal(o.price_basis.feed_shift_since, -1.5);
  assert.ok(o.explanation.includes(snap.entry.toFixed(2)));
  // other signal id or no snapshot: unchanged
  const p = run(), before = JSON.stringify(p);
  applyFrozen(p, { ...snap, signal_id: 'other' }); applyFrozen(p, null);
  assert.equal(JSON.stringify(p), before);
});

test('calendar fallback: a stored copy from the current trading week is accepted, an older one is not', () => {
  const { storedCalendarOk } = G('signal/signalService');
  const now = Date.UTC(2026, 11, 2, 12) / 1000;                       // Wednesday
  const ev = [{ title: 'NFP', currency: 'USD', impact: 'High', time: now + 86400 }];
  assert.equal(storedCalendarOk({ events: ev, fetched_at: '2026-12-01T03:00:00Z' }, now), true);   // Monday this week
  assert.equal(storedCalendarOk({ events: ev, fetched_at: '2026-11-25T03:00:00Z' }, now), false);  // last week
  assert.equal(storedCalendarOk({ events: [], fetched_at: '2026-12-01T03:00:00Z' }, now), false);
  assert.equal(storedCalendarOk(null, now), false);
});
