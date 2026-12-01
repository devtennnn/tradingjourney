// Stage 2 historical replay on REAL saved candles (not a unit test). Walks forward through the M5 history and, at each step,
// gives the engine only the candles that had closed by then (no future candles). Collects every setup it found with its lifecycle.
//   node tools/glem/signal-replay.js <folder with xau_5.json, xau_15.json, xau_60.json> [stepBars=12]
// News and spread are not known historically: news = [] (assumed clear) and the configured assumed spread is used. Results are
// therefore an approximation of the rules, not a performance claim.
'use strict';
const fs = require('fs');
const path = require('path');
const { analyze } = require('../../api/_lib/glem/glemCoreEngine');
const { normalize } = require('../../api/_lib/glem/candleDataService');
const { evaluateSignal } = require('../../api/_lib/glem/signal/signalEngine');
const { CORE_OVERRIDES } = require('../../api/_lib/glem/signal/signalService');

function replay(raw, { stepBars = 12, window = { M5: 900, M15: 700, H1: 700 }, from = 0, config } = {}) {
  const m5All = normalize(raw.M5, 300, { now: Infinity }).candles, seen = new Map(), decisions = [];
  for (let i = Math.max(from, 400); i < m5All.length; i += stepBars) {
    const now = m5All[i].t + 300 + 5, cut = (a, n) => a.filter((c) => c.t + (a === raw.H1 ? 3600 : a === raw.M15 ? 900 : 300) <= now).slice(-n);
    const r = { M5: cut(raw.M5, window.M5), M15: cut(raw.M15, window.M15), H1: cut(raw.H1, window.H1) };
    const core = analyze({ candles: r, now, config: CORE_OVERRIDES });
    const o = evaluateSignal({ core, m5: normalize(r.M5, 300, { now }).candles, now, news: [], spread: null, config });
    decisions.push({ t: now, signal: o.signal, status: o.lifecycle_status, score: o.confidence_score });
    for (const s of o.setups) seen.set(s.signal_id, s);      // later runs carry the same setup further along its lifecycle
  }
  return { setups: [...seen.values()], decisions };
}

if (require.main === module) {
  const dir = process.argv[2], step = Number(process.argv[3]) || 12;
  if (!dir) { console.log('usage: node tools/glem/signal-replay.js <folder> [stepBars]'); process.exit(1); }
  const rd = (f) => { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return Array.isArray(j) ? j : j.candles; };
  const { setups, decisions } = replay({ M5: rd('xau_5.json'), M15: rd('xau_15.json'), H1: rd('xau_60.json') }, { stepBars: step });
  const by = (k) => setups.reduce((m, s) => ((m[s[k]] = (m[s[k]] || 0) + 1), m), {});
  console.log(`runs ${decisions.length}, setups with an FVG ${setups.length}`);
  console.log('final status:', by('status'));
  console.log('signals seen:', decisions.reduce((m, d) => ((m[d.signal] = (m[d.signal] || 0) + 1), m), {}));
  const closed = setups.filter((s) => s.result);
  console.log(`closed trades ${closed.length}: ${closed.filter((s) => s.result.outcome === 'win').length} TP2, ${closed.filter((s) => s.result.outcome === 'loss').length} SL, net ${closed.reduce((a, s) => a + s.result.r, 0).toFixed(2)}R (approximation: assumed spread, no news)`);
  for (const s of setups.slice(-12)) console.log(s.signal_id, s.status, 'score', s.score, 'entry', s.entry, 'SL', s.stop_loss, 'TP2', s.take_profit_2, s.reasons.join(' | '));
}

module.exports = { replay };
