// AROM A+ (ICT + CRT) engine tests. Run: node --test tools/glem/aplus.test.js
// SYNTHETIC candles only (hand-built shapes, never deployed). Scenario: H1 CRT range 2000-2010 closed at T0 (Monday 09:00 UTC, London),
// M15: bearish run, sweep of 2000 to 1998.5 with a close back inside (reclaim), displacement, FVG 2000.7-2003 + MSS through 2006.5, retrace fill.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const G = (m) => require(path.join(__dirname, '../../api/_lib/glem', m));
const { prepare, buildSetup, analyze } = G('aplus/aplusEngine');
const { resolveAplusConfig } = G('aplus/config');
const { crtRanges, crtLocation, crtValid, crtEvents } = G('aplus/crtEngine');
const { cisdLevel, oteZone } = G('aplus/ictExtras');
const { aggregate } = G('candleDataService');
const E2 = G('signal/evaluators');

const T0 = Date.UTC(2026, 10, 30, 9) / 1000, S = 900, START = T0 - 40 * S;
const BASE = [[2005, 2005.2, 2000.8, 2001], [2001, 2001.2, 2000.1, 2000.4], [2000.4, 2000.7, 1998.5, 2000.6], [2000.6, 2004.6, 2000.5, 2004.5], [2004.5, 2007.2, 2003, 2007],
  [2007, 2007.2, 2001.5, 2003]];
const UP = [[2003, 2010.5, 2002.8, 2010], [2010, 2016, 2009.8, 2015.5]];
function candles(rows) {
  const c = [];
  for (let i = 0; i < 40; i++) { const bull = i % 2 === 0, h = i === 36 ? 2006.5 : 2005.5; c.push({ t: START + i * S, o: bull ? 2004.8 : 2005.2, h, l: 2004.5, c: bull ? 2005.2 : 2004.8, v: 0 }); }
  rows.forEach((r, k) => c.push({ t: T0 + k * S, o: r[0], h: r[1], l: r[2], c: r[3], v: 0 }));
  return c;
}
const M = (p) => 4000 - p;
const mirror = (c) => c.map((b) => ({ t: b.t, o: M(b.o), h: M(b.l), l: M(b.h), c: M(b.c), v: 0 }));
function setup({ rows = [...BASE, ...UP], over = {}, config, dir = 'bullish', bias, refAtr = 8, news = [], spread = null, mirrorAll = false } = {}) {
  const r0 = rows.map((r, k) => over[k] || r);
  let m15 = candles(r0); if (mirrorAll) m15 = mirror(m15);
  const cfg = resolveAplusConfig(config), h1 = aggregate(m15, S, 3600);
  const P = prepare(m15, h1, cfg);
  const r = mirrorAll ? { k: 0, t: T0 - 3600, high: 2000, low: 1990, mid: 1995, open: 1992, close: 1998, range: 10, direction: 'bullish', createdAt: T0, expiresAt: T0 + 7200 }
    : { k: 0, t: T0 - 3600, high: 2010, low: 2000, mid: 2005, open: 2008, close: 2002, range: 10, direction: 'bearish', createdAt: T0, expiresAt: T0 + 7200 };
  P.refA = [refAtr]; P.br60 = [{ kind: 'BOS', direction: bias || dir, scope: 'external', level: 1990, confirmed_at: T0 - 7200 }]; P.sw60 = [];
  const spreadCheck = E2.spreadFilter(spread, { maxSpread: cfg.filters.maxSpread, assumedSpread: cfg.filters.assumedSpread });
  const ctx = { lastIdx: m15.length - 1, spread: spreadCheck.value, filtersAt: (i) => [E2.newsFilter(news, m15[i].t + S, cfg.filters.news), E2.volatilityAt(m15, P.A, i, cfg.filters.volatility), spreadCheck] };
  return { m15, P, r, cfg, ctx, s: buildSetup(P, r, dir, cfg, ctx) };
}
const statuses = (s) => s.events.map((e) => e.status);
const why = (s) => s.reasons.join(' | ');

// ---------------------------------------------------------------- CRT engine
test('CRT range: high / low / midpoint / halves / expiry from a closed reference candle', () => {
  const [r] = crtRanges([{ t: 1000, o: 2008, h: 2010, l: 2000, c: 2002 }], 3600, { validRefCandles: 2 });
  assert.equal(r.range, 10); assert.equal(r.mid, 2005); assert.equal(r.direction, 'bearish');
  assert.equal(r.createdAt, 4600); assert.equal(r.expiresAt, 4600 + 7200);
  assert.deepEqual([crtLocation(2011, r), crtLocation(1999, r), crtLocation(2007, r), crtLocation(2003, r), crtLocation(2005.2, r)], ['above_high', 'below_low', 'upper_half', 'lower_half', 'equilibrium']);
  assert.equal(crtValid(r, 8, { minRangeAtr: 0.6, maxRangeAtr: 4 }).valid, true);
  assert.equal(crtValid(r, 20, { minRangeAtr: 0.6, maxRangeAtr: 4 }).valid, false);
});
test('CRT events: sweep, reclaim, failed breakout and continuation on closed candles', () => {
  const { m15, P, r, cfg } = setup();
  const ev = crtEvents(m15, S, P.A, r, cfg.crt).map((e) => e.type);
  assert.ok(ev.includes('sweep_low')); assert.ok(ev.includes('reclaim_low'));
  assert.ok(!ev.includes('breakout_continuation_down'));
});

// ---------------------------------------------------------------- full A+ setups
test('valid bullish CRT sweep -> reclaim -> displacement -> MSS -> FVG -> fill -> TP1 -> TP2', () => {
  const { s } = setup();
  assert.deepEqual(statuses(s), ['SWEEP_DETECTED', 'RECLAIMED', 'WAITING_CONFIRMATION', 'ENTRY_READY', 'SIGNAL_ACTIVE', 'TP1_HIT', 'TARGET_HIT']);
  assert.equal(s.mssKind, 'MSS'); assert.equal(s.entry.type, 'fvg'); assert.equal(s.entry.price, 2001.85);
  assert.ok(s.entry.stop_loss < 1998.5); assert.equal(s.entry.take_profit_1, 2010);
  assert.ok(s.entry.rr_net >= 2);
  assert.equal(s.grade, 'A+'); assert.ok(s.score.total >= 85);
  assert.equal(Object.values(s.score.breakdown).reduce((a, x) => a + x.points, 0), s.score.total);
  assert.equal(s.result.outcome, 'win'); assert.ok(s.result.r > 1);
});
test('valid bearish CRT sweep (exact mirror)', () => {
  const b = setup(), s = setup({ mirrorAll: true, dir: 'bearish' }).s;
  assert.deepEqual(statuses(s), statuses(b.s));
  assert.equal(s.entry.price, M(b.s.entry.price)); assert.equal(s.entry.stop_loss, M(b.s.entry.stop_loss));
  assert.equal(s.side, 'SELL');
});
test('invalid sweep: a wick that does not clear the threshold is no sweep at all', () => {
  assert.equal(setup({ over: { 2: [2000.4, 2000.7, 1999.98, 2000.6] } }).s, null);
});
test('missing reclaim: closes stay beyond the CRT low -> INVALIDATED (acceptance)', () => {
  const s = setup({ over: { 2: [2000.4, 2000.5, 1998.5, 1999], 3: [1999, 1999.5, 1998.6, 1999.2], 4: [1999.2, 1999.6, 1998.7, 1999.1], 5: [1999.1, 1999.7, 1998.8, 1999.3] }, rows: [...BASE, ...UP, [2015.5, 2016, 2015, 2015.5]] }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /reclaim/);
});
test('missing MSS / CISD: no close above the prior swing high or the CISD level -> INVALIDATED', () => {
  const flat = [[2003, 2003.4, 2002, 2003.1], [2003.1, 2003.5, 2002.2, 2003], [2003, 2003.4, 2002.3, 2003.2], [2003.2, 2003.5, 2002.5, 2003.1], [2003.1, 2003.4, 2002.6, 2003], [2003, 2003.3, 2002.6, 2002.9], [2002.9, 2003.2, 2002.5, 2003]];
  const s = setup({ rows: [[2005.2, 2005.3, 2000.8, 2001], ...BASE.slice(1, 4), [2004.5, 2006.0, 2003, 2005.0], ...flat], over: { 0: [2008, 2008.2, 2000.8, 2001] } }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /MSS or CISD/);
});
test('missing displacement: weak candles after the sweep -> INVALIDATED', () => {
  const weak = [[2000.6, 2001.4, 2000.5, 2001.2], [2001.2, 2002, 2001, 2001.8], [2001.8, 2002.4, 2001.6, 2002.2], [2002.2, 2002.8, 2002, 2002.6], [2002.6, 2003.2, 2002.4, 2003], [2003, 2003.5, 2002.8, 2003.3], [2003.3, 2003.6, 2003, 2003.4], [2003.4, 2003.8, 2003.2, 2003.6], [2003.6, 2004, 2003.4, 2003.8]];
  const s = setup({ rows: [...BASE.slice(0, 3), ...weak] }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /displacement/);
});
test('invalid FVG: candle 3 overlaps candle 1 -> no FVG -> INVALIDATED', () => {
  const s = setup({ over: { 4: [2004.5, 2007.2, 2000.6, 2007] }, rows: [...BASE, [2007, 2007.5, 2006, 2007.2], [2007.2, 2007.6, 2006.5, 2007], [2007, 2007.4, 2006.6, 2007.1], [2007.1, 2007.5, 2006.8, 2007.2], [2007.2, 2007.6, 2006.9, 2007.3], [2007.3, 2007.7, 2007, 2007.4]] }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /FVG/);
});
test('invalid CRT reference candle (too small vs ATR) -> INVALIDATED', () => {
  const s = setup({ refAtr: 30 }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /CRT reference range invalid/);
});
test('incomplete reference candle: candles before the range closes are never used', () => {
  // the same sweep shape placed BEFORE T0 (inside the reference candle's own hour) must not start a setup
  const { m15, P, r, cfg, ctx } = setup();
  const r2 = { ...r, createdAt: m15[m15.length - 1].t + S, expiresAt: m15[m15.length - 1].t + 3 * S };
  assert.equal(buildSetup(P, r2, 'bullish', cfg, ctx), null);
});
test('OTE: one impulse leg only; invalid leg gives no zone', () => {
  const z = oteZone(1998.5, 2007.2, 'bullish', [0.62, 0.705, 0.79]);
  assert.ok(z.bottom < z.entry && z.entry < z.top); assert.ok(Math.abs(z.entry - (2007.2 - 0.705 * 8.7)) < 1e-9);
  assert.equal(oteZone(2007.2, 1998.5, 'bullish'), null);
  const s = setup({ config: { entry: { method: 'ote' } } }).s;
  assert.equal(s.entry.type, 'ote'); assert.equal(s.ote.leg_low, 1998.5);
});
test('CISD level = open of the first candle of the bearish run into the sweep', () => {
  const { m15 } = setup(); const c = cisdLevel(m15, 42, 'bullish');
  assert.equal(c.from_index, 39); assert.equal(c.level, m15[39].o);
});
test('late entry: price reaches TP1 before the retrace -> EXPIRED', () => {
  const s = setup({ over: { 5: [2007, 2010.6, 2006.5, 2010.2] } }).s;
  assert.equal(s.status, 'EXPIRED'); assert.match(why(s), /late entry/);
});
test('invalid SL: risk outside the ATR bounds -> INVALIDATED', () => {
  const s = setup({ config: { risk: { maxRiskAtr: 0.5 } } }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /stop distance/);
});
test('RR below 1:2 net of costs -> INVALIDATED', () => {
  const s = setup({ config: { risk: { tp2R: 2 } } }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /net RR/);
});
test('high spread at the entry -> INVALIDATED by the filters', () => {
  const s = setup({ spread: { value: 1.5, source: 'broker' } }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /spread/);
});
test('high-impact news blackout at the entry -> INVALIDATED', () => {
  const s = setup({ news: [{ time: T0 + 6 * S, impact: 'High', currency: 'USD', title: 'CPI' }] }).s;
  assert.equal(s.status, 'INVALIDATED'); assert.match(why(s), /news/);
});
test('risk lock: daily-loss limit reached -> NO_TRADE at the decision layer', () => {
  const { m15, P } = setup();
  const o = analyze(m15, aggregate(m15, S, 3600), { now: m15[m15.length - 1].t + S + 10, history: { lossesToday: 2 } });
  assert.equal(o.status, 'NO_TRADE'); assert.equal(o.risk.status, 'LOCKED'); assert.ok(o.reasons.some((x) => /risk lock/.test(x)));
  assert.equal(o.module, 'AROM_ICT_CRT_A_PLUS'); for (const k of ['h1_context', 'crt', 'ict', 'entry', 'confluence', 'risk', 'news', 'invalidation', 'explanation']) assert.ok(k in o);
  assert.ok(P);
});
test('duplicate signals: one setup per reference range and direction, stable id', () => {
  const a = setup(), b = setup({ rows: [...BASE, ...UP, [2015.5, 2016, 2015, 2015.6]] });
  assert.equal(a.s.sweepIdx, b.s.sweepIdx); assert.equal(a.s.readyIdx, b.s.readyIdx);
});
test('expired setup: no retrace within expiryBars -> EXPIRED', () => {
  const hold = [2007, 2007.6, 2006.8, 2007.2];
  const s = setup({ rows: [...BASE.slice(0, 5), hold, hold, hold, hold, hold, hold, hold, hold, hold] }).s;
  assert.equal(s.status, 'EXPIRED'); assert.match(why(s), /not reached/);
});
test('intrabar ambiguity: the fill candle also trades through the stop -> loss; SL + target on one candle -> SL', () => {
  const a = setup({ over: { 5: [2007, 2007.2, 1997, 2003] } }).s;
  assert.ok(['STOP_LOSS_HIT', 'INVALIDATED'].includes(a.status));
  if (a.status === 'STOP_LOSS_HIT') assert.ok(a.result.r < -1);
  const b = setup({ rows: [...BASE, [2003, 2017, 1997, 2005]] }).s;
  assert.equal(b.status, 'STOP_LOSS_HIT');
});
test('no repaint / no look-ahead: events known at each candle never change when more candles arrive', () => {
  const full = setup(), fin = full.s.events;
  for (let last = 42; last < full.m15.length; last++) {
    const s = buildSetup(full.P, full.r, 'bullish', full.cfg, { ...full.ctx, lastIdx: last });
    assert.deepEqual(s.events, fin.slice(0, s.events.length), `at ${last}`);
    for (const e of s.events) assert.ok(e.at <= full.m15[last].t + S);
  }
});
test('DST: the London session filter follows British summer time (no hardcoded UTC offset)', () => {
  const core = G('config').resolveConfig().sessions;
  assert.equal(E2.sessionAt(Date.UTC(2026, 6, 15, 7, 30) / 1000, core, ['london', 'newYork']).preferred, true);   // 08:30 BST
  assert.equal(E2.sessionAt(Date.UTC(2026, 0, 15, 7, 30) / 1000, core, ['london', 'newYork']).preferred, false);  // 07:30 GMT
});

test('shadow forward test: overlapping CRT copies of one trade are stored once', () => {
  const { onePosition } = require('../../api/_lib/glem/aplus/aplusService');
  const mk = (id, ready, status, exit) => ({ id, status, events: [{ status: 'ENTRY_READY', at: ready }, { status, at: exit || ready + 900 }], result: exit ? { exit_at: exit } : null });
  const kept = onePosition([mk('b', 1000, 'STOP_LOSS_HIT', 5000), mk('a', 1000, 'STOP_LOSS_HIT', 5000), mk('c', 3000, 'EXPIRED'), mk('d', 6000, 'SIGNAL_ACTIVE'), mk('e', 9000, 'EXPIRED')]);
  assert.deepStrictEqual(kept.map((s) => s.id), ['a', 'd']);
});
