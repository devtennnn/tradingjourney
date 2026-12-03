// AROM INTELLIGENCE · Layer B · Quantitative Analysis Engine (pure, deterministic, no network).
// Indicators, volatility, Fibonacci and candle patterns on VALIDATED closed candles { t, o, h, l, c }.
// EMA and ATR are the same functions the existing AROM LLM context uses (one implementation, no drift).
import { ema, atrA } from "../../arom-llm/ctx.mjs";

export { ema, atrA };
const last = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
const r = (x, dp = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(dp));

/** Wilder RSI as a series (null until n bars). The last value equals ctx.mjs rsi(). */
export function rsiSeries(c, n = 14) {
  const o = new Array(c.length).fill(null); if (c.length <= n) return o;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? (g += d) : (l -= d); }
  g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  return o;
}

/** MACD (12, 26, 9 by default). */
export function macd(c, f = 12, s = 26, sig = 9) {
  const a = ema(c, f), b = ema(c, s), line = c.map((_, i) => (a[i] != null && b[i] != null ? a[i] - b[i] : null));
  const start = line.findIndex((x) => x != null), sl = start < 0 ? [] : ema(line.slice(start), sig), signal = line.map((_, i) => (i < start ? null : sl[i - start] ?? null));
  return { line, signal, hist: line.map((x, i) => (x != null && signal[i] != null ? x - signal[i] : null)) };
}

/** Volatility regime: where the latest ATR sits among the last `look` ATR values (percentile). */
export function volatilityRegime(A, look = 100) {
  const v = A.filter((x) => x != null).slice(-look), now = v[v.length - 1];
  if (v.length < 20 || now == null) return { regime: "UNKNOWN", pct: null, atr: r(now) };
  const pct = Math.round((v.filter((x) => x <= now).length / v.length) * 100);
  return { regime: pct >= 95 ? "EXTREME" : pct >= 75 ? "HIGH" : pct <= 25 ? "LOW" : "NORMAL", pct, atr: r(now) };
}

/** Candle anatomy. */
export function anatomy(b) {
  const range = b.h - b.l, body = Math.abs(b.c - b.o), up = b.h - Math.max(b.o, b.c), dn = Math.min(b.o, b.c) - b.l;
  return { range, body, upper: up, lower: dn, bull: b.c > b.o, bear: b.c < b.o, body_pct: range > 0 ? body / range : 0 };
}

/**
 * Price-action patterns on the bar at index i. Every hit carries objective evidence.
 * ENGULFING: opposite colour, body covers the previous body.  PIN_BAR: one wick >= 2x body and >= 60 % of range, the other wick <= 25 %.
 * REJECTION: wick >= 50 % of range and the close in the opposite half.  DISPLACEMENT: body >= 1.5 ATR and >= 70 % of range.
 */
export function patterns(m, i, A) {
  const out = [], b = m[i], p = m[i - 1], a = anatomy(b), atr = A?.[i] ?? A?.[i - 1];
  // a bar far smaller than normal (thin / closed market) carries no information: no pattern on it
  if (!b || a.range <= 0 || (atr && a.range < 0.3 * atr)) return out;
  const hit = (kind, side, evidence) => out.push({ kind, side, t: b.t, price: r(side === "bullish" ? b.l : b.h, 5), evidence });
  if (p) { const q = anatomy(p);
    if (a.bull && q.bear && b.c >= p.o && b.o <= p.c && a.body > q.body) hit("ENGULFING", "bullish", `body ${r(a.body)} covers previous bearish body ${r(q.body)}`);
    if (a.bear && q.bull && b.c <= p.o && b.o >= p.c && a.body > q.body) hit("ENGULFING", "bearish", `body ${r(a.body)} covers previous bullish body ${r(q.body)}`); }
  if (a.lower >= 2 * a.body && a.lower >= 0.6 * a.range && a.upper <= 0.25 * a.range) hit("PIN_BAR", "bullish", `lower wick ${Math.round((a.lower / a.range) * 100)} % of range`);
  if (a.upper >= 2 * a.body && a.upper >= 0.6 * a.range && a.lower <= 0.25 * a.range) hit("PIN_BAR", "bearish", `upper wick ${Math.round((a.upper / a.range) * 100)} % of range`);
  const mid = (b.h + b.l) / 2;
  if (a.lower >= 0.5 * a.range && b.c > mid && !out.some((x) => x.kind === "PIN_BAR" && x.side === "bullish")) hit("REJECTION", "bullish", `lower wick ${Math.round((a.lower / a.range) * 100)} %, close in upper half`);
  if (a.upper >= 0.5 * a.range && b.c < mid && !out.some((x) => x.kind === "PIN_BAR" && x.side === "bearish")) hit("REJECTION", "bearish", `upper wick ${Math.round((a.upper / a.range) * 100)} %, close in lower half`);
  if (atr && a.body >= 1.5 * atr && a.body_pct >= 0.7) hit("DISPLACEMENT", a.bull ? "bullish" : "bearish", `body ${r(a.body / atr, 1)} ATR, ${Math.round(a.body_pct * 100)} % of range`);
  return out;
}

export const FIB_LEVELS = [0.382, 0.5, 0.618, 0.705, 0.786];
/** Retracement levels of a swing. dir "up" = swing from low to high (retracements below the high). */
export function fibonacci(low, high, dir, dp = 2) {
  const span = high - low;
  return FIB_LEVELS.map((f) => ({ ratio: f, price: r(dir === "up" ? high - span * f : low + span * f, dp) }));
}

/** EMA 20 / 50 / 200 stack. */
export function emaTrend(c) {
  const e20 = last(ema(c, 20)), e50 = last(ema(c, 50)), e200 = last(ema(c, 200)), px = c[c.length - 1];
  if (e200 == null) return { trend: "UNKNOWN", ema20: r(e20), ema50: r(e50), ema200: null };
  const trend = e20 > e50 && e50 > e200 && px > e50 ? "BULLISH" : e20 < e50 && e50 < e200 && px < e50 ? "BEARISH" : "MIXED";
  return { trend, ema20: r(e20), ema50: r(e50), ema200: r(e200) };
}

/** One-call indicator summary for a timeframe. */
export function indicators(m) {
  const c = m.map((b) => b.c), A = atrA(m, 14), R = rsiSeries(c, 14), M = macd(c), n = m.length - 1;
  const mom = n >= 10 ? c[n] - c[n - 10] : null;
  return {
    ...emaTrend(c), rsi14: r(R[n], 1), macd: r(M.line[n], 3), macd_signal: r(M.signal[n], 3), macd_hist: r(M.hist[n], 3),
    momentum10: r(mom), atr14: r(A[n]), volatility: volatilityRegime(A),
    last_bar_range_atr: A[n] ? r((m[n].h - m[n].l) / A[n], 2) : null,
    patterns: [n - 2, n - 1, n].filter((i) => i > 0).flatMap((i) => patterns(m, i, A)),
  };
}
