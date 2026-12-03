// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Phase 6: agents + orchestrator (real snapshot fixture, 2026-12-03 11:44 UTC)
const test = require('node:test'), assert = require('node:assert/strict');
let A; test.before(async () => { A = await import('../../supabase/functions/_shared/intel/agents.mjs'); });
const S = () => JSON.parse(JSON.stringify(require('./fixtures/snapshot-2026-12-03T1144Z.json')));

test('real snapshot: every agent runs, disagreement is kept as it is', () => {
  const s = S(), a = A.orchestrate(s, s.checked_at + 30);
  assert.equal(a.status, 'COMPLETE');
  assert.equal(a.runs.length, 6);
  assert.deepEqual(a.agreement.BULLISH, ['structure']);
  assert.deepEqual(a.agreement.BEARISH, ['smc']);
  assert.equal(a.blocking.length, 0);
  const md = a.runs.find((u) => u.agent === 'market_data');
  assert.equal(md.status, 'DEGRADED'); assert.equal(md.output.executable, false);
  const smc = a.runs.find((u) => u.agent === 'smc').output;
  assert.match(smc.summary, /against premium \/ discount, not counted/);
  assert.equal(A.engineBias(a.agreement), 'NEUTRAL');
  // every finding level is a real number from the snapshot
  assert.ok(a.levels.includes(3744.56) && a.levels.includes(3725.63));
});

test('stale or missing snapshot: DATA_UNAVAILABLE, all agents SKIPPED, nothing invented', () => {
  const s = S();
  const a = A.orchestrate(s, s.checked_at + 600);
  assert.equal(a.status, 'DATA_UNAVAILABLE'); assert.ok(a.runs.every((u) => u.status === 'SKIPPED'));
  assert.equal(A.orchestrate(null, 1).status, 'DATA_UNAVAILABLE');
});

test('a crashing agent becomes ERROR, the others still run (PARTIAL)', () => {
  const s = S(); s.smc = { M15: { ok: true, setups: 5 } };   // setups not iterable → smc agent throws
  const a = A.orchestrate(s, s.checked_at + 30);
  assert.equal(a.status, 'PARTIAL');
  assert.equal(a.runs.find((u) => u.agent === 'smc').status, 'ERROR');
  assert.equal(a.runs.filter((u) => u.status !== 'ERROR').length, 5);
});

test('gates: news not allowed, closed market, missing news all block', () => {
  let s = S(); s.news.trade_allowed = false; s.news.state = 'PRE_NEWS'; s.news.reason = 'pre news: USD CPI';
  assert.deepEqual(A.orchestrate(s, s.checked_at + 30).blocking.map((b) => b.agent), ['news']);
  s = S(); s.market_open = false; assert.ok(A.orchestrate(s, s.checked_at + 30).blocking.some((b) => b.agent === 'market_data'));
  s = S(); delete s.news; assert.ok(A.orchestrate(s, s.checked_at + 30).blocking.some((b) => b.agent === 'news'));
});

test('reviewer schema: valid answer accepted, invented levels / order fields / bad enums rejected', () => {
  const s = S(), a = A.orchestrate(s, s.checked_at + 30);
  const good = JSON.stringify({ bias: 'NEUTRAL', agrees_with_engine: true, key_levels: [3744.56, 3697.52], conflicts: ['H4 bearish vs H1 bullish'], risks: ['extreme volatility'], summary: 'Mixed read.' });
  const v = A.validateReview('Here you go: ' + good, a.levels);
  assert.equal(v.ok, true); assert.deepEqual(v.value.key_levels, [3744.56, 3697.52]);
  const inv = A.validateReview(JSON.stringify({ bias: 'BULLISH', agrees_with_engine: false, key_levels: [3800], summary: 'x' }), a.levels);
  assert.equal(inv.ok, false); assert.match(inv.errors.join(), /invented level: 3800/);
  const ord = A.validateReview(JSON.stringify({ bias: 'BULLISH', agrees_with_engine: true, key_levels: [], summary: 'buy', entry: 3725, sl: 3700 }), a.levels);
  assert.equal(ord.ok, false); assert.match(ord.errors.join(), /order field not allowed: entry/);
  assert.equal(A.validateReview(JSON.stringify({ bias: 'STRONG BUY', agrees_with_engine: true, summary: 'x' }), a.levels).ok, false);
  assert.equal(A.validateReview('not json', a.levels).ok, false);
});

test('reviewer input carries only agent outputs (compact, no raw candles)', () => {
  const s = S(), a = A.orchestrate(s, s.checked_at + 30), x = A.reviewInput(a, s);
  assert.equal(x.agents.length, 6); assert.ok(JSON.stringify(x).length < 8000);
  assert.ok(x.agents.every((g) => g.findings.length <= 6));
});

test('llm chat: an answer cut at max_tokens is an ERROR with its cost kept, never parsed', async () => {
  const { chat } = await import('../../supabase/functions/_shared/intel/llm.mjs');
  const fake = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"bias":"NEU' }, finish_reason: 'length' }], usage: { prompt_tokens: 10, completion_tokens: 500, cost: 0.001 } }) });
  const r = await chat({ base: 'https://x', key: 'k', model: 'm', messages: [], max: 500, fetchFn: fake });
  assert.equal(r.ok, false); assert.match(r.error, /cut off/); assert.equal(r.cost, 0.001);
  const ok = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) });
  const g = await chat({ base: 'https://x', key: 'k', model: 'm', messages: [], fetchFn: ok });
  assert.equal(g.ok, true); assert.equal(g.cost, null);
});
