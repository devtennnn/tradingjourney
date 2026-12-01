// AROM AI Signal Engine · setup lifecycle, rebuilt from closed M5 candles every run (so it can never repaint):
//   SETUP_DETECTED (sweep confirmed) -> WAITING_CONFIRMATION (M5 MSS confirmed) -> ENTRY_READY (displacement FVG formed,
//   entry / SL / TP known) -> SIGNAL_ACTIVE (price retraced to the entry and the candle confirmed) -> TARGET_HIT | STOP_LOSS_HIT
//   or, before a fill: INVALIDATED (sweep extreme breached, FVG closed through, RR / stop / filters failed) | EXPIRED.
// Every transition carries the close time of the candle that caused it. A candle that touches both SL and a target counts as SL.
'use strict';
const E = require('./evaluators');
const { U, STEP } = E;

/** index of the M5 candle that closes exactly at time t (or the last one closing before it) */
function idxClosingAt(m5, t) { let lo = 0, hi = m5.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (m5[m].t + STEP <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }

/** build one setup from a confirmed sweep; returns null when the sweep never got its MSS / FVG inside the windows and those windows are over */
function buildSetup(ctx, dir, sweep) {
  const { core, m5, A, cfg, asOf, inputs } = ctx, buy = dir === 'bullish', sg = buy ? 1 : -1;
  const ev = [], push = (status, at, extra = {}) => ev.push({ status, at, ...extra });
  const s = { direction: dir, side: buy ? 'BUY' : 'SELL', sweep, mss: null, displacement: null, fvg: null, ob: null, pd: null, session: null, lv: null,
    missing: [], reasons: [], events: ev, status: 'SCANNING', fill: null, result: null, score: null };
  if (sweep.status === 'pending') { s.status = 'SCANNING'; s.missing.push('liquidity sweep not confirmed yet (no close back inside the level)'); return s; }
  if (sweep.status !== 'confirmed') return null;
  const tSweep = U(sweep.confirmation_timestamp), extreme = sweep.sweep_extreme;
  // a setup exists only when the H1 bias at the sweep agrees with its direction
  s.bias = E.marketBias(core, tSweep, cfg.bias);
  if (s.bias.direction !== dir) return null;
  push('SETUP_DETECTED', tSweep, { note: `${sweep.liquidity_level.name} ${sweep.liquidity_level.price} swept (${sweep.timeframe})` });
  s.status = 'SETUP_DETECTED';
  const breached = (from, to) => { for (let j = idxClosingAt(m5, from) + 1; j < m5.length && m5[j].t + STEP <= to; j++) if (sg * (m5[j][buy ? 'l' : 'h'] - extreme) < 0) return m5[j].t + STEP; return null; };

  s.mss = E.mssAfter(core, dir, sweep, cfg);
  if (!s.mss) {
    const end = U(sweep.sweep_time) + cfg.maxBarsSweepToMss * STEP;
    if (asOf >= end) { push('EXPIRED', end, { note: 'no M5 MSS within the window' }); s.status = 'EXPIRED'; s.reasons.push('no M5 MSS followed the sweep'); }
    else s.missing.push(`bullish/bearish M5 MSS by a closed candle (window ends ${cfg.maxBarsSweepToMss} M5 candles after the sweep)`.replace('bullish/bearish', dir));
    return s;
  }
  const tMss = U(s.mss.confirmed_at);
  const b1 = breached(tSweep, tMss);
  if (b1) { push('INVALIDATED', b1, { note: 'sweep extreme breached before the MSS' }); s.status = 'INVALIDATED'; s.reasons.push('sweep extreme breached'); return s; }
  push('WAITING_CONFIRMATION', tMss, { note: `M5 ${s.mss.kind} ${dir} through ${s.mss.level}` });
  s.status = 'WAITING_CONFIRMATION';

  const df = E.displacementAndFvg(core, dir, sweep, s.mss, cfg);
  s.displacement = df.displacement; s.fvg = df.fvg;
  if (!s.fvg) {
    const end = U(s.mss.break_time) + (cfg.maxBarsMssToFvg + 1) * STEP;
    if (asOf >= end) { push('EXPIRED', end, { note: 'no displacement FVG after the MSS' }); s.status = 'EXPIRED'; s.reasons.push(s.displacement ? 'displacement left no valid FVG' : 'no displacement after the MSS'); }
    else s.missing.push(s.displacement ? `valid ${dir} FVG created by the displacement` : `${dir} displacement candle and its FVG`);
    return s;
  }
  const tReady = Math.max(tMss, U(s.fvg.created_at));
  const b2 = breached(tMss, tReady);
  if (b2) { push('INVALIDATED', b2, { note: 'sweep extreme breached before the FVG formed' }); s.status = 'INVALIDATED'; s.reasons.push('sweep extreme breached'); return s; }

  // levels, structure and RR as known at tReady
  const iR = idxClosingAt(m5, tReady), atrR = iR >= 0 ? A[iR] : null;
  if (!atrR) { s.status = 'INVALIDATED'; s.reasons.push('no M5 ATR at the setup time'); push('INVALIDATED', tReady, { note: 'insufficient M5 history' }); return s; }
  const spread = inputs.spreadCheck.value;
  const lv = E.levels(dir, s.fvg, extreme, atrR, spread, cfg); s.lv = lv;
  const opp = E.opposingLiquidity(core, dir, lv.entry, tReady, m5, cfg.risk.opposingLiquidity), rOpp = opp ? lv.rrTo(opp.price) : null;
  lv.opposing = opp; lv.rr_available = rOpp;
  lv.tp1 = lv.at(cfg.risk.tp1R);
  lv.tp2 = rOpp == null || rOpp >= cfg.risk.tp2MaxR ? lv.at(cfg.risk.tp2MaxR) : opp.price;
  lv.rr_tp1 = cfg.risk.tp1R; lv.rr_tp2 = lv.rrTo(lv.tp2);
  s.ob = E.obConfluence(core, dir, s.fvg, extreme, tReady);
  s.pd = E.premiumDiscountFit(core, dir, lv.entry, tReady);
  s.session = E.sessionAt(tReady, ctx.sessions, cfg.sessions.preferred);
  s.bias = E.marketBias(core, tReady, cfg.bias);
  s.score = ctx.score(s, s.bias);
  push('ENTRY_READY', tReady, { price: lv.entry, note: `entry ${lv.entry} (FVG ${s.fvg.lower}-${s.fvg.upper}), SL ${lv.sl}, TP1 ${lv.tp1}, TP2 ${lv.tp2}` });
  s.status = 'ENTRY_READY';
  const invalid = [];
  if (!lv.structural_ok) invalid.push('stop-loss is not beyond the sweep extreme');
  if (lv.risk_atr != null && (lv.risk_atr < cfg.risk.minRiskAtr || lv.risk_atr > cfg.risk.maxRiskAtr)) invalid.push(`stop distance ${lv.risk_atr.toFixed(2)} ATR outside ${cfg.risk.minRiskAtr}-${cfg.risk.maxRiskAtr} ATR`);
  if (rOpp != null && rOpp < cfg.risk.minRR) invalid.push(`opposing liquidity ${opp.name} ${opp.price} too close: only ${rOpp.toFixed(2)}R available (minimum ${cfg.risk.minRR}R)`);
  if (s.fvg.status === 'invalidated' && U(s.fvg.invalidated_at) <= tReady) invalid.push('FVG already invalidated');
  if (invalid.length) { s.reasons.push(...invalid); push('INVALIDATED', tReady, { note: invalid.join('; ') }); s.status = 'INVALIDATED'; return s; }

  // walk forward on closed M5 candles only
  let bars = 0, tp1Hit = false;
  for (let j = iR + 1; j < m5.length; j++) {
    const c = m5[j], close = c.t + STEP;
    if (!s.fill) {
      bars++;
      const touched = buy ? c.l <= lv.entry : c.h >= lv.entry;
      if (!touched) {
        if (bars >= cfg.expiryBars) { push('EXPIRED', close, { note: `entry not reached within ${cfg.expiryBars} M5 candles` }); s.status = 'EXPIRED'; s.reasons.push('entry not reached in time'); return s; }
        continue;
      }
      const confirmed = buy ? c.c >= s.fvg.lower : c.c <= s.fvg.upper;
      if (!confirmed) { push('INVALIDATED', close, { note: 'retrace candle closed through the FVG (entry confirmation failed)' }); s.status = 'INVALIDATED'; s.reasons.push('entry confirmation failed: FVG closed through'); return s; }
      // safety filters and score at the moment of entry
      const blocks = ctx.filtersAt(j, close).filter((f) => !f.pass).map((f) => f.reason);
      const bNow = E.marketBias(core, close, cfg.bias);
      if (bNow.direction !== dir) blocks.push(`H1 bias no longer ${dir} at entry (${bNow.note})`);
      if (s.score.total < cfg.minScore) blocks.push(`confluence score ${s.score.total} below ${cfg.minScore}`);
      if (blocks.length) { push('INVALIDATED', close, { note: blocks.join('; ') }); s.status = 'INVALIDATED'; s.reasons.push(...blocks); return s; }
      s.fill = { at: close, price: lv.entry, candle: c.t };
      push('SIGNAL_ACTIVE', close, { price: lv.entry, note: 'price retraced into the FVG and the candle closed back on the setup side' });
      s.status = 'SIGNAL_ACTIVE';
    }
    const slHit = buy ? c.l <= lv.sl : c.h >= lv.sl, t2 = buy ? c.h >= lv.tp2 : c.l <= lv.tp2, t1 = buy ? c.h >= lv.tp1 : c.l <= lv.tp1;
    if (slHit) { push('STOP_LOSS_HIT', close, { price: lv.sl }); s.status = 'STOP_LOSS_HIT'; s.result = { outcome: 'loss', r: -1, tp1_hit: tp1Hit, closed_at: close }; return s; }
    if (t2) { push('TARGET_HIT', close, { price: lv.tp2, note: 'TP2' }); s.status = 'TARGET_HIT'; s.result = { outcome: 'win', r: Math.round(lv.rr_tp2 * 100) / 100, tp1_hit: true, closed_at: close }; return s; }
    if (t1 && !tp1Hit) { tp1Hit = true; push('TP1_HIT', close, { price: lv.tp1, note: 'TP1 reached (status stays active until TP2 or SL)' }); }
  }
  if (!s.fill) s.missing.push(`price to retrace to the entry ${lv.entry} (50% of the FVG) and the candle to close back on the setup side`);
  s.tp1Hit = tp1Hit;
  return s;
}

module.exports = { buildSetup, idxClosingAt };
