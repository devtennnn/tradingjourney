// AROM INTELLIGENCE · Layer C · News Intelligence Engine (pure, deterministic, no network).
// Turns a stored economic calendar + newswire headlines into an explicit "news state" for XAUUSD.
// Rules:
//  - nothing is invented: when the calendar has no actual value, the surprise is ACTUAL_UNAVAILABLE (never guessed);
//  - when the calendar is missing or stale the state is UNKNOWN and trading is NOT allowed by the news gate (safe side);
//  - the gold reaction to a USD surprise is only described as what USUALLY happens, never as a prediction;
//  - headlines are keyword-flagged only (no sentiment model), always with source and link;
//  - Treasury yields and the dollar index are reported as UNAVAILABLE: no data source is connected for them.

const r = (x, dp = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(dp));

// ── classification ─────────────────────────────────────────────────────────────────────────────────────────────
const CATS = [
  ["CORE_CPI", /core cpi/i], ["CPI", /\bcpi\b|consumer price index/i],
  ["CORE_PCE", /core pce/i], ["PCE", /\bpce\b/i],
  ["PPI", /\bppi\b|producer price/i],
  ["NFP", /non-?farm (employment change|payrolls)|\bnfp\b/i],
  ["FED_SPEECH", /\b(speaks|speech|testifies|testimony)\b/i],     // a speech is never the FOMC decision itself
  ["FOMC", /fomc|federal funds rate|fed interest rate/i],
  ["RATE", /(interest )?rate (decision|statement)|cash rate|official bank rate|main refinancing rate|policy rate|monetary policy statement/i],
  ["GDP", /\bgdp\b/i],
  ["UNEMPLOYMENT", /unemployment (rate|claims)|jobless claims/i],
];
export const TIER1 = new Set(["CPI", "CORE_CPI", "CORE_PCE", "NFP", "FOMC"]);
const INVERSE = /unemployment|jobless|claims/i;              // higher than forecast = weaker economy = usually USD down
const ADP = /\badp\b/i;

export function category(title) {
  const t = String(title || "");
  if (ADP.test(t)) return "OTHER";                             // ADP is not the official payrolls report
  for (const [k, rx] of CATS) if (rx.test(t)) return k;
  return "OTHER";
}

export function normImpact(x) {
  const s = String(x || "").toLowerCase();
  return s.startsWith("high") ? "high" : s.startsWith("med") ? "medium" : s.startsWith("low") ? "low" : s.startsWith("holiday") ? null : "low";
}

/** Normalise a raw calendar row (the /api/market-news shape {title,country,impact,ms,forecast,previous} or the stored
 *  copy {time,title,impact,currency}) into one shape. Holidays and rows without a valid time are dropped (null). */
export function normalizeEvent(raw) {
  if (!raw || !raw.title) return null;
  const impact = normImpact(raw.impact);
  if (!impact) return null;
  const t = Number.isFinite(raw.t) ? raw.t : Number.isFinite(raw.ms) ? Math.floor(raw.ms / 1000) : Number.isFinite(raw.time) ? raw.time : Math.floor(Date.parse(raw.date || "") / 1000);
  if (!Number.isFinite(t)) return null;
  const currency = String(raw.currency || raw.country || "").toUpperCase(), title = String(raw.title).trim();
  let cat = category(title);
  if (cat === "FED_SPEECH" && currency !== "USD") cat = "SPEECH";
  const s = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim());
  const relevance = currency === "USD" && impact !== "low" ? "DIRECT" : impact === "high" && (cat === "RATE" || cat === "CPI" || cat === "CORE_CPI") ? "INDIRECT" : null;
  return { key: `${currency}|${title}|${t}`, title, currency, impact, t, category: cat, tier1: currency === "USD" && TIER1.has(cat), relevance,
    forecast: s(raw.forecast), previous: s(raw.previous), actual: s(raw.actual) };
}

// ── time windows around an event ────────────────────────────────────────────────────────────────────────────────
export const NEWS_DEFAULT = { tier1: [60, 30], high: [30, 15], medium: [10, 5], liveMin: 5, staleCalendarH: 72, headlineMaxMin: 60, postVolBars: 15 };
/** [minutes before, minutes after] for one event; low impact and non-relevant events have no window */
export function windowFor(e, opt = {}) {
  const o = { ...NEWS_DEFAULT, ...opt };
  if (!e.relevance) return [0, 0];
  if (e.tier1) return o.tier1;
  if (e.impact === "high") return e.relevance === "DIRECT" ? o.high : [Math.round(o.high[0] / 2), Math.round(o.high[1] / 2)];
  if (e.impact === "medium" && e.relevance === "DIRECT") return o.medium;
  return [0, 0];
}

const RANK = { NEWS_LIVE: 3, PRE_NEWS: 2, POST_NEWS: 1, CLEAR: 0 };
/** state of one event at `now` (seconds) */
export function eventState(e, now, opt = {}) {
  const o = { ...NEWS_DEFAULT, ...opt }, [b, a] = windowFor(e, o);
  if (!b && !a) return "CLEAR";
  if (now >= e.t - b * 60 && now < e.t) return "PRE_NEWS";
  if (now >= e.t && now < e.t + Math.min(o.liveMin, a || o.liveMin) * 60) return "NEWS_LIVE";
  if (now >= e.t && now < e.t + a * 60) return "POST_NEWS";
  return "CLEAR";
}

// ── actual vs forecast ──────────────────────────────────────────────────────────────────────────────────────────
const MULT = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
/** "0.3%" → {v: 0.3, unit: "%"}, "215K" → {v: 215000}, "-1.2B" → {v: -1.2e9}; anything else → null */
export function parseValue(s) {
  if (s == null) return null;
  const m = String(s).trim().replace(/,/g, "").match(/^([<>]?)(-?\d+(?:\.\d+)?)\s*([KMBT%]?)$/i);
  if (!m) return null;
  const u = m[3].toUpperCase(), v = parseFloat(m[2]) * (MULT[u] || 1);
  return { v, unit: u === "%" ? "%" : u || "" };
}

/** USD surprise of a released event and how gold USUALLY reacts. Speeches and non-numeric events have no surprise. */
export function surprise(e) {
  if (e.category === "FED_SPEECH" || e.category === "SPEECH") return { status: "NOT_NUMERIC" };
  if (!e.actual) return { status: "ACTUAL_UNAVAILABLE", note: "the calendar source has no actual value for this event" };
  const a = parseValue(e.actual), f = parseValue(e.forecast);
  if (!a) return { status: "ACTUAL_UNPARSEABLE", actual: e.actual };
  if (!f) return { status: "FORECAST_UNAVAILABLE", actual: e.actual };
  const diff = a.v - f.v, scale = Math.max(Math.abs(f.v), 1e-9), rel = diff / scale;
  if (Math.abs(diff) < 1e-12 || Math.abs(rel) < 1e-6) return { status: "IN_LINE", actual: e.actual, forecast: e.forecast, usd: "NEUTRAL", gold_usually: "NO_CLEAR_BIAS" };
  const inverse = INVERSE.test(e.title), usdUp = (diff > 0) !== inverse;
  if (e.currency !== "USD") return { status: diff > 0 ? "ABOVE_FORECAST" : "BELOW_FORECAST", actual: e.actual, forecast: e.forecast, diff: r(diff, 4), note: "non-USD event: gold impact is indirect" };
  return { status: diff > 0 ? "ABOVE_FORECAST" : "BELOW_FORECAST", actual: e.actual, forecast: e.forecast, diff: r(diff, 4),
    usd: usdUp ? "USD_POSITIVE" : "USD_NEGATIVE", gold_usually: usdUp ? "DOWN" : "UP",
    note: `${inverse ? "inverse indicator: " : ""}a ${usdUp ? "stronger" : "weaker"} USD result usually pushes gold ${usdUp ? "down" : "up"} — not guaranteed` };
}

// ── volatility around a released event (M1 candles) ───────────────────────────────────────────────────────────────
/** mean M1 range of `n` bars after the release vs `n` bars before. null until enough bars after the release exist. */
export function postNewsVolatility(m1, t, n = NEWS_DEFAULT.postVolBars) {
  if (!Array.isArray(m1) || !m1.length) return null;
  const before = m1.filter((b) => b.t < t && b.t >= t - n * 60), after = m1.filter((b) => b.t >= t && b.t < t + n * 60);
  if (before.length < Math.ceil(n * 0.6) || after.length < Math.ceil(n * 0.6)) return null;
  const avg = (a) => a.reduce((s, b) => s + (b.h - b.l), 0) / a.length, pre = avg(before), post = avg(after);
  if (!(pre > 0)) return null;
  const ratio = post / pre, move = after[after.length - 1].c - before[before.length - 1].c;
  return { bars: n, range_before: r(pre), range_after: r(post), ratio: r(ratio), regime: ratio >= 2 ? "EXPANDED" : ratio >= 1.3 ? "ELEVATED" : "NORMAL", move: r(move) };
}

// ── headlines ───────────────────────────────────────────────────────────────────────────────────────────────────
const FLAGS = [
  ["GEOPOLITICAL", /\b(war|attack|missile|strike|invasion|troops|nuclear|ceasefire|sanction|terror|conflict|escalat)/i],
  ["FED", /\b(fed|fomc|powell|rate (cut|hike|decision))/i],
  ["GOLD", /\b(gold|xau|bullion|precious metal)/i],
  ["USD_RATES", /\b(dollar|dxy|treasur|yields?|usd)\b/i],
  ["INFLATION_JOBS", /\b(cpi|pce|inflation|payrolls|nfp|non-?farm|jobless|unemployment)/i],
  ["TRADE", /\b(tariff|trade war|trade deal|export ban)/i],
];
/** keyword flags on recent headlines (no sentiment, no prediction). items: [{title, link, t(ms), cat}] */
export function flagHeadlines(items, now, maxMin = NEWS_DEFAULT.headlineMaxMin, source = "investinglive.com") {
  if (!Array.isArray(items)) return null;
  return items.filter((x) => x && x.title && Number.isFinite(x.t) && now * 1000 - x.t <= maxMin * 60_000 && x.t <= now * 1000 + 60_000)
    .map((x) => ({ title: String(x.title).slice(0, 300), link: x.link || null, t: Math.floor(x.t / 1000), source, flags: FLAGS.filter(([, rx]) => rx.test(x.title)).map(([k]) => k) }))
    .filter((x) => x.flags.length)
    .slice(0, 12);
}

// ── display time (Cambodia, UTC+7, no DST) ────────────────────────────────────────────────────────────────────────
export function ict(t) {
  const d = new Date((t + 7 * 3600) * 1000), p = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ICT`;
}

// ── the read ───────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * @param events      normalised events (normalizeEvent) or null when no calendar is available
 * @param calendarAt  unix seconds of the last successful calendar fetch (null = unknown)
 * @param m1          closed M1 candles (for post-news volatility)
 * @param headlines   raw newswire items or null when the newswire is unavailable
 */
export function newsRead({ events, calendarAt = null, source = null, now, m1 = null, headlines = null, opt = {} }) {
  const o = { ...NEWS_DEFAULT, ...opt }, issues = [];
  const macro = { treasury_yields: "UNAVAILABLE", usd_index: "UNAVAILABLE", reason: "no data source connected for yields or the dollar index" };
  const heads = flagHeadlines(headlines, now, o.headlineMaxMin);
  if (heads == null) issues.push("NEWSWIRE_UNAVAILABLE");
  if (!Array.isArray(events)) {
    return { status: "NEWS_DATA_UNAVAILABLE", state: "UNKNOWN", trade_allowed: false, reason: "economic calendar unavailable", source, issues: [...issues, "CALENDAR_UNAVAILABLE"], headlines: heads || [], macro };
  }
  const age = calendarAt ? now - calendarAt : null;
  if (age == null || age > o.staleCalendarH * 3600) {
    return { status: "NEWS_DATA_UNAVAILABLE", state: "UNKNOWN", trade_allowed: false, reason: `economic calendar is stale (${age == null ? "age unknown" : Math.round(age / 3600) + " h old"})`, source, calendar_age_s: age, issues: [...issues, "CALENDAR_STALE"], headlines: heads || [], macro };
  }
  const IR = { high: 2, medium: 1, low: 0 };
  // same release time: tier-1 first, then higher impact (NFP before Average Hourly Earnings)
  const rel = events.filter((e) => e && e.relevance).sort((a, b) => a.t - b.t || (b.tier1 ? 1 : 0) - (a.tier1 ? 1 : 0) || IR[b.impact] - IR[a.impact]);
  let state = "CLEAR", active = null;
  for (const e of rel) { const s = eventState(e, now, o); if (RANK[s] > RANK[state]) { state = s; active = e; } }
  const view = (e) => {
    const [b, a] = windowFor(e, o);
    return { title: e.title, currency: e.currency, impact: e.impact, category: e.category, tier1: e.tier1, relevance: e.relevance, t: e.t, time_ict: ict(e.t),
      minutes_to: Math.round((e.t - now) / 60), window_min: { before: b, after: a }, forecast: e.forecast, previous: e.previous, actual: e.actual };
  };
  const upcoming = rel.filter((e) => e.t > now && e.t <= now + 24 * 3600).slice(0, 8).map(view);
  const nextHigh = rel.find((e) => e.t > now && (e.impact === "high" || e.tier1));
  const recent = rel.filter((e) => e.t <= now && e.t >= now - 6 * 3600).slice(-6).map((e) => ({ ...view(e), surprise: surprise(e), volatility: postNewsVolatility(m1, e.t, o.postVolBars) }));
  return {
    status: issues.length ? "DEGRADED" : "OK", state, trade_allowed: state === "CLEAR",
    reason: active ? `${state.replace("_", " ").toLowerCase()}: ${active.currency} ${active.title} at ${ict(active.t)}` : "no relevant event in its window",
    active_event: active ? view(active) : null, next_high: nextHigh ? view(nextHigh) : null, upcoming, recent,
    headlines: heads || [], macro, source, calendar_age_s: age, issues,
  };
}
