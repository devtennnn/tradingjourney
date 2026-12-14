// AROM Market Brain: a deterministic read of the gold market at the moment a signal fires, and the anonymised prompt the AI panel sees.
// Pure functions (no network, no Deno APIs) so the live function, the historical replay builder and the node tests run the same code.
//
// Inputs are CLOSED candles only, cut at the signal time by the caller: h1 (oldest first, >= 300 for the levels) and m15.
// What it reads: H4 / H1 / M15 structure trend, volatility regime (ATR now vs its 30-day median), trend efficiency, EMA position and slope,
// RSI, where price sits in the 5-day range, how much of the average daily range today already used, the session, the nearest
// resistance / support (KEYZONE midpoints) and whether one sits between the entry and TP1.
// Anonymised for the models: every price is given as (price - entry) / ATR(H1), times as weekday + UTC hour only, so a model cannot
// recognise the date or recall what gold did next.
import { analyzeTF } from "../_shared/intel/structure.mjs";
import { aggregate, TF } from "../_shared/intel/data.mjs";
import { atrA, ema, rsi } from "../arom-llm/ctx.mjs";
import { keyZones, level } from "../keyzones/lib.mjs";

const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
const median = (a) => { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function sessionOf(t) {
  const h = new Date(t * 1000).getUTCHours();
  return h < 7 ? "Asia" : h < 12 ? "London" : h < 16 ? "London-NY overlap" : h < 21 ? "New York" : "late / rollover";
}

/** sig: { side: "BUY"|"SELL", entry, sl, tp1, tp2?, t: signal time (unix s, close of the signal candle), mode, tf: 900|3600 }. */
export function marketRead(h1, m15, sig) {
  if (!Array.isArray(h1) || h1.length < 300 || !Array.isArray(m15) || m15.length < 60) return null;
  const buy = String(sig.side).toUpperCase() === "BUY", dir = buy ? 1 : -1;
  const A1 = atrA(h1, 14), a = A1.at(-1);
  if (!(a > 0)) return null;
  const px = sig.entry, u = (p) => r2((p - px) / a);   // price -> ATR units from entry
  const h4 = aggregate(h1, TF.H1, TF.H4);
  const trend = { H4: h4.length >= 60 ? analyzeTF(h4).trend : "RANGE", H1: analyzeTF(h1).trend, M15: analyzeTF(m15).trend };
  const want = buy ? "BULLISH" : "BEARISH", against = buy ? "BEARISH" : "BULLISH";
  // volatility regime: ATR now vs the median of the last 30 days of H1 ATR
  const volRatio = r2(a / median(A1.slice(-720)));
  const regime = volRatio == null ? "unknown" : volRatio < 0.8 ? "quiet" : volRatio > 1.3 ? "volatile" : "normal";
  // trend efficiency over the last 24 H1 candles (1 = straight line, 0 = pure chop)
  const c = h1.map((b) => b.c), n = c.length - 1;
  let path = 0; for (let i = n - 23; i <= n; i++) path += Math.abs(c[i] - c[i - 1]);
  const eff = r2(Math.abs(c[n] - c[n - 24]) / (path || 1));
  const e20 = ema(c, 20), e50 = ema(c, 50);
  const emaRead = { close_vs_ema20_atr: r2((c[n] - e20[n]) / a), close_vs_ema50_atr: r2((c[n] - e50[n]) / a), ema20_slope_5h_atr: r2((e20[n] - e20[n - 5]) / a), ema20_above_ema50: e20[n] > e50[n] };
  const mc = m15.map((b) => b.c);
  // 5-day range (120 H1 candles)
  const w = h1.slice(-120), hi5 = Math.max(...w.map((b) => b.h)), lo5 = Math.min(...w.map((b) => b.l));
  const pos5 = r2(hi5 > lo5 ? (px - lo5) / (hi5 - lo5) * 100 : 50);
  // today's range vs the 14-day average daily range (UTC days)
  const dayOf = (t) => Math.floor(t / 86400), days = new Map();
  for (const b of h1) { const d = dayOf(b.t), x = days.get(d); if (!x) days.set(d, { h: b.h, l: b.l }); else { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); } }
  const keys = [...days.keys()].sort((x, y) => x - y), today = days.get(keys.at(-1)), prev = keys.slice(-15, -1).map((k) => days.get(k).h - days.get(k).l);
  const adr = prev.length ? prev.reduce((s, x) => s + x, 0) / prev.length : null;
  // resistance / support: KEYZONE midpoints on the same H1 history
  const kz = keyZones(h1);
  const R = kz ? kz.supply.map((z) => level(z)) : [], S = kz ? kz.demand.map((z) => level(z)) : [];
  const risk = Math.abs(px - sig.sl), tp1R = risk > 0 ? Math.abs(sig.tp1 - px) / risk : null;
  const ahead = (buy ? R : S).filter((l) => (l - px) * dir > 0).sort((x, y) => (x - px) * dir - (y - px) * dir);
  const behind = (buy ? S : R).filter((l) => (px - l) * dir > 0).sort((x, y) => (px - x) * dir - (px - y) * dir);
  const firstAheadR = ahead.length && risk > 0 ? r2(Math.abs(ahead[0] - px) / risk) : null;
  const read = {
    side: buy ? "BUY" : "SELL", mode: sig.mode, entry_tf: sig.tf === 3600 ? "H1" : "M15",
    when: { weekday: DAYS[new Date(sig.t * 1000).getUTCDay()], utc_hour: new Date(sig.t * 1000).getUTCHours(), session: sessionOf(sig.t) },
    plan: { risk_atr: r2(risk / a), tp1_r: r2(tp1R), tp2_r: sig.tp2 && risk > 0 ? r2(Math.abs(sig.tp2 - px) / risk) : null, breakeven_win_pct: tp1R ? Math.round(100 / (1 + tp1R)) : null },
    trend: { ...trend, with_h4: trend.H4 === want, against_h4: trend.H4 === against, with_h1: trend.H1 === want, against_h1: trend.H1 === against },
    regime: { label: regime, atr_vs_30d_median: volRatio, trend_efficiency_24h: eff },
    momentum: { ...emaRead, rsi_h1: r2(rsi(c, 14)), rsi_m15: r2(rsi(mc, 14)), move_last_6h_atr: r2((c[n] - c[n - 6]) / a) },
    location: { pct_in_5d_range: pos5, to_5d_high_atr: u(hi5), to_5d_low_atr: u(lo5), today_range_vs_adr_pct: adr ? Math.round((today.h - today.l) / adr * 100) : null },
    levels: { resistance_atr: R.map(u), support_atr: S.map(u), first_level_ahead_r: firstAheadR, level_before_tp1: firstAheadR != null && tp1R != null && firstAheadR < tp1R, nearest_level_behind_atr: behind.length ? u(behind[0]) : null },
  };
  read.flags = flags(read);
  return read;
}

/** plain warnings / supports the brain derives itself (no model involved) */
export function flags(r) {
  const f = [];
  if (r.trend.against_h4) f.push("against the H4 trend");
  if (r.trend.against_h1) f.push("against the H1 trend");
  if (r.trend.with_h4 && r.trend.with_h1) f.push("with H4 and H1 trend");
  if (r.levels.level_before_tp1) f.push(`a ${r.side === "BUY" ? "resistance" : "support"} level sits before TP1 (${r.levels.first_level_ahead_r}R)`);
  if (r.side === "BUY" && r.location.pct_in_5d_range >= 90) f.push("buying near the top of the 5-day range");
  if (r.side === "SELL" && r.location.pct_in_5d_range <= 10) f.push("selling near the bottom of the 5-day range");
  if (r.location.today_range_vs_adr_pct != null && r.location.today_range_vs_adr_pct >= 120) f.push("today already moved more than its average daily range");
  if (r.regime.label === "volatile") f.push("volatile market");
  if (r.regime.trend_efficiency_24h != null && r.regime.trend_efficiency_24h < 0.15) f.push("choppy last 24 h");
  const rs = r.momentum.rsi_h1;
  if (rs != null && ((r.side === "BUY" && rs >= 72) || (r.side === "SELL" && rs <= 28))) f.push("H1 RSI stretched in the trade direction");
  return f;
}

/** last k candles in ATR units from the entry, oldest first: "o h l c" */
export function encodeBars(m, entry, a, k) {
  return m.slice(-k).map((b) => [b.o, b.h, b.l, b.c].map((p) => ((p - entry) / a).toFixed(2)).join(" ")).join("\n");
}

export const PANEL_SYS = `You are one member of a panel that reviews gold (XAUUSD) trade signals from a rule-based engine.
All prices are anonymised: each is given as (price - entry) / ATR(H1), so the entry is 0.00 and 1.00 is one average hourly range. Dates are hidden.
Estimate the probability (0-100) that price reaches TP1 before the stop, using only the market read and the candles given. Compare it with the break-even win rate in the plan.
Weigh trend alignment, levels between entry and TP1, where price sits in its range, volatility, momentum and the session. Be calibrated: do not default to either answer.
Verdict "take" only when your probability is clearly above break-even, otherwise "skip".
Answer with ONE JSON object and nothing else: {"p_tp1":0-100,"verdict":"take"|"skip","reason":"max 25 words"}`;

/** the user message for the panel: the read + the last 12 H1 and 16 M15 candles, all anonymised */
export function panelPrompt(read, h1, m15, entry) {
  const a = atrA(h1, 14).at(-1);
  return `Signal: ${read.side} · engine mode ${read.mode} · entry timeframe ${read.entry_tf}
Plan (entry = 0.00): stop ${read.side === "BUY" ? "-" : "+"}${read.plan.risk_atr} ATR, TP1 = ${read.plan.tp1_r}R, TP2 = ${read.plan.tp2_r ?? "-"}R, break-even win rate ${read.plan.breakeven_win_pct}%
Market read: ${JSON.stringify({ when: read.when, trend: read.trend, regime: read.regime, momentum: read.momentum, location: read.location, levels: read.levels })}
Brain flags: ${read.flags.length ? read.flags.join("; ") : "none"}
Last 12 H1 candles (o h l c, oldest first):
${encodeBars(h1, entry, a, 12)}
Last 16 M15 candles (o h l c, oldest first):
${encodeBars(m15, entry, a, 16)}`;
}

/** parse one model answer; null when unusable */
export function parseVote(txt) {
  const m = String(txt || "").match(/\{[\s\S]*\}/); if (!m) return null;
  try { const j = JSON.parse(m[0]), v = String(j.verdict || "").toLowerCase(); if (v !== "take" && v !== "skip") return null;
    return { verdict: v, p: Math.max(0, Math.min(100, Math.round(Number(j.p_tp1) || 0))), reason: String(j.reason || "").slice(0, 200) }; }
  catch (_) { return null; }
}

/** panel decision: approved when at least `need` of the valid votes say take (errors do not count as take) */
export function consensus(votes, need = 3) {
  const vs = Object.values(votes || {}), ok = vs.filter((v) => v && (v.verdict === "take" || v.verdict === "skip"));
  const takes = ok.filter((v) => v.verdict === "take").length;
  return { valid: ok.length, takes, approved: takes >= need, avg_p: ok.length ? Math.round(ok.reduce((s, v) => s + (v.p || 0), 0) / ok.length) : null };
}

/** replay report. rows: [{ mode, net, votes:{model:{verdict,p}} }]. Compares every signal with the panel-approved ones and each model's take vs skip. */
export function report(rows, models, needs = [3, 4, 5]) {
  const st = (a) => { const n = a.length, s = a.reduce((x, r) => x + r.net, 0); let eq = 0, pk = 0, dd = 0; for (const r of a) { eq += r.net; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
    return { n, avg_r: n ? +(s / n).toFixed(3) : null, total_r: +s.toFixed(1), win_pct: n ? Math.round(100 * a.filter((r) => r.net > 0).length / n) : null, max_dd_r: +dd.toFixed(1) }; };
  const full = rows.filter((r) => models.every((m) => r.votes?.[m] && r.votes[m].verdict !== "error"));
  const out = { rows: rows.length, fully_voted: full.length, all_signals: st(full), panel: {}, models: {}, by_mode: {} };
  for (const k of needs) { const c = full.filter((r) => consensus(pick(r.votes, models), k).approved); out.panel[`approved_${k}of${models.length}`] = st(c); out.panel[`rejected_${k}of${models.length}`] = st(full.filter((r) => !c.includes(r))); }
  for (const m of models) { const v = rows.filter((r) => r.votes?.[m]); out.models[m] = { votes: v.length, errors: v.filter((r) => r.votes[m].verdict === "error").length,
    take: st(v.filter((r) => r.votes[m].verdict === "take")), skip: st(v.filter((r) => r.votes[m].verdict === "skip")),
    tokens_in: v.reduce((s, r) => s + (r.votes[m].tin || 0), 0), tokens_out: v.reduce((s, r) => s + (r.votes[m].tout || 0), 0), cost: +v.reduce((s, r) => s + (r.votes[m].cost || 0), 0).toFixed(4) }; }
  for (const md of [...new Set(full.map((r) => r.mode))]) { const a = full.filter((r) => r.mode === md); out.by_mode[md] = { all: st(a), approved_3: st(a.filter((r) => consensus(pick(r.votes, models), 3).approved)) }; }
  return out;
}
const pick = (votes, models) => Object.fromEntries(models.map((m) => [m, votes?.[m]]));
