// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Phase 10: performance metrics and walk-forward selection
const test = require('node:test'), assert = require('node:assert/strict');
let M; test.before(async () => { M = await import('../../supabase/functions/_shared/intel/performance.mjs'); });
const T = Date.UTC(2026, 9, 1) / 1000;
const tr = (r, i, o = {}) => ({ status: 'CLOSED', r_multiple: r, pnl: r * 50, closed_at: T + i * 86400, side: 'BUY', source: 'CRT H1', close_reason: r > 0 ? 'TARGET' : 'STOP', ...o });

test('metrics: win rate, expectancy, profit factor, drawdown, streak, sample note', () => {
  const m = M.metrics([tr(3, 0), tr(-1, 1), tr(-1, 2), tr(-1, 3), tr(2, 4), tr(0, 5, { close_reason: 'BREAKEVEN' })], { startBalance: 10000 });
  assert.equal(m.trades, 6); assert.equal(m.wins, 2); assert.equal(m.win_rate, 33.33);
  assert.equal(m.expectancy_r, 0.33); assert.equal(m.total_r, 2); assert.equal(m.profit_factor, 1.67);
  assert.equal(m.max_drawdown_r, 3); assert.equal(m.max_drawdown_money, 150); assert.equal(m.max_drawdown_pct, 1.5);
  assert.equal(m.longest_losing_streak, 3); assert.match(m.sample_note, /no conclusion/);
  assert.deepEqual(m.exits, { TARGET: 2, STOP: 3, BREAKEVEN: 1 });
  assert.equal(m.by_month['2026-10'].trades, 6);
  assert.equal(M.metrics([]).trades, 0); assert.equal(M.metrics([{ status: 'OPEN' }]).trades, 0);
});

test('wilson interval is wide for small samples', () => {
  const [lo, hi] = M.wilson(6, 10);
  assert.ok(lo < 35 && hi > 80);
  const [lo2, hi2] = M.wilson(600, 1000);
  assert.ok(hi2 - lo2 < 7);
});

test('walk-forward: picks by earlier folds only; falls back to default without enough trades', () => {
  const good = (n, i) => Array.from({ length: n }, (_, j) => tr(j % 2 ? 2 : -1, i * 30 + j));
  const bad = (n, i) => Array.from({ length: n }, (_, j) => tr(-1, i * 30 + j));
  const folds = { def: [bad(12, 0), good(4, 1), good(4, 2)], alt: [good(12, 0), bad(4, 1), bad(4, 2)] };
  const w = M.walkForward(folds, 'def', 10);
  assert.equal(w.steps[0].chosen, 'alt');              // alt was better in fold 0 …
  assert.equal(w.steps[0].test_expectancy_r, -1);      // … and lost out of sample: exactly what walk-forward is meant to show
  assert.equal(w.out_of_sample.trades, 8);
  const thin = M.walkForward({ def: [good(3, 0), good(3, 1)], alt: [good(3, 0), good(3, 1)] }, 'def', 10);
  assert.equal(thin.steps[0].chosen, 'def'); assert.match(thin.steps[0].why, /default/);
});
