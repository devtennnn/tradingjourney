// AROM A+ (ICT + CRT) historical backtest on REAL saved XAUUSD candles. Not a unit test.
//   node tools/glem/aplus-backtest.js <folder with xau_15.json and xau_60.json>
// One scan over the whole history (every event is computed from closed candles only, in time order), then: one position at a time,
// costs = spread + 2 x slippage + commission per trade, SL first when a candle touches SL and a target, a fill on the same candle as the stop is a loss.
// Chronological split: development 50 % · validation 25 % · out-of-sample 25 % (by time). Results are NOT a promise; small samples prove little.
'use strict';
const fs = require('fs');
const path = require('path');
const { scanSetups } = require('../../api/_lib/glem/aplus/aplusEngine');

function load(dir, tf) { const j = JSON.parse(fs.readFileSync(path.join(dir, `xau_${tf}.json`), 'utf8')); return (Array.isArray(j) ? j : j.candles).map((c) => ({ t: c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: 0 })); }

function trades(setups, minScore) {
  const done = setups.filter((s) => s.result && s.score && s.score.total >= minScore).sort((a, b) => a.fillIdx - b.fillIdx), out = []; let busyUntil = -1;
  for (const s of done) { if (s.result.exit_at && s.events.find((e) => e.status === 'SIGNAL_ACTIVE').at <= busyUntil) continue; out.push(s); busyUntil = s.result.exit_at; }
  return out;
}
function stats(tr) {
  const n = tr.length, R = tr.map((s) => s.result.r), sum = R.reduce((a, b) => a + b, 0), w = R.filter((x) => x > 0), l = R.filter((x) => x <= 0);
  let eq = 0, pk = 0, dd = 0, cl = 0, mcl = 0; for (const x of R) { eq += x; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); cl = x <= 0 ? cl + 1 : 0; mcl = Math.max(mcl, cl); }
  const hold = n ? tr.reduce((a, s) => a + (s.result.exit_at - s.events.find((e) => e.status === 'SIGNAL_ACTIVE').at), 0) / n / 3600 : 0;
  return { n, win: n ? Math.round(100 * w.length / n) : 0, avg: n ? sum / n : 0, total: sum, pf: l.length && l.reduce((a, b) => a + b, 0) < 0 ? w.reduce((a, b) => a + b, 0) / -l.reduce((a, b) => a + b, 0) : null, dd, mcl, hold };
}
const fmt = (s) => `n ${String(s.n).padStart(3)} · win ${String(s.win).padStart(3)}% · avg ${s.avg.toFixed(2).padStart(5)}R · total ${s.total.toFixed(1).padStart(6)}R · PF ${s.pf == null ? ' —  ' : s.pf.toFixed(2)} · DD ${s.dd.toFixed(1)}R · max losing run ${s.mcl} · hold ${s.hold.toFixed(1)} h`;

function run(m15, h1, config, minScore = 0) {
  if (config && config.exec && config.exec.step === 3600) m15 = h1;   // research variant: H1 execution over the longer H1 history
  const { setups } = scanSetups(m15, h1, { config, news: [] });
  const tr = trades(setups, minScore), t0 = m15[0].t, t1 = m15[m15.length - 1].t, cut1 = t0 + 0.5 * (t1 - t0), cut2 = t0 + 0.75 * (t1 - t0);
  const at = (s) => s.events.find((e) => e.status === 'SIGNAL_ACTIVE').at;
  return { setups, tr, all: stats(tr), dev: stats(tr.filter((s) => at(s) < cut1)), val: stats(tr.filter((s) => at(s) >= cut1 && at(s) < cut2)), oos: stats(tr.filter((s) => at(s) >= cut2)),
    buy: stats(tr.filter((s) => s.side === 'BUY')), sell: stats(tr.filter((s) => s.side === 'SELL')),
    cont: stats(tr.filter((s) => s.context && s.context.mode === 'continuation')), rev: stats(tr.filter((s) => s.context && s.context.mode === 'reversal')),
    funnel: setups.reduce((m, s) => ((m[s.status] = (m[s.status] || 0) + 1), m), {}), aplus: setups.filter((s) => s.grade === 'A+').length };
}

if (require.main === module) {
  const dir = process.argv[2]; if (!dir) { console.log('usage: node tools/glem/aplus-backtest.js <folder>'); process.exit(1); }
  const m15 = load(dir, 15), h1 = load(dir, 60), days = (m15[m15.length - 1].t - m15[0].t) / 86400;
  console.log(`XAUUSD real candles: M15 ${m15.length} (${days.toFixed(0)} days), H1 ${h1.length}. Costs per trade: spread 0.40 + slippage 2 x 0.05 + commission 0.07 = $0.57 / oz.`);
  const variants = [
    ['H1 CRT · FVG · trend_or_reversal', {}],
    ['H1 CRT · FVG · trend only', { context: { mode: 'trend' } }],
    ['H1 CRT · OB entry', { entry: { method: 'ob' } }],
    ['H1 CRT · OTE entry', { entry: { method: 'ote' } }],
    ['H4 CRT · FVG', { crt: { refTf: 'H4', validRefCandles: 1 } }],
    ['M15 CRT · FVG', { crt: { refTf: 'M15', validRefCandles: 4, minRangeAtr: 0.8 } }],
    ['H1 CRT · FVG · TP2 2R', { risk: { tp2R: 2 } }],
    ['H4 CRT · H1 execution (249 days)', { exec: { tf: 'H1', step: 3600 }, crt: { refTf: 'H4', validRefCandles: 2 }, confirmBars: 6, entry: { expiryBars: 6 }, risk: { maxHoldBars: 48 } }],
    ['H4 CRT · H1 exec · trend only', { exec: { tf: 'H1', step: 3600 }, crt: { refTf: 'H4', validRefCandles: 2 }, confirmBars: 6, entry: { expiryBars: 6 }, risk: { maxHoldBars: 48 }, context: { mode: 'trend' } }],
  ];
  for (const [name, cfg] of variants) {
    for (const th of [0, 75, 85]) {
      const r = run(m15, h1, cfg, th), d = (r.tr.length && cfg.exec) ? '' : '';
      console.log(`\n${name} · score >= ${th}  (A+ graded setups: ${r.aplus})`);
      console.log('  all ', fmt(r.all)); console.log('  dev ', fmt(r.dev)); console.log('  val ', fmt(r.val)); console.log('  OOS ', fmt(r.oos));
      if (th === 0) { console.log('  BUY ', fmt(r.buy)); console.log('  SELL', fmt(r.sell)); console.log('  cont', fmt(r.cont)); console.log('  rev ', fmt(r.rev)); console.log('  funnel', JSON.stringify(r.funnel)); }
    }
  }
}
module.exports = { run, trades, stats, load };
