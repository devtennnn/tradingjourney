// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Layer B (quant) + Layer C (market structure)
const test = require('node:test'), assert = require('node:assert/strict');
let Q, S, C; test.before(async () => {
  Q = await import('../../supabase/functions/_shared/intel/quant.mjs');
  S = await import('../../supabase/functions/_shared/intel/structure.mjs');
  C = await import('../../supabase/functions/arom-llm/ctx.mjs');
});
const T0 = Date.UTC(2026, 11, 1, 0, 0) / 1000;   // Tue 1 Dec 2026 00:00 UTC
// bars that walk through the given turning points, `per` bars per leg
function path(points, per = 6, step = 900, t0 = T0) {
  const m = []; let t = t0;
  for (let k = 1; k < points.length; k++) for (let j = 1; j <= per; j++) {
    const o = points[k - 1] + (points[k] - points[k - 1]) * (j - 1) / per, c = points[k - 1] + (points[k] - points[k - 1]) * j / per;
    m.push({ t, o, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, c }); t += step;
  }
  return m;
}
function walk(n, seed = 7, step = 900) { let x = seed, p = 3650; const m = [];
  for (let i = 0; i < n; i++) { x = (x * 16807) % 2147483647; const d = ((x / 2147483647) - 0.5) * 6, o = p, c = p + d; p = c;
    m.push({ t: T0 + i * step, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c }); } return m; }

test('RSI series ends on the same value as the existing context RSI; MACD is zero on a flat series', () => {
  const c = walk(300).map((b) => b.c);
  assert.ok(Math.abs(Q.rsiSeries(c, 14).at(-1) - C.rsi(c, 14)) < 1e-9);
  const M = Q.macd(new Array(100).fill(5));
  assert.equal(M.hist.at(-1), 0);
});

test('candle patterns: engulfing, pin bar, rejection, displacement', () => {
  const A = new Array(5).fill(2);
  const eng = [{ t: 1, o: 10, h: 10.5, l: 8.8, c: 9 }, { t: 2, o: 8.9, h: 11.2, l: 8.7, c: 11 }];
  assert.ok(Q.patterns(eng, 1, A).some((x) => x.kind === 'ENGULFING' && x.side === 'bullish'));
  const pin = [{ t: 1, o: 10, h: 10.1, l: 9.9, c: 10 }, { t: 2, o: 10, h: 10.1, l: 7, c: 10.05 }];
  assert.ok(Q.patterns(pin, 1, A).some((x) => x.kind === 'PIN_BAR' && x.side === 'bullish'));
  const rej = [{ t: 1, o: 10, h: 10.1, l: 9.9, c: 10 }, { t: 2, o: 9.5, h: 10.4, l: 8, c: 10.3 }];
  assert.ok(Q.patterns(rej, 1, A).some((x) => x.kind === 'REJECTION' && x.side === 'bullish'));
  const disp = [{ t: 1, o: 10, h: 10.1, l: 9.9, c: 10 }, { t: 2, o: 10, h: 14.2, l: 9.9, c: 14 }];
  assert.ok(Q.patterns(disp, 1, A).some((x) => x.kind === 'DISPLACEMENT' && x.side === 'bullish'));
  const tiny = [{ t: 1, o: 10, h: 10.1, l: 9.9, c: 10 }, { t: 2, o: 10, h: 10.05, l: 9.6, c: 10.04 }];   // 0.45 range vs ATR 2
  assert.deepEqual(Q.patterns(tiny, 1, A), []);
});

test('fibonacci retracement levels', () => {
  assert.deepEqual(Q.fibonacci(100, 200, 'up').map((x) => x.price), [161.8, 150, 138.2, 129.5, 121.4]);
  assert.deepEqual(Q.fibonacci(100, 200, 'down').map((x) => x.price), [138.2, 150, 161.8, 170.5, 178.6]);
});

test('pivots are only known after k bars close (no look-ahead)', () => {
  const m = path([100, 110, 100]), pv = S.pivots(m, 2), top = pv.find((p) => p.type === 'H');
  assert.ok(top); assert.equal(top.detected_at, m[top.i + 2].t + 900);
});

test('uptrend gives HH / HL and BOS up; a displacement drop through the last higher low is an MSS down', () => {
  const pts = [3600, 3620, 3610, 3635, 3625, 3650, 3640, 3665, 3655];
  const m = path(pts, 6), A = C.atrA(m, 14);
  const sw = S.labelSwings(S.pivots(m, 2));
  assert.ok(sw.some((p) => p.label === 'HH')); assert.ok(sw.some((p) => p.label === 'HL'));
  const up = S.breaks(m, sw, A);
  assert.ok(up.length >= 2 && up.every((b) => b.kind === 'BOS' && b.dir === 'up'));
  // one big bearish bar closes far below the last higher low (3640)
  const t = m.at(-1).t + 900, last = m.at(-1).c;
  m.push({ t, o: last, h: last + 0.2, l: 3615, c: 3616 });
  const b2 = S.breaks(m, S.labelSwings(S.pivots(m, 2)), C.atrA(m, 14)), x = b2.at(-1);
  assert.equal(x.dir, 'down'); assert.equal(x.kind, 'MSS'); assert.equal(x.confirmed, true);
  assert.equal(x.detected_at, t + 900); assert.equal(x.invalidation.rule, 'close above');
  assert.ok(x.evidence.includes('displacement'));
});

test('analyzeTF and dealing range on a trend', () => {
  const m = path([3600, 3620, 3610, 3635, 3625, 3650, 3640, 3665, 3655, 3680, 3670, 3695, 3688], 8);
  const a = S.analyzeTF(m);
  assert.equal(a.ok, true); assert.equal(a.tf, 'M15'); assert.equal(a.internal_trend, 'BULLISH');
  assert.ok(['PREMIUM', 'DISCOUNT', 'EQUILIBRIUM'].includes(a.dealing_range.zone));
  assert.ok(a.indicators.rsi14 > 50); assert.equal(a.indicators.trend !== undefined, true);
  assert.equal(S.analyzeTF(m.slice(0, 30)).ok, false);
});

test('reference levels: previous day high/low and sweep flag', () => {
  // trading day starts 18:00 New York = 23:00 UTC (winter). Day A: Tue 23:00 -> Wed 23:00 UTC.
  const step = 3600, m = [], a0 = Date.UTC(2026, 11, 1, 23) / 1000;
  for (let i = 0; i < 24; i++) m.push({ t: a0 + i * step, o: 3650, h: i === 5 ? 3670 : 3655, l: i === 9 ? 3630 : 3645, c: 3650 });
  for (let i = 24; i < 30; i++) m.push({ t: a0 + i * step, o: 3650, h: i === 28 ? 3672 : 3656, l: 3644, c: 3650 });
  const lv = S.referenceLevels(m, m.at(-1).t), pdh = lv.find((x) => x.kind === 'PDH'), pdl = lv.find((x) => x.kind === 'PDL');
  assert.equal(pdh.price, 3670); assert.equal(pdh.swept, true);
  assert.equal(pdl.price, 3630); assert.equal(pdl.swept, false);
});

test('volatility regime', () => {
  const A = Array.from({ length: 100 }, (_, i) => 1 + i * 0.01); A.push(5);
  assert.equal(Q.volatilityRegime(A).regime, 'EXTREME');
  assert.equal(Q.volatilityRegime([1, 2]).regime, 'UNKNOWN');
});
