// GLEM Stage 1 unit tests (node:test). Run: node --test tools/glem
// All candles here are SYNTHETIC fixtures (tools/glem/fixtures.js), built to make each rule checkable by hand.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const G = (m) => require(path.join(__dirname, '../../api/_lib/glem', m));
const { T0, bars, calm, then, zigzag, walk } = require('./fixtures');

const { resolveConfig, DEFAULTS } = G('config');
const { atr } = G('indicators');
const { detectSwings, labelSwings } = G('swingDetectionService');
const { detectBreaks, trendOf } = G('marketStructureService');
const { equalLevels, referenceLevels } = G('liquidityDetectionService');
const { detectSweeps } = G('liquiditySweepService');
const { detectDisplacement } = G('displacementService');
const { detectFvgs } = G('fairValueGapService');
const { detectOrderBlocks } = G('orderBlockService');
const { premiumDiscount } = G('premiumDiscountService');
const { normalize, aggregate, synchronize } = G('candleDataService');
const { analyzeTimeframe } = G('multiTimeframeAnalysisService');
const { analyze } = G('glemCoreEngine');
const time = G('time');

const cfg = resolveConfig();
const S5 = 300;

// ---------------------------------------------------------------- config
test('config: every threshold can be overridden, defaults stay intact', () => {
  const c = resolveConfig({ displacement: { minBodyAtr: 2 }, sweep: { maxBars: 1 } });
  assert.equal(c.displacement.minBodyAtr, 2);
  assert.equal(c.displacement.minBodyRange, DEFAULTS.displacement.minBodyRange);
  assert.equal(c.sweep.maxBars, 1);
  assert.equal(DEFAULTS.displacement.minBodyAtr, 1.2);
});

// ---------------------------------------------------------------- swings
test('swings: fractal highs / lows, confirmed only after `right` closed candles, labelled HH / HL', () => {
  const c = zigzag([100, 110, 105, 115, 108, 120], 4);
  const sw = labelSwings(detectSwings(c, S5, { left: 2, right: 2 }));
  const highs = sw.filter((s) => s.type === 'high'), lows = sw.filter((s) => s.type === 'low');
  assert.deepEqual(highs.map((s) => s.price), [110.1, 115.1]);         // 120 is the last candle area: not yet confirmed
  assert.deepEqual(lows.map((s) => +s.price.toFixed(1)), [104.9, 107.9]);
  assert.deepEqual(highs.map((s) => s.label), [null, 'HH']);
  assert.deepEqual(lows.map((s) => s.label), [null, 'HL']);
  for (const s of sw) {
    assert.equal(s.confirmedIndex, s.index + 2);
    assert.equal(s.confirmedAt, c[s.index + 2].t + S5);
    assert.ok(s.confirmedIndex < c.length);
  }
});

test('swings: LH / LL labels in a falling market', () => {
  const c = zigzag([200, 190, 195, 185, 192, 180], 4);
  const sw = labelSwings(detectSwings(c, S5));
  assert.deepEqual(sw.filter((s) => s.type === 'high').map((s) => s.label), [null, 'LH']);
  assert.deepEqual(sw.filter((s) => s.type === 'low').map((s) => s.label), [null, 'LL']);
  const c2 = zigzag([200, 190, 196, 185, 193, 180, 188, 176], 4);
  const hs = labelSwings(detectSwings(c2, S5)).filter((s) => s.type === 'high');
  assert.deepEqual(hs.map((s) => s.label), [null, 'LH', 'LH']);
});

// ---------------------------------------------------------------- BOS / MSS
function breaksOf(c, over = {}) {
  const A = atr(c, 14), sw = detectSwings(c, S5);
  return { sw, br: detectBreaks(c, S5, sw, A, { minBreakAtr: 0, ...over }) };
}
test('structure: bullish BOS on a close above a confirmed swing high, then bearish MSS', () => {
  const c = zigzag([100, 110, 105, 115, 108, 120, 112, 125, 100], 4);
  const { br } = breaksOf(c);
  assert.ok(br.length >= 3);
  assert.equal(br[0].kind, 'BOS'); assert.equal(br[0].direction, 'bullish');
  const firstBear = br.find((b) => b.direction === 'bearish');
  assert.equal(firstBear.kind, 'MSS');
  // a later bullish break after the MSS would also be an MSS; consecutive same-direction breaks are BOS
  for (let i = 1; i < br.length; i++) assert.equal(br[i].kind, br[i].direction === br[i - 1].direction ? 'BOS' : 'MSS');
  for (const b of br) {
    assert.ok(b.direction === 'bullish' ? b.close > b.level : b.close < b.level, 'break needs a close beyond');
    assert.ok(b.swing_confirmed_at <= c[b.break_index].t, 'swing confirmed before the breaking candle opened');
  }
});
test('structure: bearish BOS then bullish MSS (mirror)', () => {
  const c = zigzag([200, 190, 195, 185, 192, 180, 188, 175, 200], 4);
  const { br } = breaksOf(c);
  assert.equal(br[0].kind, 'BOS'); assert.equal(br[0].direction, 'bearish');
  assert.equal(br.find((b) => b.direction === 'bullish').kind, 'MSS');
});
test('structure: a wick through the swing without a close beyond is not a break', () => {
  let c = calm(20);
  c = then(c, [[100, 102, 99.8, 101], [101, 101.2, 100, 100.4], [100.4, 100.6, 99.9, 100.1]]);   // swing high 102
  c = then(c, [[100.1, 100.3, 99.9, 100.2], [100.2, 103, 100, 101.5], [101.5, 101.8, 101, 101.2]]); // wick to 103, closes below 102
  const { br } = breaksOf(c);
  assert.equal(br.filter((b) => b.direction === 'bullish').length, 0);
});
test('structure: trend is never forced (NEUTRAL with no breaks and no sequence)', () => {
  assert.equal(trendOf([], []), 'NEUTRAL');
  assert.equal(trendOf([{ direction: 'bullish' }], []), 'BULLISH');
  assert.equal(trendOf([{ direction: 'bullish' }], [{ type: 'high', label: 'LH' }, { type: 'low', label: 'LL' }]), 'NEUTRAL');
});

// ---------------------------------------------------------------- equal highs / lows
test('liquidity: equal highs and equal lows within tolerance', () => {
  const c = zigzag([100, 110, 104, 110.05, 103, 108, 101], 4);
  const A = atr(c, 14), sw = detectSwings(c, S5);
  const eq = equalLevels(c, S5, sw, A, cfg);
  assert.equal(eq.highs.length, 1);
  assert.equal(eq.highs[0].type, 'EQH'); assert.equal(eq.highs[0].side, 'BSL');
  assert.equal(+eq.highs[0].zone_top.toFixed(2), 110.15); assert.equal(+eq.highs[0].zone_bottom.toFixed(2), 110.1);
  assert.equal(eq.highs[0].status, 'untouched');
  const c2 = zigzag([110, 100, 106, 100.04, 107, 102, 111], 4);
  const eq2 = equalLevels(c2, S5, detectSwings(c2, S5), atr(c2, 14), cfg);
  assert.equal(eq2.lows.length, 1); assert.equal(eq2.lows[0].type, 'EQL');
  // far-apart highs are not equal
  const c3 = zigzag([100, 110, 104, 112, 103, 108, 101], 4);
  assert.equal(equalLevels(c3, S5, detectSwings(c3, S5), atr(c3, 14), cfg).highs.length, 0);
});

// ---------------------------------------------------------------- sweeps
const BSL = { name: 'test high', side: 'BSL', price: 110, createdAt: T0, scope: 'external' };
const SSL = { name: 'test low', side: 'SSL', price: 90, createdAt: T0, scope: 'external' };
test('sweep: buy-side swept and closed back on the same candle = confirmed bearish reversal candidate', () => {
  const c = then(calm(5, 105), [[105, 110.5, 104.8, 109.5], [109.5, 109.7, 108, 108.2]]);
  const [s] = detectSweeps(c, S5, [BSL], { maxBars: 3, timeframe: 'M5' });
  assert.equal(s.sweep_type, 'bearish_reversal_candidate');
  assert.equal(s.status, 'confirmed');
  assert.equal(s.sweep_extreme, 110.5);
  assert.equal(s.confirmation_price, 109.5);
  assert.equal(s.confirmation_timestamp, c[5].t + S5);
  assert.equal(s.timeframe, 'M5');
});
test('sweep: close back within maxBars confirms; no close back = failed; still in window = pending', () => {
  const ok = then(calm(5, 105), [[105, 110.6, 105, 110.3], [110.3, 110.9, 109, 109.6]]);
  const a = detectSweeps(ok, S5, [BSL], { maxBars: 3 })[0];
  assert.equal(a.status, 'confirmed'); assert.equal(a.sweep_extreme, 110.9); assert.equal(a.confirmation_timestamp, ok[6].t + S5);
  const held = then(calm(5, 105), [[105, 110.6, 105, 110.3], [110.3, 111, 110.2, 110.8], [110.8, 111.5, 110.5, 111.2], [111.2, 112, 111, 111.8], [111.8, 112, 109, 109.5]]);
  assert.equal(detectSweeps(held, S5, [BSL], { maxBars: 3 })[0].status, 'failed');
  const open = then(calm(5, 105), [[105, 110.6, 105, 110.3]]);
  const p = detectSweeps(open, S5, [BSL], { maxBars: 3 })[0];
  assert.equal(p.status, 'pending'); assert.equal(p.confirmation_price, null); assert.equal(p.confirmation_timestamp, null);
});
test('sweep: sell-side mirror = bullish reversal candidate', () => {
  const c = then(calm(5, 95), [[95, 95.2, 89.4, 90.6]]);
  const [s] = detectSweeps(c, S5, [SSL], { maxBars: 3 });
  assert.equal(s.sweep_type, 'bullish_reversal_candidate'); assert.equal(s.status, 'confirmed'); assert.equal(s.sweep_extreme, 89.4);
});
test('sweep: a level is only judged on candles after it became known (no look-ahead)', () => {
  const c = then(calm(5, 105), [[105, 110.5, 104.8, 109.5], [109.5, 109.7, 108, 108.2]]);
  const later = { ...BSL, createdAt: c[6].t };   // known only after the sweep candle
  assert.equal(detectSweeps(c, S5, [later]).length, 0);
  assert.equal(detectSweeps(c, S5, [{ ...BSL, createdAt: null }]).length, 0);   // forming level: never swept
});

// ---------------------------------------------------------------- displacement
test('displacement: big body vs ATR, body >= 65 % of range, close in the outer 25 %', () => {
  const c = then(calm(20), [[100, 102, 99.95, 101.9], [101.9, 102, 99.5, 99.7], [99.7, 103, 99, 100.1], [100.1, 100.2, 97.9, 98]]);
  const d = detectDisplacement(c, S5, atr(c, 14), cfg.displacement, 'M5');
  assert.deepEqual(d.map((x) => [x.index, x.direction]), [[20, 'bullish'], [21, 'bearish'], [23, 'bearish']]);
  assert.equal(d[0].confirmed_at, c[20].t + S5);
  assert.equal(d[0].volume_used, false);
  // index 22 is a long-wick candle (body 0.4 of a 4.0 range): not displacement
  assert.ok(!d.find((x) => x.index === 22));
});
test('displacement: thresholds are configurable; volume only when enabled', () => {
  const c = then(calm(20), [[100, 102, 99.95, 101.9]]);
  const strict = detectDisplacement(c, S5, atr(c, 14), { ...cfg.displacement, minBodyAtr: 3 });
  assert.equal(strict.length, 0);
  const vol = detectDisplacement(c, S5, atr(c, 14), { ...cfg.displacement, useVolume: true });
  assert.equal(vol.length, 0, 'no reliable volume -> not qualified when volume is required');
});

// ---------------------------------------------------------------- FVG
function fvgSeries(extra = []) {
  return then(then(calm(20), [[100, 100.5, 99.5, 100.3], [100.3, 103, 100.2, 102.9], [102.9, 103.5, 101.2, 103.2]]), extra);
}
const fvgOf = (c) => { const A = atr(c, 14); return detectFvgs(c, S5, A, detectDisplacement(c, S5, A, cfg.displacement), cfg, 'M5'); };
test('FVG: bullish gap between candle 1 high and candle 3 low, created at candle 3 close, displacement flag', () => {
  const c = fvgSeries();
  const g = fvgOf(c).find((x) => x.index === 22);
  assert.equal(g.type, 'bullish'); assert.equal(g.lower, 100.5); assert.equal(g.upper, 101.2);
  assert.equal(+g.midpoint.toFixed(2), 100.85); assert.equal(+g.size.toFixed(2), 0.7);
  assert.equal(g.created_at, c[22].t + S5);
  assert.equal(g.displacement, true);
  assert.equal(g.status, 'untouched');
});
test('FVG: partial, full mitigation and invalidation follow later candles', () => {
  const st = (extra) => fvgOf(fvgSeries(extra)).find((x) => x.index === 22);
  assert.equal(st([[103.2, 103.3, 101, 101.5]]).status, 'partially_mitigated');
  assert.equal(st([[103.2, 103.3, 101, 101.5]]).filled_pct, 29);
  assert.equal(st([[103.2, 103.3, 100.4, 100.9]]).status, 'fully_mitigated');
  const inv = st([[103.2, 103.3, 100, 100.3]]);
  assert.equal(inv.status, 'invalidated'); assert.ok(inv.invalidated_at);
});
test('FVG: bearish mirror', () => {
  const c = then(calm(20), [[100, 100.5, 99.5, 99.7], [99.7, 99.8, 97, 97.1], [97.1, 98.8, 96.5, 96.8]]);
  const g = fvgOf(c).find((x) => x.index === 22);
  assert.equal(g.type, 'bearish'); assert.equal(g.upper, 99.5); assert.equal(g.lower, 98.8); assert.equal(g.displacement, true);
});

// ---------------------------------------------------------------- order blocks
function obSeries(extra = []) {
  let c = calm(20);
  c = then(c, [[100, 101, 99.8, 100.5], [100.5, 100.6, 99.7, 99.9], [99.9, 100.3, 99.6, 100]]);   // swing high 101 (index 20)
  c = then(c, [[100, 100.1, 99.5, 99.6], [99.6, 102.2, 99.55, 102.1]]);                            // OB candle (23), displacement + break (24)
  return then(c, extra);
}
function obOf(c) {
  const A = atr(c, 14), sw = detectSwings(c, S5), br = detectBreaks(c, S5, sw, A, { minBreakAtr: 0.05, scope: 'internal' });
  return { br, ob: detectOrderBlocks(c, S5, detectDisplacement(c, S5, A, cfg.displacement), br, cfg, 'M5') };
}
test('order block: last opposite candle before a displacement that breaks structure', () => {
  const c = obSeries();
  const { br, ob } = obOf(c);
  assert.equal(br.length, 1); assert.equal(br[0].break_index, 24);
  assert.equal(ob.length, 1);
  assert.equal(ob[0].direction, 'bullish'); assert.equal(ob[0].top, 100.1); assert.equal(ob[0].bottom, 99.5);
  assert.equal(ob[0].candle_time, c[23].t);
  assert.equal(ob[0].created_at, c[24].t + S5);
  assert.equal(ob[0].status, 'untouched');
});
test('order block: mitigated, then invalidated by a close below it', () => {
  assert.equal(obOf(obSeries([[102.1, 102.2, 100, 101]])).ob[0].status, 'mitigated');
  assert.equal(obOf(obSeries([[102.1, 102.2, 99, 99.3]])).ob[0].status, 'invalidated');
});
test('order block: no structure break -> no order block, even with displacement', () => {
  const c = then(calm(20), [[100, 100.1, 99.5, 99.6], [99.6, 100.4, 99.55, 100.35]]);
  assert.equal(obOf(c).ob.length, 0);
});

// ---------------------------------------------------------------- premium / discount
test('premium / discount from the latest confirmed swing high and low', () => {
  const sw = [{ type: 'high', price: 110, time: 1, confirmedAt: 2 }, { type: 'low', price: 100, time: 3, confirmedAt: 4 }];
  const at = (px) => premiumDiscount([{ t: 0, o: px, h: px, l: px, c: px }], sw, 'external');
  const p = at(107);
  assert.equal(p.equilibrium, 105); assert.equal(p.current_zone, 'premium'); assert.equal(p.position_pct, 70);
  assert.deepEqual(p.premium, { bottom: 105, top: 110 }); assert.deepEqual(p.discount, { bottom: 100, top: 105 });
  assert.equal(at(103).current_zone, 'discount');
  assert.equal(at(105).current_zone, 'equilibrium');
  assert.equal(at(111).current_zone, 'above_range'); assert.equal(at(111).range_broken, true);
  assert.equal(premiumDiscount([{ c: 1 }], [], 'external').available, false);
});

// ---------------------------------------------------------------- candle data quality
test('candles: invalid, duplicate, misaligned, ms timestamps and the forming candle are handled, never invented', () => {
  const raw = [
    { t: T0 * 1000, o: 100, h: 101, l: 99, c: 100.5 },            // milliseconds
    { t: T0 + 300, o: 100, h: 99, l: 98, c: 100 },                // high below open: invalid
    { t: T0 + 300, o: 100.5, h: 101, l: 100, c: 100.8 },
    { t: T0 + 300, o: 100.5, h: 101.2, l: 100, c: 100.9 },        // duplicate: last kept
    { t: T0 + 450, o: 100, h: 101, l: 99, c: 100 },               // off the 5-minute grid
    { t: T0 + 600, o: 100.9, h: 101.5, l: 100.6, c: 101.1 },       // still forming at `now`
  ];
  const { candles, report } = normalize(raw, S5, { now: T0 + 700 });
  assert.equal(candles.length, 2);
  assert.equal(candles[0].t, T0); assert.equal(candles[1].c, 100.9);
  assert.equal(report.invalid.length, 1); assert.equal(report.duplicates, 1); assert.equal(report.misaligned, 1);
  assert.equal(report.incompleteDropped, 1);
  assert.equal(report.lastClose, T0 + 600);
});
test('candles: gaps during market hours are reported (not filled); stale data flagged only while the market is open', () => {
  const c = calm(10).filter((_, i) => i !== 4 && i !== 5);      // Monday: market open
  const { candles, report } = normalize(c, S5, { now: T0 + 3000 });
  assert.equal(candles.length, 8);
  assert.equal(report.missingCandles, 2); assert.equal(report.gaps.length, 1);
  assert.equal(normalize(calm(10), S5, { now: T0 + 3000 + 3600 }).report.stale, true);
  // a Friday close followed by a weekend is not stale
  const fri = Date.UTC(2026, 11, 4, 22, 0) / 1000 - 3000;           // last close 2026-12-04 22:00 UTC = 17:00 NY Friday (market close)
  const { report: r2 } = normalize(calm(10, 100, S5, fri), S5, { now: fri + 3000 + 86400 });
  assert.equal(r2.stale, false);
});
test('candles: H4 built from H1 only for fully closed buckets; timeframes synchronised to one as-of time', () => {
  const h1 = calm(9, 100, 3600);
  const h4 = aggregate(h1, 3600, 14400);
  assert.equal(h4.length, 2);
  assert.equal(h4[0].t, T0); assert.equal(h4[0].o, h1[0].o); assert.equal(h4[0].c, h1[3].c);
  assert.equal(h4[0].h, Math.max(...h1.slice(0, 4).map((b) => b.h)));
  const m5 = calm(12), m1 = calm(65, 100, 60);                       // M1 runs 5 minutes past M5
  const s = synchronize({ M1: m1, M5: m5 }, { M1: 60, M5: 300 });
  // M5 is complete only up to T0+3600+299 (its next candle has not closed): M1 keeps closes up to T0+3840
  assert.equal(s.asOf, T0 + 3840);
  assert.equal(s.byTf.M1.length, 64); assert.equal(s.trimmed.M1, 1); assert.equal(s.trimmed.M5, 0);
  // a slow timeframe whose next candle is still forming does not hold the fast ones back
  const s2 = synchronize({ M5: calm(23), H1: calm(1, 100, 3600) }, { M5: 300, H1: 3600 });
  assert.equal(s2.asOf, T0 + 23 * 300); assert.equal(s2.trimmed.M5, 0);
  // a feed that stopped early does hold the others back (no feed may run ahead of a lagging one)
  const s3 = synchronize({ M5: calm(30), M15: calm(4, 100, 900) }, { M5: 300, M15: 900 });
  assert.equal(s3.asOf, T0 + 4 * 900 + 600); assert.equal(s3.trimmed.M5, 30 - 14);
});

// ---------------------------------------------------------------- time zones / sessions
test('time: London and New York sessions follow daylight saving; reported in Asia/Phnom_Penh', () => {
  const lw = time.sessionWindow(cfg.sessions.london, { y: 2026, m: 1, d: 15 }), ls = time.sessionWindow(cfg.sessions.london, { y: 2026, m: 7, d: 15 });
  assert.equal(time.label(lw.start), '2026-01-15 15:00 ICT');
  assert.equal(time.label(ls.start), '2026-07-15 14:00 ICT');
  const nw = time.sessionWindow(cfg.sessions.newYork, { y: 2026, m: 1, d: 15 }), ns = time.sessionWindow(cfg.sessions.newYork, { y: 2026, m: 7, d: 15 });
  assert.equal(time.label(nw.start), '2026-01-15 20:00 ICT');
  assert.equal(time.label(ns.start), '2026-07-15 19:00 ICT');
  const a = time.sessionWindow(cfg.sessions.asia, { y: 2026, m: 7, d: 15 });
  assert.equal(time.label(a.start), '2026-07-15 07:00 ICT'); assert.equal(a.end - a.start, 8 * 3600);
  // the DST switch day itself (US: 8 Mar 2026): 08:00 New York = 12:00 UTC
  assert.equal(time.ISO(time.sessionWindow(cfg.sessions.newYork, { y: 2026, m: 3, d: 8 }).start), '2026-03-08T12:00:00.000Z');
});
test('time: gold market hours and trading-day rollover (17:00 New York)', () => {
  assert.equal(time.goldClosed(Date.UTC(2026, 11, 5, 12) / 1000), true);      // Saturday
  assert.equal(time.goldClosed(Date.UTC(2026, 11, 2, 12) / 1000), false);     // Wednesday
  assert.equal(time.goldClosed(Date.UTC(2026, 11, 2, 22, 30) / 1000), true);  // 17:30 New York (winter): daily break
  const t = Date.UTC(2026, 11, 2, 23) / 1000;                                 // 18:00 NY Wed -> day started 17:00 NY Wed
  assert.equal(time.ISO(time.tradingDayStart(t, cfg.tradingDay)), '2026-12-02T22:00:00.000Z');
  assert.equal(time.ISO(time.tradingDayStart(t - 7200, cfg.tradingDay)), '2026-12-01T22:00:00.000Z');
});
test('liquidity: PDH / PDL and session highs / lows from complete windows only', () => {
  const c = walk(3 * 288, S5, 3, T0 - 2 * 86400 - 7200);          // ~3 days of synthetic M5 ending Monday
  const lv = referenceLevels(c, S5, cfg);
  const pdh = lv.find((l) => l.name === 'PDH');
  assert.ok(pdh, 'previous day available');
  const inDay = c.filter((b) => b.t >= pdh.from && b.t + S5 <= pdh.to);
  assert.equal(pdh.price, Math.max(...inDay.map((b) => b.h)));
  assert.equal(pdh.createdAt, pdh.to);
  assert.equal(lv.find((l) => l.name === 'PWH'), undefined, 'history does not cover the previous week: no PWH (never guessed)');
  for (const l of lv.filter((x) => x.forming)) assert.equal(l.createdAt, null);
});

// ---------------------------------------------------------------- look-ahead / repaint
const keyOf = (o) => JSON.stringify(o);
function creationView(r) {   // only what is fixed at creation time (status fields can legitimately change later)
  return {
    swings: [...r.swings.internal, ...r.swings.external].map((s) => keyOf([s.type, s.time, s.price, s.confirmedAt])),
    breaks: [...r.breaks.internal, ...r.breaks.external].map((b) => keyOf([b.scope, b.kind, b.direction, b.level, b.break_time])),
    disp: r.displacement.map((d) => keyOf([d.time, d.direction])),
    fvg: r.fair_value_gaps.map((g) => keyOf([g.type, g.created_at, g.upper, g.lower, g.displacement])),
    ob: r.order_blocks.map((o) => keyOf([o.direction, o.candle_time, o.top, o.bottom, o.created_at])),
    sweeps: r.sweeps.filter((s) => s.status === 'confirmed').map((s) => keyOf([s.liquidity_level.price, s.sweep_time, s.confirmation_timestamp])),
  };
}
test('no repaint / no look-ahead: appending candles never changes or adds anything already known', () => {
  const full = walk(1500, S5, 11);
  const loose = resolveConfig({ minCandles: { M5: 50 } });
  const F = creationView(analyzeTimeframe('M5', full, S5, loose));
  for (const n of [400, 777, 1200]) {
    const pre = full.slice(0, n), asOf = pre[n - 1].t + S5;
    const P = creationView(analyzeTimeframe('M5', pre, S5, loose));
    const fullR = analyzeTimeframe('M5', full, S5, loose);
    for (const k of Object.keys(P)) for (const x of P[k]) assert.ok(F[k].includes(x), `${k} known at ${n} must survive later candles: ${x}`);
    // everything the full run says was known by asOf must already be in the prefix run
    const known = creationView({
      swings: { internal: fullR.swings.internal.filter((s) => s.confirmedAt <= asOf), external: fullR.swings.external.filter((s) => s.confirmedAt <= asOf) },
      breaks: { internal: fullR.breaks.internal.filter((b) => b.confirmed_at <= asOf), external: fullR.breaks.external.filter((b) => b.confirmed_at <= asOf) },
      displacement: fullR.displacement.filter((d) => d.confirmed_at <= asOf),
      fair_value_gaps: fullR.fair_value_gaps.filter((g) => g.created_at <= asOf),
      order_blocks: fullR.order_blocks.filter((o) => o.created_at <= asOf),
      sweeps: fullR.sweeps.filter((s) => s.confirmation_timestamp && s.confirmation_timestamp <= asOf),
    });
    for (const k of Object.keys(known)) for (const x of known[k]) assert.ok(P[k].includes(x), `${k} known by ${asOf} must appear without future candles: ${x}`);
    assert.ok(P.swings.length > 10 && P.breaks.length > 3, 'fixture rich enough to test');
  }
});

// ---------------------------------------------------------------- engine output
test('engine: standard object, synchronised timeframes, no trading instructions', () => {
  const m1 = walk(6 * 1440, 60, 5);
  const now = m1[m1.length - 1].t + 60 + 20;
  const m5 = aggregate(m1, 60, 300), m15 = aggregate(m1, 60, 900), h1 = aggregate(m1, 60, 3600);
  const out = analyze({ candles: { M1: m1, M5: m5, M15: m15, H1: h1 }, now });
  for (const k of ['engine', 'symbol', 'timestamp', 'data_status', 'timeframes', 'market_structure', 'liquidity', 'displacement', 'fair_value_gaps', 'order_blocks', 'premium_discount', 'warnings', 'missing_data'])
    assert.ok(k in out, `missing key ${k}`);
  assert.equal(out.engine, 'AROM_GLEM_CORE');
  assert.deepEqual(Object.keys(out.timeframes).sort(), ['H1', 'H4', 'M1', 'M15', 'M5']);
  for (const k of ['trend', 'bos', 'mss', 'swings']) assert.ok(k in out.market_structure);
  for (const k of ['levels', 'equal_highs', 'equal_lows', 'sweeps']) assert.ok(k in out.liquidity);
  assert.ok(['VALID', 'DEGRADED', 'STALE', 'MARKET_CLOSED', 'INSUFFICIENT'].includes(out.data_status));
  assert.ok(out.timestamp.local.endsWith('ICT'));
  const txt = JSON.stringify(out);
  assert.ok(!/"(signal|entry|entry_price|stop_loss|take_profit|action|order)"\s*:/.test(txt), 'no trading instruction fields');
  // determinism: same closed candles -> same output
  assert.equal(JSON.stringify(analyze({ candles: { M1: m1, M5: m5, M15: m15, H1: h1 }, now })), txt);
});
test('engine: missing feeds give INSUFFICIENT with explicit missing_data, never fabricated values', () => {
  const out = analyze({ candles: {}, now: T0 });
  assert.equal(out.data_status, 'INSUFFICIENT');
  assert.ok(out.missing_data.some((m) => m.timeframe === 'M5'));
  assert.equal(out.timestamp, null);
  assert.deepEqual(out.fair_value_gaps, []); assert.deepEqual(out.liquidity.sweeps, []);
  assert.equal(out.timeframes.H1.last_price, null);
});
