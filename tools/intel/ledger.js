// AROM INTELLIGENCE · research ledger for strategy design.
// Replays the SAME live analysis (data → structure / SMC / CRT → agents → score.mjs scoreSide + buildPlan) on M1 history and records
// EVERY candidate plan (score >= --min, either side) with its features, then the outcome of tracking it alone the SIGNAL_ONLY way
// (assessSignal at bid / ask = close ± spread / 2, openSignalTrack, manage with no break-even, 24 h time stop).
// Each candidate is simulated independently (no "one open signal" limit) so filters can be studied offline without re-running.
//   node tools/intel/ledger.js <m1.csv: unix_s,o,h,l,c> [--step 5] [--spread 0.3] [--min 60] [--from] [--to] [--out ledger.jsonl]
const fs = require('fs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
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

  const file = process.argv[2], symbol = 'XAUUSD', step = +arg('step', 5) * 60, spread = +arg('spread', 0.3), minScore = +arg('min', 60);
  const from = Date.parse(arg('from', '1970-01-01')) / 1000, to = Date.parse(arg('to', '2100-01-01')) / 1000, out = arg('out', 'ledger.jsonl');
  const raw = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => { const [t, o, h, lo, c] = l.split(',').map(Number); return { t, o, h, l: lo, c }; });
  const m1 = raw.filter((b) => Number.isFinite(b.c) && b.t >= from - 30 * 86400 && b.t < to + 2 * 86400 && !closedCME(b.t)).sort((a, b) => a.t - b.t);
  const M5 = D.aggregate(m1, 60, 300), M15 = D.aggregate(m1, 60, 900), H1 = D.aggregate(m1, 60, 3600);
  const upto = (arr, sz, now, keep = 2400) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].t + sz <= now) lo = mid + 1; else hi = mid; } return arr.slice(Math.max(0, lo - keep), lo); };
  const between = (a, b) => { let lo = 0, hi = m1.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (m1[mid].t < a) lo = mid + 1; else hi = mid; } const o = []; for (let i = lo; i < m1.length && m1[i].t + 60 <= b; i++) o.push(m1[i]); return o; };

  const seen = new Set(), rows = [];
  const start = Math.max(from, m1[0].t + 150 * 3600), end = Math.min(to, m1.at(-1).t + 60);
  for (let now = Math.ceil(start / step) * step; now <= end; now += step) {
    const feed = { M1: { source: 'csv', candles: upto(m1, 60, now) }, M5: { source: 'csv', candles: upto(M5, 300, now) }, M15: { source: 'csv', candles: upto(M15, 900, now) }, H1: { source: 'csv', candles: upto(H1, 3600, now) } };
    const last = feed.M1.candles.at(-1);
    if (!last || now - (last.t + 60) > 600) continue;
    const snap = D.snapshot({ symbol, now, quote: null, feed });
    if (snap.market_open === false) continue;
    PL.enrich(snap, feed, now, symbol);
    snap.news = { status: 'NOT_REPLAYED', state: 'NOT_REPLAYED', trade_allowed: true, reason: 'news not replayed', headlines: [] };
    snap.checked_at = now;
    A.orchestrate(snap, now);   // same call order as live (agents may annotate the snapshot)
    const sides = { BULLISH: S.scoreSide(snap, 'BULLISH', now), BEARISH: S.scoreSide(snap, 'BEARISH', now) };
    const T = snap.structure?.timeframes || {}, atr15 = T.M15?.indicators?.atr14;
    for (const side of ['BULLISH', 'BEARISH']) {
      const sc = sides[side], other = sides[side === 'BULLISH' ? 'BEARISH' : 'BULLISH'];
      if (sc.score < minScore) continue;
      const plan = S.buildPlan(snap, side, sc.components, now);
      if (!plan.valid) continue;
      const act = side === 'BULLISH' ? 'BUY' : 'SELL', key = `${act}|${plan.source.kind}|${plan.source.tf}|${plan.source.t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const quote = { bid: last.c - spread / 2, ask: last.c + spread / 2, time: now };
      const signal = { id: key, side: act, dedupe_key: key, status: 'PENDING_RISK', entry: plan.entry, stop: plan.stop, tp: plan.tp, rr: plan.rr, valid_until: plan.valid_until };
      const res = R.assessSignal({ signal, quote, state: { activeKeys: [], openSignals: 0 }, config: { minRR: 2 }, now });
      const row = { t: now, side: act, entry: plan.entry, stop: plan.stop, tp: plan.tp, score: sc.score, other: other.score, src: plan.source.kind, tf: plan.source.tf, rr: plan.rr,
        risk_atr: atr15 ? +(plan.risk / atr15).toFixed(2) : null, h4: T.H4?.trend ?? null, h1: T.H1?.trend ?? null, m15: T.M15?.trend ?? null,
        vol: T.M15?.indicators?.volatility?.regime ?? null, pd: sc.components.poi.pd ?? null,
        pts: Object.fromEntries(Object.entries(sc.components).map(([k, c]) => [k, c.pts])), approved: res.status === 'APPROVED', failed: res.failed };
      if (row.approved) {
        let { trade } = PP.openSignalTrack({ signal, res, symbol, now });
        ({ trade } = PP.manage(trade, between(now - 60, now + 25 * 3600), now + 25 * 3600, { beAtR: 0 }));
        row.exit = trade.close_reason || 'OPEN'; row.r = trade.r_multiple ?? null; row.closed = trade.closed_at ?? null;
      }
      rows.push(row);
    }
  }
  fs.writeFileSync(out, rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log(`candidates ${rows.length} approved ${rows.filter((x) => x.approved).length} -> ${out}`);
})();
