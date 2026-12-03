// AROM INTELLIGENCE · Layer C · ICT / Smart Money Concepts detector (deterministic, no look-ahead).
// Port of the production AiEng smcZones rules (FVG 0.15 ATR, OB = last opposite candle before a 1.5 ATR displacement that closes
// beyond the 10-bar range) to time-based objects, plus liquidity, sweeps, breakers, mitigation blocks, volume imbalance and
// setup candidates. Every finding: symbol, tf, kind, side, top / bottom or price, t, detected_at, confirmed, candles, evidence, invalidation, state.
import { atrA } from "../../arom-llm/ctx.mjs";
import { anatomy } from "./quant.mjs";
import { pivots, breaks } from "./structure.mjs";
import { TF_NAME } from "./data.mjs";

const r = (x, dp = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(dp));
const stepOf = (m) => (m.length > 1 ? Math.min(...m.slice(-20).map((b, i, a) => (i ? b.t - a[i - 1].t : Infinity))) : 60);

// ---------- zones: FVG, IFVG, OB, breaker, mitigation, volume imbalance ----------
/** state of a zone after it is known: first touch, and the bar that CLOSED through it (zone dead / flipped) */
function track(m, z, from, life) {
  z.touch_i = -1; z.break_i = -1;
  for (let k = from + 1; k < m.length && k <= from + life; k++) {
    const b = m[k];
    if (z.touch_i < 0 && (z.side === "bullish" ? b.l <= z.top : b.h >= z.bottom)) z.touch_i = k;
    if (z.side === "bullish" ? b.c < z.bottom : b.c > z.top) { z.break_i = k; break; }
  }
  return z;
}

export function zones(m, opt = {}) {
  const A = opt.A || atrA(m, 14), n = m.length, life = opt.life ?? 400, minG = opt.minGap ?? 0.15, W = opt.obLook ?? 10, out = [];
  for (let k = 1; k < n - 1; k++) {
    const a = A[k] || A[k + 1]; if (!a) continue; const p = m[k - 1], x = m[k + 1];
    if (x.l - p.h >= minG * a) out.push(track(m, { kind: "FVG", side: "bullish", top: x.l, bottom: p.h, i: k - 1, known_i: k + 1, why: `gap ${r((x.l - p.h) / a, 2)} ATR between bar 1 high and bar 3 low` }, k + 1, life));
    else if (p.l - x.h >= minG * a) out.push(track(m, { kind: "FVG", side: "bearish", top: p.l, bottom: x.h, i: k - 1, known_i: k + 1, why: `gap ${r((p.l - x.h) / a, 2)} ATR between bar 1 low and bar 3 high` }, k + 1, life));
    // volume imbalance: bodies do not overlap while the wicks do (no 3-bar gap needed)
    const po = Math.max(p.o, p.c), pc = Math.min(p.o, p.c), b = m[k], bo = Math.max(b.o, b.c), bc = Math.min(b.o, b.c);
    if (bc > po && b.l <= p.h && bc - po >= 0.05 * a) out.push(track(m, { kind: "VOLUME_IMBALANCE", side: "bullish", top: bc, bottom: po, i: k - 1, known_i: k, why: "body gap up, wicks overlap" }, k, life));
    else if (bo < pc && b.h >= p.l && pc - bo >= 0.05 * a) out.push(track(m, { kind: "VOLUME_IMBALANCE", side: "bearish", top: pc, bottom: bo, i: k - 1, known_i: k, why: "body gap down, wicks overlap" }, k, life));
  }
  // IFVG: an FVG closed through becomes a zone of the other side from that bar
  for (const z of out.filter((z) => z.kind === "FVG" && z.break_i > 0))
    out.push(track(m, { kind: "IFVG", side: z.side === "bullish" ? "bearish" : "bullish", top: z.top, bottom: z.bottom, i: z.i, known_i: z.break_i, why: `${z.side} FVG closed through` }, z.break_i, life));
  // order blocks
  for (let k = W; k < n - 1; k++) {
    const c = m[k], a = A[k], nx = m[k + 1]; if (!a) continue;
    if (c.c < c.o && nx.c > nx.o) { let hi = -Infinity; for (let q = k - W; q < k; q++) hi = Math.max(hi, m[q].h);
      for (let q = k + 1; q <= Math.min(k + 3, n - 1); q++) if (m[q].c > hi && m[q].c - c.l >= 1.5 * a) { out.push(track(m, { kind: "ORDER_BLOCK", side: "bullish", top: c.h, bottom: c.l, i: k, known_i: q, why: `last bearish candle before a ${r((m[q].c - c.l) / a, 1)} ATR move closing above the ${W}-bar high` }, q, life)); break; } }
    else if (c.c > c.o && nx.c < nx.o) { let lo = Infinity; for (let q = k - W; q < k; q++) lo = Math.min(lo, m[q].l);
      for (let q = k + 1; q <= Math.min(k + 3, n - 1); q++) if (m[q].c < lo && c.h - m[q].c >= 1.5 * a) { out.push(track(m, { kind: "ORDER_BLOCK", side: "bearish", top: c.h, bottom: c.l, i: k, known_i: q, why: `last bullish candle before a ${r((c.h - m[q].c) / a, 1)} ATR move closing below the ${W}-bar low` }, q, life)); break; } }
  }
  // breaker: an order block closed through flips side
  for (const z of out.filter((z) => z.kind === "ORDER_BLOCK" && z.break_i > 0))
    out.push(track(m, { kind: "BREAKER", side: z.side === "bullish" ? "bearish" : "bullish", top: z.top, bottom: z.bottom, i: z.i, known_i: z.break_i, why: `${z.side} order block closed through` }, z.break_i, life));
  // mitigation block: failure swing (lower high then break of the prior low, or higher low then break of the prior high);
  // the last candle of the failed push is the zone
  const pv = pivots(m, 2), hs = pv.filter((p) => p.type === "H"), ls = pv.filter((p) => p.type === "L");
  for (let j = 1; j < hs.length; j++) if (hs[j].price < hs[j - 1].price) {
    const low = ls.filter((l) => l.i > hs[j - 1].i && l.i < hs[j].i).pop(); if (!low) continue;
    const q = m.findIndex((b, k) => k > hs[j].i && b.t >= hs[j].detected_at - stepOf(m) && b.c < low.price); if (q < 0) continue;
    const c = m[hs[j].i]; out.push(track(m, { kind: "MITIGATION_BLOCK", side: "bearish", top: c.h, bottom: Math.min(c.o, c.c), i: hs[j].i, known_i: q, why: `lower high ${r(hs[j].price)} failed, low ${r(low.price)} broken` }, q, life));
  }
  for (let j = 1; j < ls.length; j++) if (ls[j].price > ls[j - 1].price) {
    const high = hs.filter((h) => h.i > ls[j - 1].i && h.i < ls[j].i).pop(); if (!high) continue;
    const q = m.findIndex((b, k) => k > ls[j].i && b.t >= ls[j].detected_at - stepOf(m) && b.c > high.price); if (q < 0) continue;
    const c = m[ls[j].i]; out.push(track(m, { kind: "MITIGATION_BLOCK", side: "bullish", top: Math.max(c.o, c.c), bottom: c.l, i: ls[j].i, known_i: q, why: `higher low ${r(ls[j].price)} held, high ${r(high.price)} broken` }, q, life));
  }
  const step = stepOf(m), tf = TF_NAME[step] || step + "s";
  return out.sort((a, b) => a.known_i - b.known_i).map((z) => ({
    tf, kind: z.kind, side: z.side, top: r(z.top), bottom: r(z.bottom), t: m[z.i].t, detected_at: m[z.known_i].t + step, confirmed: true,
    candles: [m[z.i].t, m[z.known_i].t], evidence: z.why,
    state: z.break_i >= 0 ? "INVALIDATED" : z.touch_i >= 0 ? "TESTED" : "FRESH",
    tested_at: z.touch_i >= 0 ? m[z.touch_i].t : null, invalidated_at: z.break_i >= 0 ? m[z.break_i].t : null,
    invalidation: { price: r(z.side === "bullish" ? z.bottom : z.top), rule: `close ${z.side === "bullish" ? "below" : "above"}` },
    _known_i: z.known_i, _break_i: z.break_i,
  }));
}
/** zones alive at bar index `at` (known, not closed through), newest first */
export const activeZones = (Z, at) => Z.filter((z) => z._known_i <= at && (z._break_i < 0 || z._break_i > at)).sort((a, b) => b._known_i - a._known_i);

// ---------- liquidity ----------
/**
 * Resting liquidity and sweeps.
 * BSL / SSL: confirmed swing highs / lows (internal k=2, external k=5) not yet traded through. EQH / EQL: 2+ of them within 0.1 ATR.
 * SWEEP: a wick more than 0.1 ATR beyond a level and a CLOSE back on the other side within 2 bars. STOP_HUNT: a sweep whose wick goes >= 0.3 ATR beyond.
 */
export function liquidity(m, opt = {}) {
  const A = opt.A || atrA(m, 14), n = m.length, step = stepOf(m), tf = TF_NAME[step] || step + "s";
  const a = A[n - 1] || A.filter(Boolean).pop(), pools = [], sweeps = [];
  for (const [k, scope] of [[2, "internal"], [5, "external"]]) {
    for (const p of pivots(m, k)) {
      const above = p.type === "H", from = m.findIndex((b) => b.t >= p.detected_at);
      if (from < 0) continue;
      let taken = -1;
      // a level counts as taken only when traded through by more than 0.1 ATR; a touch within that is an equal high / low, not a sweep
      for (let j = from; j < n; j++) { const tol = 0.1 * (A[j] || a); if (above ? m[j].h > p.price + tol : m[j].l < p.price - tol) { taken = j; break; } }
      if (taken >= 0) {
        // was it a sweep (closed back) or a real break?
        let back = -1;
        for (let j = taken; j <= Math.min(taken + 2, n - 1); j++) if (above ? m[j].c < p.price : m[j].c > p.price) { back = j; break; }
        if (back >= 0) {
          const ext = above ? Math.max(...m.slice(taken, back + 1).map((b) => b.h)) : Math.min(...m.slice(taken, back + 1).map((b) => b.l));
          const depth = Math.abs(ext - p.price), aa = A[taken] || a;
          sweeps.push({ tf, kind: depth >= 0.3 * aa ? "STOP_HUNT" : "SWEEP", side: above ? "bearish" : "bullish", scope, price: r(p.price), extreme: r(ext),
            t: m[taken].t, detected_at: m[back].t + step, confirmed: true, candles: [p.t, m[taken].t, m[back].t],
            evidence: `${above ? "high" : "low"} ${r(p.price)} taken by ${r(depth / aa, 2)} ATR, closed back ${above ? "below" : "above"}`,
            invalidation: { price: r(ext), rule: `close ${above ? "above" : "below"}` }, _i: back });
        }
      }
      if (taken < 0) pools.push({ tf, kind: above ? "BSL" : "SSL", scope, price: r(p.price), t: p.t, detected_at: p.detected_at, confirmed: true, candles: [p.t], evidence: `${k}-bar swing ${above ? "high" : "low"}, untouched`, invalidation: null });
    }
  }
  // the same swing can be both internal and external: keep one finding per level and bar (external wins)
  const uniq = (arr, key) => { const seen = new Map(); for (const x of arr) { const k = key(x), o = seen.get(k); if (!o || x.scope === "external") seen.set(k, x); } return [...seen.values()]; };
  pools.splice(0, pools.length, ...uniq(pools, (p) => p.kind + p.t));
  const sw = uniq(sweeps, (x) => x.side + x.price + x.t); sweeps.splice(0, sweeps.length, ...sw);
  // equal highs / lows among untouched pools
  const eq = [];
  for (const kind of ["BSL", "SSL"]) {
    const lv = pools.filter((p) => p.kind === kind).sort((x, y) => x.price - y.price);
    for (let i = 0; i < lv.length; i++) {
      const g = lv.filter((p) => Math.abs(p.price - lv[i].price) <= 0.1 * a);
      if (g.length >= 2 && !eq.some((e) => e.kind === (kind === "BSL" ? "EQH" : "EQL") && Math.abs(e.price - lv[i].price) <= 0.1 * a))
        eq.push({ tf, kind: kind === "BSL" ? "EQH" : "EQL", price: r(g.reduce((s, p) => s + p.price, 0) / g.length), touches: g.length, t: Math.max(...g.map((p) => p.t)), detected_at: Math.max(...g.map((p) => p.detected_at)), confirmed: true, candles: g.map((p) => p.t), evidence: `${g.length} swing ${kind === "BSL" ? "highs" : "lows"} within 0.1 ATR`, invalidation: null });
    }
  }
  const px = m[n - 1].c;
  const near = (arr) => arr.map((p) => ({ ...p, dist_atr: r(Math.abs(p.price - px) / a, 2) })).sort((x, y) => x.dist_atr - y.dist_atr);
  return { pools: near(pools).slice(0, 12), equal: near(eq), sweeps: sweeps.sort((x, y) => x._i - y._i) };
}

// ---------- setup candidates (not signals: Phase 7 scores and gates them) ----------
/**
 * TURTLE_SOUP: sweep of the 20-bar high / low closing back inside, on the last 3 bars.
 * SWEEP_MSS: a sweep followed within 10 bars by an MSS / CHoCH in the reversal direction.
 * FVG_RETEST / OB_RETEST: price inside a fresh-or-tested FVG / OB of the trend side on the last bar, with a structure break of that side in the last 30 bars.
 * PD_ARRAY: long candidates only in DISCOUNT, short only in PREMIUM (caller passes the dealing-range zone).
 */
export function setups(m, opt = {}) {
  const A = opt.A || atrA(m, 14), n = m.length, step = stepOf(m), tf = TF_NAME[step] || step + "s", out = [], b = m[n - 1], a = A[n - 1];
  if (!a || n < 40) return out;
  const Z = opt.zones || zones(m, { A }), L = opt.liq || liquidity(m, { A }), B = opt.breaks || breaks(m, pivots(m, 2), A);
  const mk = (kind, side, evidence, invalidation, extra = {}) => out.push({ tf, kind, side, t: b.t, detected_at: b.t + step, confirmed: true, evidence, invalidation, ...extra });
  // Turtle Soup (20-bar range)
  for (let j = Math.max(21, n - 3); j < n; j++) {
    const hi = Math.max(...m.slice(j - 20, j).map((x) => x.h)), lo = Math.min(...m.slice(j - 20, j).map((x) => x.l)), x = m[j];
    if (x.h > hi && x.c < hi) mk("TURTLE_SOUP", "bearish", `20-bar high ${r(hi)} swept to ${r(x.h)}, closed back at ${r(x.c)}`, { price: r(x.h), rule: "close above" }, { candles: [x.t] });
    if (x.l < lo && x.c > lo) mk("TURTLE_SOUP", "bullish", `20-bar low ${r(lo)} swept to ${r(x.l)}, closed back at ${r(x.c)}`, { price: r(x.l), rule: "close below" }, { candles: [x.t] });
  }
  // Liquidity sweep + MSS
  for (const s of L.sweeps.filter((s) => s._i >= n - 15)) {
    const want = s.side === "bullish" ? "up" : "down";
    const k = B.find((x) => x.dir === want && (x.kind === "MSS" || x.kind === "CHoCH") && x.t > s.t && x.t <= s.t + 10 * step);
    if (k) mk("SWEEP_MSS", s.side, `${s.kind.toLowerCase()} of ${r(s.price)} then ${k.kind} ${want} at ${r(k.price)}`, s.invalidation, { candles: [s.t, k.t], sweep: s.price, shift: k.price });
  }
  // FVG / OB retest in the direction of the last structure break
  const last = B.filter((x) => x.t >= m[Math.max(0, n - 30)].t).pop();
  if (last) {
    const side = last.dir === "up" ? "bullish" : "bearish";
    for (const z of activeZones(Z, n - 1).filter((z) => z.side === side && (z.kind === "FVG" || z.kind === "ORDER_BLOCK")).slice(0, 4))
      if (b.l <= z.top && b.h >= z.bottom)
        mk(z.kind === "FVG" ? "FVG_RETEST" : "OB_RETEST", side, `price back in ${side} ${z.kind.replace("_", " ").toLowerCase()} ${z.bottom}-${z.top} after ${last.kind} ${last.dir}`, z.invalidation, { zone: { top: z.top, bottom: z.bottom, t: z.t }, candles: [z.t, b.t] });
  }
  // premium / discount filter
  if (opt.pdZone) for (const s of out) s.pd_ok = s.side === "bullish" ? opt.pdZone === "DISCOUNT" : opt.pdZone === "PREMIUM";
  return out;
}

/** Everything for one timeframe, trimmed for storage. */
export function smcRead(m, opt = {}) {
  if (!m || m.length < 60) return { ok: false, reason: "not enough candles" };
  const A = atrA(m, 14), Z = zones(m, { A }), L = liquidity(m, { A }), n = m.length;
  const live = activeZones(Z, n - 1).map(({ _known_i, _break_i, ...z }) => z);
  // inducement: an internal sweep that happened right next to (within 1 ATR of) a live zone of the same side: the minor liquidity
  // taken just before price reached the point of interest
  const atr = A[n - 1] || 0;
  for (const s of L.sweeps) if (s.scope === "internal") {
    const z = activeZones(Z, s._i).find((z) => z.side === s.side && (s.side === "bullish" ? s.extreme >= z.bottom - atr && s.extreme <= z.top + atr : s.extreme <= z.top + atr && s.extreme >= z.bottom - atr));
    if (z) { s.inducement = true; s.evidence += `; inducement before ${z.kind.toLowerCase()} ${z.bottom}-${z.top}`; }
  }
  return {
    ok: true,
    zones: live.slice(0, opt.maxZones ?? 12),
    liquidity: { pools: L.pools.slice(0, 8), equal: L.equal.slice(0, 4), recent_sweeps: L.sweeps.slice(-5).map(({ _i, ...s }) => s) },
    setups: setups(m, { A, zones: Z, liq: L, pdZone: opt.pdZone }),
  };
}
