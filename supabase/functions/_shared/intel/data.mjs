// AROM INTELLIGENCE · Layer A · Market Data Engine (pure logic, no network, no database).
// Used by the intel-data edge function and by node tests (tools/intel/*.test.js).
// Job: decide whether the market data in hand is good enough to analyse and to act on. It never repairs or invents data:
// a problem is reported as an issue; when the problem is critical the snapshot status is DATA_UNAVAILABLE.
//
// Time is unix seconds (UTC) everywhere. A candle is { t, o, h, l, c, v? } where t is the bar OPEN time.

export const TF = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400 };
export const TF_NAME = Object.fromEntries(Object.entries(TF).map(([k, v]) => [v, k]));

// ---------- market hours (gold, CME rules, New York time so daylight saving is handled) ----------
// closed Fri 17:00 -> Sun 18:00 New York, plus the daily 17:00-18:00 break. Same rule as /api/candles.
const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" });
export function goldClosed(t) {
  const p = NY.formatToParts(new Date(t * 1000)), wd = p.find((x) => x.type === "weekday").value, h = +p.find((x) => x.type === "hour").value;
  if (wd === "Sat") return true;
  if (wd === "Fri" && h >= 17) return true;
  if (wd === "Sun") return h < 18;
  return h === 17;
}
// a bar [t, t+step) counts as "expected" when the market is open at its first minute
const openAt = (t) => !goldClosed(t);

// ---------- trading sessions (UTC hours; displayed in Asia/Phnom_Penh by the UI) ----------
export function session(t) {
  if (goldClosed(t)) return "CLOSED";
  const h = new Date(t * 1000).getUTCHours();
  if (h >= 12 && h < 16) return "LONDON_NY_OVERLAP";
  if (h >= 7 && h < 12) return "LONDON";
  if (h >= 16 && h < 21) return "NEW_YORK";
  return "ASIA";
}

// ---------- candles ----------
const fin = (x) => typeof x === "number" && Number.isFinite(x);
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

/**
 * Validate a series of CLOSED candles of one timeframe.
 * @returns {{ok, fresh, lastT, count, issues: {code, t, detail}[], stats}}
 *   codes: INVALID_OHLC, DUPLICATE_BAR, OUT_OF_ORDER, MISALIGNED, MISSING_BARS, PRICE_SPIKE, STALE, EMPTY
 *   ok = no critical issue (INVALID_OHLC in the last 50 bars, STALE, EMPTY). Gaps and spikes are warnings.
 */
export function validateCandles(candles, step, now, opt = {}) {
  const issues = [], maxGapReport = opt.maxGapReport ?? 20, spikeX = opt.spikeX ?? 12;
  const stats = { invalid: 0, duplicate: 0, out_of_order: 0, misaligned: 0, missing: 0, spikes: 0 };
  if (!Array.isArray(candles) || !candles.length) return { ok: false, fresh: false, lastT: null, count: 0, issues: [{ code: "EMPTY", t: null, detail: "no candles" }], stats };
  const n = candles.length, seen = new Set();
  for (let i = 0; i < n; i++) {
    const b = candles[i];
    const valid = b && fin(b.t) && fin(b.o) && fin(b.h) && fin(b.l) && fin(b.c) && b.o > 0 && b.l > 0 && b.l <= b.h && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c);
    if (!valid) { stats.invalid++; issues.push({ code: "INVALID_OHLC", t: b?.t ?? null, detail: i >= n - 50 ? "recent" : "old" }); continue; }
    if (seen.has(b.t)) { stats.duplicate++; issues.push({ code: "DUPLICATE_BAR", t: b.t }); }
    seen.add(b.t);
    if (b.t % step !== 0) { stats.misaligned++; issues.push({ code: "MISALIGNED", t: b.t }); }
    if (i > 0 && fin(candles[i - 1]?.t) && b.t < candles[i - 1].t) { stats.out_of_order++; issues.push({ code: "OUT_OF_ORDER", t: b.t }); }
  }
  // gaps: expected open-market bars that are missing between consecutive bars
  const sorted = candles.filter((b) => b && fin(b.t)).map((b) => b.t).sort((a, b) => a - b);
  let reported = 0;
  for (let i = 1; i < sorted.length; i++) {
    let miss = 0, first = null;
    for (let t = sorted[i - 1] + step; t < sorted[i]; t += step) if (openAt(t)) { miss++; first ??= t; }
    if (miss) { stats.missing += miss; if (reported++ < maxGapReport) issues.push({ code: "MISSING_BARS", t: first, detail: `${miss} bar(s)` }); }
  }
  // spikes: a bar range far above the median range of the series (bad tick from the provider, or a real news candle: warning only)
  const ranges = candles.filter((b) => b && fin(b.h) && fin(b.l)).map((b) => b.h - b.l), med = median(ranges);
  if (med > 0) for (const b of candles) if (b && fin(b.h) && fin(b.l) && b.h - b.l > spikeX * med) { stats.spikes++; issues.push({ code: "PRICE_SPIKE", t: b.t, detail: `${((b.h - b.l) / med).toFixed(1)}x median range` }); }
  // freshness: the newest closed bar should be the previous bar, unless the market was closed in between
  const lastT = sorted[sorted.length - 1], expectedLast = Math.floor(now / step) * step - step;
  let missingRecent = 0;
  for (let t = lastT + step; t <= expectedLast; t += step) if (openAt(t)) missingRecent++;
  const fresh = missingRecent <= (opt.staleBars ?? 1);
  if (!fresh) issues.push({ code: "STALE", t: lastT, detail: `${missingRecent} open-market bar(s) behind` });
  const recentInvalid = issues.some((x) => x.code === "INVALID_OHLC" && x.detail === "recent");
  return { ok: fresh && !recentInvalid, fresh, lastT, count: n, issues, stats };
}

/** Build higher-timeframe candles (e.g. H4 from H1), UTC-aligned buckets. Only complete buckets unless partial = true. */
export function aggregate(candles, from, to, partial = false) {
  const per = to / from, out = [];
  let cur = null, k = 0;
  for (const b of candles) {
    const s = Math.floor(b.t / to) * to;
    if (!cur || cur.t !== s) { if (cur && (partial || k === per)) out.push(cur); cur = { t: s, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 }; k = 1; continue; }
    cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v ?? 0; k++;
  }
  if (cur && (partial || k === per)) out.push(cur);
  return out;
}

// ---------- live quotes / ticks ----------
/**
 * Validate a broker quote { bid, ask, time, lag? }.
 * codes: QUOTE_MISSING, INVALID_QUOTE, CROSSED_QUOTE, QUOTE_STALE, WIDE_SPREAD
 */
export function validateQuote(q, now, opt = {}) {
  const maxLag = opt.maxLag ?? 30, maxSpread = opt.maxSpread ?? 1.0;   // seconds; USD per ounce (configurable)
  if (!q || q.bid == null || q.ask == null) return { ok: false, issues: [{ code: "QUOTE_MISSING" }] };
  const issues = [], bid = Number(q.bid), ask = Number(q.ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) return { ok: false, issues: [{ code: "INVALID_QUOTE" }] };
  if (ask < bid) issues.push({ code: "CROSSED_QUOTE", detail: `bid ${bid} > ask ${ask}` });
  const t = Number(q.time), lag = Number.isFinite(t) ? now - t : Number(q.lag);
  if (!Number.isFinite(lag) || lag > maxLag) issues.push({ code: "QUOTE_STALE", detail: Number.isFinite(lag) ? `${Math.round(lag)} s old` : "no time" });
  const spread = +(ask - bid).toFixed(5);
  if (spread > maxSpread) issues.push({ code: "WIDE_SPREAD", detail: `${spread} > ${maxSpread}` });
  const critical = issues.some((x) => x.code === "CROSSED_QUOTE" || x.code === "QUOTE_STALE");
  return { ok: !critical, bid, ask, mid: +((bid + ask) / 2).toFixed(5), spread, lag: Number.isFinite(lag) ? Math.round(lag) : null, issues };
}

/** Compare a tick with the previous one from the SAME source. codes: DUPLICATE_TICK, TICK_JUMP */
export function checkTick(prev, cur, opt = {}) {
  if (!prev) return [];
  const out = [];
  if (prev.t === cur.t && prev.bid === cur.bid && prev.ask === cur.ask) out.push({ code: "DUPLICATE_TICK", t: cur.t });
  const pm = (prev.bid + prev.ask) / 2, cm = (cur.bid + cur.ask) / 2, dt = Math.max(1, cur.t - prev.t);
  const pct = Math.abs(cm - pm) / pm * 100;
  if (dt <= 60 && pct > (opt.jumpPct ?? 0.5)) out.push({ code: "TICK_JUMP", t: cur.t, detail: `${pct.toFixed(2)} % in ${dt} s` });
  return out;
}

/** Two sources for the same market should agree. Returns the % difference and an issue when it is too large. */
export function crossCheck(a, b, maxPct = 0.3) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return { pct: null, issue: null };
  const pct = +(Math.abs(a - b) / ((a + b) / 2) * 100).toFixed(3);
  return { pct, issue: pct > maxPct ? { code: "SOURCE_MISMATCH", detail: `${pct} % apart` } : null };
}

// ---------- snapshot ----------
/**
 * Combine everything into one validated market snapshot.
 * input: { symbol, now, quote: {bid, ask, time, source} | null, feed: {M1|M5|M15|H1: {source, candles}} }
 * status:
 *   OK               quote and every timeframe usable → analysis may produce an EXECUTABLE signal
 *   DEGRADED         analysis possible but something is off (warnings, or no broker quote while candles are fine) → signals are NOT executable
 *   MARKET_CLOSED    market closed → no executable signal
 *   DATA_UNAVAILABLE a timeframe is missing / stale / invalid → no analysis, no signal
 */
export function snapshot({ symbol = "XAUUSD", now, quote, feed, opt = {} }) {
  const tfs = {}, issues = [];
  for (const name of ["M1", "M5", "M15", "H1"]) {
    // M1 may be up to 2 bars behind: /api/candles sits behind a CDN cache (s-maxage 30 s + stale-while-revalidate 60 s)
    const f = feed?.[name], v = validateCandles(f?.candles || [], TF[name], now, { ...opt, staleBars: opt.staleBarsByTf?.[name] ?? (name === "M1" ? 2 : 1) });
    // older problems stay in the report; only the last `recentBars` bars can downgrade the status
    const since = now - (opt.recentBars ?? 100) * TF[name], recent = v.issues.filter((x) => x.t == null || x.t >= since);
    tfs[name] = { source: f?.source ?? null, count: v.count, last_t: v.lastT, fresh: v.fresh, ok: v.ok, stats: v.stats, issues: v.issues.slice(-10), recent_issues: recent.length };
    for (const x of recent) issues.push({ ...x, tf: name, critical: ["STALE", "EMPTY"].includes(x.code) || (x.code === "INVALID_OHLC" && x.detail === "recent") });
  }
  const h1 = feed?.H1?.candles || [], h4 = aggregate(h1, TF.H1, TF.H4);
  tfs.H4 = { source: feed?.H1?.source ? feed.H1.source + " (built from H1)" : null, count: h4.length, last_t: h4.length ? h4[h4.length - 1].t : null, fresh: tfs.H1.fresh, ok: tfs.H1.ok && h4.length > 0 };

  const closed = goldClosed(now);
  const q = quote ? validateQuote(quote, now, opt) : { ok: false, issues: [{ code: "QUOTE_MISSING" }] };
  for (const x of q.issues) issues.push({ ...x, tf: "QUOTE", critical: false });
  const lastM1 = feed?.M1?.candles?.at?.(-1)?.c;
  const cc = q.ok ? crossCheck(q.mid, lastM1, opt.maxSourcePct ?? 0.3) : { pct: null, issue: null };
  if (cc.issue) issues.push({ ...cc.issue, tf: "QUOTE", critical: false });

  const critical = issues.some((x) => x.critical);
  const warn = issues.some((x) => !x.critical);
  const status = closed ? "MARKET_CLOSED" : critical ? "DATA_UNAVAILABLE" : !q.ok || warn ? "DEGRADED" : "OK";
  return {
    symbol, checked_at: now, status, executable: status === "OK", market_open: !closed, session: session(now),
    bid: q.ok ? q.bid : null, ask: q.ok ? q.ask : null, spread: q.ok ? q.spread : null,
    price: q.ok ? q.mid : (Number.isFinite(lastM1) ? lastM1 : null),
    price_source: q.ok ? (quote.source || "broker") : (Number.isFinite(lastM1) ? (feed.M1.source || "candles") + " · last closed M1" : null),
    quote_lag: q.lag ?? null, source_diff_pct: cc.pct, timeframes: tfs, issues,
  };
}
