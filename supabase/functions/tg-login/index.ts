// @ts-nocheck
// Supabase Edge Function: tg-login  (deploy with verify_jwt = FALSE: it is used before the member is signed in)
// Log in (or sign up) with Telegram. Table: public.tg_login_requests (supabase/sql/telegram-login.sql). Bot side: tg-webhook.
//   POST { action: "start", device }  -> { url, poll, expires_in }   url = t.me/<bot>?start=login<code>; poll stays in this browser only
//   POST { action: "poll", poll }     -> { state: "pending" | "asked" | "denied" | "expired" }
//                                     or { state: "ok", email, token_hash, new_user }   -> the browser calls auth.verifyOtp({ token_hash, type: "magiclink" })
// The member must press "Yes, log me in" in the bot, so a link sent by someone else cannot open their account without them seeing the device.
// New Telegram users get an account with a placeholder address tg<id>@telegram.aromx.trade (no email is ever sent there).
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ALPHA = "abcdefghijkmnpqrstuvwxyz23456789";
const rnd = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % 32]).join("");
async function sha(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
const hits = new Map();
const limited = (k, max) => { const now = Date.now(), a = (hits.get(k) || []).filter((t) => now - t < 60_000); a.push(now); hits.set(k, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
let botName = "";
async function bot() {
  if (botName) return botName;
  try { const j = await (await fetch(`https://api.telegram.org/bot${TOKEN}/getMe`)).json(); botName = j?.result?.username || ""; } catch { /* retry next time */ }
  return botName;
}
const cleanDevice = (s) => String(s || "").replace(/[<>&"'`\u0000-\u001f]/g, "").slice(0, 60) || "a web browser";

/** the account for this Telegram user: the linked one, or a new one */
async function accountFor(r) {
  const { data: link } = await db.from("telegram_links").select("user_id").eq("chat_id", r.tg_user_id).maybeSingle();
  if (link) {
    const { data: u, error } = await db.auth.admin.getUserById(link.user_id);
    if (error || !u?.user?.email) throw new Error("linked_user_missing");
    return { email: u.user.email, userId: link.user_id, isNew: false };
  }
  const email = `tg${r.tg_user_id}@telegram.aromx.trade`;
  let want = String(r.tg_username || "").toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(want)) want = "";
  if (want) { const { data: taken } = await db.from("profiles").select("id").eq("username", want).maybeSingle(); if (taken) want = ""; }
  const meta = { tg_user_id: r.tg_user_id, tg_username: r.tg_username || null, full_name: r.tg_name || null, signup: "telegram" };
  let res = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: want ? { ...meta, username: want } : meta });
  if (res.error && want && /username_taken|database error/i.test(res.error.message || "")) res = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: meta });
  let userId = res.data?.user?.id, isNew = true;
  if (res.error) {
    if (!/already|registered|exists/i.test(res.error.message || "")) throw new Error("create_failed: " + res.error.message);
    isNew = false;   // made earlier, then Telegram was unlinked: sign in to that same account and link it again
  }
  return { email, userId, isNew, relink: !isNew };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    if (!TOKEN) return json({ error: "bot_unavailable" }, 503);
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
    const body = await req.json().catch(() => ({})), action = String(body.action || "");

    if (action === "start") {
      if (limited("s:" + ip, 8)) return json({ error: "slow_down" }, 429);
      const name = await bot(); if (!name) return json({ error: "bot_unavailable" }, 503);
      const code = rnd(24), poll = rnd(32);
      const { error } = await db.from("tg_login_requests").insert({ code_hash: await sha(code), poll_hash: await sha(poll), device: cleanDevice(body.device) });
      if (error) { console.error("tg-login insert:", error.message); return json({ error: "server_error" }, 500); }
      return json({ url: `https://t.me/${name}?start=login${code}`, poll, expires_in: 600 });
    }

    if (action === "poll") {
      const poll = String(body.poll || "");
      if (!/^[a-z2-9]{32}$/.test(poll)) return json({ error: "bad_request" }, 400);
      if (limited("p:" + poll, 40)) return json({ error: "slow_down" }, 429);
      const ph = await sha(poll);
      const { data: r } = await db.from("tg_login_requests").select("id,status,expires_at,tg_user_id,tg_username,tg_name").eq("poll_hash", ph).maybeSingle();
      if (!r || r.status === "done") return json({ state: "expired" });
      if (r.status === "denied") return json({ state: "denied" });
      if (r.status !== "approved") return json({ state: Date.parse(r.expires_at) < Date.now() ? "expired" : r.status });
      // approved: claim it once (a second poll cannot sign in again)
      const { data: claimed } = await db.from("tg_login_requests").update({ status: "done", used_at: new Date().toISOString() }).eq("id", r.id).eq("status", "approved").select("id");
      if (!claimed || !claimed.length) return json({ state: "expired" });
      const acc = await accountFor(r);
      const { data: g, error } = await db.auth.admin.generateLink({ type: "magiclink", email: acc.email });
      if (error || !g?.properties?.hashed_token) { console.error("tg-login link:", error?.message); return json({ error: "server_error" }, 500); }
      const userId = acc.userId || g.user?.id;
      if ((acc.isNew || acc.relink) && userId) {
        await db.from("telegram_links").delete().eq("chat_id", r.tg_user_id);
        const { error: le } = await db.from("telegram_links").upsert({ user_id: userId, chat_id: r.tg_user_id, tg_username: r.tg_username || null, linked_at: new Date().toISOString() });
        if (le) console.error("tg-login link row:", le.message);
      }
      await db.from("tg_login_requests").update({ user_id: userId, new_user: acc.isNew }).eq("id", r.id);
      await db.from("audit_log").insert({ user_id: userId, actor_id: userId, action: acc.isNew ? "signup_telegram" : "login_telegram", detail: { tg_user_id: r.tg_user_id } });
      return json({ state: "ok", email: acc.email, token_hash: g.properties.hashed_token, new_user: acc.isNew });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error("tg-login:", String(e?.message || e).slice(0, 200));
    return json({ error: "server_error" }, 500);
  }
});
