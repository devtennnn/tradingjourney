// AROM INTELLIGENCE · Layer C (deterministic part) · Market Structure Engine.
// Swings, HH / HL / LH / LL, BOS / CHoCH / MSS (internal and external), dealing range, premium / discount,
// previous day / week high and low, session highs and lows, and a top-down H4 → H1 → M15 → M5 read.
// Every detection is an object with: symbol, tf, kind, price, t (bar), detected_at (when it became known), confirmed,
// candles (supporting bar times), evidence and invalidation. AI may explain these; it must never create them.
import { atrA } from "../../arom-llm/ctx.mjs";
import { anatomy, indicators } from "./quant.mjs";
import { TF_NAME } from "./data.mjs";

const r = (x, dp = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(dp));
const stepOf = (m) => (m.length > 1 ? Math.min(...m.slice(-20).map((b, i, a) => (i ? b.t - a[i - 1].t : Infinity))) : 60);

/** k-bar fractal pivots. A pivot at i is only KNOWN after bar i+k closes (detected_at); no look-ahead. */
export function pivots(m, k = 2) {
  const out = [], step = stepOf(m);
  for (let i = k; i < m.length - k; i++) {
    let H = true, L = true;
    for (let d = 1; d <= k; d++) {
      if (!(m[i].h > m[i - d].h && m[i].h >= m[i + d].h)) H = false;
      if (!(m[i].l < m[i - d].l && m[i].l <= m[i + d].l)) L = false;
    }
    if (H) out.push({ type: "H", i, t: m[i].t, price: m[i].h, detected_at: m[i + k].t + step });
    if (L) out.push({ type: "L", i, t: m[i].t, price: m[i].l, detected_at: m[i + k].t + step });
  }
  return out;
}

/** Label each pivot against the previous pivot of the same type: HH / LH for highs, HL / LL for lows. */
export function labelSwings(pv) {
  let lh = null, ll = null;
  return pv.map((p) => {
    let label = null;
    if (p.type === "H") { label = lh == null ? "H" : p.price > lh ? "HH" : "LH"; lh = p.price; }
    else { label = ll == null ? "L" : p.price < ll ? "LL" : "HL"; ll = p.price; }
    return { ...p, label };
  });
}

/**
 * Structure breaks: a CLOSE beyond a confirmed swing. BOS continues the current direction, CHoCH flips it.
 * MSS = a CHoCH whose breaking candle is a displacement (body >= 1.2 ATR and >= 60 % of range).
 * Only swings that were already known (detected_at) before the breaking bar opened are used.
 */
export function breaks(m, pv, A, opt = {}) {
  const step = stepOf(m), out = [], used = new Set();
  let dir = null;
  for (let j = 1; j < m.length; j++) {
    const b = m[j], known = pv.filter((p) => p.detected_at <= b.t && !used.has(p.i + p.type));
    const hi = known.filter((p) => p.type === "H" && b.c > p.price).sort((x, y) => y.i - x.i)[0];
    const lo = known.filter((p) => p.type === "L" && b.c < p.price).sort((x, y) => y.i - x.i)[0];
    const hit = hi && (!lo || hi.i > lo.i) ? { p: hi, d: "up" } : lo ? { p: lo, d: "down" } : null;
    if (!hit) continue;
    // every swing on the broken side at or before the broken one is consumed (one break per level)
    for (const p of known) if (p.type === hit.p.type && (hit.d === "up" ? p.price < b.c : p.price > b.c)) used.add(p.i + p.type);
    const a = anatomy(b), atr = A[j] ?? A[j - 1], disp = !!atr && a.body >= 1.2 * atr && a.body_pct >= 0.6;
    const kind = dir && dir !== hit.d ? (disp ? "MSS" : "CHoCH") : "BOS";
    out.push({
      kind, dir: hit.d, scope: opt.scope || "internal", price: r(hit.p.price), t: b.t, detected_at: b.t + step, confirmed: true,
      candles: [hit.p.t, b.t], swing_t: hit.p.t,
      evidence: `${TF_NAME[step] || step + "s"} close ${r(b.c)} ${hit.d === "up" ? "above" : "below"} swing ${hit.p.type === "H" ? "high" : "low"} ${r(hit.p.price)}${disp ? `, displacement ${r(a.body / atr, 1)} ATR` : ""}`,
      // the break fails if price closes back beyond the extreme of the leg that produced it
      invalidation: null,
    });
    dir = hit.d;
  }
  // invalidation: for an up-break the lowest low between the broken swing and the break; for a down-break the highest high
  for (const x of out) {
    const i0 = m.findIndex((b) => b.t === x.swing_t), i1 = m.findIndex((b) => b.t === x.t), seg = m.slice(i0, i1 + 1);
    x.invalidation = { price: r(x.dir === "up" ? Math.min(...seg.map((b) => b.l)) : Math.max(...seg.map((b) => b.h))), rule: `close ${x.dir === "up" ? "below" : "above"}` };
  }
  return out;
}

/** Dealing range from the latest external swing high and low; premium / discount / equilibrium. */
export function dealingRange(m, ext) {
  const hs = ext.filter((p) => p.type === "H"), ls = ext.filter((p) => p.type === "L");
  if (!hs.length || !ls.length) return null;
  const hi = hs[hs.length - 1], lo = ls[ls.length - 1], top = Math.max(hi.price, ...m.slice(Math.min(hi.i, lo.i)).map((b) => b.h)),
    bot = Math.min(lo.price, ...m.slice(Math.min(hi.i, lo.i)).map((b) => b.l)), px = m[m.length - 1].c, eq = (top + bot) / 2;
  const pos = top > bot ? (px - bot) / (top - bot) : 0.5;
  return { high: r(top), low: r(bot), equilibrium: r(eq), position: r(pos, 3), zone: pos > 0.55 ? "PREMIUM" : pos < 0.45 ? "DISCOUNT" : "EQUILIBRIUM",
    candles: [hi.t, lo.t], evidence: `latest external swing high ${r(hi.price)} and swing low ${r(lo.price)}, extended by price since` };
}

// ---------- reference levels ----------
const NYP = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", hourCycle: "h23", weekday: "short" });
/** Gold trading day: starts 18:00 New York. Returns a key like 2026-12-03 for the trading day the bar belongs to. */
export function tradingDay(t) {
  const p = Object.fromEntries(NYP.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  if (+p.hour >= 18) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const weekKey = (day) => { const d = new Date(day + "T00:00:00Z"), w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); };

/** Previous day / week high-low and today's session highs-lows, each with whether price has swept it since. */
export function referenceLevels(m, now) {
  if (!m.length) return null;
  const days = new Map();
  for (const b of m) { const k = tradingDay(b.t); const d = days.get(k) || { h: -Infinity, l: Infinity, first: b.t }; d.h = Math.max(d.h, b.h); d.l = Math.min(d.l, b.l); days.set(k, d); }
  const keys = [...days.keys()].sort(), today = tradingDay(now ?? m[m.length - 1].t), prev = keys.filter((k) => k < today).pop();
  const wk = weekKey(today), prevW = keys.filter((k) => weekKey(k) < wk), lastWk = prevW.length ? weekKey(prevW[prevW.length - 1]) : null;
  const wkDays = prevW.filter((k) => weekKey(k) === lastWk).map((k) => days.get(k));
  const after = (t0) => m.filter((b) => b.t >= t0);
  const lvl = (kind, price, from) => price == null || !Number.isFinite(price) ? null : { kind, price: r(price),
    swept: after(from).some((b) => (kind.endsWith("H") ? b.h > price : b.l < price)) };
  const out = [];
  const todayStart = days.get(today)?.first ?? (now ?? 0);
  if (prev) { const d = days.get(prev); out.push(lvl("PDH", d.h, todayStart), lvl("PDL", d.l, todayStart)); }
  if (wkDays.length) { const h = Math.max(...wkDays.map((d) => d.h)), l = Math.min(...wkDays.map((d) => d.l)), s = days.get(keys.find((k) => weekKey(k) === wk))?.first ?? todayStart;
    out.push(lvl("PWH", h, s), lvl("PWL", l, s)); }
  // sessions of the current trading day (UTC hours): Asia 23-07, London 07-12, New York 12-21
  const tb = m.filter((b) => tradingDay(b.t) === today), sess = { ASIA: [], LONDON: [], NEW_YORK: [] };
  for (const b of tb) { const h = new Date(b.t * 1000).getUTCHours(); (h >= 7 && h < 12 ? sess.LONDON : h >= 12 && h < 21 ? sess.NEW_YORK : sess.ASIA).push(b); }
  for (const [s, bars] of Object.entries(sess)) if (bars.length) {
    const end = bars[bars.length - 1].t + 1;
    out.push({ ...lvl(s + "_H", Math.max(...bars.map((b) => b.h)), end), session: s }, { ...lvl(s + "_L", Math.min(...bars.map((b) => b.l)), end), session: s });
  }
  return out.filter(Boolean);
}

/** Full structure read of ONE timeframe. */
export function analyzeTF(m, symbol = "XAUUSD", opt = {}) {
  if (!m || m.length < 60) return { symbol, tf: null, ok: false, reason: "not enough candles" };
  const step = stepOf(m), tf = TF_NAME[step] || step + "s", A = atrA(m, 14);
  const internal = labelSwings(pivots(m, opt.kInt ?? 2)), external = labelSwings(pivots(m, opt.kExt ?? 5));
  const bi = breaks(m, internal, A, { scope: "internal" }), be = breaks(m, external, A, { scope: "external" });
  const lastExt = be[be.length - 1] || null, lastInt = bi[bi.length - 1] || null;
  const tag = (x) => ({ symbol, tf, ...x });
  return {
    symbol, tf, ok: true, as_of: m[m.length - 1].t + step, price: m[m.length - 1].c,
    trend: lastExt ? (lastExt.dir === "up" ? "BULLISH" : "BEARISH") : "RANGE",
    internal_trend: lastInt ? (lastInt.dir === "up" ? "BULLISH" : "BEARISH") : "RANGE",
    last_external_break: lastExt && tag(lastExt), last_internal_break: lastInt && tag(lastInt),
    recent_breaks: [...be.slice(-3), ...bi.slice(-5)].sort((a, b) => a.t - b.t).map(tag),
    swings: external.slice(-6).map((p) => tag({ kind: "SWING_" + p.label, price: r(p.price), t: p.t, detected_at: p.detected_at, confirmed: true, candles: [p.t], evidence: `${opt.kExt ?? 5}-bar fractal`, invalidation: null })),
    dealing_range: dealingRange(m, external),
    indicators: indicators(m),
  };
}

/** Top-down read: H4 macro, H1 bias, M15 structure, M5 entry. */
export function topDown(feed, symbol = "XAUUSD", now) {
  const a = Object.fromEntries(["H4", "H1", "M15", "M5"].map((k) => [k, feed[k] ? analyzeTF(feed[k], symbol) : { ok: false, reason: "missing" }]));
  const dirs = ["H4", "H1", "M15"].map((k) => (a[k].ok ? a[k].trend : "RANGE"));
  const bull = dirs.filter((d) => d === "BULLISH").length, bear = dirs.filter((d) => d === "BEARISH").length;
  return {
    symbol, as_of: now, macro_h4: a.H4.trend ?? null, bias_h1: a.H1.trend ?? null, structure_m15: a.M15.trend ?? null, entry_m5: a.M5.internal_trend ?? null,
    alignment: bull === 3 ? "ALIGNED_BULLISH" : bear === 3 ? "ALIGNED_BEARISH" : bull >= 2 ? "MOSTLY_BULLISH" : bear >= 2 ? "MOSTLY_BEARISH" : "CONFLICTED",
    levels: feed.M15 ? referenceLevels(feed.M15, now) : null,
    timeframes: a,
  };
}
