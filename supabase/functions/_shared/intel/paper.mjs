// AROM INTELLIGENCE · Phase 9 · paper execution and trade management (pure: no network, no database).
// A risk-approved signal becomes a simulated trade filled at the executable side of the quote the risk engine used.
// The open trade is managed on closed M1 candles: stop, target, break-even after +1R, and a time stop.
// Rules: one bar touching both the stop and the target counts as the stop (worst case); a gap beyond the stop fills at the bar open.
// Nothing here sends an order to any broker.

export const PAPER_DEFAULT = { beAtR: 1, maxHoldH: 24 };
const num = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));
const r2 = (x) => Math.round(x * 100) / 100;
const rp = (x) => Math.round(x * 1e5) / 1e5;

/** Trade row from an approved assessment. Returns { trade } or { error } (never a partial trade). */
export function openTrade({ signal, res, spec, tickValue, commissionPerLot = 0, mode = "PAPER_TRADING", symbol, now }) {
  if (!res || res.status !== "APPROVED" || !res.size || !res.exec) return { error: "assessment not approved" };
  if (mode !== "PAPER_TRADING") return { error: `${mode}: no paper execution` };
  const lots = num(res.size.lots), entry = num(res.exec.entry), stop = num(res.exec.stop), tp = num(res.exec.tp);
  if (![lots, entry, stop, tp, num(spec?.tickSize), num(tickValue)].every(Number.isFinite)) return { error: "approved assessment is missing a number" };
  return { trade: {
    signal_id: signal.id, dedupe_key: signal.dedupe_key, mode, symbol, side: signal.side, lots, entry, stop, initial_stop: stop, tp,
    status: "OPEN", opened_at: now, risk_amount: num(res.size.risk_amount), tick_size: num(spec.tickSize), tick_value: num(tickValue),
    commission: r2(commissionPerLot * lots), spread: num(res.exec.spread), be_moved: false, last_checked_at: now,
  } };
}

/**
 * SIGNAL_ONLY outcome tracking (AI Desk v2): an approved signal is recorded as if entered at the executable price the risk check used,
 * with no money involved. Units: 1 unit, tick 0.01 worth 0.01, so pnl = the price move per ounce and r_multiple = move / stop distance.
 * It is then managed by manage() on M1 candles like a paper trade (pass { beAtR: 0 }: no break-even move is assumed for members).
 */
export function openSignalTrack({ signal, res, symbol, now }) {
  if (!res || res.status !== "APPROVED" || !res.exec) return { error: "signal not approved" };
  const entry = num(res.exec.entry), stop = num(res.exec.stop), tp = num(res.exec.tp), risk = Math.abs(entry - stop);
  if (![entry, stop, tp].every(Number.isFinite) || !(risk > 0)) return { error: "approved signal is missing a price" };
  return { trade: {
    signal_id: signal.id, dedupe_key: signal.dedupe_key, mode: "SIGNAL_ONLY", symbol, side: signal.side, lots: 1, entry, stop, initial_stop: stop, tp,
    status: "OPEN", opened_at: now, risk_amount: rp(risk), tick_size: 0.01, tick_value: 0.01, commission: 0, spread: num(res.exec.spread) || 0, be_moved: false, last_checked_at: now,
  } };
}

/** Money result of closing at `exit`: price distance in ticks × tick value × lots, minus the round-turn commission. */
export function pnlOf(t, exit) {
  const dir = t.side === "BUY" ? 1 : -1;
  return r2(((dir * (exit - t.entry)) / t.tick_size) * t.tick_value * t.lots - (num(t.commission) || 0));
}

/**
 * Manage an open trade over closed M1 bars newer than last_checked_at.
 * Bars are mid prices; the exit side is derived with the spread recorded at entry (BUY exits on the bid = mid − spread/2).
 * Returns { trade (updated copy), events: [] }. trade.status becomes CLOSED with close_price / close_reason / pnl / r_multiple.
 */
export function manage(trade, bars, now, opt = {}) {
  const o = { ...PAPER_DEFAULT, ...opt };
  const t = { ...trade }, events = [];
  if (t.status !== "OPEN") return { trade: t, events };
  const long = t.side === "BUY", half = (num(t.spread) || 0) / 2;
  const exitSide = (mid) => (long ? mid - half : mid + half);
  const risk0 = Math.abs(t.entry - t.initial_stop);
  const todo = (bars || []).filter((b) => b.t > t.last_checked_at - 60 && b.t + 60 <= now && b.t >= t.opened_at - 60).sort((a, b) => a.t - b.t);
  const close = (price, reason, at) => {
    t.status = "CLOSED"; t.close_price = rp(price); t.close_reason = reason; t.closed_at = at;
    t.pnl = pnlOf(t, price); t.r_multiple = t.risk_amount > 0 ? r2(t.pnl / t.risk_amount) : null;
    events.push({ code: "TRADE_CLOSED", reason, price: t.close_price, pnl: t.pnl });
  };
  for (const b of todo) {
    const lo = exitSide(b.l), hi = exitSide(b.h), op = exitSide(b.o);
    const stopHit = long ? lo <= t.stop : hi >= t.stop;
    const tpHit = long ? hi >= t.tp : lo <= t.tp;
    const reasonStop = t.be_moved ? "BREAKEVEN" : "STOP";
    if (stopHit) { const gap = long ? op < t.stop : op > t.stop; close(gap ? op : t.stop, reasonStop + (gap ? "_GAP" : ""), b.t + 60); break; }
    if (tpHit) { close(t.tp, "TARGET", b.t + 60); break; }
    // break-even: applied from the next bar (the bar's order of high and low is unknown)
    if (!t.be_moved && o.beAtR > 0 && risk0 > 0) {
      const fav = long ? hi - t.entry : t.entry - lo;
      if (fav >= o.beAtR * risk0) { t.stop = t.entry; t.be_moved = true; events.push({ code: "STOP_TO_BREAKEVEN", at: b.t + 60 }); }
    }
    t.last_checked_at = b.t + 60;
  }
  if (t.status === "OPEN" && now - t.opened_at >= o.maxHoldH * 3600) {
    const last = todo.at(-1) || (bars || []).filter((b) => b.t + 60 <= now).sort((a, b) => a.t - b.t).at(-1);
    if (last && now - (last.t + 60) <= 600) close(exitSide(last.c), "TIME", now);
    else events.push({ code: "TIME_STOP_NO_PRICE", detail: "time stop due but no recent bar: stays open" });
  }
  if (t.status === "OPEN" && todo.length) t.last_checked_at = Math.max(t.last_checked_at, todo.at(-1).t + 60);
  return { trade: t, events };
}

/** Pick one price series from stored candles: for each time, the row from the most recent feed source when present. */
export function pickBars(rows) {
  if (!rows || !rows.length) return [];
  const latest = rows.reduce((a, b) => (b.t > a.t ? b : a)).source;
  const by = new Map();
  for (const r of rows) { const cur = by.get(r.t); if (!cur || (r.source === latest && cur.source !== latest)) by.set(r.t, r); }
  return [...by.values()].sort((a, b) => a.t - b.t).map((r) => ({ t: r.t, o: num(r.o), h: num(r.h), l: num(r.l), c: num(r.c), source: r.source }));
}

/** Paper account summary from trade rows. */
export function paperStats(trades, startBalance) {
  const closed = (trades || []).filter((t) => t.status === "CLOSED" && Number.isFinite(num(t.pnl)));
  const pnl = closed.reduce((s, t) => s + num(t.pnl), 0), wins = closed.filter((t) => num(t.pnl) > 0).length;
  const rs = closed.map((t) => num(t.r_multiple)).filter(Number.isFinite);
  return { start_balance: startBalance, balance: r2(startBalance + pnl), realized_pnl: r2(pnl), closed: closed.length, wins, losses: closed.length - wins,
    win_rate: closed.length ? r2((wins / closed.length) * 100) : null, avg_r: rs.length ? r2(rs.reduce((s, x) => s + x, 0) / rs.length) : null,
    open: (trades || []).filter((t) => t.status === "OPEN").length, note: closed.length < 30 ? "fewer than 30 closed trades: no conclusion possible" : null };
}
