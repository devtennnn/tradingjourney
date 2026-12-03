// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Layer C: ICT / SMC zones, liquidity, setups, CRT
const test = require('node:test'), assert = require('node:assert/strict');
let Z, K; test.before(async () => {
  Z = await import('../../supabase/functions/_shared/intel/smc.mjs');
  K = await import('../../supabase/functions/_shared/intel/crt.mjs');
});
const T0 = Date.UTC(2026, 11, 1, 1, 0) / 1000;
const flat = (n, px = 100, step = 900, t0 = T0) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * step, o: px, h: px + 1, l: px - 1, c: px }));
const add = (m, b, step = 900) => { m.push({ t: m.at(-1).t + step, ...b }); return m; };

test('bullish FVG: detected after bar 3, tested, then closed through becomes a bearish IFVG', () => {
  const m = flat(40);
  add(m, { o: 100, h: 104, l: 99.8, c: 104 }); add(m, { o: 104, h: 106, l: 103, c: 105.5 });   // bar1 high 101 (flat), bar3 low 103 -> gap 2
  add(m, { o: 105.5, h: 106, l: 104.5, c: 105 });
  let zs = Z.zones(m), f = zs.find((z) => z.kind === 'FVG' && z.side === 'bullish');
  assert.ok(f); assert.equal(f.bottom, 101); assert.equal(f.top, 103); assert.equal(f.state, 'FRESH');
  add(m, { o: 105, h: 105, l: 102.5, c: 104 });
  f = Z.zones(m).find((z) => z.kind === 'FVG' && z.side === 'bullish'); assert.equal(f.state, 'TESTED');
  add(m, { o: 104, h: 104, l: 99, c: 100 });
  zs = Z.zones(m); f = zs.find((z) => z.kind === 'FVG' && z.side === 'bullish');
  assert.equal(f.state, 'INVALIDATED'); assert.equal(f.invalidation.rule, 'close below');
  assert.ok(zs.some((z) => z.kind === 'IFVG' && z.side === 'bearish' && z.top === 103));
});

test('bullish order block, then a breaker when it is closed through', () => {
  const m = flat(40);
  add(m, { o: 100.5, h: 100.8, l: 98.5, c: 99 });           // last bearish candle
  add(m, { o: 99, h: 104.5, l: 99, c: 104 });              // displacement: closes above the 10-bar high (101) by >= 1.5 ATR from the OB low
  let ob = Z.zones(m).find((z) => z.kind === 'ORDER_BLOCK' && z.side === 'bullish');
  assert.ok(ob); assert.equal(ob.bottom, 98.5); assert.equal(ob.top, 100.8);
  add(m, { o: 104, h: 104, l: 97, c: 97.5 });
  const zs = Z.zones(m);
  assert.equal(zs.find((z) => z.kind === 'ORDER_BLOCK').state, 'INVALIDATED');
  assert.ok(zs.some((z) => z.kind === 'BREAKER' && z.side === 'bearish'));
});

test('liquidity: equal highs, and a sweep that closes back is a SWEEP / STOP_HUNT', () => {
  const m = flat(30);
  for (const h of [105, 100, 100, 105.05, 100, 100]) add(m, { o: 100, h, l: 99, c: 100 });
  for (let i = 0; i < 4; i++) add(m, { o: 100, h: 101, l: 99, c: 100 });
  let L = Z.liquidity(m);
  assert.ok(L.equal.some((e) => e.kind === 'EQH' && Math.abs(e.price - 105.03) < 0.05));
  add(m, { o: 100, h: 106.5, l: 99.5, c: 101 });           // wick 1.45 above, close back below
  L = Z.liquidity(m);
  const s = L.sweeps.at(-1);
  assert.equal(s.side, 'bearish'); assert.equal(s.kind, 'STOP_HUNT'); assert.equal(s.invalidation.price, 106.5);
});

test('turtle soup on the last bar', () => {
  const m = flat(40); add(m, { o: 100, h: 100.5, l: 97.5, c: 99.6 });
  assert.ok(Z.setups(m).some((s) => s.kind === 'TURTLE_SOUP' && s.side === 'bullish'));
});

test('smcRead returns live zones only, without internal indexes', () => {
  const m = flat(70); add(m, { o: 100, h: 104, l: 99.8, c: 104 }); add(m, { o: 104, h: 106, l: 103, c: 105.5 }); add(m, { o: 105.5, h: 106, l: 104.5, c: 105 });
  const r = Z.smcRead(m);
  assert.equal(r.ok, true); assert.ok(r.zones.length > 0); assert.equal('_known_i' in r.zones[0], false);
});

// ---------- CRT ----------
function crtRef() {   // H1: flat 104-106, reference candle 100-110, sweep above to 110.6 and close back inside at 108
  const H = 3600, m = flat(30, 105, H);
  add(m, { o: 101, h: 110, l: 100, c: 109 }, H);
  add(m, { o: 109, h: 110.6, l: 107, c: 108 }, H);
  return m;
}
test('CRT without confirmation: sweep + reclaim gives a CONFIRMED plan to the range mid / low', () => {
  const ref = crtRef(); add(ref, { o: 108, h: 108.5, l: 106.5, c: 107 }, 3600);
  const f = K.crt(ref, null, { requireConfirm: false }).find((x) => x.ref_t === ref[30].t);
  assert.ok(f); assert.equal(f.side, 'bearish'); assert.equal(f.stage, 'CONFIRMED');
  assert.equal(f.range_mid, 105); assert.equal(f.plan.tp1, 105); assert.equal(f.plan.tp2, 100);
  assert.ok(f.plan.stop > 110.6); assert.equal(f.invalidation.rule, 'close above'); assert.equal(f.plan.valid, true);
});
test('CRT stages: expansion, completion, invalidation, and a breakout is not a CRT', () => {
  let ref = crtRef(); add(ref, { o: 108, h: 108, l: 104.5, c: 105 }, 3600);
  assert.equal(K.crt(ref, null, { requireConfirm: false }).find((x) => x.ref_t === ref[30].t).stage, 'EXPANSION');
  add(ref, { o: 105, h: 105, l: 99.5, c: 100 }, 3600);
  assert.equal(K.crt(ref, null, { requireConfirm: false }).find((x) => x.ref_t === ref[30].t).stage, 'COMPLETED');
  ref = crtRef(); add(ref, { o: 108, h: 111.5, l: 108, c: 111 }, 3600);
  assert.equal(K.crt(ref, null, { requireConfirm: false }).find((x) => x.ref_t === ref[30].t).stage, 'INVALIDATED');
  const brk = flat(30, 105, 3600); add(brk, { o: 101, h: 110, l: 100, c: 109 }, 3600); add(brk, { o: 109, h: 113, l: 108.5, c: 112.5 }, 3600);
  assert.equal(K.crt(brk, null, { requireConfirm: false }).find((x) => x.ref_t === brk[30].t), undefined);
});
test('CRT with confirmation waits for an entry-timeframe structure break', () => {
  const ref = crtRef(); add(ref, { o: 108, h: 108.5, l: 106.5, c: 107 }, 3600);
  const quiet = flat(80, 108, 300, ref[31].t);                // M5 with no structure break
  const f = K.crt(ref, quiet, {}).find((x) => x.ref_t === ref[30].t);
  assert.equal(f.stage, 'RECLAIMED'); assert.equal(f.confirmed, false);
});
