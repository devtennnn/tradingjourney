// AROM INTELLIGENCE · Phase 10 backtest + anchored walk-forward.
// Runs the SAME live code on M1 history: data → structure / SMC / CRT → agents → score / gates / decision (score.mjs) →
// risk engine (risk.mjs) → paper fill and management (paper.mjs) → metrics (performance.mjs). Only bars closed before each moment are used.
// Not replayed: news (gate off), the live quote (bid / ask = M1 close ± --spread / 2), the AI reviewer (it never changes decisions anyway).
//   node tools/intel/backtest.js <m1.csv: unix_s,o,h,l,c> [--step 15] [--spread 0.3] [--balance 10000] [--contract 100] [--tick 0.01]
//        [--leverage 100] [--fee 0] [--from 2026-06-01] [--to 2026-12-03] [--grid aPlus=80,85,90;minRR=2,2.5,3] [--out report.json] [--signal]
//   --signal  replay the live SIGNAL_ONLY path (AI Desk v2): assessSignal (no lots), openSignalTrack, no break-even move, results in R only.
const fs = require('fs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };

// gold market hours as the live candle feed applies them (api/candles.js, CME: closed Fri 17:00 → Sun 18:00 New York and 17:00-18:00 daily)
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
function closedCME(t) {
  const p = NY.formatToParts(new Date(t * 1000)), wd = p.find((x) => x.type === 'weekday').value, h = +p.find((x) => x.type === 'hour').value;
  return wd === 'Sat' || (wd === 'Fri' && h >= 17) || (wd === 'Sun' && h < 18) || h === 17;
}

(async () => {
  const D = await import('../../supabase/functions/_shared/intel/data.mjs');
  const PL = await import('../../supabase/functions/_shared/intel/pipeline.mjs');
  const A = await import('../../supabase/functions/_shared/intel/agents.mjs');
  const S = await import('../../supabase/functions/_shared/intel/score.mjs');
  const R = await import('../../supabase/functions/_shared/intel/risk.mjs');
  const PP = await import('../../supabase/functions/_shared/intel/paper.mjs');
  const M = await import('../../supabase/functions/_shared/intel/performance.mjs');

  const SIG = process.argv.includes('--signal');
  const file = process.argv[2], symbol = 'XAUUSD', step = +arg('step', 15) * 60, spread = +arg('spread', 0.3), bal0 = +arg('balance', 10000);
  const spec = { tickSize: +arg('tick', 0.01), contractSize: +arg('contract', 100), minVolume: 0.01, maxVolume: 50, volumeStep: 0.01, stopsLevel: 0, point: +arg('tick', 0.01) };
  const tickValue = spec.tickSize * spec.contractSize, leverage = +arg('leverage', 100), fee = +arg('fee', 0);
  const from = Date.parse(arg('from', '1970-01-01')) / 1000, to = Date.parse(arg('to', '2100-01-01')) / 1000;
  const grid = Object.fromEntries(arg('grid', 'aPlus=80,85,90;minRR=2,2.5,3').split(';').map((p) => { const [k, v] = p.split('='); return [k, v.split(',').map(Number)]; }));
  const sets = {};
  for (const ap of grid.aPlus) for (const rr of grid.minRR) sets[`aPlus${ap}_rr${rr}`] = { aPlus: ap, minRR: rr };
  const DEF = 'aPlus85_rr2';
  if (!sets[DEF]) sets[DEF] = { aPlus: 85, minRR: 2 };

  const raw = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => { const [t, o, h, lo, c] = l.split(',').map(Number); return { t, o, h, l: lo, c }; });
  const m1 = raw.filter((b) => Number.isFinite(b.c) && b.t >= from - 30 * 86400 && b.t < to && !closedCME(b.t)).sort((a, b) => a.t - b.t);
  const M5 = D.aggregate(m1, 60, 300), M15 = D.aggregate(m1, 60, 900), H1 = D.aggregate(m1, 60, 3600);
  const upto = (arr, sz, now, keep = 2400) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].t + sz <= now) lo = mid + 1; else hi = mid; } return arr.slice(Math.max(0, lo - keep), lo); };
  const between = (a, b) => { let lo = 0, hi = m1.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (m1[mid].t < a) lo = mid + 1; else hi = mid; } const out = []; for (let i = lo; i < m1.length && m1[i].t + 60 <= b; i++) out.push(m1[i]); return out; };

  const st = Object.fromEntries(Object.keys(sets).map((k) => [k, { open: null, used: new Set(), trades: [], assessed: 0, rejected: {} }]));
  const start = Math.max(from, m1[0].t + 150 * 3600), end = Math.min(to, m1.at(-1).t + 60);
  let moments = 0, skipped = 0; const t0 = Date.now();
  for (let now = Math.ceil(start / step) * step; now <= end; now += step) {
    // 1) manage open trades on the bars closed since the last check
    for (const k in st) {
      const s = st[k]; if (!s.open) continue;
      const { trade } = PP.manage(s.open, between(s.open.last_checked_at - 60, now), now, SIG ? { beAtR: 0 } : {});
      if (trade.status === 'CLOSED') { s.trades.push(trade); s.open = null; } else s.open = trade;
    }
    const feed = { M1: { source: 'csv', candles: upto(m1, 60, now) }, M5: { source: 'csv', candles: upto(M5, 300, now) }, M15: { source: 'csv', candles: upto(M15, 900, now) }, H1: { source: 'csv', candles: upto(H1, 3600, now) } };
    const last = feed.M1.candles.at(-1);
    if (!last || now - (last.t + 60) > 600) { skipped++; continue; }   // market closed / no fresh bar
    const snap = D.snapshot({ symbol, now, quote: null, feed });
    if (snap.market_open === false) { skipped++; continue; }
    PL.enrich(snap, feed, now, symbol);
    snap.news = { status: 'NOT_REPLAYED', state: 'NOT_REPLAYED', trade_allowed: true, reason: 'news not replayed', headlines: [] };
    snap.checked_at = now;
    const a = A.orchestrate(snap, now);
    moments++;
    const quote = { bid: last.c - spread / 2, ask: last.c + spread / 2, lossTickValue: tickValue, time: now };
    // 2) one decision per parameter set; a new A+ signal goes through the risk engine and, if approved, is filled
    for (const k in st) {
      const s = st[k], d = S.decide(snap, a, now, { aPlus: sets[k].aPlus, minRR: sets[k].minRR, gates: { news: false, executable: false, volatility: true } });
      const g = d.signal;
      if (!g || g.status !== 'PENDING_RISK' || s.used.has(g.dedupe_key)) continue;
      s.used.add(g.dedupe_key); s.assessed++;
      if (SIG) {   // live SIGNAL_ONLY path: quote / range / RR after spread / spread / one active signal / duplicate
        const res = R.assessSignal({ signal: { ...g, status: 'PENDING_RISK' }, quote, state: { activeKeys: s.open ? [s.open.dedupe_key] : [], openSignals: s.open ? 1 : 0 }, config: { minRR: sets[k].minRR }, now });
        if (res.status !== 'APPROVED') { for (const f of res.failed) s.rejected[f] = (s.rejected[f] || 0) + 1; continue; }
        const ot = PP.openSignalTrack({ signal: { id: g.dedupe_key, side: g.side, dedupe_key: g.dedupe_key }, res, symbol, now });
        if (ot.trade) s.open = { ...ot.trade, source: `${g.source.kind} ${g.source.tf}`, score: g.score };
        continue;
      }
      const ts = R.tradeState([...s.trades, ...(s.open ? [s.open] : [])], now);
      const balance = bal0 + ts.realizedTotal;
      const res = R.assess({ signal: { ...g, status: 'PENDING_RISK' }, account: { balance, equity: balance, freeMargin: balance, leverage, currency: 'USD', source: 'backtest' },
        spec: { ...spec, fetchedAt: now }, quote, state: ts, config: { minRR: sets[k].minRR, commissionPerLot: fee }, now });
      if (res.status !== 'APPROVED') { for (const f of res.failed) s.rejected[f] = (s.rejected[f] || 0) + 1; continue; }
      const ot = PP.openTrade({ signal: { id: g.dedupe_key, side: g.side, dedupe_key: g.dedupe_key }, res, spec, tickValue, commissionPerLot: fee, symbol, now });
      if (ot.trade) s.open = { ...ot.trade, source: `${g.source.kind} ${g.source.tf}`, score: g.score };
    }
  }

  const month = (t) => new Date(t * 1000).toISOString().slice(0, 7);
  const months = [...new Set(m1.filter((b) => b.t >= start).map((b) => month(b.t)))];
  const foldsBySet = Object.fromEntries(Object.entries(st).map(([k, s]) => [k, months.map((mo) => s.trades.filter((t) => month(t.closed_at) === mo))]));
  const wf = M.walkForward(foldsBySet, DEF, 10);
  const report = {
    data: { file, bars_used: m1.length, from: new Date(start * 1000).toISOString(), to: new Date(end * 1000).toISOString(), months, step_min: step / 60, moments, skipped_closed_or_stale: skipped },
    assumptions: { feed: 'the M1 file as given (XAUT/USDT is a token, not spot gold: levels differ by a premium; R results are less affected than prices)',
      quote: `bid / ask = last M1 close ∓ ${spread / 2} (fixed spread ${spread})`, news: 'not replayed (gate off)', spec: { ...spec, tickValue, leverage, commission_per_lot: fee },
      balance_start: bal0, risk: '0.5 % per trade, 1 % cap, 2 % daily loss, 1 position, 3-loss lock (Phase 8 defaults)', management: SIG ? 'SIGNAL_ONLY: entry at the approved price, stop first on ambiguous bars, gap at open, NO break-even move, 24 h time stop; results in R only'
        : 'Phase 9: stop first on ambiguous bars, gap at open, break-even after +1R, 24 h time stop', mode: SIG ? 'SIGNAL_ONLY' : 'PAPER_TRADING',
      entry_timing: `decisions every ${step / 60} min (live runs every 5 min)` },
    default_set: { name: DEF, ...sets[DEF], metrics: M.metrics(st[DEF].trades, { startBalance: bal0 }), signals_assessed: st[DEF].assessed, risk_rejections: st[DEF].rejected, open_at_end: !!st[DEF].open },
    in_sample_grid: Object.fromEntries(Object.entries(st).map(([k, s]) => { const m = M.metrics(s.trades); return [k, { trades: m.trades, win_rate: m.win_rate, expectancy_r: m.expectancy_r ?? null, total_r: m.total_r ?? null, max_drawdown_r: m.max_drawdown_r ?? null }]; })),
    walk_forward: { method: 'anchored, monthly folds: each month uses the set with the best expectancy on all earlier months (≥ 10 trades), else the default', ...wf },
    trades_default: st[DEF].trades.map((t) => ({ opened: new Date(t.opened_at * 1000).toISOString().slice(0, 16), side: t.side, source: t.source, score: t.score, entry: t.entry, stop: t.initial_stop, tp: t.tp, lots: t.lots, exit: t.close_reason, r: t.r_multiple, pnl: t.pnl })),
    seconds: Math.round((Date.now() - t0) / 1000),
  };
  const out = arg('out', null);
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
  const { trades_default, ...head } = report;
  console.log(JSON.stringify({ ...head, trades_default: trades_default.slice(0, 15) }, null, 1));
})();
