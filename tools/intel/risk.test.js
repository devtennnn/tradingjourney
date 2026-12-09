// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Phase 8: risk engine
const test = require('node:test'), assert = require('node:assert/strict');
let R; test.before(async () => { R = await import('../../supabase/functions/_shared/intel/risk.mjs'); });
const NOW = 1796300000;
// a typical XAUUSD CFD contract (values of the kind MetaApi returns; the test does not claim any broker uses exactly these)
const spec = () => ({ tickSize: 0.01, contractSize: 100, minVolume: 0.01, maxVolume: 50, volumeStep: 0.01, stopsLevel: 0, point: 0.01, fetchedAt: NOW - 3600 });
const quote = (bid = 4200.0, ask = 4200.3) => ({ bid, ask, lossTickValue: 1, time: NOW - 2 });
const account = () => ({ balance: 10000, equity: 10000, freeMargin: 10000, leverage: 100, currency: 'USD', source: 'paper' });
const state = () => ({ openPositions: 0, openKeys: [], realizedToday: 0, consecutiveLosses: 0, lastLossAt: null });
const signal = (o = {}) => ({ side: 'BUY', status: 'PENDING_RISK', stop: 4190.3, tp: 4230.3, valid_until: NOW + 3600, dedupe_key: 'XAUUSD|BUY|CRT|H1|1', ...o });
const run = (o = {}) => R.assess({ signal: signal(o.signal), account: o.account === undefined ? account() : o.account, spec: o.spec === undefined ? spec() : o.spec,
  quote: o.quote === undefined ? quote() : o.quote, state: o.state === undefined ? state() : o.state, config: o.config || {}, now: NOW });
const failed = (x) => x.failed.slice().sort();

test('approved: 0.5% of 10 000 over a 10.00 stop with tick value 1 → 0.05 lots, risk 50', () => {
  const x = run();
  assert.equal(x.status, 'APPROVED', JSON.stringify(x.checks.filter((c) => !c.pass)));
  assert.equal(x.exec.entry, 4200.3);                     // BUY fills at the ask
  assert.equal(x.exec.risk, 10);
  assert.equal(x.size.lots, 0.05); assert.equal(x.size.risk_amount, 50); assert.equal(x.size.risk_pct, 0.5);
  assert.equal(x.size.margin, 210.02);                    // 0.05 × 100 × 4200.3 / 100
  assert.equal(x.exec.rr, 3);
});

test('no broker data → rejected, never sized from guesses', () => {
  const x = run({ spec: null, quote: null });
  assert.equal(x.status, 'REJECTED');
  for (const c of ['SPECS', 'QUOTE', 'SIZE', 'MARGIN', 'RR_AFTER_SPREAD']) assert.ok(x.failed.includes(c), c);
  assert.equal(x.size, null);
  assert.match(x.checks.find((c) => c.code === 'SIZE').detail, /not evaluated/);
  assert.equal(run({ quote: { ...quote(), lossTickValue: null } }).failed.includes('QUOTE'), true);
  assert.equal(run({ quote: { ...quote(), time: NOW - 600 } }).failed.includes('QUOTE'), true);
  assert.equal(run({ spec: { ...spec(), fetchedAt: NOW - 3 * 86400 } }).failed.includes('SPECS'), true);
  assert.equal(run({ spec: { ...spec(), volumeStep: 0 } }).failed.includes('SPECS'), true);
  assert.equal(run({ account: { ...account(), currency: 'EUR' } }).failed.includes('ACCOUNT_DATA'), true);
  assert.equal(run({ state: null }).failed.includes('STATE'), true);
});

test('spread is part of the reward : risk; a SELL fills at the bid', () => {
  // stop 10.3 above the ask entry... SELL: entry = bid 4200.0, stop 4210 → risk 10; tp 4180 → reward 20 → RR 2.0
  const ok = run({ signal: { side: 'SELL', stop: 4210, tp: 4180 } });
  assert.equal(ok.exec.entry, 4200); assert.equal(ok.exec.rr, 2); assert.equal(ok.status, 'APPROVED');
  // a wide spread pushes the BUY entry up: risk 10 → 12, reward 30 → 28, RR 2.33; the spread check also fails (2.3 / 12 = 19% passes; widen more)
  const wide = run({ quote: quote(4198.0, 4203.0) });                 // spread 5.0 on a 13.0 stop = 38 %
  assert.ok(wide.failed.includes('SPREAD'));
  const thin = run({ signal: { tp: 4215.3 } });                       // reward 15 / risk 10 = 1.5
  assert.deepEqual(failed(thin), ['RR_AFTER_SPREAD']);
});

test('limits: kill switch, mode, one position, duplicate, daily loss, losing streak, margin', () => {
  assert.deepEqual(failed(run({ config: { killSwitch: true } })), ['KILL_SWITCH']);
  assert.deepEqual(failed(run({ config: { mode: 'SIGNAL_ONLY' } })), ['MODE']);
  assert.deepEqual(failed(run({ config: { mode: 'LIVE_TRADING' } })), ['MODE']);
  assert.deepEqual(failed(run({ state: { ...state(), openPositions: 1, openKeys: ['other'] } })), ['OPEN_POSITIONS']);
  assert.deepEqual(failed(run({ state: { ...state(), openPositions: 1, openKeys: ['XAUUSD|BUY|CRT|H1|1'] } })), ['DUPLICATE', 'OPEN_POSITIONS']);
  assert.deepEqual(failed(run({ state: { ...state(), realizedToday: -160 } })), ['DAILY_LOSS']);   // 160 + 50 > 200
  assert.equal(run({ state: { ...state(), realizedToday: -150 } }).status, 'APPROVED');           // 150 + 50 = 200
  assert.deepEqual(failed(run({ state: { ...state(), consecutiveLosses: 3, lastLossAt: NOW - 3600 } })), ['CONSECUTIVE_LOSSES']);
  assert.equal(run({ state: { ...state(), consecutiveLosses: 3, lastLossAt: NOW - 25 * 3600 } }).status, 'APPROVED');
  assert.deepEqual(failed(run({ account: { ...account(), leverage: 2 } })), ['MARGIN']);
  assert.deepEqual(failed(run({ account: { ...account(), leverage: null } })), ['MARGIN']);
});

test('signal state: expired, not pending, price beyond the stop', () => {
  assert.ok(run({ signal: { valid_until: NOW - 1 } }).failed.includes('SIGNAL'));
  assert.ok(run({ signal: { status: 'WATCHLIST' } }).failed.includes('SIGNAL'));
  const gone = run({ quote: quote(4189.0, 4189.3) });
  assert.ok(gone.failed.includes('PRICE_IN_RANGE'));
});

test('sizing: volume step flooring, minimum volume within 1 %, maximum volume cap', () => {
  assert.equal(R.floorStep(0.0799999, 0.01), 0.07);
  assert.equal(R.floorStep(0.07, 0.01), 0.07);
  assert.equal(R.floorStep(1.25, 0.1), 1.2);
  // 0.5 % of 1 000 = 5 over a 10.00 stop (loss per lot 1000) → 0.005 → below 0.01; 0.01 risks 10 = 1 % → allowed
  const small = run({ account: { ...account(), balance: 1000, equity: 1000, freeMargin: 1000, leverage: 500 } });
  assert.equal(small.status, 'APPROVED'); assert.equal(small.size.lots, 0.01); assert.match(small.size.note, /minimum volume/);
  const tiny = run({ account: { ...account(), balance: 500, equity: 500, freeMargin: 500, leverage: 500 } });
  assert.deepEqual(failed(tiny), ['DAILY_LOSS', 'MARGIN', 'SIZE']);   // later checks need a size: reported as not evaluated
  const capped = R.positionSize({ balance: 2e7, riskPct: 0.5, maxRiskPct: 1, riskDist: 10, spec: spec(), lossTickValue: 1 });
  assert.equal(capped.lots, 50); assert.match(capped.note, /maximum volume/);
  const withFee = R.positionSize({ balance: 10000, riskPct: 0.5, maxRiskPct: 1, riskDist: 10, spec: spec(), lossTickValue: 1, commissionPerLot: 7 });
  assert.equal(withFee.lots, 0.04);   // 50 / 1007
});

test('config is clamped to the master limits; trade state from rows', () => {
  const c = R.riskConfig({ intel_risk_pct: '5', intel_daily_loss_pct: '10', intel_max_positions: '3', intel_min_rr: '1', intel_kill_switch: 'ON', intel_trading_mode: 'bogus' });
  assert.equal(c.riskPct, 1); assert.equal(c.dailyLossPct, 2); assert.equal(c.maxPositions, 1); assert.equal(c.minRR, 2);
  assert.equal(c.killSwitch, true); assert.equal(c.mode, 'PAPER_TRADING');
  const day = NOW - (NOW % 86400);
  const s = R.tradeState([
    { status: 'CLOSED', pnl: 40, closed_at: day - 7200 },
    { status: 'CLOSED', pnl: -30, closed_at: day - 3600 },
    { status: 'CLOSED', pnl: -20, closed_at: day + 60 },
    { status: 'OPEN', dedupe_key: 'k1' },
  ], NOW);
  assert.equal(s.openPositions, 1); assert.deepEqual(s.openKeys, ['k1']);
  assert.equal(s.realizedToday, -20); assert.equal(s.realizedTotal, -10);
  assert.equal(s.consecutiveLosses, 2); assert.equal(s.lastLossAt, day + 60);
});

test('paper spec comes only from owner settings; SiftingIO quote needs bid, ask, time and no stale serve', () => {
  const empty = R.paperSpec({}, NOW);
  assert.equal(empty.spec.contractSize, null); assert.equal(empty.tickValue, null); assert.equal(empty.leverage, null);
  const x = R.assess({ signal: signal(), account: account(), spec: empty.spec, quote: quote(), state: state(), config: {}, now: NOW });
  assert.ok(x.failed.includes('SPECS'));
  const c = { intel_contract_size: '100', intel_tick_size: '0.01', intel_volume_min: '0.01', intel_volume_max: '50', intel_volume_step: '0.01', intel_leverage: '100' };
  const p = R.paperSpec(c, NOW);
  assert.equal(p.tickValue, 1); assert.equal(p.leverage, 100); assert.equal(p.spec.source, 'owner settings');
  const iso = new Date((NOW - 3) * 1000).toISOString();
  const ok = R.quoteFromMarket({ ok: true, quote: { bid: 4200, ask: 4200.3, timestamp: iso, source: 'siftingio' }, meta: { served_stale: false } }, p.tickValue);
  assert.equal(ok.quote.lossTickValue, 1); assert.equal(ok.quote.time, NOW - 3);
  const y = R.assess({ signal: signal(), account: account(), spec: p.spec, quote: ok.quote, state: state(), config: {}, now: NOW });
  assert.equal(y.status, 'APPROVED'); assert.equal(y.size.lots, 0.05);
  assert.match(R.quoteFromMarket({ ok: true, quote: { price: 4200, bid: null, ask: null, timestamp: iso } }, 1).error, /no bid/);
  assert.match(R.quoteFromMarket({ ok: true, quote: { bid: 1, ask: 2, timestamp: iso }, meta: { served_stale: true, reason: 'rate_limited' } }, 1).error, /stale/);
  assert.match(R.quoteFromMarket({ error: '502 rate_limited' }, 1).error, /market-data/);
});

// AI Desk v2 · SIGNAL_ONLY: no contract specs, account or lot size involved
const sigRun = (o = {}) => R.assessSignal({ signal: signal(o.signal), quote: o.quote === undefined ? quote() : o.quote,
  state: o.state === undefined ? { activeKeys: [], openSignals: 0 } : o.state, config: { mode: 'SIGNAL_ONLY', ...(o.config || {}) }, now: NOW });

test('SIGNAL_ONLY: approved without specs, account or lot size', () => {
  const x = sigRun({ quote: { bid: 4200.0, ask: 4200.3, time: NOW - 2 } });   // no lossTickValue needed
  assert.equal(x.status, 'APPROVED', JSON.stringify(x.checks.filter((c) => !c.pass)));
  assert.equal(x.size, null); assert.equal(x.mode, 'SIGNAL_ONLY');
  assert.equal(x.exec.entry, 4200.3); assert.equal(x.exec.rr, 3);
  for (const c of ['SPECS', 'SIZE', 'MARGIN', 'DAILY_LOSS', 'ACCOUNT_DATA']) assert.ok(!x.checks.some((k) => k.code === c), c);
});

test('SIGNAL_ONLY: no quote or stale quote → rejected', () => {
  assert.deepEqual(failed(sigRun({ quote: null })), ['PRICE_IN_RANGE', 'QUOTE', 'RR_AFTER_SPREAD', 'SPREAD']);
  assert.ok(sigRun({ quote: { bid: 4200, ask: 4200.3, time: NOW - 300 } }).failed.includes('QUOTE'));
});

test('SIGNAL_ONLY: RR below 2 after spread, wide spread, price past stop, duplicate, kill switch', () => {
  assert.ok(sigRun({ signal: { tp: 4215 } }).failed.includes('RR_AFTER_SPREAD'));
  assert.ok(sigRun({ quote: { bid: 4200, ask: 4204, time: NOW - 2 } }).failed.includes('SPREAD'));
  assert.ok(sigRun({ quote: { bid: 4189, ask: 4189.3, time: NOW - 2 } }).failed.includes('PRICE_IN_RANGE'));
  assert.deepEqual(sigRun({ state: { activeKeys: ['XAUUSD|BUY|CRT|H1|1'], openSignals: 0 } }).failed, ['DUPLICATE']);
  assert.ok(sigRun({ state: null }).failed.includes('DUPLICATE'));
  assert.ok(sigRun({ config: { killSwitch: true } }).failed.includes('KILL_SWITCH'));
  assert.ok(sigRun({ signal: { valid_until: NOW - 1 } }).failed.includes('SIGNAL'));
});

test('SIGNAL_ONLY: SELL fills at the bid', () => {
  const x = sigRun({ signal: { side: 'SELL', stop: 4210, tp: 4170 } });
  assert.equal(x.status, 'APPROVED', JSON.stringify(x.failed)); assert.equal(x.exec.entry, 4200);
});

test('SIGNAL_ONLY: only one active tracked signal at a time', () => {
  assert.deepEqual(sigRun({ state: { activeKeys: [], openSignals: 1 } }).failed, ['OPEN_SIGNALS']);
  assert.ok(sigRun({ state: { activeKeys: [] } }).failed.includes('OPEN_SIGNALS'));     // count unknown → rejected
});
