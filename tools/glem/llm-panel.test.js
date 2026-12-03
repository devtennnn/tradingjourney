// AROM AI Panel helpers (supabase/functions/arom-llm/ctx.mjs): consensus rule, volume profile, order-flow proxy
'use strict';
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../../supabase/functions/arom-llm/ctx.mjs');
const S = (side, entry, sl, tp1, tp2 = null) => ({ side, entry, sl, tp1, tp2 });

test('panel: two models on the same side release a merged plan (median levels, most common timeframe)', async () => {
  const { consensus } = await load();
  const c = consensus([
    { name: 'Claude', ok: true, tf: 15, setup: S('BUY', 10, 9, 12), confidence: 60 },
    { name: 'ChatGPT', ok: true, tf: 15, setup: S('BUY', 10.4, 9.2, 12.6, 14), confidence: 70 },
    { name: 'Gemini', ok: true, tf: 5, setup: null, confidence: 30 },
    { name: 'Grok', ok: false },
  ], 2);
  assert.equal(c.side, 'BUY'); assert.equal(c.agree, 2); assert.equal(c.tf, 15); assert.equal(c.answered, 3);
  assert.deepEqual([c.plan.entry, c.plan.sl, c.plan.tp1, c.plan.tp2], [10.2, 9.1, 12.3, 14]);
  assert.equal(c.confidence, 65); assert.deepEqual(c.voters, ['Claude', 'ChatGPT']);
});
test('panel: one vote, or a 2 v 2 split, gives no signal', async () => {
  const { consensus } = await load();
  assert.equal(consensus([{ name: 'a', ok: true, tf: 15, setup: S('SELL', 10, 11, 8) }, { name: 'b', ok: true, setup: null }], 2).side, null);
  const sp = consensus([{ name: 'a', ok: true, tf: 15, setup: S('SELL', 10, 11, 8) }, { name: 'b', ok: true, tf: 15, setup: S('SELL', 10, 11, 8) },
    { name: 'c', ok: true, tf: 15, setup: S('BUY', 10, 9, 12) }, { name: 'd', ok: true, tf: 15, setup: S('BUY', 10, 9, 12) }], 2);
  assert.equal(sp.side, null); assert.equal(sp.reason, 'split');
});
test('volume profile: POC at the most traded price, value area around it', async () => {
  const { volumeProfile } = await load();
  const m = []; for (let i = 0; i < 40; i++) m.push({ t: i, o: 100, h: 101, l: 99, c: 100, v: 10 });
  m.push({ t: 41, o: 100, h: 110, l: 100, c: 110, v: 1 });
  const vp = volumeProfile(m, 1, 2);
  assert.equal(vp.basis, 'tick volume'); assert.ok(vp.poc >= 99 && vp.poc <= 101); assert.ok(vp.val <= vp.poc && vp.vah >= vp.poc && vp.vah <= 102);
  assert.equal(volumeProfile(m.map((b) => ({ ...b, v: 0 })), 1, 2).basis, 'time at price');
});
test('order-flow proxy: closes at the highs give a positive delta, no volume gives null', async () => {
  const { flowProxy } = await load();
  const m = []; for (let i = 0; i < 60; i++) m.push({ t: i, o: 100 + i, h: 101 + i, l: 99.5 + i, c: 101 + i, v: 5 });
  const f = flowProxy(m, 24); assert.ok(f.delta_bias > 0.5); assert.equal(f.divergence, null);
  assert.equal(flowProxy(m.map((b) => ({ ...b, v: 0 })), 24), null);
});
