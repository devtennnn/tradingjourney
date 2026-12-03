// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Phase 7: score, hard gates, decision, signal lifecycle
const test = require('node:test'), assert = require('node:assert/strict');
let A, S; test.before(async () => { A = await import('../../supabase/functions/_shared/intel/agents.mjs'); S = await import('../../supabase/functions/_shared/intel/score.mjs'); });
const FX = () => JSON.parse(JSON.stringify(require('./fixtures/snapshot-2026-12-03T1144Z.json')));
const run = (s, now = s.checked_at + 30, opt) => S.decide(s, A.orchestrate(s, now), now, opt);

// the real snapshot, edited into a textbook bullish A+ (every component present, every gate open)
function aplus() {
  const s = FX(), now = s.checked_at + 30, px = s.price, T = s.structure.timeframes;
  T.H4.trend = 'BULLISH'; T.H1.trend = 'BULLISH';
  s.smc.M15.liquidity.recent_sweeps.push({ tf: 'M15', kind: 'SWEEP', side: 'bullish', scope: 'external', price: px - 5, extreme: px - 7, t: now - 1800, detected_at: now - 900, evidence: 'low taken, closed back above', invalidation: { rule: 'close below', price: px - 7 } });
  T.M15.last_internal_break = { tf: 'M15', kind: 'MSS', dir: 'up', price: px - 2, scope: 'internal', t: now - 1800, detected_at: now - 900, evidence: 'M15 close above swing high, displacement 1.5 ATR' };
  s.smc.M15.zones.unshift({ tf: 'M15', kind: 'FVG', side: 'bullish', state: 'FRESH', bottom: px - 2, top: px + 1, t: now - 2700, detected_at: now - 1800, evidence: 'gap', invalidation: { rule: 'close below', price: px - 2 } });
  T.M15.dealing_range.zone = 'DISCOUNT';
  s.crt.H1_M5 = [{ kind: 'CRT', side: 'bullish', stage: 'CONFIRMED', ref_tf: 'H1', entry_tf: 'M5', sweep_t: now - 3600, detected_at: now - 600, range_low: px - 10, range_high: px + 30, range_mid: px + 10, evidence: 'H1 range swept below, reclaimed; M5 MSS up', plan: { entry: px, stop: px - 8, tp1: px + 10, tp2: px + 30, valid: true }, invalidation: { rule: 'close below', price: px - 7 } }];
  s.news.trade_allowed = true; s.news.state = 'CLEAR'; s.executable = true; s.status = 'OK'; s.issues = [];
  T.M15.indicators.volatility.regime = 'NORMAL';
  return s;
}

test('real snapshot (2026-12-03 11:44 UTC): WAIT, every point has evidence, no signal', () => {
  const d = run(FX());
  assert.equal(d.decision, 'WAIT'); assert.equal(d.signal, null);
  assert.equal(d.sides.BULLISH.score, 35); assert.equal(d.sides.BEARISH.score, 25);
  for (const side of Object.values(d.sides)) for (const c of Object.values(side.components)) assert.ok(c.evidence && c.pts <= c.max);
  assert.ok(d.gates.find((g) => g.code === 'EXECUTABLE_QUOTE' && !g.pass));
});

test('textbook A+ with every gate open: BUY, PENDING_RISK signal with a liquidity target at >= 2R', () => {
  const d = run(aplus());
  assert.equal(d.score, 100); assert.equal(d.grade, 'A_PLUS'); assert.equal(d.decision, 'BUY');
  assert.equal(d.signal.status, 'PENDING_RISK'); assert.equal(d.signal.source.kind, 'CRT');
  assert.ok(d.signal.rr >= 2); assert.ok(d.signal.stop < d.signal.entry && d.signal.tp > d.signal.entry);
  assert.match(d.signal.dedupe_key, /^XAUUSD\|BUY\|CRT\|/);
});

test('hard gates override a 100 score: news, quote, volatility, H1 opposed, no target', () => {
  let s = aplus(); s.news.trade_allowed = false; s.news.state = 'PRE_NEWS'; s.news.reason = 'pre news: USD CPI';
  let d = run(s); assert.equal(d.decision, 'WAIT'); assert.equal(d.signal.status, 'BLOCKED'); assert.match(d.reason, /NEWS_CLEAR|news/);
  s = aplus(); s.executable = false; s.status = 'DEGRADED';
  d = run(s); assert.equal(d.decision, 'WAIT'); assert.match(d.reason, /EXECUTABLE_QUOTE/); assert.equal(d.setup_decision, 'BUY');
  s = aplus(); s.structure.timeframes.M15.indicators.volatility.regime = 'EXTREME';
  d = run(s); assert.equal(d.decision, 'WAIT'); assert.match(d.reason, /VOLATILITY_OK/);
  s = aplus(); s.structure.timeframes.H1.trend = 'BEARISH';
  d = run(s); assert.equal(d.decision, 'WAIT'); assert.ok(d.gates.find((g) => g.code === 'HTF_NOT_OPPOSED' && !g.pass));
  s = aplus(); for (const tf of ['M15', 'H1']) s.smc[tf].liquidity.pools = []; s.structure.levels = [];
  d = run(s); assert.equal(d.decision, 'WAIT'); assert.match(d.reason, /PLAN_VALID.*no liquidity target/); assert.equal(d.signal, null);
});

test('SYSTEM_ERROR on a failed agent, WAIT on missing data or a closed market', () => {
  let s = aplus(); s.smc = { M15: { ok: true, setups: 5 } };
  assert.equal(run(s).decision, 'SYSTEM_ERROR');
  s = aplus(); assert.equal(run(s, s.checked_at + 900).decision, 'WAIT');
  s = aplus(); s.market_open = false; assert.equal(run(s).reason, 'market closed');
});

test('watchlist: 70-84 waits with a WATCHLIST signal', () => {
  const s = aplus(); s.crt.H1_M5 = [];            // -15 → 85 still A+; also drop the zone (-15) → 70
  s.smc.M15.zones.shift(); s.smc.H1.zones = [];   // the real H1 IFVG around price is also removed: poi 0
  // without the CRT plan the plan comes from an SMC setup: give one
  s.smc.M15.setups = [{ tf: 'M15', kind: 'SWEEP_MSS', side: 'bullish', t: s.checked_at - 900, detected_at: s.checked_at, confirmed: true, pd_ok: true, evidence: 'sweep then MSS', invalidation: { rule: 'close below', price: s.price - 7 } }];
  const d = run(s);
  assert.equal(d.grade, 'WATCHLIST'); assert.equal(d.decision, 'WAIT'); assert.equal(d.signal.status, 'WATCHLIST'); assert.equal(d.signal.source.kind, 'SWEEP_MSS');
});

test('signal lifecycle: stop → INVALIDATED, target → TARGET_PASSED, time → EXPIRED, closed stays closed', () => {
  const g = { side: 'BUY', stop: 100, tp: 120, valid_until: 1000, status: 'PENDING_RISK' };
  assert.equal(S.signalUpdate(g, 99.5, 10).status, 'INVALIDATED');
  assert.equal(S.signalUpdate(g, 121, 10).status, 'TARGET_PASSED');
  assert.equal(S.signalUpdate(g, 110, 1000).status, 'EXPIRED');
  assert.equal(S.signalUpdate(g, 110, 10), null);
  assert.equal(S.signalUpdate({ ...g, status: 'EXPIRED' }, 99, 10), null);
  assert.equal(S.signalUpdate({ side: 'SELL', stop: 120, tp: 100, valid_until: 1000, status: 'BLOCKED' }, 121, 10).status, 'INVALIDATED');
});
