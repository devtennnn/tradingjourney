// AROM A+ (ICT + CRT) · shadow forward test wiring for the M15-CRT variant (the only variant with >= 50 trades in the 12-month
// Dukascopy backtest). Loads real candles, runs the engine on closed candles only, and returns:
//   decision: the analyze() output for "now"     rows: every setup that reached ENTRY_READY, shaped for glem_signal_put
// Shadow only: nothing is posted to Telegram and no order is placed anywhere.
'use strict';
const { fetchCandles, normalize } = require('../candleDataService');
const { scanSetups, analyze, mandatoryOf } = require('./aplusEngine');

const STRATEGY = 'AROM_APLUS_M15CRT';
// same settings as the backtest variant "M15 CRT · FVG" (news filter off there too, so it is off here to keep the test like-for-like)
const M15_CRT = Object.freeze({ crt: { refTf: 'M15', validRefCandles: 4, minRangeAtr: 0.8 } });
const KEEP_DAYS = 3;     // setups whose CRT range expired before this are not rescanned (max hold is 96 M15 bars = 24 h)

async function loadAplus(origin, { now, fetchFn = fetch } = {}) {
  const [a, b] = await Promise.all([fetchCandles(origin, 15, { full: true, fetchFn }), fetchCandles(origin, 60, { full: true, fetchFn })]);
  const m15 = normalize(a.candles, 900, { now }).candles, h1 = normalize(b.candles, 3600, { now }).candles;
  if (m15.length < 300 || h1.length < 100) throw new Error(`not enough candles (M15 ${m15.length}, H1 ${h1.length})`);
  return { m15, h1, source: a.source };
}

function toRow(s, cfg) {
  const buy = s.side === 'BUY';
  return {
    signal_id: s.id, strategy: STRATEGY, strategy_version: `${cfg.version}-m15crt`, direction: s.side, status: s.status,
    score: s.score ? s.score.total : null, grade: s.grade || null,
    entry: s.entry.price, stop_loss: s.entry.stop_loss, take_profit_1: s.entry.take_profit_1 ?? null, take_profit_2: s.entry.take_profit_2 ?? null, rr_tp2: s.entry.rr_net ?? null,
    confirmations: mandatoryOf(s).filter((x) => x.pass === true).map((x) => x.label), reasons: s.reasons,
    result: s.result ? { ...s.result, closed_at: s.result.exit_at } : null,
    events: s.events.map((e) => ({ status: e.status, at: e.at, price: e.price ?? null, note: e.note ?? null })),
    // fields the admin list reads from the snapshot
    sweep: { level: { name: `CRT M15 ${buy ? 'low' : 'high'}`, price: buy ? s.ref.low : s.ref.high }, extreme: s.extreme ?? null },
    fvg: s.fvg ? { lower: s.fvg.lower, upper: s.fvg.upper } : null, bias: s.context ? s.context.mode : null, mss_kind: s.mssKind || null,
    score_breakdown: s.score ? s.score.breakdown : null, crt: { high: s.ref.high, low: s.ref.low, ref_time: s.ref.t },
  };
}

async function runAplus(origin, { now = Math.floor(Date.now() / 1000), fetchFn = fetch, history = {} } = {}) {
  const { m15, h1, source } = await loadAplus(origin, { now, fetchFn });
  const decision = analyze(m15, h1, { config: M15_CRT, news: [], history, now });
  const run = scanSetups(m15, h1, { config: M15_CRT, news: [], fromTime: m15[m15.length - 1].t - KEEP_DAYS * 86400 });
  const rows = run.setups.filter((s) => s.entry && s.entry.price != null && s.events.some((e) => e.status === 'ENTRY_READY')).map((s) => toRow(s, run.cfg));
  decision.variant = 'M15 CRT · FVG entry (shadow forward test)';
  decision.data_source = source;
  return { decision, rows };
}

module.exports = { runAplus, toRow, STRATEGY, M15_CRT };
