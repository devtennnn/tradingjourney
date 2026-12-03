// @ts-nocheck
// Supabase Edge Function: arom-llm (AI Desk → "AROM LLM" tab, Elite / Ultra)
// The member picks a market and timeframe and taps Scan: this function downloads the candles ITSELF (never trusts numbers from the browser),
// computes the indicators, the engine's own read and the nearest order blocks / FVGs / swings, and asks a language model for at most one
// trade plan available now or at a nearby level. The plan is then checked here (stop side and distance, TP side, reward ≥ 1R, entry near
// price) and dropped when it fails. Chat follows up on the last scan. Nothing is published, tracked or counted in the win rate.
//
// Auth: the member's Supabase session (Authorization header). Plan: is_elite() (Elite, Ultra or admin). Quota: ai_bot_config llm_daily per UTC day.
// Secrets: JURY_API_KEY, JURY_BASE_URL (the same OpenRouter key as the AI jury). Model: ai_bot_config llm_model.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import AiEng from "../ai-telegram/engine.ts";
import { ema, atrA, rsi, aggr, structure, tfRead, session, newsNear, strategies, statsFrom, checkPlan, flags, volumeProfile, flowProxy, consensus } from "./ctx.mjs";

const env = (k, d = "") => Deno.env.get(k) ?? d;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const SITE = env("SITE_URL", "https://aromx.trade").replace(/\/$/, "");
const BASE = env("JURY_BASE_URL", "https://ai-gateway.vercel.sh/v1").replace(/\/$/, "");
const KEY = env("JURY_API_KEY").trim();
const SYMS = ["XAUUSD"], TFS = [5, 15, 60];   // gold only since 30 Nov 2026
const MODE_FOR_TF = { 15: "intraday", 60: "swing" };   // the engine's own read where a mode trades this timeframe

function context(sym, tf, m, extra = {}) {
  const n = m.length - 1, px = m[n].c, dp = px >= 100 ? 2 : 5, f = (v) => +(+v).toFixed(dp);
  const c = m.map((b) => b.c), e20 = ema(c, 20), e50 = ema(c, 50), A = atrA(m), a = A[n];
  // swing highs / lows (3-bar fractal) in the last 200 candles: the nearest 3 above and below price
  const hs = [], ls = [];
  for (let k = Math.max(3, n - 200); k <= n - 3; k++) {
    const hi = m[k].h, lo = m[k].l;
    if ([1, 2, 3].every((d) => hi > m[k - d].h && hi >= m[k + d].h)) hs.push(hi);
    if ([1, 2, 3].every((d) => lo < m[k - d].l && lo <= m[k + d].l)) ls.push(lo);
  }
  const above = hs.concat(ls).filter((v) => v > px).sort((x, y) => x - y).slice(0, 3).map(f);
  const below = hs.concat(ls).filter((v) => v < px).sort((x, y) => y - x).slice(0, 3).map(f);
  let zones = [];
  try { zones = AiEng.smcActive(AiEng.smcZones(m, A, { life: 600 }), n).filter((z) => z.kind !== "ifvg")
    .map((z) => ({ kind: z.kind.toUpperCase(), dir: z.dir, lo: f(z.bot), hi: f(z.top), dist_atr: +((z.top < px ? px - z.top : z.bot > px ? z.bot - px : 0) / a).toFixed(1) }))
    .sort((x, y) => x.dist_atr - y.dist_atr).slice(0, 6); } catch (_) { /* zones are optional */ }
  let engine = null;
  const mode = MODE_FOR_TF[tf];
  if (mode) { try { const P = AiEng.prep(m, null, mode, sym), ev = AiEng.evalAt(P, n, null);
    engine = { mode, grade: ev.grade, side: ev.side || null, failing: (ev.checks || []).filter((x) => !x.pass).map((x) => x.key) }; } catch (_) { /* optional */ } }
  const day = m.slice(-Math.round(86400 / (tf * 60))), st = structure(m, A, dp), tS = m[n].t + tf * 60;
  return {
    market: sym, timeframe: tf + "m", time_utc: new Date((m[n].t + tf * 60) * 1000).toISOString().slice(0, 16), price: f(px),
    ema20: f(e20[n]), ema50: f(e50[n]), ema20_slope_atr: +((e20[n] - e20[n - 5]) / a).toFixed(2), rsi14: +rsi(c.slice(-200)).toFixed(1), atr14: f(a),
    day_high: f(Math.max(...day.map((b) => b.h))), day_low: f(Math.min(...day.map((b) => b.l))),
    levels_above: above, levels_below: below, zones, engine,
    structure: st.last, equal_highs: st.equal_highs, equal_lows: st.equal_lows,
    htf: extra.htf || [], session: session(tS, AiEng.nyMin), news: newsNear(extra.news, tS), strategies: extra.strategies || [], spread: extra.spread ?? null,
    candles: m.slice(-60).map((b) => [new Date(b.t * 1000).toISOString().slice(5, 16), f(b.o), f(b.h), f(b.l), f(b.c)]),
  };
}

/* ---------- higher timeframes, news and the strategies' record (all optional: a failure only leaves that part out) ---------- */
const HTF = { 5: [[15, 15, "15m"], [60, 60, "1h"]], 15: [[60, 60, "1h"], [60, 240, "4h"]], 60: [[60, 240, "4h"], [60, 1440, "1d"]] };
async function getJson(path) { try { const r = await fetch(SITE + path, { signal: AbortSignal.timeout(15000) }); return r.ok ? await r.json() : null; } catch (_) { return null; } }
async function extras(admin, sym, tf, m) {
  const want = [...new Set(HTF[tf].map((x) => x[0]).filter((x) => x !== tf))];
  const [news, ...feeds] = await Promise.all([getJson("/api/news"), ...want.map((x) => getJson(`/api/candles?symbol=${sym}&tf=${x}`))]);
  const src = { [tf]: m }; want.forEach((x, i) => { if (Array.isArray(feeds[i]?.candles)) src[x] = feeds[i].candles; });
  const dp = m[m.length - 1].c >= 100 ? 2 : 5;
  const htf = HTF[tf].map(([from, step, label]) => { const c = src[from]; if (!c) return null; return tfRead(step === from ? c : aggr(c, step * 60), label, dp); }).filter(Boolean);
  let rows = []; try { const since = new Date(Date.now() - 30 * 86400e3).toISOString(); ({ data: rows } = await admin.from("ai_signals").select("mode,r_result").eq("symbol", sym).gte("created_at", since).not("r_result", "is", null).limit(2000)); } catch (_) { /* no record */ }
  let strat = []; try { strat = strategies(AiEng, sym, m, tf, statsFrom(rows)); } catch (_) { /* optional */ }
  return { htf, news, strategies: strat, spread: { XAUUSD: 0.4, BTCUSD: 15, NQ: 1 }[sym] ?? null };
}

/* ---------- model ---------- */
const LANG = { en: "English", km: "Khmer (ខ្មែរ)" };
const SCAN_SYS = (lang) => `You are AROM LLM, the senior market analyst of AROM TRADE. You get ONE market's data, all computed from real candles:
- price, EMA 20/50, RSI 14, ATR 14, day range, spread (cost per trade in price units);
- htf: the higher timeframes (trend, last break of structure, where price sits in the recent range: premium above 60 %, discount below 40 %);
- structure: the latest BOS / CHoCH on this timeframe; equal_highs / equal_lows: resting liquidity price has not taken yet;
- levels_above / levels_below (swing levels), zones (unfilled OB / FVG, with distance in ATR);
- session and killzone; news: high-impact USD events (in_min < 0 = already out);
- engine and strategies: what AROM's own rule strategies say now (side, grade) and their real 30-day record on this market (trades, win %, average R);
- the last 60 candles (UTC, oldest first: time, open, high, low, close).
Work in this order: 1) higher-timeframe bias, 2) structure on this timeframe, 3) the zone or level to trade from, 4) where liquidity sits (targets and traps), 5) session and news, 6) whether the AROM strategies with a good record agree.
Find at most ONE setup available now (market) or at a nearby level (limit). Use only the data. Do not invent news or prices.
Rules: trade with the higher-timeframe trend unless a CHoCH on this timeframe clearly shows a reversal (then say so in reasons and keep confidence under 60). Buy in discount / sell in premium where possible. The stop goes beyond real structure or the zone, 0.5 to 3 ATR from the entry, never inside an untaken equal high / low on the stop side. TP1 is at least 1R after the spread and at or before the next real level or liquidity pool; TP2 optional. A limit entry must be within 3 ATR. With high-impact news within 30 minutes, or when the higher timeframes disagree and no CHoCH confirms, prefer no setup. If nothing clean exists, set "setup" to null and say exactly what to wait for (a level and a condition). Being flat is a valid answer.
Confidence: 70+ only when the higher timeframes, structure, zone and the AROM strategies with a positive record agree; 40-60 for a decent but contested setup; under 40 is not worth trading.
Write every text field in ${LANG[lang] || "English"}, but keep trading terms in English (FVG, OB, BOS, CHoCH, EMA, RSI, ATR, bullish, bearish, support, resistance, pullback, breakout, liquidity, premium, discount, R). Keep numbers as plain numbers.
Answer with ONE JSON object and nothing else:
{"bias":"bullish"|"bearish"|"neutral","setup":{"side":"BUY"|"SELL","order":"market"|"limit","entry":0,"sl":0,"tp1":0,"tp2":0,"invalidation":"max 20 words"}|null,"confidence":0-100,"summary":"max 40 words","reasons":["max 4, max 18 words each"],"risks":["max 3, max 15 words each"],"wait_for":"max 25 words"}`;
const CHAT_SYS = (lang) => `You are AROM LLM, the market analyst of AROM TRADE. Answer the member's question about the market data and the last scan below. Be concrete and short (max 150 words), use the numbers given (higher timeframes, structure, liquidity, session, news and the AROM strategies' record are in the data), never promise results, and say clearly when the data cannot answer. You do not place trades. Write in ${LANG[lang] || "English"}, keeping trading terms in English (FVG, OB, EMA, RSI, ATR, bullish, bearish, support, resistance).`;

async function ask(model, messages, max) {
  const tries = [{ extra: { reasoning: { effort: "none" } }, max }, { extra: {}, max: max + 2000 }];
  let last = { ok: false, error: "no attempt" };
  for (const a of tries) {
    try {
      const r = await fetch(BASE + "/chat/completions", { method: "POST", signal: AbortSignal.timeout(45000),
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.2, max_tokens: a.max, ...a.extra, messages }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) { last = { ok: false, error: `http ${r.status}`, detail: String(j?.error?.message || "").slice(0, 160) }; if (r.status === 400 || r.status === 422) continue; return last; }
      const text = j?.choices?.[0]?.message?.content, u = j?.usage || {};
      if (text && String(text).trim()) return { ok: true, text: String(text), tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null };
      last = { ok: false, error: "empty answer" };
    } catch (e) { last = { ok: false, error: String(e?.message || e).slice(0, 120) }; }
  }
  return last;
}

/* ---------- AROM strategy fallback: the same read with rules only, used when the model is off, out of credit or failing ----------
   Trend from EMA 20/50, entry at the nearest unfilled OB / FVG on the trend side (within 3 ATR), stop 1 ATR beyond it, TP1 / TP2 at the next
   swing levels. The plan goes through the same checkPlan as the model's. No confidence number: the rules do not estimate one. */
const TXT = {
  en: { bull: "Price is above EMA 50 and EMA 20 is above EMA 50: the trend is bullish.", bear: "Price is below EMA 50 and EMA 20 is below EMA 50: the trend is bearish.", flat: "EMA 20 and EMA 50 do not agree: no clear trend.",
    zone: (k, d, lo, hi) => `Nearest unfilled ${d} ${k}: ${lo} – ${hi}.`, rsi: (v) => `RSI ${v}.`, eng: (m, g) => `Engine (${m}): grade ${g}.`,
    sum: (side, k) => `Rule-based plan: ${side === "BUY" ? "buy a pullback into" : "sell a rally into"} the ${k} on the trend side.`, none: "Rule-based read: no clean setup on the trend side right now.",
    waitZ: "a clear trend (EMA 20 and EMA 50 on the same side of price)", waitN: "price to pull back into an unfilled OB or FVG on the trend side",
    rOb: "RSI is stretched: a pullback can run further than planned.", rHi: "Price is close to the day high / low.", rNews: "News is not part of this read.", inval: (tf, side, sl) => `A ${tf} candle closes ${side === "BUY" ? "below" : "above"} ${sl}.` },
  km: { bull: "តម្លៃនៅលើ EMA 50 ហើយ EMA 20 នៅលើ EMA 50៖ trend ជា bullish។", bear: "តម្លៃនៅក្រោម EMA 50 ហើយ EMA 20 នៅក្រោម EMA 50៖ trend ជា bearish។", flat: "EMA 20 និង EMA 50 មិនស្របគ្នា៖ គ្មាន trend ច្បាស់។",
    zone: (k, d, lo, hi) => `${k} ${d} ដែលមិនទាន់បំពេញជិតបំផុត៖ ${lo} – ${hi}។`, rsi: (v) => `RSI ${v}។`, eng: (m, g) => `Engine (${m})៖ កម្រិត ${g}។`,
    sum: (side, k) => `ផែនការតាមច្បាប់៖ ${side === "BUY" ? "BUY ពេល pullback ចូល" : "SELL ពេលតម្លៃឡើងចូល"} ${k} តាមទិស trend។`, none: "ការអានតាមច្បាប់៖ ឥឡូវគ្មាន setup ស្អាតតាមទិស trend ទេ។",
    waitZ: "trend ច្បាស់ (EMA 20 និង EMA 50 នៅខាងតែមួយនៃតម្លៃ)", waitN: "តម្លៃ pullback ចូល OB ឬ FVG ដែលមិនទាន់បំពេញតាមទិស trend",
    rOb: "RSI លាតខ្លាំង៖ pullback អាចទៅឆ្ងាយជាងផែនការ។", rHi: "តម្លៃជិត day high / low។", rNews: "ព័ត៌មានមិនមែនជាផ្នែកនៃការអាននេះទេ។", inval: (tf, side, sl) => `ទៀន ${tf} បិទ${side === "BUY" ? "ក្រោម" : "លើ"} ${sl}។` },
};
function strategyScan(ctx, lang, tf) {
  const T = TXT[lang] || TXT.en, px = ctx.price, a = ctx.atr14;
  const h0 = (ctx.htf || [])[0], raw = px > ctx.ema50 && ctx.ema20 > ctx.ema50 ? "bullish" : px < ctx.ema50 && ctx.ema20 < ctx.ema50 ? "bearish" : "neutral";
  const bias = h0 && h0.trend !== "neutral" && raw !== "neutral" && h0.trend !== raw ? "neutral" : raw;   // no rule plan against the next higher timeframe
  const reasons = [T[bias === "bullish" ? "bull" : bias === "bearish" ? "bear" : "flat"]], risks = [];
  let plan = { setup: null, note: null }, zone = null;
  if (bias !== "neutral") {
    const sell = bias === "bearish";
    zone = (ctx.zones || []).filter((z) => z.dir === (sell ? "bear" : "bull") && (sell ? z.lo >= px || z.hi >= px : z.hi <= px || z.lo <= px) && z.dist_atr <= 3)[0] || null;
    if (zone) {
      const entry = (zone.lo + zone.hi) / 2, sl = sell ? zone.hi + a : zone.lo - a, risk = Math.abs(entry - sl);
      const lv = (sell ? ctx.levels_below : ctx.levels_above).filter((v) => sell ? v < entry - 0.5 * risk : v > entry + 0.5 * risk);
      if (lv.length) plan = checkPlan({ side: sell ? "SELL" : "BUY", entry, sl, tp1: lv[0], tp2: lv[1] ?? null, invalidation: T.inval(tf >= 60 ? "1h" : tf + "m", sell ? "SELL" : "BUY", +sl.toFixed(px >= 100 ? 2 : 5)) }, ctx);
      reasons.push(T.zone(zone.kind, zone.dir === "bear" ? "bearish" : "bullish", zone.lo, zone.hi));
    }
  }
  reasons.push(T.rsi(ctx.rsi14) + (ctx.engine ? " " + T.eng(ctx.engine.mode, ctx.engine.grade) : ""));
  if (ctx.rsi14 > 70 || ctx.rsi14 < 30) risks.push(T.rOb);
  if (Math.min(Math.abs(ctx.day_high - px), Math.abs(px - ctx.day_low)) < a) risks.push(T.rHi);
  risks.push(T.rNews);
  const s = plan.setup;
  return { bias, setup: s, rejected: null, confidence: null, summary: s ? T.sum(s.side, zone.kind) : T.none, reasons: reasons.slice(0, 3), risks: risks.slice(0, 3),
    wait_for: s ? "" : bias === "neutral" ? T.waitZ : T.waitN };
}
const CHAT_OFF = { en: "The AI model is not available right now, so chat is paused. The scan above uses the AROM strategy rules only. Try chat again later.",
  km: "AI model មិនអាចប្រើបានឥឡូវនេះ ដូច្នេះការជជែកផ្អាកសិន។ ស្កេនខាងលើប្រើតែច្បាប់ AROM strategy ប៉ុណ្ណោះ។ សូមសាកជជែកម្តងទៀតពេលក្រោយ។" };
/* ---------- AROM AI Panel: one tap, no timeframe to pick ----------
   The server reads 5m, 15m and 1h together (plus 4h / 1d, news, a tick-volume profile and an order-flow proxy), asks every model in
   ai_bot_config llm_panel (name:model id, comma separated; default Claude, ChatGPT, Gemini, Grok) in parallel, checks each plan, and
   releases a signal only when at least llm_panel_need (default 2) models give a valid plan on the same side and more than the other side. */
const PANEL_DEFAULT = "Claude:anthropic/claude-opus-5.5,ChatGPT:openai/gpt-6.2-sol,Gemini:google/gemini-3.8-flash,Grok:spacexai/grok-4.7,DeepSeek:deepseek/deepseek-v4.1-flash-1017";   // Vercel AI Gateway ids
const panelList = (v) => String(v || PANEL_DEFAULT).split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(":"); return i > 0 && !x.slice(0, i).includes("/") ? { name: x.slice(0, i), model: x.slice(i + 1) } : { name: x.split("/")[0], model: x }; });
const PANEL_TFS = [5, 15, 60], TFL = { 5: "5m", 15: "15m", 60: "1h" };
async function panelCtx(admin, sym) {
  const [news, live, ...feeds] = await Promise.all([getJson("/api/news"), getJson(`/api/live?symbol=${sym}`), ...PANEL_TFS.map((x) => getJson(`/api/candles?symbol=${sym}&tf=${x}`))]);
  const src = {}; PANEL_TFS.forEach((x, i) => { if (Array.isArray(feeds[i]?.candles) && feeds[i].candles.length >= 120) src[x] = feeds[i].candles; });
  if (!src[15] || !src[60]) return null;
  let rows = []; try { const since = new Date(Date.now() - 30 * 86400e3).toISOString(); ({ data: rows } = await admin.from("ai_signals").select("mode,r_result").eq("symbol", sym).gte("created_at", since).not("r_result", "is", null).limit(2000)); } catch (_) { /* no record */ }
  const stats = statsFrom(rows), dp = src[15][src[15].length - 1].c >= 100 ? 2 : 5;
  // price NOW: the live quote (the same one the chart shows), not the close of the last closed candle, which can be up to one candle old.
  // Used only when it is fresh (< 3 min) and sane (within 1.5 % of the last close); every plan check and the order type use it.
  const lastC = src[5] ? src[5][src[5].length - 1].c : src[15][src[15].length - 1].c, lp = Number(live?.price);
  const livePx = Number.isFinite(lp) && Number(live?.lag ?? 999) <= 180 && Math.abs(lp - lastC) / lastC <= 0.015 ? +lp.toFixed(dp) : null;
  const htf = [tfRead(aggr(src[60], 240 * 60), "4h", dp), tfRead(aggr(src[60], 1440 * 60), "1d", dp)].filter(Boolean);
  const per = {};
  for (const tf of PANEL_TFS) {
    if (!src[tf]) continue;
    const c = context(sym, tf, src[tf], { htf, news, strategies: [] });
    let st = []; try { st = strategies(AiEng, sym, src[tf], tf, stats); } catch (_) { /* optional */ }
    per[tf] = { ...c, strategies: st, ...(livePx != null ? { price: livePx, last_close: c.price } : {}) };
  }
  const m15 = src[15], a15 = per[15].atr14, base = per[15];
  const vp = { last_5_days_15m: volumeProfile(m15.slice(-480), Math.max(0.5, +(a15 / 4).toFixed(2)), dp), today_5m: src[5] ? volumeProfile(src[5].slice(-Math.min(288, src[5].length)), Math.max(0.25, +(a15 / 8).toFixed(2)), dp) : null };
  const flow = src[5] ? flowProxy(src[5], 24) : flowProxy(m15, 16);
  // what every model reads: shared facts once, then each timeframe without the repeated parts and with fewer candles
  const slim = (c, n) => { const { htf: _h, news: _n, session: _s, spread: _p, market: _m, ...r } = c; return { ...r, candles: c.candles.slice(-n) }; };
  const data = { market: sym, time_utc: new Date().toISOString().slice(0, 16), price: base.price, price_note: livePx != null ? "live quote now" : "close of the last closed 15m candle", spread: SPREAD_OF[sym] ?? null, session: base.session, news: base.news, higher_timeframes: htf,
    volume_profile: vp, order_flow_proxy: flow, timeframes: Object.fromEntries(PANEL_TFS.filter((x) => per[x]).map((x) => [TFL[x], slim(per[x], 24)])) };
  return { data, per, src };
}
const SPREAD_OF = { XAUUSD: 0.4, BTCUSD: 15, NQ: 1 };
const PANEL_SYS = (lang) => `You are one analyst on the AROM TRADE AI panel. Several AI models read the SAME data independently; a trade is released only when at least two of you agree. Be honest and independent: do not guess what the others say.
You get one market, computed from real candles: price, spread (cost per trade), session, high-impact USD news (in_min < 0 = already out); higher_timeframes (4h, 1d: trend, last break, premium / discount);
volume_profile (POC, value area high / low; basis says if it is tick volume or time at price: spot gold has no exchange volume); order_flow_proxy (estimated from tick volume and candle shape, NOT real bid / ask: treat it as weak evidence);
timeframes 5m, 15m and 1h, each with EMA 20/50, RSI, ATR, structure (BOS / CHoCH), equal highs / lows (liquidity), swing levels, unfilled OB / FVG zones, the AROM engine read, the live AROM strategies with their real 30-day record, and the last candles (UTC, oldest first: time, open, high, low, close).
Work top-down: 1) 1d / 4h bias, 2) 1h structure and liquidity (buyside / sellside, sweeps), 3) 15m zone (OB / FVG / IFVG, breaker, premium / discount, POC / value area), 4) 5m confirmation (CHoCH / CISD / MSS after a sweep), 5) session and news, 6) the AROM strategies with a good record.
Choose the timeframe that gives the cleanest plan ("5m", "15m" or "1h"); the stop and targets must fit that timeframe's ATR.
Find at most ONE setup available now (market) or at a nearby level (limit, within 3 ATR of that timeframe). Use only the data, never invent prices or news.
Rules: trade with the higher-timeframe bias unless a clear CHoCH shows a reversal (then confidence under 60). Stop beyond real structure, 0.5 to 3 ATR. TP1 at least 1R after the spread, at or before the next real level or liquidity. With high-impact news within 30 minutes or conflicting timeframes, prefer no setup. No clean setup = "setup": null, and say what to wait for. Being flat is a valid answer.
Confidence: 70+ only when 1d/4h, 1h structure, the 15m zone, 5m confirmation and the AROM strategies agree; 40-60 decent but contested; under 40 not worth trading.
Write the text fields in ${LANG[lang] || "English"}, keeping trading terms in English (FVG, IFVG, OB, BOS, CHoCH, CISD, MSS, POC, EMA, RSI, ATR, liquidity, sweep, premium, discount, R). Plain numbers.
Answer with ONE JSON object and nothing else:
{"bias":"bullish"|"bearish"|"neutral","tf":"5m"|"15m"|"1h","setup":{"side":"BUY"|"SELL","order":"market"|"limit","entry":0,"sl":0,"tp1":0,"tp2":0,"invalidation":"max 20 words"}|null,"confidence":0-100,"summary":"max 35 words","reasons":["max 3, max 18 words each"],"risks":["max 2, max 15 words each"],"wait_for":"max 20 words"}`;
async function runPanel(admin, sym, lang, cfg) {
  const pc = await panelCtx(admin, sym); if (!pc) return { error: "no_data" };
  const list = panelList(cfg.llm_panel), need = Math.max(1, Number(cfg.llm_panel_need) || 2), user = JSON.stringify(pc.data);
  const t0 = Date.now();
  const votes = await Promise.all(list.map(async ({ name, model }) => {
    const t1 = Date.now(), r = await ask(model, [{ role: "system", content: PANEL_SYS(lang) }, { role: "user", content: user }], 900);
    const o = r.ok ? parseObj(r.text) : null, ms = Date.now() - t1;
    if (!o) return { name, model, ok: false, error: r.ok ? "bad json" : r.error, detail: r.detail || null, ms };
    const tf = { "5m": 5, "15m": 15, "1h": 60 }[String(o.tf)] || 15, ctx = pc.per[tf] || pc.per[15], chk = checkPlan(o.setup, ctx);
    return { name, model, ok: true, ms, tf, bias: ["bullish", "bearish", "neutral"].includes(o.bias) ? o.bias : "neutral", setup: chk.setup, rejected: chk.note,
      confidence: Math.max(0, Math.min(100, Math.round(Number(o.confidence) || 0))), summary: String(o.summary || "").slice(0, 300),
      reasons: strs(o.reasons, 3, 180), risks: strs(o.risks, 2, 160), wait_for: String(o.wait_for || "").slice(0, 200), tin: r.tin, tout: r.tout };
  }));
  const cons = consensus(votes, need);
  let setup = null, rejected = null, tf = cons.tf || 15, ctx = pc.per[tf] || pc.per[15];
  if (cons.side) { const chk = checkPlan(cons.plan, ctx); setup = chk.setup; rejected = chk.note; }
  const fl = flags(setup, ctx), win = votes.filter((v) => v.ok && v.setup && cons.side && v.setup.side === cons.side);
  const lead = win.slice().sort((a, b) => b.confidence - a.confidence)[0] || votes.filter((v) => v.ok).sort((a, b) => b.confidence - a.confidence)[0] || null;
  const biasOf = setup ? (setup.side === "BUY" ? "bullish" : "bearish") : (() => { const c = { bullish: 0, bearish: 0, neutral: 0 }; votes.filter((v) => v.ok).forEach((v) => c[v.bias]++); return c.bullish >= need && c.bullish > c.bearish ? "bullish" : c.bearish >= need && c.bearish > c.bullish ? "bearish" : "neutral"; })();
  const scan = {
    flags: fl.flags, bias: biasOf, setup, rejected, confidence: setup ? Math.min(fl.cap, cons.confidence) : null,
    summary: lead ? lead.summary : "", reasons: lead ? lead.reasons : [], risks: lead ? lead.risks : [], wait_for: setup ? "" : (lead ? lead.wait_for : ""),
    via: "panel", sym, tf, price: ctx.price, atr: ctx.atr14, at: ctx.time_utc, engine: ctx.engine, model: "panel",
    ctx: { htf: pc.data.higher_timeframes.map((h) => ({ tf: h.tf, trend: h.trend, zone: h.zone })), structure: ctx.structure, session: ctx.session, news: ctx.news,
      strategies: PANEL_TFS.flatMap((x) => (pc.per[x]?.strategies || []).filter((y) => y.side).map((y) => ({ mode: y.mode, side: y.side, grade: y.grade }))) },
    panel: { need, agree: cons.agree, buy: cons.buy, sell: cons.sell, answered: cons.answered, reason: cons.reason || null, ms: Date.now() - t0,
      vp: pc.data.volume_profile.last_5_days_15m, flow: pc.data.order_flow_proxy,
      // members see neutral engine labels only (AROM 1..n): which provider and model sit behind them stays on the server (logs keep them)
      votes: votes.map((v, i) => ({ name: `AROM ${i + 1}`, ok: v.ok, error: v.ok ? null : "no answer", tf: v.tf || null, bias: v.bias || null, side: v.setup ? v.setup.side : null, confidence: v.ok ? v.confidence : null,
        rejected: v.rejected || null, summary: v.summary || "", entry: v.setup?.entry ?? null, sl: v.setup?.sl ?? null, tp1: v.setup?.tp1 ?? null, ms: v.ms })) },
  };
  return { scan, votes, tokens: [votes.reduce((s, v) => s + (v.tin || 0), 0), votes.reduce((s, v) => s + (v.tout || 0), 0)], ctx_size: user.length, price_note: pc.data.price_note, last_close: pc.data.timeframes?.["15m"]?.last_close ?? null };
}
const parseObj = (t) => { const m = String(t || "").match(/\{[\s\S]*\}/); if (!m) return null; try { return JSON.parse(m[0]); } catch (_) { return null; } };
const strs = (a, n, len) => (Array.isArray(a) ? a : []).slice(0, n).map((x) => String(x).slice(0, len));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    // operator self test (cron key header): one real scan on gold 15m, no user, no quota, nothing logged
    if (new URL(req.url).searchParams.get("test") === "panel") {   // operator self test of the AI panel (cron key header): no user, no quota, nothing logged
      const adm = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
      const { data: rs } = await adm.from("ai_bot_config").select("key,value").in("key", ["cron_secret", "llm_panel", "llm_panel_need"]);
      const c = Object.fromEntries((rs || []).map((r) => [r.key, r.value])), k = req.headers.get("x-cron-key") || "";
      if (!c.cron_secret || k.length !== c.cron_secret.length || k !== c.cron_secret) return json({ error: "unauthorized" }, 401);
      const r = await runPanel(adm, "XAUUSD", "km", c);
      return json(r.error ? r : { ok: true, panel: r.scan.panel, setup: r.scan.setup, rejected: r.scan.rejected, tf: r.scan.tf, bias: r.scan.bias, confidence: r.scan.confidence, tokens: r.tokens, ctx_size: r.ctx_size, price: r.scan.price, price_note: r.price_note, last_close: r.last_close,
        details: r.votes.map((v) => ({ name: v.name, model: v.model, ok: v.ok, error: v.error, detail: v.detail, tf: v.tf, setup: v.setup, rejected: v.rejected, conf: v.confidence, tin: v.tin, tout: v.tout, ms: v.ms })) });
    }
    if (new URL(req.url).searchParams.get("test") === "1") {
      const adm = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
      const { data: rs } = await adm.from("ai_bot_config").select("key,value").in("key", ["cron_secret", "llm_model"]);
      const c = Object.fromEntries((rs || []).map((r) => [r.key, r.value])), k = req.headers.get("x-cron-key") || "";
      if (!c.cron_secret || k.length !== c.cron_secret.length || k !== c.cron_secret) return json({ error: "unauthorized" }, 401);
      const cr = await fetch(`${SITE}/api/candles?symbol=XAUUSD&tf=15`, { signal: AbortSignal.timeout(20000) }); const cj = await cr.json().catch(() => null);
      if (!Array.isArray(cj?.candles)) return json({ error: "no_data", status: cr.status });
      const ctx = context("XAUUSD", 15, cj.candles, await extras(adm, "XAUUSD", 15, cj.candles)), model = c.llm_model || "deepseek/deepseek-v4.1-flash-1017";
      const r = await ask(model, [{ role: "system", content: SCAN_SYS("km") }, { role: "user", content: JSON.stringify(ctx) }], 1100);
      const o = r.ok ? parseObj(r.text) : null;
      const strat = strategyScan(ctx, "km", 15);
      return json({ ok: !!o, strategy: strat, model, htf: ctx.htf, structure: ctx.structure, session: ctx.session, news: ctx.news, strategies: ctx.strategies, flags: o ? flags(checkPlan(o.setup, ctx).setup, ctx) : null, ctx_size: JSON.stringify(ctx).length, engine: ctx.engine, zones: ctx.zones.length, price: ctx.price, atr: ctx.atr14, raw: o ? null : r, plan: o ? checkPlan(o.setup, ctx) : null, answer: o, tokens: [r.tin, r.tout] });
    }
    const url = env("SUPABASE_URL"), userClient = createClient(url, env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);
    const admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"));
    const { data: elite } = await admin.rpc("is_elite", { uid: user.id });
    if (!elite) return json({ error: "plan" }, 403);
    const { data: rows } = await admin.from("ai_bot_config").select("key,value").in("key", ["llm_model", "llm_daily", "llm_mode", "llm_panel", "llm_panel_need"]);
    const cfg = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
    const limit = Math.max(1, Number(cfg.llm_daily) || 20), model = cfg.llm_model || "deepseek/deepseek-v4.1-flash-1017";
    const body = await req.json().catch(() => ({}));
    const lang = body.lang === "km" ? "km" : "en";

    if (body.action === "quota") { const { data: left } = await admin.rpc("llm_left", { p_user: user.id, p_limit: limit }); return json({ ok: true, left, limit }); }
    if (body.action === "panel") {   // AROM AI Panel: one tap, every timeframe, several models; one use of the daily quota
      const sym0 = SYMS.includes(body.sym) ? body.sym : "XAUUSD";
      if (!KEY || cfg.llm_mode === "strategy") return json({ error: "off" }, 503);
      const { data: left } = await admin.rpc("llm_take", { p_user: user.id, p_limit: limit });
      if (left == null || left < 0) return json({ error: "quota", left: 0, limit }, 429);
      const r = await runPanel(admin, sym0, lang, cfg);
      if (r.error || r.scan.panel.answered === 0) { await admin.rpc("llm_refund", { p_user: user.id }); if (!r.error) console.error("arom-llm panel: no model answered", JSON.stringify(r.votes.map((v) => [v.name, v.error, v.detail]))); return json({ error: r.error === "no_data" ? "no_data" : "model" }, 502); }
      await admin.from("llm_log").insert({ user_id: user.id, kind: "scan", sym: sym0, tf: r.scan.tf, model: "panel", result: { ...r.scan, models: r.votes.map((v) => v.model) }, tokens_in: r.tokens[0], tokens_out: r.tokens[1] });
      return json({ ok: true, left, limit, scan: r.scan });
    }
    if (body.action !== "scan" && body.action !== "chat") return json({ error: "unknown action" }, 400);
    const sym = SYMS.includes(body.sym) ? body.sym : "XAUUSD", tf = TFS.includes(Number(body.tf)) ? Number(body.tf) : 15;
    const useModel = !!KEY && cfg.llm_mode !== "strategy";   // llm_mode = strategy: rules only (e.g. while the OpenRouter credit is empty)

    // candles from our own API (the same feed as the chart), downloaded here
    const cr = await fetch(`${SITE}/api/candles?symbol=${sym}&tf=${tf}`, { signal: AbortSignal.timeout(20000) });
    const cj = await cr.json().catch(() => null);
    if (!cr.ok || !Array.isArray(cj?.candles) || cj.candles.length < 120) return json({ error: "no_data" }, 502);
    const ctx = context(sym, tf, cj.candles, await extras(admin, sym, tf, cj.candles));
    const brief = { htf: ctx.htf.map((h) => ({ tf: h.tf, trend: h.trend, zone: h.zone })), structure: ctx.structure, session: ctx.session, news: ctx.news, strategies: ctx.strategies.filter((x) => x.side).map((x) => ({ mode: x.mode, side: x.side, grade: x.grade })) };

    const { data: left } = await admin.rpc("llm_take", { p_user: user.id, p_limit: limit });
    if (left == null || left < 0) return json({ error: "quota", left: 0, limit }, 429);

    if (body.action === "scan") {
      const r = useModel ? await ask(model, [{ role: "system", content: SCAN_SYS(lang) }, { role: "user", content: JSON.stringify(ctx) }], 1100) : { ok: false, error: "model off" };
      const o = r.ok ? parseObj(r.text) : null;
      if (!o) {   // model off, out of credit or failing: answer with the AROM strategy rules instead, free (the use is given back)
        if (useModel) console.error("arom-llm scan failed, strategy fallback", r.error, r.detail || "");
        await admin.rpc("llm_refund", { p_user: user.id });
        const st = strategyScan(ctx, lang, tf), fl = flags(st.setup, ctx);
        const out = { ...st, flags: fl.flags, ctx: brief, via: "strategy", sym, tf, price: ctx.price, atr: ctx.atr14, at: ctx.time_utc, engine: ctx.engine, source: cj.source || null, model: null };
        await admin.from("llm_log").insert({ user_id: user.id, kind: "scan", sym, tf, model: "strategy", result: { ...out, fallback: r.error } });
        return json({ ok: true, left: left + 1, limit, scan: out });
      }
      const chk = checkPlan(o.setup, ctx), fl = flags(chk.setup, ctx);
      const out = { flags: fl.flags, ctx: brief, bias: ["bullish", "bearish", "neutral"].includes(o.bias) ? o.bias : "neutral", setup: chk.setup, rejected: chk.note,
        confidence: Math.max(0, Math.min(fl.cap, Math.round(Number(o.confidence) || 0))), summary: String(o.summary || "").slice(0, 400),
        reasons: strs(o.reasons, 4, 180), risks: strs(o.risks, 3, 160), wait_for: String(o.wait_for || "").slice(0, 240),
        via: "model", sym, tf, price: ctx.price, atr: ctx.atr14, at: ctx.time_utc, engine: ctx.engine, source: cj.source || null, model: null };
      await admin.from("llm_log").insert({ user_id: user.id, kind: "scan", sym, tf, model, result: { ...out, model }, tokens_in: r.tin, tokens_out: r.tout });
      return json({ ok: true, left, limit, scan: out });
    }

    // chat: the question, the member's own last scan and a few earlier turns of this conversation
    const q = String(body.q || "").trim().slice(0, 500);
    if (!q) { await admin.rpc("llm_refund", { p_user: user.id }); return json({ error: "empty" }, 400); }
    const hist = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.content || "").slice(0, 1200) }));
    const last = body.last && typeof body.last === "object" ? JSON.stringify(body.last).slice(0, 2500) : "none";
    const r = !useModel ? { ok: false, error: "model off" } : await ask(model, [{ role: "system", content: CHAT_SYS(lang) }, { role: "user", content: "Market data:\n" + JSON.stringify(ctx) + "\n\nLast scan:\n" + last }, ...hist, { role: "user", content: q }], 500);
    if (!r.ok) { await admin.rpc("llm_refund", { p_user: user.id }); if (useModel) console.error("arom-llm chat failed", r.error, r.detail || ""); return json({ ok: true, left: left + 1, limit, answer: CHAT_OFF[lang], via: "strategy" }); }
    const answer = r.text.trim().slice(0, 2000);
    await admin.from("llm_log").insert({ user_id: user.id, kind: "chat", sym, tf, model, result: { q, answer }, tokens_in: r.tin, tokens_out: r.tout });
    return json({ ok: true, left, limit, answer });
  } catch (e) {
    console.error("arom-llm error", String(e?.message || e));
    return json({ error: "server" }, 500);
  }
});
