// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Layer A (market data validation)
const test = require('node:test'), assert = require('node:assert/strict');
let D; test.before(async () => { D = await import('../../supabase/functions/_shared/intel/data.mjs'); });

const WED = Date.UTC(2026, 11, 2, 10, 0) / 1000;           // Wed 2 Dec 2026 10:00 UTC (05:00 New York, market open)
function series(step, n, endOpen, px = 3650) {             // n closed bars, the last one opens at endOpen
  const out = []; for (let i = n - 1; i >= 0; i--) { const t = endOpen - i * step, o = px + Math.sin(t / 900) * 3;
    out.push({ t, o, h: o + 1.2, l: o - 1.1, c: o + 0.4, v: 10 }); } return out;
}

test('clean M1 series is ok and fresh', () => {
  const now = WED + 30, c = series(60, 300, WED - 60);
  const v = D.validateCandles(c, 60, now);
  assert.equal(v.ok, true); assert.equal(v.fresh, true); assert.equal(v.issues.length, 0);
});

test('invalid OHLC in recent bars is critical', () => {
  const c = series(60, 300, WED - 60); c[c.length - 3] = { ...c[c.length - 3], h: c[c.length - 3].l - 1 };
  const v = D.validateCandles(c, 60, WED + 30);
  assert.equal(v.ok, false); assert.equal(v.stats.invalid, 1);
});

test('duplicates and missing bars are reported; the closed-market hour is not a gap', () => {
  const c = series(60, 300, WED - 60); c.splice(100, 5); c.splice(200, 0, { ...c[199] });
  const v = D.validateCandles(c, 60, WED + 30);
  assert.equal(v.stats.missing, 5); assert.equal(v.stats.duplicate, 1); assert.equal(v.ok, true);
  // Wed 22:00-23:00 UTC = 17:00-18:00 New York (winter): daily break, no bars expected
  const brk = Date.UTC(2026, 11, 2, 22, 0) / 1000, h = series(3600, 30, brk - 3600).concat(series(3600, 5, brk + 3600 * 5));
  const v2 = D.validateCandles(h, 3600, brk + 3600 * 6 + 10);
  assert.equal(v2.stats.missing, 0);
});

test('stale feed is detected while open, not over the weekend', () => {
  const c = series(60, 300, WED - 600);
  assert.equal(D.validateCandles(c, 60, WED + 30).fresh, false);
  const fri = Date.UTC(2026, 11, 4, 21, 59) / 1000, sat = Date.UTC(2026, 11, 5, 12, 0) / 1000;   // Fri 16:59 NY last bar, Saturday now
  assert.equal(D.validateCandles(series(60, 300, fri), 60, sat).fresh, true);
});

test('aggregate H1 to H4 keeps only complete buckets with correct OHLC', () => {
  const h1 = [0, 1, 2, 3, 4].map((i) => ({ t: 14400 * 100 + i * 3600, o: 10 + i, h: 20 + i, l: 5 - i, c: 11 + i, v: 1 }));
  const h4 = D.aggregate(h1, 3600, 14400);
  assert.equal(h4.length, 1); assert.deepEqual(h4[0], { t: 14400 * 100, o: 10, h: 23, l: 2, c: 14, v: 4 });
});

test('quote checks: crossed, stale, wide spread', () => {
  assert.equal(D.validateQuote({ bid: 3651, ask: 3650, time: WED }, WED).ok, false);
  assert.equal(D.validateQuote({ bid: 3650, ask: 3650.3, time: WED - 120 }, WED).ok, false);
  const w = D.validateQuote({ bid: 3650, ask: 3652, time: WED }, WED);
  assert.equal(w.ok, true); assert.ok(w.issues.some((x) => x.code === 'WIDE_SPREAD'));
  assert.equal(D.validateQuote(null, WED).ok, false);
});

test('tick checks: duplicate and jump', () => {
  const a = { t: WED, bid: 3650, ask: 3650.3 };
  assert.deepEqual(D.checkTick(a, { ...a }).map((x) => x.code), ['DUPLICATE_TICK']);
  assert.deepEqual(D.checkTick(a, { t: WED + 2, bid: 3680, ask: 3680.3 }).map((x) => x.code), ['TICK_JUMP']);
  assert.deepEqual(D.checkTick(a, { t: WED + 2, bid: 3650.5, ask: 3650.8 }), []);
});

test('snapshot status: OK, DEGRADED without quote, DATA_UNAVAILABLE when stale, MARKET_CLOSED', () => {
  const now = WED + 30, feed = { M1: { source: 'x', candles: series(60, 300, WED - 60) }, M5: { source: 'x', candles: series(300, 300, WED - 300) },
    M15: { source: 'x', candles: series(900, 300, WED - 900) }, H1: { source: 'x', candles: series(3600, 300, WED - 3600) } };
  const px = feed.M1.candles.at(-1).c, quote = { bid: px - 0.15, ask: px + 0.15, time: now - 1, source: 'broker' };
  const ok = D.snapshot({ now, quote, feed });
  assert.equal(ok.status, 'OK'); assert.equal(ok.executable, true); assert.equal(ok.spread, 0.3); assert.ok(ok.timeframes.H4.count > 0);
  const noq = D.snapshot({ now, quote: null, feed });
  assert.equal(noq.status, 'DEGRADED'); assert.equal(noq.executable, false); assert.equal(noq.bid, null);
  const stale = D.snapshot({ now, quote, feed: { ...feed, M5: { source: 'x', candles: series(300, 300, WED - 3000) } } });
  assert.equal(stale.status, 'DATA_UNAVAILABLE'); assert.equal(stale.executable, false);
  const far = D.snapshot({ now, quote: { ...quote, bid: px * 1.01, ask: px * 1.01 + 0.3 }, feed });
  assert.ok(far.issues.some((x) => x.code === 'SOURCE_MISMATCH')); assert.equal(far.status, 'DEGRADED');
  const m1lag = D.snapshot({ now, quote, feed: { ...feed, M1: { source: 'x', candles: series(60, 300, WED - 120) } } });   // 1 bar late (CDN cache)
  assert.notEqual(m1lag.status, 'DATA_UNAVAILABLE');
  const m1old = D.snapshot({ now, quote, feed: { ...feed, M1: { source: 'x', candles: series(60, 300, WED - 240) } } });   // 3 bars late
  assert.equal(m1old.status, 'DATA_UNAVAILABLE');
  const sat = Date.UTC(2026, 11, 5, 12, 0) / 1000;
  assert.equal(D.snapshot({ now: sat, quote, feed }).status, 'MARKET_CLOSED');
});

test('sessions', () => {
  assert.equal(D.session(Date.UTC(2026, 11, 2, 2, 0) / 1000), 'ASIA');
  assert.equal(D.session(Date.UTC(2026, 11, 2, 9, 0) / 1000), 'LONDON');
  assert.equal(D.session(Date.UTC(2026, 11, 2, 13, 0) / 1000), 'LONDON_NY_OVERLAP');
  assert.equal(D.session(Date.UTC(2026, 11, 5, 13, 0) / 1000), 'CLOSED');
});
