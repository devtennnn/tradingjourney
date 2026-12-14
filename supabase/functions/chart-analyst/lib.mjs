// Chart Analyst: the "AI analysis" button on /chart. Pure functions (no I/O) so they run the same in Deno and in node tests.
// facts(): everything the model may talk about, computed from real candles (never from the browser).
// The model writes an EDUCATIONAL read of the chart: trend, structure, key levels and two if/then scenarios.
// It never gives a trade (no buy / sell call, no entry, stop or target): validate() drops any text that does, and any price
// that is not one of the levels computed here, so a member never sees a made-up number.
import { ema, atrA, rsi, aggr, structure, tfRead, session, newsNear } from "../arom-llm/ctx.mjs";
import { keyZones, level } from "../keyzones/lib.mjs";

export const TFS = { 1: "1m", 5: "5m", 15: "15m", 60: "1h", 240: "4h" };
const r2 = (v, dp) => +(+v).toFixed(dp);

/** m: candles of the chosen timeframe, h1: H1 candles (oldest first, {t,o,h,l,c}); tf in minutes; news: /api/news events */
export function facts({ sym = "XAUUSD", tf, m, h1, news = [], nyMin = null }) {
  if (!Array.isArray(m) || m.length < 60 || !Array.isArray(h1) || h1.length < 120) return null;
  const n = m.length - 1, px = m[n].c, dp = px >= 100 ? 2 : 5, f = (v) => r2(v, dp);
  const c = m.map((b) => b.c), e20 = ema(c, 20), e50 = ema(c, 50), A = atrA(m), a = A[n] || A.filter(Boolean).pop();
  const tNow = m[n].t + tf * 60;
  // swing levels (3-bar fractal) in the last 200 candles: the nearest 3 above and below price
  const hs = [], ls = [];
  for (let k = Math.max(3, n - 200); k <= n - 3; k++) {
    if ([1, 2, 3].every((d) => m[k].h > m[k - d].h && m[k].h >= m[k + d].h)) hs.push(m[k].h);
    if ([1, 2, 3].every((d) => m[k].l < m[k - d].l && m[k].l <= m[k + d].l)) ls.push(m[k].l);
  }
  const all = hs.concat(ls);
  const above = [...new Set(all.filter((v) => v > px).sort((x, y) => x - y).map(f))].slice(0, 3);
  const below = [...new Set(all.filter((v) => v < px).sort((x, y) => y - x).map(f))].slice(0, 3);
  // today and yesterday (UTC days) from H1
  const day0 = Math.floor(h1[h1.length - 1].t / 86400) * 86400;
  const today = h1.filter((b) => b.t >= day0), yday = h1.filter((b) => b.t >= day0 - 86400 && b.t < day0);
  const hi = (x) => (x.length ? f(Math.max(...x.map((b) => b.h))) : null), lo = (x) => (x.length ? f(Math.min(...x.map((b) => b.l))) : null);
  // KEYZONE levels (the same R1-R3 / S1-S3 as the morning post) when there is enough H1 history
  let kz = null; try { kz = keyZones(h1); } catch (_) { kz = null; }
  const R = kz ? kz.supply.map((z) => f(level(z))) : [], S = kz ? kz.demand.map((z) => f(level(z))) : [];
  const st = structure(m, A, dp);
  const htf = [tfRead(aggr(h1, 240 * 60), "4h", dp), tfRead(h1, "1h", dp)].filter(Boolean);
  const cur = tfRead(m, TFS[tf] || tf + "m", dp);
  return {
    market: sym, timeframe: TFS[tf] || tf + "m", time_utc: new Date(tNow * 1000).toISOString().slice(0, 16), price: f(px),
    ema20: f(e20[n]), ema50: f(e50[n]), rsi14: r2(rsi(c.slice(-200)), 1), atr14: f(a),
    trend: { [cur ? cur.tf : "tf"]: cur ? cur.trend : "neutral", ...Object.fromEntries(htf.map((h) => [h.tf, h.trend])) },
    range: cur ? { high: cur.range_high, low: cur.range_low, position_pct: cur.range_pos_pct, zone: cur.zone } : null,
    structure: st.last, equal_highs: st.equal_highs, equal_lows: st.equal_lows,
    resistance: R, support: S, swing_above: above, swing_below: below,
    today_high: hi(today), today_low: lo(today), prev_day_high: hi(yday), prev_day_low: lo(yday),
    session: session(tNow, nyMin), news: newsNear(news, tNow),
    candles: m.slice(-30).map((b) => [new Date(b.t * 1000).toISOString().slice(5, 16), f(b.o), f(b.h), f(b.l), f(b.c)]),
    _last_t: m[n].t,
  };
}

/** every price the answer may quote */
export function allowedLevels(F) {
  const eq = [...(F.equal_highs || []), ...(F.equal_lows || [])].map((x) => x.level);
  return [F.price, F.ema20, F.ema50, ...F.resistance, ...F.support, ...F.swing_above, ...F.swing_below, ...eq,
    F.today_high, F.today_low, F.prev_day_high, F.prev_day_low, F.range?.high, F.range?.low, F.structure?.level].filter((v) => Number.isFinite(v));
}
const near = (v, F) => { const tol = Math.max(0.15 * F.atr14, F.price * 0.0003); return allowedLevels(F).find((x) => Math.abs(x - v) <= tol) ?? null; };

const LANG = { en: "English", km: "Khmer (ខ្មែរ)" };
export const SYS = (lang) => `You are the Chart Analyst of AROM TRADE, a teacher who explains a chart to a trader. You get one market's facts, all computed from real candles:
price, EMA 20/50, RSI 14, ATR 14; trend on this timeframe and the higher ones (4h, 1h); where price sits in the recent range (premium / discount);
structure (latest BOS / CHoCH: dir, level, bars_ago); equal_highs / equal_lows (resting liquidity); resistance and support (AROM KEYZONE levels R1-R3, S1-S3, nearest first);
swing_above / swing_below; today and previous day high / low; session; high-impact USD news (in_min < 0 = already out); the last 30 candles (UTC: time, open, high, low, close).
Explain what the chart shows now. This is EDUCATION, not a trade: never tell the reader to buy, sell, go long or short, and never give an entry, stop loss, take profit or lot size.
Use only these facts and only prices that appear in them. Do not invent news, prices or patterns. Be concrete and short.
Write every text field in ${LANG[lang] || "English"}, keeping trading terms in English (trend, bullish, bearish, support, resistance, BOS, CHoCH, liquidity, premium, discount, EMA, RSI, ATR, breakout, pullback, range). Plain numbers.
Answer with ONE JSON object and nothing else:
{"bias":"bullish"|"bearish"|"neutral","headline":"max 14 words","summary":"max 60 words: trend on each timeframe, structure, where price is",
"levels":[{"price":0,"note":"max 10 words: why it matters"}] (2 to 4, from resistance / support / swings / day highs and lows),
"scenarios":[{"if":"above"|"below","level":0,"then":0,"text":"max 22 words"}] (exactly 2: one if price closes above a level, one if it closes below a level; "then" is the next level in that direction),
"watch":["max 3 items, max 14 words each: news, session, liquidity, RSI"]}`;

// a text that gives a trade instead of explaining the chart is dropped
const TRADE_WORDS = /\b(entry|enter|stop[\s-]?loss|take[\s-]?profit|\bSL\b|\bTP\d?\b|lot size|go long|go short|buy now|sell now|buy at|sell at|buy limit|sell limit|place (a|an) order)\b|ចូល\s?order|ទិញឥឡូវ|លក់ឥឡូវ/i;
const clean = (s, len) => { const t = String(s ?? "").replace(/\s+/g, " ").trim().slice(0, len); return t && !TRADE_WORDS.test(t) ? t : ""; };

/** the model's object, checked against the facts. Returns null when nothing usable is left. */
export function validate(o, F) {
  if (!o || typeof o !== "object") return null;
  const bias = ["bullish", "bearish", "neutral"].includes(o.bias) ? o.bias : "neutral";
  const levels = (Array.isArray(o.levels) ? o.levels : []).map((x) => ({ price: near(Number(x?.price), F), note: clean(x?.note, 90) }))
    .filter((x) => x.price != null && x.note).filter((x, i, a) => a.findIndex((y) => y.price === x.price) === i).slice(0, 4);
  const scenarios = (Array.isArray(o.scenarios) ? o.scenarios : []).map((s) => {
    const dir = s?.if === "above" ? "above" : s?.if === "below" ? "below" : null, lv = near(Number(s?.level), F), to = near(Number(s?.then), F);
    const ok = dir && lv != null && to != null && (dir === "above" ? to - lv : lv - to) >= 0.3 * F.atr14;   // a next level in that direction, not the same one
    return ok ? { if: dir, level: lv, then: to, text: clean(s?.text, 200) } : null;
  }).filter((s) => s && s.text);
  const out = { bias, headline: clean(o.headline, 120), summary: clean(o.summary, 480), levels,
    scenarios: [scenarios.find((s) => s.if === "above"), scenarios.find((s) => s.if === "below")].filter(Boolean),
    watch: (Array.isArray(o.watch) ? o.watch : []).map((w) => clean(w, 120)).filter(Boolean).slice(0, 3) };
  return out.summary && out.levels.length ? out : null;
}

/** the same read with rules only: used when the model is off or fails */
const T = {
  en: { bull: "bullish", bear: "bearish", neutral: "neutral", head: (b) => `Gold ${b === "neutral" ? "has no clear direction" : "leans " + b} on this timeframe`,
    sum: (F, tr) => `Trend: ${tr}. Price ${F.price} is in the ${F.range?.zone || "middle"} of its recent range${F.structure ? `; last ${F.structure.kind} ${F.structure.dir === "up" ? "up" : "down"} at ${F.structure.level}` : ""}. RSI ${F.rsi14}.`,
    r: "nearest resistance", s: "nearest support", up: (a, b) => `A close above ${a} opens the way to ${b}.`, dn: (a, b) => `A close below ${a} opens the way to ${b}.`,
    news: (x) => `High-impact news: ${x.title} (${x.in_min >= 0 ? "in " + x.in_min + " min" : x.in_min * -1 + " min ago"}).`, ses: (s) => `Session: ${s}.`, rsi: "RSI is stretched: moves can reverse fast." },
  km: { bull: "bullish", bear: "bearish", neutral: "neutral", head: (b) => `មាស${b === "neutral" ? "មិនទាន់មានទិសច្បាស់" : "ផ្អៀងទៅ " + b} លើ timeframe នេះ`,
    sum: (F, tr) => `Trend៖ ${tr}។ តម្លៃ ${F.price} នៅតំបន់ ${F.range?.zone || "កណ្ដាល"} នៃ range ថ្មីៗ${F.structure ? `៖ ${F.structure.kind} ចុងក្រោយ ${F.structure.dir === "up" ? "ឡើង" : "ចុះ"} នៅ ${F.structure.level}` : ""}។ RSI ${F.rsi14}។`,
    r: "resistance ជិតបំផុត", s: "support ជិតបំផុត", up: (a, b) => `បើបិទលើ ${a} តម្លៃអាចទៅរក ${b}។`, dn: (a, b) => `បើបិទក្រោម ${a} តម្លៃអាចទៅរក ${b}។`,
    news: (x) => `ព័ត៌មានធំ៖ ${x.title} (${x.in_min >= 0 ? "ក្នុង " + x.in_min + " នាទី" : x.in_min * -1 + " នាទីមុន"})។`, ses: (s) => `Session៖ ${s}។`, rsi: "RSI លាតខ្លាំង៖ តម្លៃអាចបកក្រោយលឿន។" },
};
export function ruleRead(F, lang) {
  const L = T[lang] || T.en, tr = Object.entries(F.trend).map(([k, v]) => `${k} ${v}`).join(", ");
  const vals = Object.values(F.trend), bias = vals.every((v) => v === "bullish") ? "bullish" : vals.every((v) => v === "bearish") ? "bearish" : vals[0] !== "neutral" && vals[1] === vals[0] ? vals[0] : "neutral";
  // levels in the direction, at least half an ATR apart, so each scenario points to a real next step
  const spaced = (arr) => arr.reduce((o, v) => (o.length && Math.abs(v - o[o.length - 1]) < 0.5 * F.atr14 ? o : [...o, v]), []);
  const up = spaced([...F.resistance, ...F.swing_above].filter((v) => v > F.price).sort((a, b) => a - b));
  const dn = spaced([...F.support, ...F.swing_below].filter((v) => v < F.price).sort((a, b) => b - a));
  const levels = [up[0] != null && { price: up[0], note: L.r }, dn[0] != null && { price: dn[0], note: L.s }].filter(Boolean);
  const scenarios = [up.length >= 2 && { if: "above", level: up[0], then: up[1], text: L.up(up[0], up[1]) }, dn.length >= 2 && { if: "below", level: dn[0], then: dn[1], text: L.dn(dn[0], dn[1]) }].filter(Boolean);
  const watch = [...F.news.slice(0, 1).map(L.news), L.ses(F.session.name + (F.session.killzone ? " · " + F.session.killzone : "")), ...(F.rsi14 > 70 || F.rsi14 < 30 ? [L.rsi] : [])].slice(0, 3);
  return { bias, headline: L.head(bias), summary: L.sum(F, tr), levels, scenarios, watch };
}

export const parseObj = (t) => { const x = String(t || "").match(/\{[\s\S]*\}/); if (!x) return null; try { return JSON.parse(x[0]); } catch (_) { return null; } };
