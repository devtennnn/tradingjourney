// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Phase 9: paper execution and trade management
const test = require('node:test'), assert = require('node:assert/strict');
let P; test.before(async () => { P = await import('../../supabase/functions/_shared/intel/paper.mjs'); });
const T0 = 1796300040;                                         // a minute boundary
const res = (o = {}) => ({ status: 'APPROVED', size: { lots: 0.05, risk_amount: 50 }, exec: { entry: 4200.3, stop: 4190.3, tp: 4230.3, spread: 0.3 }, ...o });
const sig = { id: 's1', side: 'BUY', dedupe_key: 'k' };
const spec = { tickSize: 0.01 };
const open = (o = {}) => P.openTrade({ signal: { ...sig, ...(o.signal || {}) }, res: o.res || res(), spec, tickValue: 1, commissionPerLot: o.fee || 0, symbol: 'XAUUSD', now: T0 }).trade;
const bar = (i, o, h, l, c) => ({ t: T0 + i * 60, o, h, l, c });

test('open: only an approved assessment in paper mode becomes a trade', () => {
  const t = open();
  assert.equal(t.status, 'OPEN'); assert.equal(t.entry, 4200.3); assert.equal(t.lots, 0.05); assert.equal(t.initial_stop, 4190.3);
  assert.ok(P.openTrade({ signal: sig, res: { status: 'REJECTED' }, spec, tickValue: 1, now: T0 }).error);
  assert.match(P.openTrade({ signal: sig, res: res(), spec, tickValue: 1, mode: 'LIVE_TRADING', now: T0 }).error, /no paper/);
});

test('target hit: +30.00 × 0.05 lots = +150 (3R); spread applied on the exit side', () => {
  const bars = [bar(0, 4200.5, 4210, 4199, 4209), bar(1, 4209, 4230.5, 4208, 4229)];   // bid high = 4230.35 ≥ 4230.3
  const { trade, events } = P.manage(open(), bars, T0 + 300);
  assert.equal(trade.status, 'CLOSED'); assert.equal(trade.close_reason, 'TARGET'); assert.equal(trade.pnl, 150); assert.equal(trade.r_multiple, 3);
  assert.ok(!events.some((e) => e.code === 'STOP_TO_BREAKEVEN'));                        // bar 0 bid high 4209.85: +9.55 < 1R; bar 1 closes at the target first
});

test('stop hit, worst case on a bar that touches both, gap fills at the open', () => {
  const both = P.manage(open(), [bar(0, 4200, 4231, 4189, 4200)], T0 + 120).trade;
  assert.equal(both.close_reason, 'STOP'); assert.equal(both.pnl, -50); assert.equal(both.r_multiple, -1);
  const gap = P.manage(open(), [bar(0, 4180, 4182, 4175, 4181)], T0 + 120).trade;           // opens below the stop
  assert.equal(gap.close_reason, 'STOP_GAP'); assert.equal(gap.close_price, 4179.85); assert.equal(gap.pnl, -102.25);
  const fee = P.manage(open({ fee: 7 }), [bar(0, 4200, 4201, 4189, 4190)], T0 + 120).trade;
  assert.equal(fee.pnl, -50.35);                                                             // commission 7 × 0.05 = 0.35
});

test('break-even after +1R, applied from the next bar; then a return to entry closes at 0 (minus fees)', () => {
  const bars = [bar(0, 4200.5, 4211, 4200, 4210), bar(1, 4210, 4211, 4199, 4200)];
  const { trade, events } = P.manage(open(), bars, T0 + 300);
  assert.ok(events.some((e) => e.code === 'STOP_TO_BREAKEVEN'));
  assert.equal(trade.close_reason, 'BREAKEVEN'); assert.equal(trade.pnl, 0);
});

test('SELL mirrors: exits on the ask; open trade only advances its check time; time stop', () => {
  const s = open({ signal: { side: 'SELL' }, res: res({ exec: { entry: 4200, stop: 4210, tp: 4180, spread: 0.3 } }) });
  const hit = P.manage(s, [bar(0, 4199, 4201, 4179.8, 4180)], T0 + 120).trade;               // ask low = 4179.95 ≤ 4180
  assert.equal(hit.close_reason, 'TARGET'); assert.equal(hit.pnl, 100);
  const quiet = P.manage(s, [bar(0, 4199, 4202, 4196, 4198)], T0 + 120).trade;
  assert.equal(quiet.status, 'OPEN'); assert.equal(quiet.last_checked_at, T0 + 60);
  const late = T0 + 24 * 3600 + 60;
  const old = P.manage({ ...s, last_checked_at: late - 120 }, [{ t: late - 120, o: 4199, h: 4199.5, l: 4198, c: 4199 }], late).trade;
  assert.equal(old.close_reason, 'TIME'); assert.equal(old.close_price, 4199.15);
  const nobar = P.manage({ ...s, last_checked_at: late - 60 }, [], late);
  assert.equal(nobar.trade.status, 'OPEN'); assert.ok(nobar.events.some((e) => e.code === 'TIME_STOP_NO_PRICE'));
  assert.equal(P.manage(open(), [bar(0, 4200, 4231, 4189, 4200)], T0 + 30).trade.status, 'OPEN');   // the bar is not closed yet
});

test('stored candles: one series, latest feed source wins per time; stats', () => {
  const rows = [{ t: 100, o: 1, h: 1, l: 1, c: 1, source: 'A' }, { t: 100, o: 2, h: 2, l: 2, c: 2, source: 'B' }, { t: 160, o: 3, h: 3, l: 3, c: 3, source: 'B' }, { t: 40, o: 9, h: 9, l: 9, c: 9, source: 'A' }];
  assert.deepEqual(P.pickBars(rows).map((b) => [b.t, b.c]), [[40, 9], [100, 2], [160, 3]]);
  const st = P.paperStats([{ status: 'CLOSED', pnl: 150, r_multiple: 3 }, { status: 'CLOSED', pnl: -50, r_multiple: -1 }, { status: 'OPEN' }], 10000);
  assert.equal(st.balance, 10100); assert.equal(st.win_rate, 50); assert.equal(st.avg_r, 1); assert.equal(st.open, 1); assert.match(st.note, /30/);
});

// AI Desk v2 Phase 3 · SIGNAL_ONLY outcome tracking in R (no money)
const sres = (o = {}) => ({ status: 'APPROVED', size: null, exec: { entry: 4200.3, stop: 4190.3, tp: 4230.3, spread: 0.3 }, ...o });
const strack = () => P.openSignalTrack({ signal: { id: 's9', side: 'BUY', dedupe_key: 'k9' }, res: sres(), symbol: 'XAUUSD', now: T0 }).trade;

test('signal track: opens from the approved price, 1 unit, risk = stop distance', () => {
  const t = strack();
  assert.equal(t.mode, 'SIGNAL_ONLY'); assert.equal(t.status, 'OPEN'); assert.equal(t.entry, 4200.3); assert.equal(t.risk_amount, 10);
  assert.ok(P.openSignalTrack({ signal: sig, res: { status: 'REJECTED' }, symbol: 'XAUUSD', now: T0 }).error);
  assert.ok(P.openSignalTrack({ signal: sig, res: sres({ exec: { entry: 4200, stop: 4200, tp: 4230 } }), symbol: 'XAUUSD', now: T0 }).error);
});

test('signal track: target = +3 R, stop = −1 R, no break-even move', () => {
  const win = P.manage(strack(), [bar(0, 4200.5, 4210, 4199, 4209), bar(1, 4209, 4230.5, 4208, 4229)], T0 + 300, { beAtR: 0 }).trade;
  assert.equal(win.close_reason, 'TARGET'); assert.equal(win.r_multiple, 3);
  // +1R then back to the stop: with beAtR 0 it is a full −1R loss, not break-even
  const back = P.manage(strack(), [bar(0, 4200.5, 4212, 4200, 4211), bar(1, 4211, 4211, 4189, 4190)], T0 + 300, { beAtR: 0 });
  assert.equal(back.trade.close_reason, 'STOP'); assert.equal(back.trade.r_multiple, -1);
  assert.ok(!back.events.some((e) => e.code === 'STOP_TO_BREAKEVEN'));
});
