// AROM LLM context builder (pure functions: no network, no Deno APIs), shared by the edge function and the Node tests.
// Everything the model gets is computed here from candles: the entry timeframe read, the higher timeframes, market structure
// (BOS / CHoCH, equal highs / lows), the session, news around now, and what the live AROM strategies say on this market.

export const ema = (a, n) => { const k = 2 / (n + 1), o = []; let e = null; a.forEach((v, i) => { e = e == null ? v : v * k + e * (1 - k); o[i] = i >= n - 1 ? e : null; }); return o; };
export function atrA(m, n = 14) { const o = new Array(m.length).fill(null); let a = 0; for (let i = 1; i < m.length; i++) { const tr = Math.max(m[i].h - m[i].l, Math.abs(m[i].h - m[i - 1].c), Math.abs(m[i].l - m[i - 1].c)); a = i <= n ? (a * (i - 1) + tr) / i : (a * (n - 1) + tr) / n; if (i >= n) o[i] = a; } return o; }
export function rsi(c, n = 14) { let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? g += d : l -= d; } g /= n; l /= n; for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; } return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
export const SPREAD = { XAUUSD: 0.4, BTCUSD: 15, NQ: 1 };

/** build candles of a bigger step from smaller ones (only complete buckets) */
export function aggr(m, step) {
  const out = []; let cur = null;
  for (const b of m) { const t = b.t - (b.t % step);
    if (!cur || cur.t !== t) { if (cur) out.push(cur); cur = { t, o: b.o, h: b.h, l: b.l, c: b.c, n: 1 }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.n++; } }
  if (cur) out.push(cur);
  const per = Math.max(1, Math.round(step / Math.max(60, (m[1]?.t ?? 0) - (m[0]?.t ?? 0))));
  return out.filter((b, i) => i < out.length - 1 || b.n >= per * 0.5).map(({ n, ...b }) => b);
}

/** swing points (k-bar fractal) with their index */
export function swings(m, k = 2, from = 0) {
  const hs = [], ls = [];
  for (let i = Math.max(k, from); i < m.length - k; i++) {
    let H = true, L = true;
    for (let d = 1; d <= k; d++) { if (!(m[i].h > m[i - d].h && m[i].h >= m[i + d].h)) H = false; if (!(m[i].l < m[i - d].l && m[i].l <= m[i + d].l)) L = false; }
    if (H) hs.push({ i, p: m[i].h }); if (L) ls.push({ i, p: m[i].l });
  }
  return { hs, ls };
}

/** market structure: the latest break of a swing high / low by a CLOSE (BOS when it continues the previous break, CHoCH when it flips it),
    plus resting liquidity (two or more swing highs / lows within 0.1 ATR of each other that price has not taken yet) */
export function structure(m, A, dp = 2) {
  const n = m.length - 1, a = A[n] || A.filter(Boolean).pop(), { hs, ls } = swings(m, 2, Math.max(0, n - 300));
  const breaks = [];
  for (const s of hs) { for (let j = s.i + 3; j <= n; j++) if (m[j].c > s.p) { breaks.push({ j, dir: "up", level: s.p }); break; } }
  for (const s of ls) { for (let j = s.i + 3; j <= n; j++) if (m[j].c < s.p) { breaks.push({ j, dir: "down", level: s.p }); break; } }
  breaks.sort((x, y) => x.j - y.j || (x.dir === "up" ? 1 : -1));
  let last = null, prevDir = null;
  for (const b of breaks) { last = { kind: prevDir && prevDir !== b.dir ? "CHoCH" : "BOS", dir: b.dir, level: +b.level.toFixed(dp), bars_ago: n - b.j }; prevDir = b.dir; }
  const px = m[n].c, pool = (arr, above) => {
    const lv = arr.filter((s) => s.i > n - 150).map((s) => s.p).filter((p) => (above ? p > px : p < px) && !m.slice(arr.find((x) => x.p === p).i + 1).some((b) => (above ? b.h > p : b.l < p)));
    const groups = []; lv.sort((x, y) => x - y).forEach((p) => { const g = groups.find((g) => Math.abs(g[0] - p) <= 0.1 * a); g ? g.push(p) : groups.push([p]); });
    const eq = groups.filter((g) => g.length >= 2).map((g) => ({ level: +(g.reduce((x, y) => x + y, 0) / g.length).toFixed(dp), touches: g.length, dist_atr: +(Math.abs(g[0] - px) / a).toFixed(1) }));
    return eq.sort((x, y) => x.dist_atr - y.dist_atr).slice(0, 2);
  };
  return { last, equal_highs: pool(hs, true), equal_lows: pool(ls, false) };
}

/** short read of one timeframe: trend, structure and where price sits in the recent range */
export function tfRead(m, label, dp = 2) {
  if (!m || m.length < 60) return null;
  const n = m.length - 1, c = m.map((b) => b.c), e20 = ema(c, 20), e50 = ema(c, 50), A = atrA(m), a = A[n], px = c[n];
  const slope = (e50[n] - e50[Math.max(0, n - 5)]) / a;
  const trend = px > e50[n] && e20[n] > e50[n] && slope > 0 ? "bullish" : px < e50[n] && e20[n] < e50[n] && slope < 0 ? "bearish" : "neutral";
  const r = m.slice(-50), hi = Math.max(...r.map((b) => b.h)), lo = Math.min(...r.map((b) => b.l)), pos = hi > lo ? Math.round((100 * (px - lo)) / (hi - lo)) : 50;
  const st = structure(m, A, dp);
  return { tf: label, trend, ema50: +e50[n].toFixed(dp), range_high: +hi.toFixed(dp), range_low: +lo.toFixed(dp), range_pos_pct: pos,
    zone: pos >= 60 ? "premium" : pos <= 40 ? "discount" : "equilibrium", last_break: st.last };
}

/** trading session now (UTC) and the ICT killzones (New York time) */
export function session(tSec, nyMin) {
  const h = new Date(tSec * 1000).getUTCHours(), ny = nyMin ? nyMin(tSec) : null;
  const name = h < 7 ? "Asia" : h < 12 ? "London" : h < 16 ? "London / New York overlap" : h < 21 ? "New York" : "late New York / rollover";
  const kz = ny == null ? null : ny >= 120 && ny < 300 ? "London killzone" : ny >= 420 && ny < 600 ? "New York killzone" : ny >= 1200 || ny < 0 ? "Asia killzone" : null;
  return { name, killzone: kz };
}

/** high-impact USD news from 60 minutes ago to 4 hours ahead (Forex Factory calendar from /api/news) */
export function newsNear(events, tSec) {
  return (Array.isArray(events) ? events : []).map((e) => ({ title: String(e.title || "").slice(0, 60), impact: e.impact, t: Math.floor(Date.parse(e.date) / 1000) }))
    .filter((e) => /high/i.test(e.impact || "") && isFinite(e.t) && e.t >= tSec - 3600 && e.t <= tSec + 4 * 3600)
    .sort((x, y) => x.t - y.t).slice(0, 4).map((e) => ({ title: e.title, in_min: Math.round((e.t - tSec) / 60) }));
}

/** what the live AROM strategies on this timeframe say at the last closed candle, with their real 30-day record on this market */
export function strategies(AiEng, sym, m, tfMin, stats) {
  const out = [];
  for (const [k, M] of Object.entries(AiEng.MODES)) {
    if (M.base !== tfMin * 60 || (M.only && !M.only.test(sym)) || k === "btcx" || k === "sweep") continue;
    try {
      const P = AiEng.prep(m, null, k, sym), ev = AiEng.evalAt(P, m.length - 1, null), s = stats[k];
      const row = { mode: k, side: ev.side || null, grade: ev.grade || null, record_30d: s ? { trades: s.n, win_pct: Math.round((100 * s.w) / s.n), avg_r: +(s.r / s.n).toFixed(2) } : null };
      if (row.side || (s && s.n >= 3)) out.push(row);
    } catch (_) { /* a mode that cannot read this data is left out */ }
  }
  const rank = (x) => (x.side ? 0 : 1) * 10 - (x.record_30d ? x.record_30d.avg_r : -1);
  return out.sort((x, y) => rank(x) - rank(y)).slice(0, 6);
}
export function statsFrom(rows) {
  const s = {}; for (const r of rows || []) { if (r.r_result == null) continue; const k = r.mode; s[k] = s[k] || { n: 0, w: 0, r: 0 }; s[k].n++; s[k].r += Number(r.r_result); if (r.r_result > 0) s[k].w++; }
  return s;
}

/** checks every plan (model or rules) must pass; R is counted after the spread */
export function checkPlan(s, ctx) {
  if (!s || typeof s !== "object") return { setup: null, note: null };
  const px = ctx.price, a = ctx.atr14, side = String(s.side || "").toUpperCase(), buy = side === "BUY", sp = SPREAD[ctx.market] || 0;
  const [en, sl, t1] = [s.entry, s.sl, s.tp1].map(Number); let t2 = s.tp2 == null || s.tp2 === 0 ? null : Number(s.tp2);
  const bad = (why) => ({ setup: null, note: why });
  if (side !== "BUY" && side !== "SELL") return bad("side");
  if (![en, sl, t1].every(Number.isFinite) || !(a > 0)) return bad("numbers");
  if (buy ? !(sl < en && t1 > en) : !(sl > en && t1 < en)) return bad("levels on the wrong side");
  const risk = Math.abs(en - sl);
  if (risk < 0.3 * a || risk > 4 * a) return bad("stop distance");
  if (Math.abs(en - px) > 3 * a) return bad("entry too far from price");
  const net = (tp) => (Math.abs(tp - en) - sp) / (risk + sp), rr1 = net(t1);
  if (rr1 < 1) return bad("reward below 1R after spread");
  if (t2 != null && (!Number.isFinite(t2) || (buy ? t2 <= t1 : t2 >= t1))) t2 = null;
  // a limit order must wait on the right side of price (BUY below / SELL above); otherwise it is a market order
  const order = Math.abs(en - px) <= 0.3 * a || (buy ? en > px : en < px) ? "market" : "limit";
  const dp = px >= 100 ? 2 : 5, f = (v) => +v.toFixed(dp);
  return { setup: { side, order, entry: f(en), sl: f(sl), tp1: f(t1), tp2: t2 == null ? null : f(t2), rr1: +rr1.toFixed(2), rr2: t2 == null ? null : +net(t2).toFixed(2),
    risk_atr: +(risk / a).toFixed(2), invalidation: String(s.invalidation || "").slice(0, 200) }, note: null };
}

/** warnings the server adds itself (the model may miss them) and the matching confidence cap */
export function flags(setup, ctx) {
  const f = [];
  const soon = (ctx.news || []).find((e) => e.in_min >= -30 && e.in_min <= 30);
  if (soon) f.push({ key: "news", title: soon.title, in_min: soon.in_min });
  if (setup) {
    const want = setup.side === "BUY" ? "bullish" : "bearish", against = (ctx.htf || []).filter((h) => h && h.trend !== "neutral" && h.trend !== want).map((h) => h.tf);
    if (against.length) f.push({ key: "counter_htf", tfs: against });
  }
  const cap = f.some((x) => x.key === "news") ? 40 : f.some((x) => x.key === "counter_htf") ? 55 : 100;
  return { flags: f, cap };
}

/* ---------- AROM AI Panel (several models vote; a signal needs `need` of them on the same side) ---------- */

/** volume profile of the candles: POC and the 70 % value area. Spot gold has no exchange volume, so the candle's tick volume is used
    (or one count per candle when the feed has no volume at all: a time-at-price profile). Each candle's volume is spread evenly over its range. */
export function volumeProfile(m, bin, dp = 2) {
  if (!m || m.length < 20 || !(bin > 0)) return null;
  const useV = m.some((b) => b.v > 0), lo = Math.min(...m.map((b) => b.l)), hi = Math.max(...m.map((b) => b.h)), n = Math.max(1, Math.ceil((hi - lo) / bin));
  const h = new Array(n).fill(0);
  for (const b of m) {
    const w = useV ? (b.v || 0) : 1, a = Math.min(n - 1, Math.floor((b.l - lo) / bin)), z = Math.min(n - 1, Math.floor((b.h - lo) / bin));
    for (let k = a; k <= z; k++) h[k] += w / (z - a + 1);
  }
  const tot = h.reduce((x, y) => x + y, 0); if (!(tot > 0)) return null;
  let poc = 0; h.forEach((v, k) => { if (v > h[poc]) poc = k; });
  let L = poc, R = poc, acc = h[poc];
  while (acc < 0.7 * tot && (L > 0 || R < n - 1)) { const up = R < n - 1 ? h[R + 1] : -1, dn = L > 0 ? h[L - 1] : -1; if (up >= dn) acc += h[++R]; else acc += h[--L]; }
  const px = (k) => +(lo + (k + 0.5) * bin).toFixed(dp);
  return { basis: useV ? "tick volume" : "time at price", poc: px(poc), vah: +(lo + (R + 1) * bin).toFixed(dp), val: +(lo + L * bin).toFixed(dp), candles: m.length };
}

/** order-flow PROXY from candles: estimated delta per candle = volume x (close location in the range, -1..+1). No real bid / ask data. */
export function flowProxy(m, look = 24) {
  if (!m || m.length < look + 20 || !m.some((b) => b.v > 0)) return null;
  const d = (b) => (b.h > b.l ? (b.v || 0) * (((b.c - b.l) - (b.h - b.c)) / (b.h - b.l)) : 0), r = m.slice(-look);
  const cum = r.reduce((s, b) => s + d(b), 0), half = r.slice(-Math.floor(look / 2)).reduce((s, b) => s + d(b), 0), vol = r.reduce((s, b) => s + (b.v || 0), 0);
  const avg = m.slice(-look - 20, -look).reduce((s, b) => s + (b.v || 0), 0) / 20, last = m[m.length - 1];
  const move = r[r.length - 1].c - r[0].o, bias = cum / (vol || 1);
  return { note: "estimated from tick volume and candle shape, not real bid/ask", candles: look, delta_bias: +bias.toFixed(2), recent_half_bias: +(half / (vol / 2 || 1)).toFixed(2),
    divergence: (move > 0 && bias < -0.1) ? "price up, delta down" : (move < 0 && bias > 0.1) ? "price down, delta up" : null,
    last_volume_vs_avg: avg > 0 ? +((last.v || 0) / avg).toFixed(2) : null };
}

const median = (a) => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
/** consensus of the panel. votes: [{name, ok, tf, setup (already checked) | null, confidence}]. Returns the side with at least `need` votes and
    strictly more than the other side, and a merged plan (median levels, re-checked by the caller), or no signal. */
export function consensus(votes, need = 2) {
  const valid = votes.filter((v) => v.ok && v.setup), buy = valid.filter((v) => v.setup.side === "BUY"), sell = valid.filter((v) => v.setup.side === "SELL");
  const answered = votes.filter((v) => v.ok).length;
  const win = buy.length >= need && buy.length > sell.length ? buy : sell.length >= need && sell.length > buy.length ? sell : null;
  if (!win) return { side: null, agree: Math.max(buy.length, sell.length), buy: buy.length, sell: sell.length, answered, need, reason: buy.length && sell.length && buy.length === sell.length ? "split" : "not_enough" };
  const tfs = {}; win.forEach((v) => { tfs[v.tf] = (tfs[v.tf] || 0) + 1; });
  const tf = Object.entries(tfs).sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))[0][0];
  const t2 = win.map((v) => v.setup.tp2).filter((x) => x != null);
  return { side: win[0].setup.side, agree: win.length, buy: buy.length, sell: sell.length, answered, need, tf: Number(tf),
    plan: { side: win[0].setup.side, entry: median(win.map((v) => v.setup.entry)), sl: median(win.map((v) => v.setup.sl)), tp1: median(win.map((v) => v.setup.tp1)),
      tp2: t2.length ? median(t2) : null, invalidation: win[0].setup.invalidation || "" },
    confidence: Math.round(win.reduce((s, v) => s + (Number(v.confidence) || 0), 0) / win.length), voters: win.map((v) => v.name) };
}
