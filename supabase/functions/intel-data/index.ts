// @ts-nocheck
// Supabase Edge Function: intel-data  (AROM INTELLIGENCE · Layer A · Market Data Engine; deploy with verify_jwt = false, it checks callers itself)
//   GET ?run=collect     (header x-cron-key, pg_cron every minute)
//        reads the broker quote (mt-price: real MT5 bid / ask through MetaApi) and the closed M1 / M5 / M15 / H1 candles (/api/candles),
//        validates them (shared/intel/data.mjs), stores closed candles (+ H4 built from H1), one sampled tick and the snapshot,
//        and writes system_events when the data status changes or a problem appears. Nothing is repaired or invented.
//        Layer C news: keeps public.economic_events fresh (the site's /api/market-news Forex Factory feed every 15 minutes,
//        or the stored weekly copy when that feed is rate-limited) and attaches the news state (shared/intel/news.mjs).
//   GET ?snapshot=1      (Ultra / admin JWT, or the cron key) → the latest stored snapshot and its age in seconds.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { snapshot, aggregate, checkTick, TF } from "../_shared/intel/data.mjs";
import { topDown } from "../_shared/intel/structure.mjs";
import { smcRead } from "../_shared/intel/smc.mjs";
import { crt } from "../_shared/intel/crt.mjs";
import { normalizeEvent, newsRead } from "../_shared/intel/news.mjs";

const env = (k, d = "") => Deno.env.get(k) ?? d;
const SITE = env("SITE_URL", "https://aromx.trade").replace(/\/$/, "");
const SYMBOL = env("AROM_MARKET_SYMBOL", "XAUUSD");
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-key" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const iso = (t) => new Date(t * 1000).toISOString();

async function getJson(url, ms = 15000) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); const j = await r.json().catch(() => null); return r.ok ? j : { error: (j && j.error) || "http_" + r.status }; }
  catch (e) { return { error: "timeout_or_network" }; }
}
async function cfg(keys) {
  const { data } = await db.from("ai_bot_config").select("key,value").in("key", keys);
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
async function event(level, code, message, detail = null) {
  await db.from("system_events").insert({ component: "market_data", level, code, message, detail });
}

async function collect() {
  const now = Math.floor(Date.now() / 1000);
  const c = await cfg(["intel_max_spread", "intel_max_quote_lag"]);
  const opt = { maxSpread: Number(c.intel_max_spread) || 1.0, maxLag: Number(c.intel_max_quote_lag) || 30 };
  const [q, m1, m5, m15, h1, wire, cal] = await Promise.all([
    getJson(`${env("SUPABASE_URL")}/functions/v1/mt-price?symbol=${SYMBOL}`, 12000),
    ...[1, 5, 15, 60].map((tf) => getJson(`${SITE}/api/candles?symbol=${SYMBOL}&tf=${tf}`)),
    getJson(`${env("SUPABASE_URL")}/functions/v1/newswire`, 8000),
    calendar(now),
  ]);
  const feed = {}, names = ["M1", "M5", "M15", "H1"];
  [m1, m5, m15, h1].forEach((r, i) => { feed[names[i]] = r && Array.isArray(r.candles) ? { source: r.source || "candles", candles: r.candles } : { source: null, candles: [], error: r?.error || "no_data" }; });
  const quote = q && q.bid != null && q.ask != null ? { bid: q.bid, ask: q.ask, time: q.time, source: "MT5 broker" + (q.broker ? " · " + q.broker : "") } : null;
  const snap = snapshot({ symbol: SYMBOL, now, quote, feed, opt });
  // Layer B + C: deterministic top-down structure read (H4 → H1 → M15 → M5) on the same validated candles; skipped when the data is unusable
  if (snap.status !== "DATA_UNAVAILABLE") {
    try {
      const h1 = feed.H1.candles, td = topDown({ H4: aggregate(h1, TF.H1, TF.H4), H1: h1.slice(-1000), M15: feed.M15.candles.slice(-1000), M5: feed.M5.candles.slice(-1000) }, SYMBOL, now);
      const slim = (a) => a.ok ? { trend: a.trend, internal_trend: a.internal_trend, last_external_break: a.last_external_break, last_internal_break: a.last_internal_break, dealing_range: a.dealing_range, indicators: a.indicators } : { ok: false, reason: a.reason };
      snap.structure = { macro_h4: td.macro_h4, bias_h1: td.bias_h1, structure_m15: td.structure_m15, entry_m5: td.entry_m5, alignment: td.alignment, levels: td.levels,
        timeframes: Object.fromEntries(Object.entries(td.timeframes).map(([k, v]) => [k, slim(v)])) };
    } catch (e) { snap.structure = null; await maybeEvent("error", "STRUCTURE_FAILED", String(e?.message || e).slice(0, 200), null); }
    // Layer C: ICT / SMC zones, liquidity and setup candidates (M15, H1) + CRT (H1 range → M5 entry, H4 range → M15 entry)
    try {
      const h1 = feed.H1.candles.slice(-1000), h4 = aggregate(feed.H1.candles, TF.H1, TF.H4), m15 = feed.M15.candles.slice(-1000), m5 = feed.M5.candles.slice(-1000);
      const pd = (k) => snap.structure?.timeframes?.[k]?.dealing_range?.zone;
      const live = (a) => a.filter((x) => !["INVALIDATED", "FAILED"].includes(x.stage));
      snap.smc = { M15: smcRead(m15, { pdZone: pd("M15") }), H1: smcRead(h1, { pdZone: pd("H1") }) };
      snap.crt = { H1_M5: live(crt(h1, m5, { lookback: 6 })), H4_M15: live(crt(h4, m15, { lookback: 4 })) };
    } catch (e) { snap.smc = null; snap.crt = null; await maybeEvent("error", "SMC_FAILED", String(e?.message || e).slice(0, 200), null); }
  }
  // Layer C news: computed even when prices are unavailable (the calendar does not depend on them)
  try {
    snap.news = newsRead({ events: cal.events, calendarAt: cal.at, source: cal.source, now, m1: feed.M1.candles.slice(-600), headlines: wire && Array.isArray(wire.items) ? wire.items : null });
  } catch (e) { snap.news = null; await maybeEvent("error", "NEWS_FAILED", String(e?.message || e).slice(0, 200), null); }
  if (cal.error) await maybeEvent("warn", "CALENDAR_FEED_FAILED", "economic calendar feed failed", { error: cal.error, fallback: cal.source });

  // store closed candles (the last 120 of each timeframe; older ones were stored by earlier runs) and H4 built from H1
  const rows = [];
  for (const n of names) for (const b of (feed[n].candles || []).slice(-120)) {
    if (!(b.l <= b.h && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c) && b.l > 0)) continue;   // invalid bars are reported, never stored
    rows.push({ symbol: SYMBOL, tf: TF[n], t: iso(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? null, source: feed[n].source });
  }
  if (feed.H1.source) for (const b of aggregate(feed.H1.candles.slice(-200), TF.H1, TF.H4).slice(-30))
    rows.push({ symbol: SYMBOL, tf: TF.H4, t: iso(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? null, source: feed.H1.source + " (H4 from H1)" });
  const up = rows.length ? await db.from("market_candles").upsert(rows, { onConflict: "symbol,tf,source,t", ignoreDuplicates: true }) : { error: null };

  // one sampled broker tick per run, compared with the previous one
  if (quote && Number.isFinite(Number(q.time))) {
    const { data: prev } = await db.from("market_ticks").select("t,bid,ask").eq("symbol", SYMBOL).eq("source", quote.source).order("t", { ascending: false }).limit(1).maybeSingle();
    const cur = { t: Number(q.time), bid: Number(q.bid), ask: Number(q.ask) };
    const p = prev ? { t: Math.floor(Date.parse(prev.t) / 1000), bid: Number(prev.bid), ask: Number(prev.ask) } : null;
    const tickIssues = checkTick(p, cur);
    for (const x of tickIssues) if (x.code === "TICK_JUMP") await event("warn", x.code, "broker quote jumped", x);
    if (!tickIssues.some((x) => x.code === "DUPLICATE_TICK"))
      await db.from("market_ticks").upsert({ symbol: SYMBOL, source: quote.source, t: iso(cur.t), bid: cur.bid, ask: cur.ask, lag_s: snap.quote_lag }, { onConflict: "symbol,source,t", ignoreDuplicates: true });
  }

  // status change → one event (not one per minute)
  const { data: last } = await db.from("market_sessions").select("status").eq("symbol", SYMBOL).order("checked_at", { ascending: false }).limit(1).maybeSingle();
  if (!last || last.status !== snap.status) {
    const level = snap.status === "DATA_UNAVAILABLE" ? "error" : snap.status === "DEGRADED" ? "warn" : "info";
    await event(level, "STATUS_" + snap.status, `market data ${last ? last.status + " → " : ""}${snap.status}`, { issues: snap.issues.slice(0, 20) });
  }
  if (!quote) await maybeEvent("warn", "QUOTE_UNAVAILABLE", "broker quote unavailable", { error: q?.error || null });
  for (const n of names) if (feed[n].error) await maybeEvent("error", "FEED_DOWN_" + n, `${n} candles unavailable`, { error: feed[n].error });
  if (up.error) await maybeEvent("error", "STORE_FAILED", "candle store failed", { error: up.error.message });

  const { timeframes, ...head } = snap;
  await db.from("market_sessions").insert({ symbol: SYMBOL, status: snap.status, session: snap.session, price: snap.price, bid: snap.bid, ask: snap.ask, spread: snap.spread, price_source: snap.price_source, snapshot: snap });
  return { ok: true, ...head, news: snap.news ? { status: snap.news.status, state: snap.news.state, trade_allowed: snap.news.trade_allowed, reason: snap.news.reason, next_high: snap.news.next_high ? snap.news.next_high.title + " in " + snap.news.next_high.minutes_to + " min" : null, upcoming: snap.news.upcoming?.length ?? 0, headlines: snap.news.headlines?.length ?? 0, source: snap.news.source, calendar_age_s: snap.news.calendar_age_s } : null, structure: snap.structure ? { macro_h4: snap.structure.macro_h4, bias_h1: snap.structure.bias_h1, structure_m15: snap.structure.structure_m15, entry_m5: snap.structure.entry_m5, alignment: snap.structure.alignment } : null,
    smc: snap.smc ? Object.fromEntries(Object.entries(snap.smc).map(([k, v]) => [k, v.ok ? { zones: v.zones.length, sweeps: v.liquidity.recent_sweeps.length, setups: v.setups.map((x) => x.kind + ":" + x.side) } : v])) : null,
    crt: snap.crt ? Object.fromEntries(Object.entries(snap.crt).map(([k, v]) => [k, v.map((x) => x.side + ":" + x.stage)])) : null, timeframes: Object.fromEntries(Object.entries(timeframes).map(([k, v]) => [k, { source: v.source, count: v.count, last_t: v.last_t, fresh: v.fresh, ok: v.ok, recent_issues: v.recent_issues }])), stored_candles: rows.length };
}
// economic calendar: stored in economic_events; refreshed when the newest row is older than 15 minutes.
// First the site's /api/market-news (Forex Factory, CDN-cached, has forecast / previous), then — when that feed is rate-limited —
// the weekly copy the signal cron stores (glem_calendar: titles / times / impact only, kept with its own fetch time).
// The feed has no actual values; nothing is filled in for them.
const CAL_SRC = "forex_factory";
async function calendar(now) {
  const latest = async () => { const { data } = await db.from("economic_events").select("updated_at").eq("source", CAL_SRC).order("updated_at", { ascending: false }).limit(1).maybeSingle(); return data ? Math.floor(Date.parse(data.updated_at) / 1000) : null; };
  let at = await latest(), error = null, source = "forex_factory via /api/market-news";
  if (at == null || now - at > 15 * 60) {
    const weeks = await Promise.all(["this", "next"].map((w) => getJson(`${SITE}/api/market-news?week=${w}`, 8000)));
    const raw = weeks.flatMap((w) => (w && Array.isArray(w.events) ? w.events : []));
    if (weeks[0] && Array.isArray(weeks[0].events)) {
      const rows = raw.map(normalizeEvent).filter(Boolean).map((e) => ({ source: CAL_SRC, event_key: e.key, title: e.title, country: e.currency, currency: e.currency, impact: e.impact, scheduled_at: iso(e.t), forecast: e.forecast, previous: e.previous, updated_at: iso(now) }));
      const { error: ue } = rows.length ? await db.from("economic_events").upsert(rows, { onConflict: "source,event_key" }) : { error: null };
      if (ue) error = "store: " + ue.message; else at = now;
    } else {
      error = weeks[0]?.error || "no_data";
      const { data: g } = await db.from("glem_calendar").select("events,fetched_at").eq("id", 1).maybeSingle();
      const gAt = g?.fetched_at ? Math.floor(Date.parse(g.fetched_at) / 1000) : null;
      if (g && Array.isArray(g.events) && gAt && (at == null || gAt > at)) {
        // forecast / previous are left out of the payload, so values stored earlier are not overwritten
        const rows = g.events.map(normalizeEvent).filter(Boolean).map((e) => ({ source: CAL_SRC, event_key: e.key, title: e.title, country: e.currency, currency: e.currency, impact: e.impact, scheduled_at: iso(e.t), updated_at: iso(gAt) }));
        if (rows.length) { const { error: ue } = await db.from("economic_events").upsert(rows, { onConflict: "source,event_key" }); if (!ue) { at = gAt; source = "forex_factory (stored weekly copy)"; } }
      }
    }
  }
  if (at == null) return { events: null, at: null, source: null, error };
  const { data, error: re } = await db.from("economic_events").select("title,currency,impact,scheduled_at,forecast,previous,actual").eq("source", CAL_SRC)
    .gte("scheduled_at", iso(now - 86400)).lte("scheduled_at", iso(now + 8 * 86400)).order("scheduled_at").limit(400);
  if (re) return { events: null, at: null, source: null, error: "read: " + re.message };
  const events = (data || []).map((x) => normalizeEvent({ title: x.title, currency: x.currency, impact: x.impact, t: Math.floor(Date.parse(x.scheduled_at) / 1000), forecast: x.forecast, previous: x.previous, actual: x.actual })).filter(Boolean);
  return { events, at, source, error };
}

// the same problem is logged at most once every 15 minutes
async function maybeEvent(level, code, message, detail) {
  const { data } = await db.from("system_events").select("id").eq("component", "market_data").eq("code", code).gte("at", new Date(Date.now() - 15 * 60_000).toISOString()).limit(1);
  if (!data || !data.length) await event(level, code, message, detail);
}

async function allowed(req, url) {
  const key = req.headers.get("x-cron-key") || "";
  if (key) { const c = await cfg(["cron_secret"]); return !!c.cron_secret && key.length === c.cron_secret.length && key === c.cron_secret ? "cron" : null; }
  const uc = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await uc.auth.getUser();
  if (!user) return null;
  const { data: p } = await db.from("profiles").select("is_admin,ultra_until").eq("id", user.id).maybeSingle();
  return p && (p.is_admin === true || (p.ultra_until && new Date(p.ultra_until) > new Date())) ? "member" : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url), who = await allowed(req, url);
  if (!who) return json({ error: "unauthorized" }, 401);
  try {
    if (url.searchParams.get("run") === "collect") {
      if (who !== "cron") return json({ error: "cron_only" }, 403);
      return json(await collect());
    }
    if (url.searchParams.get("snapshot")) {
      const { data } = await db.from("market_sessions").select("checked_at,snapshot").eq("symbol", SYMBOL).order("checked_at", { ascending: false }).limit(1).maybeSingle();
      if (!data) return json({ status: "DATA_UNAVAILABLE", reason: "no snapshot stored yet" });
      const age = Math.round((Date.now() - Date.parse(data.checked_at)) / 1000);
      // a snapshot older than 3 minutes means the collector itself is down: never present it as current
      return json(age > 180 ? { ...data.snapshot, status: "DATA_UNAVAILABLE", executable: false, reason: "collector_stale", age_s: age } : { ...data.snapshot, age_s: age });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    await event("error", "COLLECT_CRASH", String(e?.message || e).slice(0, 300)).catch(() => {});
    return json({ error: "internal" }, 500);
  }
});
