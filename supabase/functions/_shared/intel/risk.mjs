// AROM INTELLIGENCE · Phase 8 · risk engine (pure: no network, no database).
// It turns a PENDING_RISK signal into APPROVED (with a lot size) or REJECTED (with every failed check).
// Rules: no guessed values. Without a complete contract specification (owner settings copied from the broker's sheet), a fresh
// bid / ask quote (SiftingIO via market-data) and account figures, the answer is REJECTED. No AI model is involved anywhere here. Nothing here places an order.

export const RISK_DEFAULT = {
  mode: "PAPER_TRADING",       // ANALYSIS_ONLY | SIGNAL_ONLY | PAPER_TRADING | LIVE_TRADING
  killSwitch: false,
  riskPct: 0.5,                // risk per trade, % of balance
  maxRiskPct: 1.0,             // hard ceiling after rounding to the broker's volume step
  dailyLossPct: 2.0,           // realized loss today (UTC) + this trade's risk may not exceed this
  maxPositions: 1,
  minRR: 2,                    // reward : risk measured from the executable side of the quote (spread included)
  maxConsecLosses: 3,
  lockHours: 24,               // pause after maxConsecLosses, counted from the last loss
  maxSpreadRiskFrac: 0.25,     // the spread may use at most this share of the stop distance
  commissionPerLot: 0,         // round-turn commission per lot in account currency (owner sets it; 0 = not configured)
  specMaxAgeH: 24,
  quoteMaxAgeS: 60,
  marginUsePct: 50,            // the new position may use at most this % of free margin
};

const LIVE_ENABLED = false;    // Phase 13 only, after the owner's explicit approval
const num = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));
const fin = (x) => Number.isFinite(num(x));
const r2 = (x) => Math.round(x * 100) / 100;
const rp = (x, d = 5) => Math.round(x * 10 ** d) / 10 ** d;

/** Floor a volume to the broker's step without floating-point drift (0.07 / 0.01 must stay 7 steps). */
export function floorStep(v, step) {
  if (!(step > 0)) return NaN;
  const n = Math.floor(v / step + 1e-9);
  const d = Math.max(0, (String(step).split(".")[1] || "").length);
  return Number((n * step).toFixed(d));
}

/** Executable prices: a BUY fills at the ask and its stop / target trigger on the bid; a SELL the reverse. */
export function executable(side, quote, stop, tp) {
  const bid = num(quote.bid), ask = num(quote.ask);
  const entry = side === "BUY" ? ask : bid;
  const risk = side === "BUY" ? entry - stop : stop - entry;
  const reward = side === "BUY" ? tp - entry : entry - tp;
  return { entry, risk, reward, spread: ask - bid, rr: risk > 0 ? reward / risk : NaN };
}

/**
 * Lot size for a fixed money risk. Loss per lot = stop distance / tick size × loss tick value (+ commission).
 * Floored to the volume step. Below the minimum volume, the minimum is used only if its risk stays within maxRiskPct.
 */
export function positionSize({ balance, riskPct, maxRiskPct, riskDist, spec, lossTickValue, commissionPerLot = 0 }) {
  const lossPerLot = (riskDist / spec.tickSize) * lossTickValue + commissionPerLot;
  if (!(lossPerLot > 0)) return { ok: false, code: "SIZE", detail: "loss per lot is not positive" };
  const target = balance * riskPct / 100, cap = balance * maxRiskPct / 100;
  let lots = floorStep(target / lossPerLot, spec.volumeStep), note = null;
  if (lots < spec.minVolume) {
    if (spec.minVolume * lossPerLot <= cap) { lots = spec.minVolume; note = `minimum volume ${spec.minVolume} used (its risk is within ${maxRiskPct}%)`; }
    else return { ok: false, code: "SIZE", detail: `minimum volume ${spec.minVolume} would risk ${r2(spec.minVolume * lossPerLot)} (> ${maxRiskPct}% = ${r2(cap)})`, lossPerLot };
  }
  if (lots > spec.maxVolume) { lots = floorStep(spec.maxVolume, spec.volumeStep); note = `capped at the maximum volume ${spec.maxVolume}`; }
  const risk = lots * lossPerLot;
  if (risk > cap + 1e-9) return { ok: false, code: "SIZE", detail: `risk ${r2(risk)} above ${maxRiskPct}%`, lossPerLot };
  return { ok: true, lots, lossPerLot, riskAmount: risk, riskPct: (risk / balance) * 100, note };
}

/** Margin for a CFD-style contract: lots × contract size × price / leverage (in the quote currency). */
export const marginFor = (lots, spec, price, leverage) => (lots * spec.contractSize * price) / leverage;

function specIssues(spec, now, o) {
  if (!spec) return "no contract specification from the broker";
  const need = ["tickSize", "contractSize", "minVolume", "maxVolume", "volumeStep"];
  const bad = need.filter((k) => !(num(spec[k]) > 0));
  if (bad.length) return "specification missing " + bad.join(", ");
  if (!fin(spec.fetchedAt) || now - spec.fetchedAt > o.specMaxAgeH * 3600) return `specification older than ${o.specMaxAgeH} h`;
  return null;
}
function quoteIssues(q, now, o) {
  if (!q) return "no broker quote";
  if (!(num(q.bid) > 0) || !(num(q.ask) > 0) || num(q.ask) < num(q.bid)) return "quote has no valid bid / ask";
  if (!(num(q.lossTickValue) > 0)) return "quote has no loss tick value";
  if (!fin(q.time) || now - q.time > o.quoteMaxAgeS) return `quote older than ${o.quoteMaxAgeS} s`;
  return null;
}

/**
 * assess({ signal, account, spec, quote, state, config, now }) -> { status: APPROVED | REJECTED, checks, failed, size, exec, mode }
 *   signal  {side BUY|SELL, status, stop, tp, valid_until (s), dedupe_key}
 *   account {balance, equity, freeMargin, leverage, currency, source}
 *   spec    {tickSize, contractSize, minVolume, maxVolume, volumeStep, stopsLevel (points), point, fetchedAt (s)}
 *   quote   {bid, ask, lossTickValue, time (s)}
 *   state   {openPositions, openKeys[], realizedToday (signed), consecutiveLosses, lastLossAt (s)}
 * Every check is evaluated and reported, so a rejection lists all reasons, not only the first.
 */
export function assess({ signal, account, spec, quote, state, config, now }) {
  const o = { ...RISK_DEFAULT, ...(config || {}) };
  const checks = [];
  const add = (code, pass, detail) => checks.push({ code, pass: !!pass, detail });
  const sig = signal || {};
  const stop = num(sig.stop), tp = num(sig.tp);

  add("KILL_SWITCH", !o.killSwitch, o.killSwitch ? "kill switch is on: no new risk" : "off");
  const modeOk = o.mode === "PAPER_TRADING" || (o.mode === "LIVE_TRADING" && LIVE_ENABLED);
  add("MODE", modeOk, modeOk ? o.mode : o.mode === "LIVE_TRADING" ? "live trading is not enabled in this version" : `${o.mode}: signals are not sized in this mode`);
  const sigOk = (sig.side === "BUY" || sig.side === "SELL") && sig.status === "PENDING_RISK" && fin(stop) && fin(tp) && fin(sig.valid_until) && now < sig.valid_until;
  add("SIGNAL", sigOk, sigOk ? `${sig.side} pending risk` : "signal is not an open PENDING_RISK BUY / SELL with stop, target and validity");

  const sErr = specIssues(spec, now, o);
  add("SPECS", !sErr, sErr || `tick ${spec.tickSize}, contract ${spec.contractSize}, volume ${spec.minVolume}-${spec.maxVolume} step ${spec.volumeStep}`);
  const qErr = quoteIssues(quote, now, o);
  add("QUOTE", !qErr, qErr || `bid ${quote.bid} / ask ${quote.ask}`);
  const accOk = account && num(account.balance) > 0 && num(account.equity) > 0 && String(account.currency || "").toUpperCase() === "USD";
  add("ACCOUNT_DATA", accOk, accOk ? `${account.source || "account"} balance ${r2(num(account.balance))} ${account.currency}` : !account ? "no account figures" : String(account.currency || "").toUpperCase() !== "USD" ? `account currency ${account.currency || "unknown"}: only USD accounts are sized in this version` : "balance / equity missing");

  const st = state || {};
  const stateOk = st && fin(st.openPositions) && fin(st.realizedToday) && fin(st.consecutiveLosses);
  add("STATE", stateOk, stateOk ? "trade history read" : "trade history unavailable");
  add("OPEN_POSITIONS", stateOk && st.openPositions < o.maxPositions, stateOk ? `${st.openPositions} open (max ${o.maxPositions})` : "unknown");
  add("DUPLICATE", stateOk && !(st.openKeys || []).includes(sig.dedupe_key), stateOk ? ((st.openKeys || []).includes(sig.dedupe_key) ? "this setup already has an open trade" : "none") : "unknown");
  const locked = stateOk && st.consecutiveLosses >= o.maxConsecLosses && fin(st.lastLossAt) && now - st.lastLossAt < o.lockHours * 3600;
  add("CONSECUTIVE_LOSSES", stateOk && !locked, stateOk ? (locked ? `${st.consecutiveLosses} losses in a row: paused until ${new Date((st.lastLossAt + o.lockHours * 3600) * 1000).toISOString()}` : `${st.consecutiveLosses} in a row (lock at ${o.maxConsecLosses})`) : "unknown");

  let exec = null, size = null;
  const base = !sErr && !qErr && accOk && sigOk;
  if (base) {
    const x = executable(sig.side, quote, stop, tp);
    exec = { entry: x.entry, stop, tp, risk: rp(x.risk), reward: rp(x.reward), spread: rp(x.spread), rr: fin(x.rr) ? r2(x.rr) : null };
    const live = x.risk > 0 && x.reward > 0;
    add("PRICE_IN_RANGE", live, live ? "price between stop and target" : "the executable price is already beyond the stop or the target");
    const minDist = num(spec.stopsLevel) > 0 && num(spec.point) > 0 ? num(spec.stopsLevel) * num(spec.point) : 0;
    add("STOPS_LEVEL", live && x.risk >= minDist && x.reward >= minDist, minDist ? `broker minimum distance ${rp(minDist)}` : "broker reports no minimum distance");
    add("RR_AFTER_SPREAD", live && x.rr >= o.minRR, live ? `${r2(x.rr)} (min ${o.minRR})` : "n/a");
    add("SPREAD", live && x.spread <= o.maxSpreadRiskFrac * x.risk, live ? `spread ${rp(x.spread)} = ${Math.round((x.spread / x.risk) * 100)}% of the stop distance (max ${Math.round(o.maxSpreadRiskFrac * 100)}%)` : "n/a");
    if (live) {
      const ps = positionSize({ balance: num(account.balance), riskPct: o.riskPct, maxRiskPct: o.maxRiskPct, riskDist: x.risk, spec: { ...spec, tickSize: num(spec.tickSize), minVolume: num(spec.minVolume), maxVolume: num(spec.maxVolume), volumeStep: num(spec.volumeStep) }, lossTickValue: num(quote.lossTickValue), commissionPerLot: o.commissionPerLot });
      add("SIZE", ps.ok, ps.ok ? `${ps.lots} lots, risk ${r2(ps.riskAmount)} (${r2(ps.riskPct)}%)${ps.note ? "; " + ps.note : ""}` : ps.detail);
      if (ps.ok) {
        size = { lots: ps.lots, risk_amount: r2(ps.riskAmount), risk_pct: r2(ps.riskPct), loss_per_lot: r2(ps.lossPerLot), commission_per_lot: o.commissionPerLot, note: ps.note };
        const limit = num(account.balance) * o.dailyLossPct / 100, lostToday = Math.max(0, -num(st.realizedToday));
        add("DAILY_LOSS", stateOk && lostToday + ps.riskAmount <= limit + 1e-9, stateOk ? `lost today ${r2(lostToday)} + this risk ${r2(ps.riskAmount)} vs limit ${r2(limit)} (${o.dailyLossPct}%)` : "unknown");
        const lev = num(account.leverage), fm = fin(account.freeMargin) ? num(account.freeMargin) : num(account.equity);
        if (lev > 0) {
          const m = marginFor(ps.lots, { contractSize: num(spec.contractSize) }, x.entry, lev);
          size.margin = r2(m);
          add("MARGIN", m <= fm * o.marginUsePct / 100, `margin ${r2(m)} vs ${o.marginUsePct}% of free margin ${r2(fm)} (leverage 1:${lev})`);
        } else add("MARGIN", false, "account leverage unknown: margin cannot be checked");
      }
    }
  }
  if (!base || !size) {
    for (const c of ["PRICE_IN_RANGE", "STOPS_LEVEL", "RR_AFTER_SPREAD", "SPREAD", "SIZE", "DAILY_LOSS", "MARGIN"]) if (!checks.some((k) => k.code === c)) add(c, false, "not evaluated: an earlier input is missing");
  }
  const failed = checks.filter((c) => !c.pass).map((c) => c.code);
  return { status: failed.length ? "REJECTED" : "APPROVED", failed, checks, size: failed.length ? null : size, sized_preview: size, exec, mode: o.mode };
}

/**
 * SIGNAL_ONLY mode (AI Desk v2): the desk publishes BUY / SELL ideas and places no trade, so nothing is sized.
 * No contract specification, account figures, lot size, margin or daily-loss check is involved here.
 * What is still required: kill switch off, an open PENDING_RISK signal, a fresh real bid / ask, the price still between stop and target,
 * reward : risk after the spread >= minRR, a spread no larger than maxSpreadRiskFrac of the stop distance,
 * and no other active (RISK_APPROVED) signal with the same setup key.
 *   state {activeKeys[], openSignals} (dedupe keys of signals still active, and how many tracked signals are open)
 * -> { status: APPROVED | REJECTED, failed, checks, exec, size: null, mode: "SIGNAL_ONLY" }
 */
export function assessSignal({ signal, quote, state, config, now }) {
  const o = { ...RISK_DEFAULT, ...(config || {}) };
  const checks = [];
  const add = (code, pass, detail) => checks.push({ code, pass: !!pass, detail });
  const sig = signal || {};
  const stop = num(sig.stop), tp = num(sig.tp);
  add("KILL_SWITCH", !o.killSwitch, o.killSwitch ? "kill switch is on: no new signals" : "off");
  const sigOk = (sig.side === "BUY" || sig.side === "SELL") && sig.status === "PENDING_RISK" && fin(stop) && fin(tp) && fin(sig.valid_until) && now < sig.valid_until;
  add("SIGNAL", sigOk, sigOk ? `${sig.side} pending risk` : "signal is not an open PENDING_RISK BUY / SELL with stop, target and validity");
  let qErr = null;
  if (!quote) qErr = "no live quote";
  else if (!(num(quote.bid) > 0) || !(num(quote.ask) > 0) || num(quote.ask) < num(quote.bid)) qErr = "quote has no valid bid / ask";
  else if (!fin(quote.time) || now - quote.time > o.quoteMaxAgeS) qErr = `quote older than ${o.quoteMaxAgeS} s`;
  add("QUOTE", !qErr, qErr || `bid ${quote.bid} / ask ${quote.ask}`);
  const keys = state && Array.isArray(state.activeKeys) ? state.activeKeys : null;
  const openN = state && Number.isFinite(state.openSignals) ? state.openSignals : null;
  add("OPEN_SIGNALS", openN !== null && openN < o.maxPositions, openN === null ? "tracked signals unavailable" : `${openN} active (max ${o.maxPositions})`);
  add("DUPLICATE", !!keys && !keys.includes(sig.dedupe_key), !keys ? "active signals unavailable" : keys.includes(sig.dedupe_key) ? "this setup already has an active signal" : "none");
  let exec = null;
  if (sigOk && !qErr) {
    const x = executable(sig.side, quote, stop, tp);
    exec = { entry: x.entry, stop, tp, risk: rp(x.risk), reward: rp(x.reward), spread: rp(x.spread), rr: fin(x.rr) ? r2(x.rr) : null };
    const live = x.risk > 0 && x.reward > 0;
    add("PRICE_IN_RANGE", live, live ? "price between stop and target" : "the executable price is already beyond the stop or the target");
    add("RR_AFTER_SPREAD", live && x.rr >= o.minRR, live ? `${r2(x.rr)} (min ${o.minRR})` : "n/a");
    add("SPREAD", live && x.spread <= o.maxSpreadRiskFrac * x.risk, live ? `spread ${rp(x.spread)} = ${Math.round((x.spread / x.risk) * 100)}% of the stop distance (max ${Math.round(o.maxSpreadRiskFrac * 100)}%)` : "n/a");
  } else for (const c of ["PRICE_IN_RANGE", "RR_AFTER_SPREAD", "SPREAD"]) add(c, false, "not evaluated: an earlier input is missing");
  const failed = checks.filter((c) => !c.pass).map((c) => c.code);
  return { status: failed.length ? "REJECTED" : "APPROVED", failed, checks, size: null, exec, mode: "SIGNAL_ONLY" };
}

/** Config from ai_bot_config strings (unknown keys ignored, bad numbers fall back to the default). */
export function riskConfig(c = {}) {
  const n = (k, d) => (fin(c[k]) ? num(c[k]) : d);
  return {
    mode: ["ANALYSIS_ONLY", "SIGNAL_ONLY", "PAPER_TRADING", "LIVE_TRADING"].includes(c.intel_trading_mode) ? c.intel_trading_mode : RISK_DEFAULT.mode,
    killSwitch: String(c.intel_kill_switch || "").toLowerCase() === "on",
    riskPct: Math.min(n("intel_risk_pct", RISK_DEFAULT.riskPct), 1),          // never above 1 % whatever is typed
    maxRiskPct: Math.min(n("intel_max_risk_pct", RISK_DEFAULT.maxRiskPct), 1),
    dailyLossPct: Math.min(n("intel_daily_loss_pct", RISK_DEFAULT.dailyLossPct), 2),
    maxPositions: Math.min(n("intel_max_positions", RISK_DEFAULT.maxPositions), 1),
    minRR: Math.max(n("intel_min_rr", RISK_DEFAULT.minRR), 2),
    maxConsecLosses: n("intel_max_consec_losses", RISK_DEFAULT.maxConsecLosses),
    commissionPerLot: n("intel_commission_per_lot", RISK_DEFAULT.commissionPerLot),
  };
}

/** Today's realized P&L, open positions and the current losing streak from trade rows (newest first not required). */
export function tradeState(trades, now) {
  const day = now - (now % 86400);
  const rows = (trades || []).slice().sort((a, b) => (a.closed_at || Infinity) - (b.closed_at || Infinity));
  const open = rows.filter((t) => t.status === "OPEN");
  const closed = rows.filter((t) => t.status === "CLOSED" && fin(t.pnl) && fin(t.closed_at));
  let streak = 0, lastLossAt = null;
  for (let i = closed.length - 1; i >= 0; i--) { if (num(closed[i].pnl) < 0) { streak++; if (lastLossAt === null) lastLossAt = closed[i].closed_at; } else break; }
  return {
    openPositions: open.length, openKeys: open.map((t) => t.dedupe_key).filter(Boolean),
    realizedToday: closed.filter((t) => t.closed_at >= day).reduce((s, t) => s + num(t.pnl), 0),
    realizedTotal: closed.reduce((s, t) => s + num(t.pnl), 0),
    consecutiveLosses: streak, lastLossAt,
  };
}

/**
 * Paper contract specification from the owner's settings (copied from the broker's contract sheet). Nothing is filled in by the code:
 * a missing value leaves the specification incomplete and the SPECS check fails.
 * Tick value per lot = tick size × contract size. This holds for a contract quoted in USD on a USD account (XAUUSD on a USD paper account).
 */
export function paperSpec(c = {}, now) {
  const n = (k) => (fin(c[k]) && num(c[k]) > 0 ? num(c[k]) : null);
  const spec = { tickSize: n("intel_tick_size"), contractSize: n("intel_contract_size"), minVolume: n("intel_volume_min"), maxVolume: n("intel_volume_max"),
    volumeStep: n("intel_volume_step"), stopsLevel: fin(c.intel_stops_level) ? num(c.intel_stops_level) : 0, point: n("intel_tick_size"), fetchedAt: now, source: "owner settings" };
  const leverage = n("intel_leverage");
  const tickValue = spec.tickSize && spec.contractSize ? spec.tickSize * spec.contractSize : null;
  return { spec, leverage, tickValue };
}

/**
 * Quote for the risk engine from the market-data answer (SiftingIO). Needs a real bid and ask with a provider timestamp, not served stale.
 * Returns { quote } or { quote: null, error }.
 */
export function quoteFromMarket(ans, tickValue) {
  const q = ans && ans.quote;
  if (!ans || ans.error || !q) return { quote: null, error: `market-data: ${(ans && ans.error) || "no answer"}` };
  if (ans.meta && ans.meta.served_stale) return { quote: null, error: `market-data served a stale quote (${ans.meta.reason || "unknown"})` };
  if (!(num(q.bid) > 0) || !(num(q.ask) > 0)) return { quote: null, error: "the provider gave no bid / ask (a single price cannot show the spread)" };
  const t = Date.parse(q.timestamp);
  if (!Number.isFinite(t)) return { quote: null, error: "the provider quote has no timestamp" };
  return { quote: { bid: num(q.bid), ask: num(q.ask), lossTickValue: tickValue, time: Math.floor(t / 1000), source: q.source || "siftingio" } };
}
