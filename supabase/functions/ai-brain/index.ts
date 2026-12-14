// @ts-nocheck
// Supabase Edge Function: ai-brain (AROM Market Brain · RESEARCH ONLY, never posts and never changes what members receive)
// The brain (brain.mjs) reads the gold market at the moment an engine signal fires; a panel of 5 language models (one OpenAI-compatible
// gateway, the same JURY_API_KEY / JURY_BASE_URL as ai-jury) votes take / skip on the anonymised read. This function runs the historical
// replay: rows in public.ai_brain_replay (built offline by tools/brain-replay-build.mjs from the real engine on past candles) get one vote
// per model, then ?report compares every signal with the panel-approved ones. Deploy with verify_jwt = false: it checks the cron key itself.
//   GET ?replay=<run>&n=10      votes for the next n rows of that run that still miss a model's vote (sequential calls only)
//   GET ?report=<run>           the comparison (all signals vs approved 3/5, 4/5, 5/5; each model's take vs skip; tokens; cost)
//   GET ?test=1                 one row-free prompt to every model: checks the ids and the answer format. Writes nothing.
//   GET ?genbuild=<run>        SIGNAL GENERATION backtest (research only): gold H1 (1 y) + M15 (60 d) history from Yahoo (GC=F), one decision
//                               point every 4 h (gen.mjs), stored in public.ai_brain_gen. &part=k&size=15 builds one slice (CPU limit).
//   GET ?gen=<run>&n=4          each model answers buy / sell / none for the next n points that miss an answer
//   GET ?genreport=<run>        panel 3/5, 4/5, 5/5 trades, each model alone, and two trend baselines, all in R after spread
//   GET ?live=1                 (cron) the panel votes on gold signals the bot POSTED in the last 48 h that have no vote yet (max 3 per call),
//                               reading only candles closed by the signal time. Stored in public.ai_brain_live; the AI Desk shows it as an
//                               information badge ("AI 3/5") next to the signal. It never blocks, changes or delays a signal.
// Optional &models=a,b,c overrides the panel (gateway model ids). Model names never reach the app.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { PANEL_SYS, parseVote, report, marketRead, panelPrompt, consensus } from "./brain.mjs";
import { GEN_SYS, parseGen, genPoints, genReport } from "./gen.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
function safeEqual(a, b) { const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b)); let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0); return d === 0; }
const BASE = (Deno.env.get("JURY_BASE_URL") || "https://ai-gateway.vercel.sh/v1").replace(/\/$/, "");
const KEY = (Deno.env.get("JURY_API_KEY") || "").trim();
export const PANEL = ["deepseek/deepseek-v4.1-flash-1017", "alibaba/qwen3.8-flash", "google/gemini-3.8-flash", "openai/gpt-5.4-mini", "anthropic/claude-haiku-5.5"];

// same two-attempt pattern as ai-jury: cheap first (no thinking, small cap), then once with room to think if refused / cut off
const ATTEMPTS = [{ extra: { reasoning: { effort: "none" } }, max: 400 }, { extra: {}, max: 2500 }];
async function ask(model, prompt, sys = PANEL_SYS, parse = parseVote) {
  const t0 = Date.now(); let last = { verdict: "error", reason: "no attempt", ms: 0 };
  for (const a of ATTEMPTS) {
    try {
      const r = await fetch(BASE + "/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(45000),
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0, max_tokens: a.max, ...a.extra, messages: [{ role: "system", content: sys }, { role: "user", content: prompt }] }),
      });
      const j = await r.json().catch(() => null), ms = Date.now() - t0;
      if (!r.ok) { last = { verdict: "error", reason: `http ${r.status} ${String(j?.error?.message || j?.error || "").slice(0, 120)}`, ms }; if (r.status === 400 || r.status === 422) continue; return last; }
      const raw = j?.choices?.[0]?.message?.content, out = parse(raw), u = j?.usage || {};
      const cost = Number(u.cost ?? u.total_cost ?? j?.providerMetadata?.gateway?.cost ?? 0) || 0;
      if (out) return { ...out, ms, tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null, cost };
      last = { verdict: "error", reason: "unparseable: " + String(raw ?? "").replace(/\s+/g, " ").slice(0, 120) + " [finish=" + (j?.choices?.[0]?.finish_reason ?? "?") + "]", ms };
    } catch (e) { last = { verdict: "error", reason: String(e?.message || e).slice(0, 120), ms: Date.now() - t0 }; }
  }
  return last;
}

const SITE = (Deno.env.get("SITE_URL") || "https://aromx.trade").replace(/\/$/, "");
async function feed(tf) {
  try { const r = await fetch(`${SITE}/api/candles?symbol=XAUUSD&tf=${tf}`, { signal: AbortSignal.timeout(20000) }); const j = await r.json().catch(() => null);
    return r.ok && Array.isArray(j?.candles) ? j.candles : null; } catch (_) { return null; }
}
async function live() {
  const since = Math.floor(Date.now() / 1000) - 48 * 3600;   // same 48 h as the AI Desk feed
  const { data: sigs, error } = await db.from("ai_signals").select("id,t,side,entry,sl,tp1,tp2,mode").eq("symbol", "XAUUSD")
    .not("tg_message_id", "is", null).gte("t", since).order("t", { ascending: false }).limit(10);
  if (error) return json({ error: error.message }, 500);
  if (!sigs?.length) return json({ ok: true, done: 0 });
  const { data: have } = await db.from("ai_brain_live").select("signal_id").in("signal_id", sigs.map((s) => s.id));
  const seen = new Set((have || []).map((h) => h.signal_id)), todo = sigs.filter((s) => !seen.has(s.id)).slice(0, 3);
  if (!todo.length) return json({ ok: true, done: 0 });
  const [h1all, m15all] = await Promise.all([feed(60), feed(15)]);
  if (!h1all || !m15all) return json({ error: "no_data" }, 502);
  const out = [];
  for (const s of todo) {
    // only candles that had closed when the signal fired (t = the signal candle's close)
    const h1 = h1all.filter((b) => b.t + 3600 <= s.t), m15 = m15all.filter((b) => b.t + 900 <= s.t);
    const base = String(s.mode || "").startsWith("swing") ? 3600 : String(s.mode) === "m5" ? 300 : 900;
    const sig = { side: s.side, entry: +s.entry, sl: +s.sl, tp1: +s.tp1, tp2: s.tp2 == null ? null : +s.tp2, t: s.t, mode: s.mode, tf: base };
    const read = marketRead(h1, m15, sig);
    if (!read) { await db.from("ai_brain_live").insert({ signal_id: s.id, votes: {}, takes: null, answered: 0, note: "no read" }); out.push({ id: s.id, note: "no read" }); continue; }
    const prompt = panelPrompt(read, h1, m15, sig.entry);
    const votes = Object.fromEntries(await Promise.all(PANEL.map(async (m) => [m, await ask(m, prompt)])));
    const c = consensus(votes, 3);
    const { error: ie } = await db.from("ai_brain_live").insert({ signal_id: s.id, votes, takes: c.takes, answered: c.valid, avg_p: c.avg_p });
    out.push({ id: s.id, takes: c.takes, answered: c.valid, err: ie?.message });
  }
  return json({ ok: true, done: out.length, out });
}

async function yahoo(interval, range) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${interval}&range=${range}`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => null), x = j?.chart?.result?.[0], q = x?.indicators?.quote?.[0];
  if (!r.ok || !x?.timestamp || !q) throw new Error(`yahoo ${interval} http ${r.status}`);
  return x.timestamp.map((t, i) => ({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] })).filter((b) => [b.o, b.h, b.l, b.c].every((v) => v != null)).slice(0, -1);   // last candle may still be forming
}
const GEN_T0 = 1791158400;   // 2026-10-05 00:00 UTC: part k = the 4 h slots k*size .. k*size+size-1 after it
async function genBuild(run, part, size) {   // built in parts (CPU limit): part k = eligible slots k*size .. k*size+size-1
  const { count } = await db.from("ai_brain_gen").select("id", { count: "exact", head: true }).eq("run", run).eq("part", part);
  if (count) return json({ error: "part exists", count }, 409);
  let h1, m15; try { [h1, m15] = await Promise.all([yahoo("60m", "1y"), yahoo("15m", "60d")]); } catch (e) { return json({ error: String(e?.message || e) }, 502); }
  const pts = genPoints(h1, m15, { skip: part * size, take: size, t0: GEN_T0 }).map((p) => ({ ...p, part }));
  for (let i = 0; i < pts.length; i += 100) {
    const { error } = await db.from("ai_brain_gen").insert(pts.slice(i, i + 100).map((p) => ({ run, ...p })));
    if (error) return json({ error: error.message, inserted: i }, 500);
  }
  return json({ ok: true, run, points: pts.length, from: pts[0]?.t, to: pts.at(-1)?.t });
}
async function genVote(run, n, panel) {
  const { data: idx, error } = await db.from("ai_brain_gen").select("id,votes").eq("run", run).order("t").limit(2000);
  if (error) return json({ error: error.message }, 500);
  const miss = (r) => panel.filter((m) => !r.votes?.[m] || r.votes[m].verdict === "error");
  const todo = (idx || []).filter((r) => miss(r).length).slice(0, n), out = [];
  for (const { id } of todo) {
    const { data: row } = await db.from("ai_brain_gen").select("id,prompt,votes").eq("id", id).single();
    const res = await Promise.all(miss(row).map(async (m) => [m, await ask(m, row.prompt, GEN_SYS, parseGen)]));
    const { error: ue } = await db.from("ai_brain_gen").update({ votes: { ...(row.votes || {}), ...Object.fromEntries(res) }, updated_at: new Date().toISOString() }).eq("id", id);
    out.push({ id, v: res.map(([m, v]) => v.verdict).join(","), err: ue?.message });
    if (res.some(([, v]) => /http 402/.test(v.reason || ""))) break;   // out of credits: stop at once
  }
  return json({ ok: true, done: out.length, left: (idx || []).filter((r) => miss(r).length).length - out.length, out });
}

Deno.serve(async (req) => {
  const { data: rows } = await db.from("ai_bot_config").select("key,value").eq("key", "cron_secret");
  const secret = rows?.[0]?.value;
  if (!secret || !safeEqual(req.headers.get("x-cron-key") || "", secret)) return json({ error: "unauthorized" }, 401);
  if (!KEY) return json({ error: "JURY_API_KEY is not set" }, 500);
  const url = new URL(req.url), q = (k) => url.searchParams.get(k);
  const models = (q("models") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const panel = models.length ? models : PANEL;

  if (q("live") === "1") return await live();
  if (q("genbuild")) return await genBuild(q("genbuild"), Math.max(0, Number(q("part")) || 0), Math.max(1, Math.min(40, Number(q("size")) || 15)));
  if (q("gen")) return await genVote(q("gen"), Math.max(1, Math.min(8, Number(q("n")) || 4)), panel);
  if (q("genreport")) {
    const all = []; for (let from = 0; ; from += 500) {
      const { data, error } = await db.from("ai_brain_gen").select("t,fut,cost_atr,trend,votes").eq("run", q("genreport")).order("t").range(from, from + 499);
      if (error) return json({ error: error.message }, 500); all.push(...data); if (data.length < 500) break; }
    return json({ ok: true, run: q("genreport"), ...genReport(all.map((r) => ({ ...r, cost_atr: +r.cost_atr })), panel) });
  }
  if (q("test") === "1") {
    const p = `Signal: BUY · engine mode test · entry timeframe M15\nPlan (entry = 0.00): stop -0.60 ATR, TP1 = 1.5R, TP2 = 3R, break-even win rate 40%\nMarket read: {"trend":{"H4":"BULLISH","H1":"BULLISH","M15":"BULLISH"}}\nBrain flags: with H4 and H1 trend\nLast 4 H1 candles (o h l c, oldest first):\n-1.20 -0.60 -1.30 -0.70\n-0.70 -0.20 -0.80 -0.30\n-0.30 0.10 -0.40 0.00\n0.00 0.20 -0.20 0.05`;
    return json({ ok: true, test: await Promise.all(panel.map(async (m) => ({ model: m, ...(await ask(m, p)) }))) });
  }

  if (q("report")) {
    const all = []; for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("ai_brain_replay").select("id,mode,net,votes").eq("run", q("report")).order("t").range(from, from + 999);
      if (error) return json({ error: error.message }, 500); all.push(...data); if (data.length < 1000) break; }
    return json({ ok: true, run: q("report"), panel_size: panel.length, ...report(all, panel) });
  }

  if (q("replay")) {
    const run = q("replay"), n = Math.max(1, Math.min(20, Number(q("n")) || 10));
    const { data: idx, error } = await db.from("ai_brain_replay").select("id,votes").eq("run", run).order("t").limit(2000);
    if (error) return json({ error: error.message }, 500);
    const todo = (idx || []).filter((r) => panel.some((m) => !r.votes?.[m] || r.votes[m].verdict === "error")).slice(0, n);
    const out = [];
    for (const { id } of todo) {
      const { data: row } = await db.from("ai_brain_replay").select("id,prompt,votes").eq("id", id).single();
      const miss = panel.filter((m) => !row.votes?.[m] || row.votes[m].verdict === "error");
      const res = await Promise.all(miss.map(async (m) => [m, await ask(m, row.prompt)]));
      const votes = { ...(row.votes || {}), ...Object.fromEntries(res) };
      const { error: ue } = await db.from("ai_brain_replay").update({ votes, updated_at: new Date().toISOString() }).eq("id", id);
      out.push({ id, votes: res.map(([m, v]) => `${m.split("/")[0]}:${v.verdict}${v.verdict === "error" ? "(" + v.reason + ")" : ""}`), err: ue?.message });
      if (res.some(([, v]) => /http 402/.test(v.reason || ""))) break;   // out of credits: stop at once
    }
    const left = (idx || []).length - (idx || []).filter((r) => panel.every((m) => r.votes?.[m] && r.votes[m].verdict !== "error")).length - out.length;
    return json({ ok: true, done: out.length, left_approx: Math.max(0, left), out });
  }
  return json({ error: "use ?test=1, ?replay=<run>&n=10 or ?report=<run>" }, 400);
});
