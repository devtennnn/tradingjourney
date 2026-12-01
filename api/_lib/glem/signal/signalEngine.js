// AROM AI Signal Engine (Stage 2): deterministic BUY / SELL / WAIT / NO TRADE for XAUUSD from the Stage 1 GLEM output.
// Rules decide; text only explains. No broker execution. Entry prices are levels, never guaranteed fills.
// Safety order: data validity -> market bias -> safety filters (news, spread, volatility, daily risk) -> setup conditions -> score.
'use strict';
const { resolveSignalConfig } = require('./config');
const { resolveConfig: coreConfig } = require('../config');
const E = require('./evaluators');
const { buildSetup } = require('./lifecycle');
const { explainEn, explainKm } = require('./explain');
const { tradingDayStart, stamp } = require('../time');
const { U, STEP } = E;

const LIVE = ['SIGNAL_ACTIVE', 'ENTRY_READY', 'WAITING_CONFIRMATION', 'SETUP_DETECTED', 'SCANNING'];
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

/** transparent confluence score (0-100); mandatory conditions stay mandatory whatever the score */
function scoreOf(s, bias, cfg) {
  const W = cfg.score, b = {};
  b.htf_alignment = { points: bias.h4Agrees ? W.htf : bias.direction && !bias.conflict ? Math.round(W.htf * 2 / 3) : 0, max: W.htf, note: bias.note };
  const mean = E.meaningfulSweep(s.sweep);
  b.liquidity_sweep = { points: s.sweep && s.sweep.status === 'confirmed' ? (mean ? W.sweep : Math.round(W.sweep / 2)) : 0, max: W.sweep, note: s.sweep ? `${s.sweep.liquidity_level.name} (${s.sweep.liquidity_level.scope || 'reference'})` : null };
  b.mss = { points: s.mss ? W.mss : 0, max: W.mss, note: s.mss ? `M5 ${s.mss.kind} ${s.mss.scope}` : null };
  b.displacement = { points: s.displacement ? W.displacement : 0, max: W.displacement };
  b.fvg = { points: s.fvg ? W.fvg : 0, max: W.fvg };
  b.premium_discount = { points: s.pd && s.pd.available ? (s.pd.aligned ? W.premiumDiscount : s.pd.zone === 'equilibrium' ? Math.round(W.premiumDiscount / 2) : 0) : 0, max: W.premiumDiscount, note: s.pd && s.pd.available ? `entry in ${s.pd.zone} of the ${s.pd.timeframe} range (${s.pd.position_pct}%)` : 'no confirmed dealing range' };
  b.order_block = { points: s.ob ? W.orderBlock : 0, max: W.orderBlock, note: s.ob ? `${s.ob.timeframe} OB ${s.ob.bottom}-${s.ob.top}` : null };
  b.session = { points: s.session && s.session.preferred ? W.session : 0, max: W.session, note: s.session ? s.session.name : null };
  return { total: Object.values(b).reduce((a, x) => a + x.points, 0), breakdown: b };
}

function blank(cfg, core, asOf) {
  return {
    engine: cfg.engine, strategy: cfg.strategy, version: cfg.version, symbol: cfg.symbol,
    timestamp: asOf != null ? stamp(asOf, 'Asia/Phnom_Penh') : null, data_status: core ? core.data_status : 'INSUFFICIENT',
    signal: 'NO TRADE', signal_id: null, confidence_score: 0, confidence_breakdown: {}, market_bias: 'NEUTRAL', setup_type: null,
    entry: { price: null, timeframe: cfg.entryTimeframe, zone_low: null, zone_high: null, still_valid: null },
    stop_loss: null, take_profit_1: null, take_profit_2: null, risk_reward: null, invalidation_price: null,
    risk_per_lot: null, reward_tp1_per_lot: null, reward_tp2_per_lot: null,
    liquidity_sweep: {}, mss: {}, displacement: {}, fvg: {}, order_block: {}, premium_discount: {}, session: {}, news_filter: {}, spread_filter: {}, volatility_filter: {}, daily_risk: {},
    mandatory_conditions: [], confirmations: [], missing_conditions: [], rejection_reasons: [], explanation: '', explanation_km: '',
    lifecycle_status: 'SCANNING', lifecycle_events: [], setups: [],
    disclaimer: 'Rule-based analysis, not financial advice. The score is a confluence count, not a probability. No order is placed.',
  };
}

/**
 * @param core    Stage 1 output (glemCoreEngine.analyze) — the only source of structure
 * @param m5      closed M5 candles (oldest first) up to core.timestamp — used for lifecycle, ATR and volatility
 * @param now     unix seconds (decision time)
 * @param news    [{time, impact, currency, title}] or null when the calendar is unavailable
 * @param spread  {value, source} live broker spread, or null
 * @param history {lossesToday} from the signal history, optional
 */
function evaluateSignal({ core, m5 = [], now, news = null, spread = null, history = {}, config } = {}) {
  const cfg = resolveSignalConfig(config), sessions = coreConfig().sessions;
  const asOf = core ? U(core.timestamp) : null;
  now = now != null ? now : Math.floor(Date.now() / 1000);
  const o = blank(cfg, core, asOf);
  const reject = (r) => { if (!o.rejection_reasons.includes(r)) o.rejection_reasons.push(r); };
  const finish = () => { o.explanation = explainEn(o); o.explanation_km = explainKm(o); return o; };

  // 1. data validity (overrides everything)
  const tfOk = (tf) => core && core.timeframes && core.timeframes[tf] && core.timeframes[tf].status === 'OK';
  if (!core || asOf == null) { reject('market data unavailable'); return finish(); }
  const missingTf = ['H1', 'M15', 'M5'].filter((tf) => !tfOk(tf));
  if (missingTf.length) reject(`missing required timeframe data: ${missingTf.join(', ')}`);
  if (core.data_status === 'STALE') reject('market data is stale');
  if (core.data_status === 'INSUFFICIENT') reject('insufficient market data');
  if (core.data_status === 'MARKET_CLOSED') reject('gold market is closed');
  if (core.data_status === 'DEGRADED' && !cfg.allowDegraded) reject('market data degraded');
  m5 = m5.filter((c) => c.t + STEP <= asOf);
  core = knownBy(core, asOf);
  if (m5.length < 30) reject('not enough closed M5 candles');
  const dataOk = !o.rejection_reasons.length;
  o.mandatory_conditions.push({ id: 'data', label: 'valid XAUUSD market data', pass: dataOk });
  if (!dataOk) return finish();

  // 2. bias
  const bias = E.marketBias(core, asOf, cfg.bias);
  o.market_bias = bias.bias;
  const A = E.atr(m5, 14), last = m5.length - 1;

  // 3. safety filters now
  const spreadCheck = E.spreadFilter(spread, cfg.spread);
  const filtersAt = (j, t) => [E.newsFilter(news, t, cfg.news), E.volatilityAt(m5, A, j, cfg.volatility), spreadCheck];
  const [newsNow, volNow] = filtersAt(last, now);
  o.news_filter = newsNow; o.spread_filter = spreadCheck; o.volatility_filter = volNow;

  // 4. setups in both directions (each one keeps only if the H1 bias of ITS time agrees), rebuilt from closed candles every run
  const ctx = { core, m5, A, cfg, asOf, sessions, inputs: { spreadCheck }, filtersAt, score: (s, b) => scoreOf(s, b, cfg) };
  let setups = [];
  for (const d of ['bullish', 'bearish']) {
    for (const sw of E.candidateSweeps(core, d, asOf, cfg)) { const s = buildSetup(ctx, d, sw); if (s) setups.push(s); }
  }
  {
    // one setup per structure event: sweeps of several levels by the same move share an MSS / FVG -> keep the deepest sweep
    const key = (s) => s.fvg ? 'f' + U(s.fvg.created_at) : s.mss ? 'm' + U(s.mss.break_time) : 's' + U(s.sweep.sweep_time);
    const best = new Map();
    for (const s of setups) { const k = s.direction + key(s), b = best.get(k), deeper = (x) => (x.direction === 'bullish' ? -1 : 1) * x.sweep.sweep_extreme;
      if (!b || deeper(s) > deeper(b) || (deeper(s) === deeper(b) && E.meaningfulSweep(s.sweep) && !E.meaningfulSweep(b.sweep))) best.set(k, s); }
    setups = [...best.values()];
    for (const s of setups) {
      if (!s.score) s.score = scoreOf(s, s.bias || bias, cfg);
      if (s.fvg) s.id = `GLEM-${cfg.symbol}-${s.side}-${U(s.sweep.sweep_time)}-${U(s.fvg.created_at)}`;
    }
  }
  // daily risk: stop-losses in the current trading day (history from the database, or found by the engine itself)
  const dayStart = tradingDayStart(now, coreConfig().tradingDay);
  const lossesSeen = setups.filter((s) => s.status === 'STOP_LOSS_HIT' && s.result && s.result.closed_at >= dayStart).length;
  const losses = Math.max(Number(history.lossesToday) || 0, lossesSeen);
  o.daily_risk = { losses_today: losses, limit: cfg.risk.maxDailyLosses, pass: losses < cfg.risk.maxDailyLosses };

  // 5. pick the setup to report: the most advanced live one, else the latest finished one
  const rank = (s) => LIVE.indexOf(s.status);
  const fresh = asOf - cfg.setupLookbackBars * STEP;   // only an active trade may come from beyond the new-setup window
  const live = setups.filter((s) => rank(s) >= 0 && (s.status === 'SIGNAL_ACTIVE' || (U(s.sweep.sweep_time) >= fresh && s.direction === bias.direction))).sort((a, b) => rank(a) - rank(b) || U(b.sweep.sweep_time) - U(a.sweep.sweep_time));
  const done = setups.filter((s) => rank(s) < 0).sort((a, b) => b.events[b.events.length - 1].at - a.events[a.events.length - 1].at);
  const s = live[0] || null, lastDone = done[0] || null;
  // a finished setup stays visible (its status and reasons) for expiryBars candles after its last event
  const recentDone = lastDone && asOf - lastDone.events[lastDone.events.length - 1].at <= cfg.expiryBars * STEP ? lastDone : null;
  o.setups = setups.filter((x) => x.id).map((x) => summary(x, cfg));

  // mandatory checklist
  // only a live setup or one that finished within the last expiryBars candles is described (older ones would look current)
  const cur = s || recentDone;
  const dir = cur ? cur.direction : bias.direction, buy = dir === 'bullish';
  const add = (id, label, pass) => o.mandatory_conditions.push({ id, label, pass: !!pass });
  add('bias', `${buy ? 'bullish' : dir ? 'bearish' : 'directional'} H1 context`, cur ? bias.direction === cur.direction : !!dir);
  if (cur) fill(o, cur, cfg);
  add('liquidity', `relevant ${buy ? 'sell' : 'buy'}-side liquidity identified`, cur && cur.sweep);
  add('sweep', 'confirmed liquidity sweep', cur && cur.sweep && cur.sweep.status === 'confirmed');
  add('mss', `${dir || ''} M5 MSS confirmed by a closed candle`.trim(), cur && cur.mss);
  add('displacement', `${dir || ''} displacement`.trim(), cur && cur.displacement);
  add('fvg', `valid ${dir || ''} FVG created by the displacement`.replace('  ', ' '), cur && cur.fvg);
  add('retrace', 'price retraced into the FVG', cur && cur.fill);
  add('entry_confirmation', 'entry confirmation (retrace candle closed back on the setup side)', cur && cur.fill);
  add('stop', 'valid structural stop-loss', cur && cur.lv && cur.lv.structural_ok && !cur.reasons.some((r) => /stop/.test(r)));
  add('rr', `minimum 1:${cfg.risk.minRR} RR available`, cur && cur.lv && !cur.reasons.some((r) => /too close/.test(r)));
  const filtersPass = newsNow.pass && spreadCheck.pass && volNow.pass && o.daily_risk.pass;
  add('filters', 'news, spread, volatility and daily-risk filters pass', filtersPass);
  o.confirmations = o.mandatory_conditions.filter((c) => c.pass).map((c) => c.label);

  // 6. decision (safety first)
  if (bias.bias === 'NEUTRAL') reject('no H1 directional context');
  if (bias.bias === 'CONFLICTING') reject(`conflicting market bias: ${bias.note}`);
  if (!newsNow.pass) reject(newsNow.reason);
  if (!spreadCheck.pass) reject(spreadCheck.reason);
  if (!volNow.pass) reject(`abnormal volatility: ${volNow.reason}`);
  if (!o.daily_risk.pass) reject(`daily risk limit reached (${losses} stop-losses today)`);
  if (o.rejection_reasons.length) { o.lifecycle_status = s ? s.status : recentDone ? recentDone.status : 'SCANNING'; return finish(); }

  if (s && s.status === 'SIGNAL_ACTIVE') {
    const allPass = o.mandatory_conditions.every((c) => c.pass) && s.score.total >= cfg.minScore;
    if (allPass) {
      o.signal = s.side;
      const px = m5[last].c, beyond = (buy ? px - s.lv.entry : s.lv.entry - px) / s.lv.risk;
      o.entry.still_valid = beyond <= cfg.risk.maxChaseR;
      if (!o.entry.still_valid) o.missing_conditions.push(`price is ${beyond.toFixed(2)}R past the entry: do not chase, wait for a new setup`);
    } else reject('mandatory confirmation failed');
  } else if (s) {
    o.signal = 'WAIT';
    o.missing_conditions.push(...s.missing);
  } else {
    reject(recentDone && recentDone.reasons.length
      ? `last setup ${recentDone.status.toLowerCase()}: ${recentDone.reasons.join('; ')}` : 'no qualifying setup');
    if (!s) { o.missing_conditions.push(`confirmed ${buy ? 'sell' : 'buy'}-side liquidity sweep in the last ${cfg.setupLookbackBars} M5 candles`); }
  }
  o.lifecycle_status = s ? s.status : recentDone ? recentDone.status : 'SCANNING';
  return finish();
}

/** defence in depth: drop every Stage 1 element that was not yet known at asOf (a sweep whose close-back came later is still pending) */
function knownBy(core, asOf) {
  const ok = (x) => x == null || U(x) <= asOf;
  const ms = core.market_structure || {}, lq = core.liquidity || {};
  return { ...core,
    market_structure: { ...ms, bos: (ms.bos || []).filter((b) => ok(b.confirmed_at)), mss: (ms.mss || []).filter((b) => ok(b.confirmed_at)) },
    liquidity: { ...lq, sweeps: (lq.sweeps || []).filter((x) => U(x.sweep_time) < asOf).map((x) => (ok(x.confirmation_timestamp) ? x : { ...x, status: 'pending', confirmation_price: null, confirmation_timestamp: null })) },
    displacement: (core.displacement || []).filter((d) => ok(d.confirmed_at) && U(d.time) + STEP <= asOf),
    fair_value_gaps: (core.fair_value_gaps || []).filter((g) => ok(g.created_at)),
    order_blocks: (core.order_blocks || []).filter((b) => ok(b.created_at)) };
}

/** copy one setup into the output object */
function fill(o, s, cfg) {
  o.setup_type = `${s.direction} liquidity sweep + M5 MSS + displacement FVG`;
  o.signal_id = s.id || null;
  o.liquidity_sweep = { timeframe: s.sweep.timeframe, level: s.sweep.liquidity_level, extreme: s.sweep.sweep_extreme, status: s.sweep.status, time: s.sweep.sweep_time, confirmed_at: s.sweep.confirmation_timestamp, meaningful: E.meaningfulSweep(s.sweep) };
  o.invalidation_price = s.sweep.sweep_extreme;
  if (s.mss) o.mss = { kind: s.mss.kind, scope: s.mss.scope, level: s.mss.level, break_time: s.mss.break_time, confirmed_at: s.mss.confirmed_at, close: s.mss.close };
  if (s.displacement) o.displacement = { time: s.displacement.time, body_atr: s.displacement.body_atr, body_range: s.displacement.body_range, close_location: s.displacement.close_location };
  if (s.fvg) { o.fvg = { lower: s.fvg.lower, upper: s.fvg.upper, midpoint: s.fvg.midpoint, created_at: s.fvg.created_at, size_atr: s.fvg.size_atr, status_now: s.fvg.status }; o.entry.zone_low = s.fvg.lower; o.entry.zone_high = s.fvg.upper; }
  if (s.ob) o.order_block = { timeframe: s.ob.timeframe, top: s.ob.top, bottom: s.ob.bottom, created_at: s.ob.created_at };
  if (s.pd) o.premium_discount = s.pd;
  if (s.session) o.session = s.session;
  if (s.lv) {
    const lv = s.lv;
    o.entry.price = lv.entry; o.stop_loss = lv.sl; o.take_profit_1 = lv.tp1; o.take_profit_2 = lv.tp2;
    o.risk_reward = { tp1: r2(lv.rr_tp1), tp2: r2(lv.rr_tp2), available_to_opposing_liquidity: r2(lv.rr_available), spread_used: lv.spread, opposing_liquidity: lv.opposing };
    o.stop_distance = r2(Math.abs(lv.entry - lv.sl));
    o.risk_per_lot = r2(lv.risk * cfg.contractSize); o.reward_tp1_per_lot = r2(lv.rr_tp1 * lv.risk * cfg.contractSize); o.reward_tp2_per_lot = r2(lv.rr_tp2 * lv.risk * cfg.contractSize);
  }
  if (s.score) { o.confidence_score = s.score.total; o.confidence_breakdown = s.score.breakdown; }
  o.lifecycle_events = s.events.map((e) => ({ ...e, at: stamp(e.at, 'Asia/Phnom_Penh') }));
}

/** Show the entry / SL / TP recorded when the setup reached ENTRY_READY (the database snapshot) instead of today's recalculation.
    The candle feed is shifted to spot by the offset of the moment it is fetched, so absolute prices of old candles can move by a
    dollar or two between runs; the snapshot is what the signal said at the time. Every displayed level moves by the same amount. */
function applyFrozen(o, snap) {
  if (!snap || !o || !o.signal_id || snap.signal_id !== o.signal_id || o.entry.price == null || !Number.isFinite(Number(snap.entry))) return o;
  const d = Number(snap.entry) - o.entry.price, mv = (x) => (x == null ? x : Math.round((x + d) * 1000) / 1000);
  o.entry.price = Number(snap.entry); o.entry.zone_low = mv(o.entry.zone_low); o.entry.zone_high = mv(o.entry.zone_high);
  o.stop_loss = snap.stop_loss != null ? Number(snap.stop_loss) : mv(o.stop_loss);
  o.take_profit_1 = snap.take_profit_1 != null ? Number(snap.take_profit_1) : mv(o.take_profit_1);
  o.take_profit_2 = snap.take_profit_2 != null ? Number(snap.take_profit_2) : mv(o.take_profit_2);
  o.invalidation_price = mv(o.invalidation_price);
  if (o.liquidity_sweep && o.liquidity_sweep.extreme != null) { o.liquidity_sweep = { ...o.liquidity_sweep, extreme: mv(o.liquidity_sweep.extreme), level: o.liquidity_sweep.level && { ...o.liquidity_sweep.level, price: mv(o.liquidity_sweep.level.price) } }; }
  if (o.fvg && o.fvg.lower != null) o.fvg = { ...o.fvg, lower: mv(o.fvg.lower), upper: mv(o.fvg.upper), midpoint: mv(o.fvg.midpoint) };
  o.price_basis = { source: 'snapshot recorded at ENTRY_READY', recorded_at: snap.created_at || null, feed_shift_since: Math.round(-d * 100) / 100 };
  o.explanation = explainEn(o); o.explanation_km = explainKm(o);
  return o;
}

/** compact record of a setup for history / persistence */
function summary(s, cfg) {
  return { signal_id: s.id, direction: s.side, status: s.status, score: s.score ? s.score.total : null,
    entry: s.lv && s.lv.entry, stop_loss: s.lv && s.lv.sl, take_profit_1: s.lv && s.lv.tp1, take_profit_2: s.lv && s.lv.tp2, rr_tp2: s.lv && r2(s.lv.rr_tp2),
    sweep: { level: s.sweep.liquidity_level, extreme: s.sweep.sweep_extreme, time: U(s.sweep.sweep_time) },
    fvg: s.fvg && { lower: s.fvg.lower, upper: s.fvg.upper, created_at: U(s.fvg.created_at) }, reasons: s.reasons, result: s.result,
    confirmations: s.events.map((e) => e.status), score_breakdown: s.score ? s.score.breakdown : null, bias: s.bias ? s.bias.note : null,
    mss: s.mss && { kind: s.mss.kind, level: s.mss.level, break_time: U(s.mss.break_time) }, opposing_liquidity: s.lv ? s.lv.opposing : null,
    events: s.events, strategy_version: cfg.version };
}

module.exports = { evaluateSignal, scoreOf, applyFrozen };
