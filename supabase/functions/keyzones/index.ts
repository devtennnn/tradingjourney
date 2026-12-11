// @ts-nocheck
// Supabase Edge Function: keyzones
// Called by pg_cron at 01:00 UTC (08:00 ICT) Mon–Fri. Posts the 3 nearest supply / demand zones (H4 + H1) and the H4 / H1 bias
// to the news channel (ai_bot_config.news_chat_id, falling back to chat_id). Once per day (public.news_alerts key "keyzones:<date>").
// ?dry=1 returns the text without posting or claiming the day.
// ?view=1 is public (no key): the same zones as JSON for the website card, cached 5 minutes. It never posts.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { keyZones, formatPost } from "./lib.mjs";

const SITE = (Deno.env.get("SITE_URL") || "https://aromx.trade").replace(/\/$/, "");
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = "Asia/Phnom_Penh";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLbl = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...extra } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "apikey, authorization, content-type" };

async function compute() {
  const r = await fetch(`${SITE}/api/candles?symbol=XAUUSD&tf=60`, { signal: AbortSignal.timeout(15000) });
  const h1 = (await r.json()).candles;
  const k = keyZones(h1);
  if (!k) throw new Error("not enough H1 candles");
  if (Date.now() / 1000 - k.as_of > 6 * 3600) throw new Error("candles are stale");
  return k;
}
let cache = { at: 0, k: null };

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (url.searchParams.get("view") === "1") {
    try {
      if (!cache.k || Date.now() - cache.at > 5 * 60000) cache = { at: Date.now(), k: await compute() };
      return json({ ok: true, ...cache.k, computed_at: Math.floor(cache.at / 1000) }, 200, { ...CORS, "Cache-Control": "public, max-age=300" });
    } catch (e) {
      return json({ ok: false, error: String(e.message || e) }, 502, CORS);
    }
  }
  const { data: rows, error } = await db.from("ai_bot_config").select("key,value");
  if (error) return json({ error: error.message }, 500);
  const c = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
  if (!c.cron_secret || (req.headers.get("x-cron-key") || url.searchParams.get("key")) !== c.cron_secret) return json({ error: "unauthorized" }, 401);
  const dry = url.searchParams.get("dry") === "1";

  let k;
  try { k = await compute(); } catch (e) { return json({ error: String(e.message || e) }, 502); }

  const now = new Date(), text = formatPost(k, dayLbl.format(now));
  if (dry) return json({ ok: true, dry: true, text, zones: k });

  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  const chat = c.news_chat_id || c.chat_id;
  if (!token || !chat) return json({ error: "missing token or chat_id" }, 500);
  const key = "keyzones:" + dayKey.format(now);
  const { data: claimed, error: ce } = await db.from("news_alerts").upsert({ key, kind: "brief" }, { onConflict: "key,kind", ignoreDuplicates: true }).select();
  if (ce) return json({ error: ce.message }, 500);
  if (!claimed || !claimed.length) return json({ ok: true, skipped: "already sent today" });

  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
  const j = await r.json();
  if (!j.ok) { await db.from("news_alerts").delete().eq("key", key).eq("kind", "brief"); return json({ error: "telegram: " + (j.description || r.status) }, 502); }
  await db.from("news_alerts").update({ tg_message_id: j.result.message_id }).eq("key", key).eq("kind", "brief");
  return json({ ok: true, sent: j.result.message_id });
});
