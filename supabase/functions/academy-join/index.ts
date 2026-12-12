// @ts-nocheck
// Supabase Edge Function: academy-join  (deploy with verify_jwt = FALSE: member actions check the member's token themselves, cron actions check the cron key)
// AROM Academy is free for signed-in members who are in the AROM COMMUNITY Telegram group. The bot asks Telegram itself (getChatMember),
// so membership cannot be faked. Access rows live in public.academy_members (supabase/sql/academy-community.sql); has_course() reads them.
//   Member (signed in):  POST { action: "status" } -> Telegram link, community link and whether the bot sees the member in the group
//                        POST { action: "check" }  -> checks the group now; in = Academy unlocked, out = locked again
//   Cron (every 10 min): GET ?run=watch  (x-cron-key: ai_bot_config.cron_secret) -> re-checks members; only an EXPLICIT left / kicked locks
//   Admin:               GET ?run=diag   -> can the bot see the members of the group? (the bot must be an ADMIN of the group)
// Group: public.launch_promo.community / community_url (the same AROM COMMUNITY group). Secret: TELEGRAM_BOT_TOKEN (same bot as tg-link).
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hits = new Map();   // 20 requests a minute per member
const limited = (id) => { const now = Date.now(), a = (hits.get(id) || []).filter((t) => now - t < 60_000); a.push(now); hits.set(id, a); if (hits.size > 3000) hits.clear(); return a.length > 20; };

async function tg(method, params) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}?` + new URLSearchParams(params).toString());
    return await r.json();
  } catch (e) { return { ok: false, description: "network: " + String(e).slice(0, 80) }; }
}
/** 'in' | 'out' (Telegram says left / kicked / not a member) | 'unknown' (Telegram could not tell: bot not admin, network ...) */
async function membership(chat, userId) {
  const j = await tg("getChatMember", { chat_id: chat, user_id: String(userId) });
  if (!j.ok) return { state: /user not found|participant_id_invalid/i.test(j.description || "") ? "out" : "unknown", note: String(j.description || "error").slice(0, 120) };
  const st = j.result && j.result.status;
  if (st === "creator" || st === "administrator" || st === "member") return { state: "in", note: st };
  if (st === "restricted") return { state: j.result.is_member ? "in" : "out", note: "restricted" };
  if (st === "left" || st === "kicked") return { state: "out", note: st };
  return { state: "unknown", note: "status " + st };
}
async function group() {
  const { data } = await db.from("launch_promo").select("community,community_url").eq("id", 1).maybeSingle();
  return data && data.community ? data : null;
}
async function cronKey() { const { data } = await db.from("ai_bot_config").select("value").eq("key", "cron_secret").maybeSingle(); return data && data.value || ""; }
async function say(chat, text) {
  try { await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }) }); }
  catch (e) { console.error("academy-join say:", String(e).slice(0, 100)); }
}
const now = () => new Date().toISOString();

/** Save the result of a check. Returns 'in' | 'out' | 'telegram_used'. */
async function record(userId, tgId, m) {
  if (m.state === "in") {
    const { data: other } = await db.from("academy_members").select("user_id,status").eq("tg_user_id", tgId).neq("user_id", userId).maybeSingle();
    if (other && other.status === "in") return "telegram_used";   // one Telegram account unlocks one website account
    if (other) await db.from("academy_members").delete().eq("user_id", other.user_id);
    const { data: cur } = await db.from("academy_members").select("status").eq("user_id", userId).maybeSingle();
    const row = { user_id: userId, tg_user_id: tgId, status: "in", last_check_at: now(), check_note: m.note };
    if (!cur || cur.status !== "in") row.unlocked_at = now();
    const { error } = await db.from("academy_members").upsert(row, { onConflict: "user_id" });
    if (error) { console.error("academy_members upsert:", error.message); throw new Error("save_failed"); }
    if (!cur || cur.status !== "in") await db.from("audit_log").insert({ user_id: userId, actor_id: userId, action: "academy_unlock", detail: { tg_user_id: tgId } });
    return "in";
  }
  await db.from("academy_members").update({ status: "out", last_check_at: now(), check_note: m.note }).eq("user_id", userId);
  return "out";
}

async function watch() {
  const g = await group(); if (!g) return { error: "no_group" };
  const { data: rows } = await db.from("academy_members").select("user_id,tg_user_id,status").order("last_check_at", { ascending: true, nullsFirst: true }).limit(200);
  const out = { checked: 0, locked: 0, unlocked: 0, unknown: 0 };
  for (const r of rows || []) {
    const { data: l } = await db.from("telegram_links").select("chat_id").eq("user_id", r.user_id).maybeSingle();
    out.checked++;
    if (!l || String(l.chat_id) !== String(r.tg_user_id)) {   // Telegram unlinked or changed: lock until the member checks again
      if (r.status === "in") { out.locked++; await db.from("academy_members").update({ status: "out", last_check_at: now(), check_note: "telegram unlinked" }).eq("user_id", r.user_id); }
      else await db.from("academy_members").update({ last_check_at: now() }).eq("user_id", r.user_id);
      continue;
    }
    const m = await membership(g.community, r.tg_user_id); await sleep(60);
    if (m.state === "unknown") { out.unknown++; await db.from("academy_members").update({ last_check_at: now(), check_note: m.note }).eq("user_id", r.user_id); continue; }   // a Telegram error never locks anyone
    const res = await record(r.user_id, r.tg_user_id, m).catch(() => "error");
    if (r.status === "in" && res === "out") {
      out.locked++;
      await db.from("audit_log").insert({ user_id: r.user_id, actor_id: null, action: "academy_locked", detail: { reason: m.note } });
      await say(r.tg_user_id, `📚 <b>AROM Academy is locked again</b>\nYou left the AROM COMMUNITY group. Join again, then press "Check" on the Academy page to unlock it.\n\n📚 <b>AROM Academy ត្រូវបានចាក់សោវិញ</b>\nអ្នកបានចាកចេញពី group AROM COMMUNITY។ សូមចូលម្តងទៀត រួចចុច "ពិនិត្យ" នៅទំព័រ Academy។\n${g.community_url || ""}`);
    } else if (r.status !== "in" && res === "in") out.unlocked++;
  }
  return out;
}

async function diag() {
  const g = await group(); if (!g) return { problem: "launch_promo.community is empty" };
  const me = await tg("getMe", {}), meId = me.result && me.result.id;
  const c = await tg("getChat", { chat_id: g.community }), b = meId ? await tg("getChatMember", { chat_id: g.community, user_id: String(meId) }) : null;
  const st = b && b.ok ? b.result.status : null;
  return { bot: me.result && me.result.username, chat: g.community, found: !!c.ok, title: c.ok ? c.result.title : null, bot_status: st, bot_is_admin: st === "administrator" || st === "creator",
    problem: !c.ok ? c.description : st !== "administrator" && st !== "creator" ? "add the bot as an ADMINISTRATOR of the group so it can see who joined" : null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = new URL(req.url), run = url.searchParams.get("run");
    if (run) {
      const key = await cronKey();
      if (!key || (req.headers.get("x-cron-key") || url.searchParams.get("key")) !== key) return json({ error: "unauthorized" }, 401);
      if (!TOKEN) return json({ error: "TELEGRAM_BOT_TOKEN missing" }, 503);
      if (run === "watch") return json({ ok: true, ...(await watch()) });
      if (run === "diag") return json({ ok: true, ...(await diag()) });
      return json({ error: "unknown_run" }, 400);
    }
    const uc = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await uc.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);
    if (!TOKEN) return json({ error: "bot_unavailable" }, 503);
    if (limited(user.id)) return json({ error: "slow_down" }, 429);
    const g = await group(); if (!g) return json({ error: "setup_needed" }, 503);
    const body = await req.json().catch(() => ({})), action = String(body.action || "");
    const { data: link } = await db.from("telegram_links").select("chat_id,tg_username").eq("user_id", user.id).maybeSingle();
    const { data: mem } = await db.from("academy_members").select("status").eq("user_id", user.id).maybeSingle();
    const base = { ok: true, community_url: g.community_url, telegram: { linked: !!link, username: link && link.tg_username || null } };

    if (action === "status") return json({ ...base, unlocked: !!(mem && mem.status === "in" && link) });
    if (action === "check") {
      if (!link) return json({ error: "telegram_not_linked" }, 409);
      const m = await membership(g.community, link.chat_id);
      if (m.state === "unknown") { console.error("academy-join cannot verify:", m.note); return json({ error: "check_failed" }, 503); }
      const res = await record(user.id, link.chat_id, m);
      if (res === "telegram_used") return json({ error: "telegram_used" }, 409);
      if (res === "out") return json({ error: "not_in_community", community_url: g.community_url }, 409);
      if (!mem || mem.status !== "in") await say(link.chat_id, `📚 <b>AROM Academy unlocked</b>\nEvery lesson and quiz is open. Stay in the AROM COMMUNITY group to keep it.\n\n📚 <b>បានបើក AROM Academy</b>\nគ្រប់មេរៀន និង Quiz បើកហើយ។ សូមស្នាក់នៅក្នុង group AROM COMMUNITY ដើម្បីរក្សាវា។`);
      return json({ ...base, unlocked: true });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error("academy-join:", String(e && e.message || e).slice(0, 200));
    return json({ error: "server_error" }, 500);
  }
});
