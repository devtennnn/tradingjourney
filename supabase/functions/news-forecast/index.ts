// @ts-nocheck
// Supabase Edge Function: news-forecast
// Called by pg_cron every 15 minutes (x-cron-key = ai_bot_config.cron_secret).
// Reads the public Kalshi prediction markets for the next US jobs report (NFP), CPI and Fed decision,
// and stores what the market expects in public.news_forecast. The website reads it through the
// news_forecast() RPC, which returns the numbers only to paid members (PRO / Elite / ULTRA).
// ?dry=1 returns the rows without saving.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { SERIES, build, nextEvent, lastActual } from "./lib.mjs";

const K = "https://api.elections.kalshi.com/trade-api/v2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

async function kalshi(path) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(K + path, { headers: { accept: "application/json" } });
    if (r.ok) return await r.json();
    if (r.status !== 429) throw new Error(`kalshi ${r.status} ${path}`);
    await new Promise((s) => setTimeout(s, 2000 * (i + 1)));
  }
  throw new Error("kalshi rate limited");
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const { data: cfg } = await db.from("ai_bot_config").select("value").eq("key", "cron_secret").maybeSingle();
  const secret = cfg && cfg.value;
  if (!secret || req.headers.get("x-cron-key") !== secret) return json({ error: "unauthorized" }, 401);
  const rows = [], errors = [];
  for (const s of SERIES) {
    try {
      const open = await kalshi(`/events?series_ticker=${s}&status=open&with_nested_markets=true&limit=10`);
      const ev = nextEvent(open.events);
      if (!ev) { errors.push(`${s}: no open event`); continue; }
      const row = build(s, ev);
      if (!row) { errors.push(`${s}: no prices`); continue; }
      if (s !== "KXFEDDECISION") {
        try {
          const done = await kalshi(`/events?series_ticker=${s}&status=settled&with_nested_markets=true&limit=3`);
          row.payload.previous = lastActual(done.events);
        } catch (_) { /* previous value is optional */ }
      }
      row.updated_at = new Date().toISOString();
      rows.push(row);
    } catch (e) { errors.push(`${s}: ${e.message || e}`); }
  }
  if (url.searchParams.get("dry") === "1") return json({ rows, errors });
  if (rows.length) {
    const { error } = await db.from("news_forecast").upsert(rows, { onConflict: "series" });
    if (error) return json({ error: error.message, errors }, 500);
  }
  // past events of each series are replaced by the next one (one row per series)
  return json({ ok: true, saved: rows.map((r) => r.event), errors });
});
