// AROM INTELLIGENCE · Phase 7 history replay: runs the SAME live pipeline (data → structure / SMC / CRT → agents → score / gates /
// decision) on M1 history, every --step minutes, using only bars closed before each moment (no look-ahead).
// What it does NOT replay: the broker quote (none in history → EXECUTABLE gate off, context scored as "no quote"), the news calendar
// (not stored for the past → news gate off, news context treated as clear). It reports decision frequencies, NOT profitability.
//   node tools/intel/replay.js data/xauusd_m1.csv [--symbol XAUUSD] [--step 15] [--days 4]
const fs = require('fs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
(async () => {
  const D = await import('../../supabase/functions/_shared/intel/data.mjs');
  const P = await import('../../supabase/functions/_shared/intel/pipeline.mjs');
  const A = await import('../../supabase/functions/_shared/intel/agents.mjs');
  const S = await import('../../supabase/functions/_shared/intel/score.mjs');
  const file = process.argv[2], symbol = arg('symbol', 'XAUUSD'), step = +arg('step', 15) * 60, days = +arg('days', 4);
  const m1 = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => { const [t, o, h, l2, c] = l.split(',').map(Number); return { t, o, h, l: l2, c }; }).filter((b) => Number.isFinite(b.c)).sort((a, b) => a.t - b.t);
  const M5 = D.aggregate(m1, 60, 300), M15 = D.aggregate(m1, 60, 900), H1 = D.aggregate(m1, 60, 3600);
  const end = m1.at(-1).t + 60, start = Math.max(end - days * 86400, m1[0].t + 150 * 3600);
  const upto = (arr, sz, now) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].t + sz <= now) lo = mid + 1; else hi = mid; } return arr.slice(Math.max(0, lo - 2400), lo); };
  const tally = (o, k) => (o[k] = (o[k] || 0) + 1);
  const dec = {}, setup = {}, grade = {}, gatesFailed = {}, signals = [], scores = [];
  let n = 0, closed = 0; const t0 = Date.now();
  for (let now = Math.ceil(start / step) * step; now <= end; now += step) {
    const feed = { M1: { source: 'csv', candles: upto(m1, 60, now) }, M5: { source: 'csv', candles: upto(M5, 300, now) }, M15: { source: 'csv', candles: upto(M15, 900, now) }, H1: { source: 'csv', candles: upto(H1, 3600, now) } };
    const snap = D.snapshot({ symbol, now, quote: null, feed });
    if (snap.market_open === false) { closed++; continue; }
    P.enrich(snap, feed, now, symbol);
    snap.news = { status: 'NOT_REPLAYED', state: 'NOT_REPLAYED', trade_allowed: true, reason: 'news not replayed', headlines: [] };
    snap.checked_at = now;
    const a = A.orchestrate(snap, now), d = S.decide(snap, a, now, { gates: { news: false, executable: false, volatility: true } });
    n++; tally(dec, d.decision); tally(setup, d.setup_decision); if (d.grade) tally(grade, d.grade); if (d.score != null) scores.push(d.score);
    for (const g of d.gates || []) if (!g.pass) tally(gatesFailed, g.code);
    if (d.signal) signals.push({ at: new Date(now * 1000).toISOString().slice(0, 16), decision: d.decision, status: d.signal.status, side: d.signal.side, score: d.signal.score, src: d.signal.source.kind + ' ' + d.signal.source.tf, entry: d.signal.entry, stop: d.signal.stop, tp: d.signal.tp, rr: d.signal.rr, blocked: d.signal.gates.join(',') });
  }
  const pct = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} (${Math.round((v / n) * 100)}%)`]));
  const hist = [0, 30, 50, 70, 85].map((lo, i, L) => [`${lo}-${(L[i + 1] ?? 101) - 1}`, scores.filter((x) => x >= lo && x < (L[i + 1] ?? 101)).length]);
  console.log(JSON.stringify({ file, symbol, from: new Date(start * 1000).toISOString(), to: new Date(end * 1000).toISOString(), step_min: step / 60, moments: n, market_closed_skipped: closed,
    decision: pct(dec), setup_decision_without_market_gates: pct(setup), best_side_grade: pct(grade), score_histogram: Object.fromEntries(hist), failed_gates: pct(gatesFailed),
    unique_signals: [...new Map(signals.map((x) => [x.side + x.src + x.entry, x])).values()].length, signals: signals.slice(0, 40), seconds: Math.round((Date.now() - t0) / 1000) }, null, 1));
})();
