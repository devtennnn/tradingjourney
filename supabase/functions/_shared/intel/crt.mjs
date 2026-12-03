// AROM INTELLIGENCE · Layer C · Candle Range Theory (CRT) — explicit, testable rules, no AI interpretation.
//
// 1 REFERENCE   a closed candle on the reference timeframe (H1 or H4) defines the range [low, high].
// 2 SWEEP       a later reference-timeframe candle trades beyond one side by at least `minSweepAtr` ATR (of the reference TF).
// 3 RECLAIM     a candle (reference TF) CLOSES back inside the range within `reclaimBars` bars of the sweep.
// 4 CONFIRM     on the entry timeframe, after the reclaim: a structure break (MSS / CHoCH, or BOS when allowBos) in the reversal
//               direction within `confirmBars` entry bars (`requireConfirm` can turn this step off).
// 5 EXPANSION   price reaches the range midpoint (TP1 area) / the opposite end (TP2 area).
// Invalidation: a CLOSE beyond the sweep extreme. Entry reference = confirmation close; stop = beyond the sweep extreme + buffer.
import { atrA } from "../../arom-llm/ctx.mjs";
import { pivots, breaks } from "./structure.mjs";
import { TF_NAME } from "./data.mjs";

const r = (x, dp = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(dp));
export const CRT_DEFAULT = { minSweepAtr: 0.1, reclaimBars: 1, confirmBars: 12, requireConfirm: true, allowBos: false, stopBufferAtr: 0.1, lookback: 6 };

/**
 * @param ref   closed candles of the reference TF (H1 or H4)
 * @param entry closed candles of the entry TF (e.g. M5 / M15); may be null when requireConfirm = false
 * @returns CRT findings for the last `lookback` reference candles, each with a `stage`
 */
export function crt(ref, entry, opt = {}) {
  const o = { ...CRT_DEFAULT, ...opt }, out = [];
  if (!ref || ref.length < 20) return out;
  // bar size = the smallest spacing seen (a missing bar, e.g. the daily 17:00 New York break, must not change the timeframe label)
  const spacing = (a) => { let m = Infinity; for (let i = 1; i < Math.min(a.length, 50); i++) { const d = a[i].t - a[i - 1].t; if (d > 0 && d < m) m = d; } return Number.isFinite(m) ? m : null; };
  const A = atrA(ref, 14), rs = spacing(ref), rtf = TF_NAME[rs] || rs + "s";
  const es = entry && entry.length > 1 ? spacing(entry) : null, etf = es ? TF_NAME[es] || es + "s" : null;
  const EB = entry && entry.length > 30 ? breaks(entry, pivots(entry, 2), atrA(entry, 14)) : [];
  const n = ref.length;
  for (let i = Math.max(15, n - 1 - o.lookback); i < n - 1; i++) {
    const R = ref[i], a = A[i]; if (!a) continue;
    // sweep on the next candles (first one that goes beyond either side by the minimum)
    for (let j = i + 1; j < n && j <= i + o.lookback; j++) {
      const b = ref[j], upBy = b.h - R.h, dnBy = R.l - b.l;
      const side = upBy >= o.minSweepAtr * a ? "bearish" : dnBy >= o.minSweepAtr * a ? "bullish" : null;
      if (!side) { if (b.c > R.h || b.c < R.l) break; continue; }   // a close outside without a valid sweep ends this reference
      const f = {
        kind: "CRT", side, ref_tf: rtf, entry_tf: etf, ref_t: R.t, range_high: r(R.h), range_low: r(R.l), range_mid: r((R.h + R.l) / 2),
        sweep_t: b.t, sweep_extreme: r(side === "bearish" ? b.h : b.l), sweep_atr: r((side === "bearish" ? upBy : dnBy) / a, 2),
        stage: "SWEPT", candles: [R.t, b.t], confirmed: false,
      };
      // reclaim: close back inside within reclaimBars (the sweep candle itself counts)
      let rec = -1, accepted = false, ext = side === "bearish" ? b.h : b.l;
      for (let k = j; k < n && k <= j + o.reclaimBars; k++) {
        ext = side === "bearish" ? Math.max(ext, ref[k].h) : Math.min(ext, ref[k].l);
        if (ref[k].c < R.h && ref[k].c > R.l) { rec = k; break; }
        if (side === "bearish" ? ref[k].c > R.h : ref[k].c < R.l) { accepted = true; break; }   // accepted outside: a breakout, not a CRT
      }
      f.sweep_extreme = r(ext);
      if (rec < 0 && accepted) break;
      if (rec < 0) { f.stage = j + o.reclaimBars >= n - 1 ? "SWEPT" : "FAILED"; f.evidence = `range ${f.range_low}-${f.range_high} swept ${side === "bearish" ? "above" : "below"}, no close back inside`; out.push(f); break; }
      const recClose = ref[rec].t + rs;
      f.reclaim_t = ref[rec].t; f.stage = "RECLAIMED"; f.candles.push(ref[rec].t);
      f.invalidation = { price: f.sweep_extreme, rule: `close ${side === "bearish" ? "above" : "below"}` };
      // invalidated later?
      const after = ref.slice(rec + 1);
      const inv = after.find((x) => (side === "bearish" ? x.c > ext : x.c < ext));
      // confirmation on the entry timeframe
      let conf = null;
      if (o.requireConfirm && entry) {
        const want = side === "bearish" ? "down" : "up";
        conf = EB.find((x) => x.dir === want && x.t >= recClose - rs && x.detected_at <= recClose + o.confirmBars * es && (x.kind !== "BOS" || o.allowBos) && x.t >= b.t);
      }
      const ok = !o.requireConfirm || !!conf;
      if (ok) {
        f.stage = "CONFIRMED"; f.confirmed = true;
        const entryPx = conf ? entry.find((x) => x.t === conf.t)?.c : ref[rec].c, buf = o.stopBufferAtr * a;
        f.confirmation = conf ? { kind: conf.kind, t: conf.t, price: conf.price, evidence: conf.evidence } : { kind: "RECLAIM_CLOSE", t: ref[rec].t };
        f.plan = { entry: r(entryPx), stop: r(side === "bearish" ? ext + buf : ext - buf), tp1: f.range_mid, tp2: side === "bearish" ? f.range_low : f.range_high };
        // confirmation that arrives after price already passed the range midpoint leaves no room to TP1: the plan is not valid
        if (side === "bearish" ? f.plan.entry <= f.plan.tp1 : f.plan.entry >= f.plan.tp1) { f.plan.valid = false; f.plan.reason = "confirmation came after price passed the range midpoint (TP1)"; }
        else f.plan.valid = true;
        const later = entry && conf ? entry.filter((x) => x.t > conf.t) : after;
        const mid = later.find((x) => (side === "bearish" ? x.l <= f.range_mid : x.h >= f.range_mid)), end = later.find((x) => (side === "bearish" ? x.l <= R.l : x.h >= R.h));
        if (mid && (!inv || mid.t < inv.t)) { f.stage = "EXPANSION"; f.tp1_t = mid.t; }
        if (end && (!inv || end.t < inv.t)) { f.stage = "COMPLETED"; f.tp2_t = end.t; }
      }
      // a close beyond the sweep extreme before the range was completed kills the setup
      if (inv && f.stage !== "COMPLETED") { f.stage = "INVALIDATED"; f.invalidated_at = inv.t; }
      f.detected_at = (conf ? conf.detected_at : recClose);
      f.evidence = `${rtf} range ${f.range_low}-${f.range_high} swept ${side === "bearish" ? "above" : "below"} by ${f.sweep_atr} ATR, closed back inside` + (conf ? `; ${etf} ${conf.kind} ${side === "bearish" ? "down" : "up"} at ${conf.price}` : o.requireConfirm ? "; waiting for entry-TF confirmation" : "");
      out.push(f);
      break;
    }
  }
  return out;
}
