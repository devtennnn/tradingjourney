// @ts-nocheck
// Supabase Edge Function: chart-analyst (the "AI analysis" button on /chart)
// A signed-in member picks a timeframe and taps the button: this function downloads the candles itself (never trusts the browser),
// computes the facts (lib.mjs), asks one language model for an EDUCATIONAL read (trend, structure, key levels, two if/then scenarios)
// and checks it: no trade calls, only prices that exist in the facts. If the model is off or fails, a rule-based read is returned and
// the use is given back. No buy / sell signal, entry, stop or target is ever produced, so it is open to every plan (FREE included).
//
// Auth: the member's Supabase session (Authorization header). Deploy with verify_jwt = false: it checks the session itself (and the
// cron key for ?test=1). Daily uses per UTC day from ai_bot_config: ca_limit_free (2), ca_limit_pro (10), ca_limit_ultra (30).
// The same closed candle + timeframe + language is answered from ca_cache and does not use a member's quota.
// Secrets: JURY_API_KEY, JURY_BASE_URL (the same gateway key as the AI jury). Model: ai_bot_config ca_model, else llm_model.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import AiEng from "../ai-telegram/engine.ts";
import { aggr } from "../arom-llm/ctx.mjs";
import { TFS, facts, SYS, validate, ruleRead, parseObj } from "./lib.mjs";

const env = (k, d = "") => Deno.env.get(k) ?? d;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const SITE = env("SITE_URL", "https://aromx.trade").replace(/\/$/, "");
const BASE = env("JURY_BASE_URL", "https://ai-gateway.vercel.sh/v1").replace(/\/$/, "");
const KEY = env("JURY_API_KEY").trim();
const SYM = "XAUUSD";

async function candles(tf) {
  try {
    const r = await fetch(`${SITE}/api/candles?symbol=${SYM}&tf=${tf}`, { signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => null);
    return r.ok && Array.isArray(j?.candles) ? j.candles : null;
  } catch (_) { return null; }
}
async function newsFeed() { try { const r = await fetch(SITE + "/api/news", { signal: AbortSignal.timeout(10000) }); return r.ok ? await r.json() : []; } catch (_) { return []; } }

async function build(tf) {
  const [h1, raw, news] = await Promise.all([candles(60), tf === 60 || tf === 240 ? Promise.resolve(null) : candles(tf), newsFeed()]);
  if (!h1) return null;
  const m = tf === 60 ? h1 : tf === 240 ? aggr(h1, 240 * 60) : raw;
  return facts({ sym: SYM, tf, m, h1, news: Array.isArray(news) ? news : news?.events || [], nyMin: AiEng.nyMin });
}

async function ask(model, F, lang) {
  const { _last_t, ...data } = F;
  const tries = [{ extra: { reasoning: { effort: "none" } }, max: 900 }, { extra: {}, max: 2900 }];
  let last = { ok: false, error: "no attempt" };
  for (const a of tries) {
    try {
      const r = await fetch(BASE + "/chat/completions", { method: "POST", signal: AbortSignal.timeout(40000),
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.2, max_tokens: a.max, ...a.extra, messages: [{ role: "system", content: SYS(lang) }, { role: "user", content: JSON.stringify(data) }] }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) { last = { ok: false, error: `http ${r.status}` }; if (r.status === 400 || r.status === 422) continue; return last; }
      const text = j?.choices?.[0]?.message?.content, u = j?.usage || {};
      if (text && String(text).trim()) return { ok: true, text: String(text), tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null, cost: u.cost ?? null };
      last = { ok: false, error: "empty answer" };
    } catch (e) { last = { ok: false, error: String(e?.message || e).slice(0, 120) }; }
  }
  return last;
}

const shape = (F, a, via) => ({ ...a, via, sym: SYM, tf: F.timeframe, price: F.price, at: F.time_utc, trend: F.trend, session: F.session,
  stale: Date.now() / 1000 - (F._last_t + 60) > 3 * 3600 });   // weekend / market closed: the read is of the last session

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = env("SUPABASE_URL"), admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"));
    const { data: rows } = await admin.from("ai_bot_config").select("key,value").in("key", ["cron_secret", "ca_model", "llm_model", "ca_limit_free", "ca_limit_pro", "ca_limit_ultra", "ca_on"]);
    const cfg = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
    const model = cfg.ca_model || cfg.llm_model || "deepseek/deepseek-v4.1-flash-1017";
    const useModel = !!KEY && cfg.ca_on !== "off";

    // operator self test (cron key): one real read of gold 15m in Khmer, no user, no quota, nothing stored
    if (new URL(req.url).searchParams.get("test") === "1") {
      const k = req.headers.get("x-cron-key") || "";
      if (!cfg.cron_secret || k.length !== cfg.cron_secret.length || k !== cfg.cron_secret) return json({ error: "unauthorized" }, 401);
      const tf = Number(new URL(req.url).searchParams.get("tf")) || 15, F = await build(TFS[tf] ? tf : 15);
      if (!F) return json({ error: "no_data" }, 502);
      const r = useModel ? await ask(model, F, "km") : { ok: false, error: "model off" }, o = r.ok ? parseObj(r.text) : null, v = validate(o, F);
      return json({ ok: !!v, model, raw: o, checked: v, rules: ruleRead(F, "km"), tokens: [r.tin, r.tout], cost: r.cost, error: r.error || null, ctx_size: JSON.stringify(F).length });
    }

    const userClient = createClient(url, env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "signin" }, 401);
    const [{ data: ultra }, { data: prem }] = await Promise.all([admin.rpc("is_ultra", { uid: user.id }), admin.rpc("is_premium", { uid: user.id })]);
    const plan = ultra ? "ultra" : prem ? "pro" : "free";
    const limit = Math.max(1, Number(cfg[`ca_limit_${plan}`]) || { free: 2, pro: 10, ultra: 30 }[plan]);
    const body = await req.json().catch(() => ({}));
    const lang = body.lang === "km" ? "km" : "en";

    if (body.action === "quota") { const { data: left } = await admin.rpc("ca_left", { p_user: user.id, p_limit: limit }); return json({ ok: true, left, limit, plan }); }
    if (body.action !== "analyze") return json({ error: "unknown action" }, 400);

    const tf = TFS[Number(body.tf)] ? Number(body.tf) : 15;
    const F = await build(tf);
    if (!F) return json({ error: "no_data" }, 502);

    // the same closed candle was already read: answer from the cache, free
    const ckey = `${SYM}:${tf}:${F._last_t}:${lang}`;
    const { data: hit } = await admin.from("ca_cache").select("result").eq("key", ckey).maybeSingle();
    if (hit?.result) { await admin.from("ca_log").insert({ user_id: user.id, tf, lang, via: "cache" }); const { data: left } = await admin.rpc("ca_left", { p_user: user.id, p_limit: limit }); return json({ ok: true, left, limit, plan, cached: true, a: hit.result }); }

    const { data: left } = await admin.rpc("ca_take", { p_user: user.id, p_limit: limit });
    if (left == null || left < 0) return json({ error: "quota", left: 0, limit, plan }, 429);

    const r = useModel ? await ask(model, F, lang) : { ok: false, error: "model off" };
    const v = r.ok ? validate(parseObj(r.text), F) : null;
    if (!v) {   // model off, out of credit or an answer that failed the checks: the rule read, and the use is given back
      if (useModel) console.error("chart-analyst: model read failed, rules instead", r.error || "failed checks");
      await admin.rpc("ca_refund", { p_user: user.id });
      const out = shape(F, ruleRead(F, lang), "rules");
      await admin.from("ca_log").insert({ user_id: user.id, tf, lang, via: "rules", model: useModel ? model : null, note: r.error || "checks" });
      return json({ ok: true, left: left + 1, limit, plan, a: out });
    }
    const out = shape(F, v, "model");
    await admin.from("ca_cache").upsert({ key: ckey, result: out });
    await admin.from("ca_log").insert({ user_id: user.id, tf, lang, via: "model", model, tokens_in: r.tin, tokens_out: r.tout, cost: r.cost });
    return json({ ok: true, left, limit, plan, a: out });
  } catch (e) {
    console.error("chart-analyst error", String(e?.message || e));
    return json({ error: "server" }, 500);
  }
});
