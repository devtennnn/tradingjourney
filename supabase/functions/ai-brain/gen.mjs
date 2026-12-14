// AROM Market Brain · SIGNAL GENERATION research (backtest only, nothing here posts or reaches members).
// The panel looks at the gold market at a fixed time grid (no engine signal) and each model answers BUY, SELL or NONE with its own stop
// and target. A trade is opened only when at least `need` models agree on the same side; stop and target are the median of those models.
// Pure functions (no network) so the edge function and the node tests run the same code.
//
// Anonymised like the vote prompt: every price is (price - current price) / ATR(H1), times are weekday + UTC hour, so a model cannot
// recognise the date or recall what gold did next. Outcome: M15 candles after the decision, stop checked before target inside one
// candle (conservative), open trades closed at the last candle (24 h), spread charged as spread / risk.
import { marketRead, encodeBars } from "./brain.mjs";
import { atrA } from "../arom-llm/ctx.mjs";

const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/** side-free market read at time t (unix s, a candle close). h1 / m15 must already be cut at t. */
export function genRead(h1, m15, t) {
  if (!Array.isArray(m15) || !m15.length) return null;
  const px = m15.at(-1).c, a = atrA(h1 || [], 14).at(-1);
  if (!(a > 0)) return null;
  const r = marketRead(h1, m15, { side: "BUY", entry: px, sl: px - a, tp1: px + a, t, mode: "gen", tf: 900 });
  if (!r) return null;
  return {
    atr: a, price: px,
    read: { when: r.when, trend: { H4: r.trend.H4, H1: r.trend.H1, M15: r.trend.M15 }, regime: r.regime, momentum: r.momentum,
      location: r.location, levels: { resistance_atr: r.levels.resistance_atr, support_atr: r.levels.support_atr } },
  };
}

export const GEN_SYS = `You are one member of a panel that decides whether to open a gold (XAUUSD) trade right now.
All prices are anonymised: each is given as (price - current price) / ATR(H1), so the current price is 0.00 and 1.00 is one average hourly range. Dates are hidden.
Choose "buy", "sell" or "none". Most of the time the honest answer is "none": trade only when the market read gives a clear edge after costs.
If you trade, set the stop distance in ATR (0.5 to 2.5) and the target as a multiple of that stop (1 to 3), and estimate the probability (0-100) that the target is hit before the stop within 24 hours.
Weigh trend alignment across H4 / H1 / M15, nearby support and resistance, where price sits in its range, volatility, momentum and the session.
Answer with ONE JSON object and nothing else: {"action":"buy"|"sell"|"none","sl_atr":number,"tp_r":number,"p":0-100,"reason":"max 25 words"}`;

export function genPrompt(g, h1, m15) {
  const a = g.atr, px = g.price;
  return `Market read: ${JSON.stringify(g.read)}
Last 12 H1 candles (o h l c, oldest first):
${encodeBars(h1, px, a, 12)}
Last 16 M15 candles (o h l c, oldest first):
${encodeBars(m15, px, a, 16)}`;
}

export function parseGen(txt) {
  const m = String(txt || "").match(/\{[\s\S]*\}/); if (!m) return null;
  try {
    const j = JSON.parse(m[0]), act = String(j.action || "").toLowerCase();
    if (!["buy", "sell", "none"].includes(act)) return null;
    const cl = (x, lo, hi, d) => { const v = Number(x); return isFinite(v) && v > 0 ? Math.max(lo, Math.min(hi, v)) : d; };
    return { verdict: act, sl_atr: act === "none" ? null : r2(cl(j.sl_atr, 0.5, 2.5, 1)), tp_r: act === "none" ? null : r2(cl(j.tp_r, 1, 3, 1.5)),
      p: Math.max(0, Math.min(100, Math.round(Number(j.p) || 0))), reason: String(j.reason || "").slice(0, 200) };
  } catch (_) { return null; }
}

/** panel decision: a side when at least `need` valid answers pick it (errors count as no answer) */
export function genConsensus(votes, need = 3) {
  const ok = Object.values(votes || {}).filter((v) => v && ["buy", "sell", "none"].includes(v.verdict));
  for (const side of ["buy", "sell"]) {
    const s = ok.filter((v) => v.verdict === side);
    if (s.length >= need) return { side, n: s.length, valid: ok.length, sl_atr: median(s.map((v) => v.sl_atr)), tp_r: median(s.map((v) => v.tp_r)) };
  }
  return { side: null, valid: ok.length };
}

/** fut: [[h,l,c], ...] M15 candles after the decision in ATR units from the entry. Returns net R after the spread. */
export function simTrade(fut, side, sl_atr, tp_r, cost_atr = 0) {
  const d = side === "buy" ? 1 : -1, tp = sl_atr * tp_r; let res = null;
  for (const [h, l] of fut) {
    const adverse = d > 0 ? -l : h, favor = d > 0 ? h : -l;
    if (adverse >= sl_atr) { res = -1; break; }            // stop first when both are inside one candle
    if (favor >= tp) { res = tp_r; break; }
  }
  if (res == null) res = fut.length ? (d * fut.at(-1)[2]) / sl_atr : 0;
  return +(res - cost_atr / sl_atr).toFixed(3);
}

/** decision points every `every` seconds on the M15 close grid, with `futN` closed M15 candles after each. Candles oldest first. */
export function genPoints(h1, m15, { every = 4 * 3600, futN = 96, spread = 0.4, from = 0, skip = 0, take = Infinity, keepH1 = 800, t0 = null } = {}) {
  const out = []; let j = 0, k = -1;   // k = index of the eligible time slot (stable across calls, so a run can be built in parts)
  for (let i = 0; i < m15.length; i++) {
    const t = m15[i].t + 900;
    if (t % every || t < from) continue;
    if (i + futN >= m15.length) break;
    if (m15[i + 1].t - t > 3 * 3600) continue;                // market about to close (weekend / break): no new trade
    k = t0 != null ? Math.floor((t - t0) / every) : k + 1;      // slot: fixed time grid from t0 when given (stable while the data window moves)
    if (k < skip) continue; if (k >= skip + take || out.length >= take) break;
    while (j < h1.length && h1[j].t + 3600 <= t) j++;
    const h = h1.slice(Math.max(0, j - keepH1), j), m = m15.slice(Math.max(0, i - 499), i + 1);
    const g = genRead(h, m, t); if (!g) continue;
    const fut = m15.slice(i + 1, i + 1 + futN).map((b) => [b.h, b.l, b.c].map((p) => r2((p - g.price) / g.atr)));
    out.push({ t, prompt: genPrompt(g, h, m), fut, cost_atr: +(spread / g.atr).toFixed(4), trend: g.read.trend });
  }
  return out;
}

/** report. rows: [{ t, fut, cost_atr, trend, votes }]. Panel at 3/5, 4/5, 5/5, each model alone, and two simple baselines. */
export function genReport(rows, models, needs = [3, 4, 5]) {
  const st = (a) => { const n = a.length, s = a.reduce((x, r) => x + r, 0); let eq = 0, pk = 0, dd = 0; for (const r of a) { eq += r; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
    return { trades: n, avg_r: n ? +(s / n).toFixed(3) : null, total_r: +s.toFixed(1), win_pct: n ? Math.round(100 * a.filter((r) => r > 0).length / n) : null, max_dd_r: +dd.toFixed(1) }; };
  const full = rows.filter((r) => models.every((m) => r.votes?.[m] && r.votes[m].verdict !== "error"));
  const out = { points: rows.length, fully_voted: full.length, panel: {}, models: {}, baselines: {} };
  for (const k of needs) {
    const tr = full.map((r) => ({ r, c: genConsensus(Object.fromEntries(models.map((m) => [m, r.votes[m]])), k) })).filter((x) => x.c.side);
    out.panel[`${k}of${models.length}`] = { ...st(tr.map((x) => simTrade(x.r.fut, x.c.side, x.c.sl_atr, x.c.tp_r, x.r.cost_atr))),
      buy: tr.filter((x) => x.c.side === "buy").length, sell: tr.filter((x) => x.c.side === "sell").length };
  }
  for (const m of models) {
    const v = rows.filter((r) => r.votes?.[m]), tr = v.filter((r) => r.votes[m].verdict === "buy" || r.votes[m].verdict === "sell");
    out.models[m] = { answers: v.length, errors: v.filter((r) => r.votes[m].verdict === "error").length,
      ...st(tr.map((r) => simTrade(r.fut, r.votes[m].verdict, r.votes[m].sl_atr, r.votes[m].tp_r, r.cost_atr))),
      cost: +v.reduce((s, r) => s + (r.votes[m].cost || 0), 0).toFixed(4) };
  }
  // baselines on the same points: follow the H4 trend (stop 1 ATR, target 1.5R) and the same on H4+H1 agreement only
  const base = (pick) => st(full.map((r) => [r, pick(r.trend)]).filter(([, s]) => s).map(([r, s]) => simTrade(r.fut, s, 1, 1.5, r.cost_atr)));
  const sideOf = (x) => (x === "BULLISH" ? "buy" : x === "BEARISH" ? "sell" : null);
  out.baselines.h4_trend = base((tr) => sideOf(tr.H4));
  out.baselines.h4_h1_agree = base((tr) => (tr.H4 === tr.H1 ? sideOf(tr.H4) : null));
  return out;
}
