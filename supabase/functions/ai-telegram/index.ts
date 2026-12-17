// @ts-nocheck
// Supabase Edge Function: ai-telegram
// Every minute (pg_cron) → runs the AROM A+ engine (Scalping v3 M1 · Intraday M15 · Swing H1) on the latest closed candles →
// posts new A+ signals to the Telegram channel and replies with TP / SL / expiry follow-ups.
// Secrets: TELEGRAM_BOT_TOKEN (Edge Function secret). Chat id + cron key live in public.ai_bot_config (service-role only).
import AiEng from "./engine.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { signalCard, resultCard, readyCard, itemsFromLines } from "./card.ts";

const SITE = (Deno.env.get("SITE_URL") || "https://aromx.trade").replace(/\/$/, "");   // SITE_URL (Edge Function secret) overrides this; default is the production domain
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ict = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", hour: "2-digit", minute: "2-digit", hour12: false });
const DP = { XAGUSD: 3, EURUSD: 5, GBPUSD: 5, USDJPY: 3, NQ: 2, OIL: 2 };
const NAME = { BTCUSD: "Bitcoin", XAUUSD: "Gold", XAGUSD: "Silver", EURUSD: "Euro", GBPUSD: "Pound", USDJPY: "Yen", NQ: "Nasdaq 100", OIL: "WTI Oil" };
const fx = (v, sym) => Number(v).toFixed(DP[sym] ?? 2);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TRIG = { engulf: "Engulfing", pin: "Pin bar", momentum: "Momentum close", reclaim: "Close back at the level", thrust: "Close thrust" };
const PUSH = Deno.env.get("SUPABASE_URL") + "/functions/v1/push-send";
const plain = (h) => String(h).replace(/<[^>]+>/g, "");
async function push(cfg, m) { try { await fetch(PUSH, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cfg.cron_secret }, body: JSON.stringify(m) }); } catch (_) { /* push is best-effort */ } }
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

async function config() {
  const { data, error } = await db.from("ai_bot_config").select("key,value");
  if (error) throw new Error("config: " + error.message);
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
// ---- image cards: SVG (card.ts) -> PNG (resvg wasm + Inter fonts, fetched once per warm instance) -> Telegram sendPhoto ----
const RESVG = "2.6.2", INTER = "0.2.3";
const CDNS = [(p) => `https://cdn.jsdelivr.net/npm/${p}`, (p) => `https://unpkg.com/${p}`];
async function asset(path) {
  for (const mk of CDNS) { try { const r = await fetch(mk(path)); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (_) { /* try the next CDN */ } }
  throw new Error("asset unavailable: " + path);
}
let rendererP = null;
function loadRenderer() {
  return rendererP ??= (async () => {
    const { initWasm, Resvg } = await import("npm:@resvg/resvg-wasm@2.6.2");
    const [wasm, ...fonts] = await Promise.all([asset(`@resvg/resvg-wasm@${RESVG}/index_bg.wasm`),
      ...["400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"].map((w) => asset(`@expo-google-fonts/inter@${INTER}/Inter_${w}.ttf`))]);
    await initWasm(wasm);
    return (svg) => new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: "Inter", loadSystemFonts: false }, fitTo: { mode: "width", value: 1080 } }).render().asPng();
  })().catch((e) => { rendererP = null; throw e; });
}
/** tg(text, replyTo, card?)  card = { svg, caption? }. With a card it posts a picture; if anything about the picture fails it posts the plain text instead, so an alert is never lost. */
function tgSender(token, chat, cardsOn = true) {
  const api = (m) => `https://api.telegram.org/bot${token}/${m}`;
  const reply = (replyTo) => (replyTo ? { message_id: Number(replyTo), allow_sending_without_reply: true } : null);
  const sendText = async (text, replyTo) => {
    const r = await fetch(api("sendMessage"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true, ...(replyTo ? { reply_parameters: reply(replyTo) } : {}) }),
    });
    const j = await r.json();
    if (!j.ok) throw new Error("telegram: " + (j.description || r.status));
    return j.result.message_id;
  };
  const send = async (text, replyTo, card) => {
    if (card && cardsOn) {
      try {
        const png = (await loadRenderer())(card.svg);
        let cap = card.caption ?? text, pm = "HTML";
        if (cap.length > 1000) { cap = plain(cap).slice(0, 990) + "…"; pm = ""; }
        const f = new FormData();
        f.set("chat_id", String(chat)); f.set("photo", new Blob([png], { type: "image/png" }), "alert.png"); f.set("caption", cap);
        if (pm) f.set("parse_mode", pm);
        if (replyTo) f.set("reply_parameters", JSON.stringify(reply(replyTo)));
        const r = await fetch(api("sendPhoto"), { method: "POST", body: f }), j = await r.json();
        if (!j.ok) throw new Error("telegram photo: " + (j.description || r.status));
        send.last = "photo"; return j.result.message_id;
      } catch (e) { console.error("card failed, sending text instead:", String((e && e.message) || e)); send.fail = String((e && e.message) || e); }
    }
    send.last = "text"; return sendText(text, replyTo);
  };
  return send;
}
// Order-flow shadow log (no effect on posting): taker-buy share of the signal candle on Binance, signed by the signal side.
// bd = (2·takerBuy − volume) / volume, from −1 (all sells) to +1 (all buys); side_bd > 0 means the candle's flow agreed with the signal.
// Backtest on PAXG M1 (Jun–Dec 2026) hinted at a small, unstable edge, so it is only recorded for now. Any failure returns null.
const OF_BN: Record<string, string> = { XAUUSD: "XAUTUSDT", BTCUSD: "BTCUSDT" }, OF_IV: Record<number, string> = { 60: "1m", 300: "5m", 900: "15m", 3600: "1h" };
async function orderFlow(sym: string, step: number, openT: number, side: string) {
  try {
    const bn = OF_BN[sym], iv = OF_IV[step]; if (!bn || !iv) return null;
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${bn}&interval=${iv}&startTime=${openT * 1000}&limit=1`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const k = (await r.json())[0]; if (!k || Math.floor(k[0] / 1000) !== openT) return null;
    const v = +k[5], tb = +k[9]; if (!(v > 0)) return null;
    const bd = (2 * tb - v) / v;
    return { bd: +bd.toFixed(3), side_bd: +((side === "BUY" ? 1 : -1) * bd).toFixed(3), vol: +v.toFixed(4), src: "binance " + bn + " " + iv };
  } catch (_) { return null; }
}
async function candles(sym, M) {
  const r = await fetch(`${SITE}/api/candles?symbol=${sym}&tf=${M.base / 60}`, { headers: { "User-Agent": "arom-ai-telegram" } });
  const j = await r.json();
  if (!r.ok || !Array.isArray(j.candles)) throw new Error("candles: " + (j.error || r.status));
  return j;
}
async function newsFn() {
  try {
    const r = await fetch(`${SITE}/api/news?week=this`);
    if (!r.ok) return () => null;
    const ev = (await r.json()).filter((e) => String(e.impact) === "High").map((e) => Date.parse(e.date)).filter(isFinite);
    return (tSec) => !ev.some((ms) => Math.abs(ms - tSec * 1000) <= 30 * 60000);
  } catch (_) { return () => null; }
}
// Entry Timer checklist lines (same rules as Trade Finder → Time the trade on the website)
const MLABEL = { scalp: "SCALPING", intraday: "INTRADAY", swing: "SWING", sweep: "SWEEP (experimental)", btcx: "BTC SCALPING · BETA",
  intraday_brt: "INTRADAY BREAKOUT RETEST", intraday_lsr: "INTRADAY SWEEP", intraday_srb: "INTRADAY SESSION BREAKOUT", intraday_lbo: "INTRADAY LONDON BREAKOUT", intraday_ictc: "INTRADAY SNR + ICT COMBO", swing_pdb: "SWING PREV-DAY BREAKOUT", swing_don: "SWING TREND BREAKOUT", swing_brt: "SWING BREAKOUT RETEST · BETA", swing_lsr: "SWING SWEEP",
  intraday_msnr: "INTRADAY MSNR", intraday_qm: "INTRADAY QM", swing_msnr: "SWING MSNR", swing_qm: "SWING QM",
  intraday_pat: "INTRADAY CHART PATTERN", swing_pat: "SWING CHART PATTERN", intraday_smc: "INTRADAY SMC", swing_smc: "SWING SMC",
  intraday_v2: "INTRADAY V2 · BETA", swing_v2: "SWING V2 · BETA", swing_v2h: "SWING V2 · H4 SMC",
  m5: "M5 SCALPING", intraday_judas: "INTRADAY JUDAS SWING", intraday_sb: "INTRADAY SILVER BULLET", intraday_mss: "INTRADAY MSS + OTE" };   // modes missing here were posted as "A+ undefined"
// customers see one INTRADAY and one SWING family with the setup after it: "INTRADAY · LONDON BREAKOUT"
for (const k of Object.keys(MLABEL)) MLABEL[k] = MLABEL[k].replace(/^(INTRADAY|SWING) (?!·)/, "$1 · ");
const pl = (n, u) => n + " " + u + (n === 1 ? "" : "s");
const dur = (sec) => sec >= 86400 ? pl(Math.round(sec / 86400), "day") : sec >= 3600 ? pl(Math.round(sec / 3600), "hour") : Math.round(sec / 60) + " min";
function timerLines(ev, buy, s, M) {
  const c = Object.fromEntries(ev.checks.map((x) => [x.key, x]));
  const ok = (k) => (c[k] && c[k].pass ? "✅" : "▫️");
  if (M.setup) return [
    `${ok("bias")} ${M.hName}${M.daily ? " + Daily" : ""} trend ${buy ? "up" : "down"}`,
    `${ok("setup")} ${({ brt: "Breakout of a swing level, retest held", lsr: "Liquidity sweep, closed back inside", srb: "Asia range breakout", msnr: "First touch of a fresh MSNR level", qm: "Quasimodo level retest", pat: "Chart pattern breakout",
      smc: "Return into an order block / FVG, closed back out", ictc: "H1 liquidity sweep + shift, entry in an M15 FVG", pdb: "H1 close through the previous day's high / low", don: "H4 close beyond the last 30 H4 candles, with the daily trend",
      judas: "Asia range false move, closed back inside", sb: "Silver Bullet: sweep + fair value gap", mss: "Liquidity sweep + structure shift, OTE entry" })[M.setup] || M.setup}`,
    `${ok("session")} ${M.session ? "London / NY session" : "Weekday session"}`,
    `${ok("news")} No high-impact news ±30 min`,
    `${ok("risk")} Stop size ${c.risk && c.risk.val != null ? c.risk.val + "× ATR" : "OK"}`,
    `⚠️ BETA strategy: risk 0.5% per trade`,
  ];
  if (M.sweep) return [
    `${ok("sweep")} Liquidity sweep of a recent M1 swing ${buy ? "low" : "high"}, closed back inside`,
    `${ok("risk")} Stop beyond the sweep extreme`,
    `${ok("news")} No high-impact news ±30 min`,
    `⚠️ Experimental: BTCUSD only, edge not yet proven. Risk small.`,
  ];
  return [
    `${ok("bias")} ${M.hName}${M.daily ? " + Daily" : ""} trend ${buy ? "up" : "down"}`,
    `${ok("align")} ${M.eName} EMA20/50 aligned`,
    M.v3 ? `${ok("pullback")} Pullback into a key level${c.pullback && c.pullback.val ? " (" + ({ SR: "S/R zone", trendline: "trendline", retest: "breakout retest" })[c.pullback.val] + ")" : ""}` : `${ok("pullback")} Pullback into EMA zone`,
    `${ok("trigger")} Trigger: ${esc(TRIG[s?.trigger] || (c.trigger && c.trigger.val) || "waiting")}`,
    `${ok("session")} ${M.v3 ? "Market open (all sessions)" : M.session ? "London / NY session" : "Weekday session"}`,
    `${ok("news")} No high-impact news ±30 min`,
    `${ok("risk")} Stop ${M.v3 ? "beyond the zone, " : "size "}${c.risk && c.risk.val != null ? c.risk.val + (M.v3 ? "× M5 ATR" : "× ATR") : "OK"}`,
    ...(M.v3 ? [`${ok("room")} Room to next zone ≥ 2R`, `🔗 Confluence: ${["sr", "tline", "retest"].filter((k) => c[k] && c[k].pass).map((k) => ({ sr: "S/R zone", tline: "trendline", retest: "breakout + retest" })[k]).join(" + ") || "—"}`] : []),
  ];
}
// one-target modes (rr like [2, 2, 2]): TP1 = TP2 = TP3, so the messages show a single target that closes the whole trade
const single = (M) => !!(M.rr && M.rr.length && M.rr.every((x) => x === M.rr[0]));
function signalText(sym, s, ev, src, M) {
  // short channel format (owner's template): pair, strategy, side + entry, SL, targets. Full checklist stays on the website.
  const buy = s.side === "BUY", rr = M.rr, beta = !!M.shadow, label = String(MLABEL[M.key] || M.key).replace(/ · BETA$/, "");
  return [
    `${buy ? "🟢" : "🔴"} <b>NEW ${sym} SIGNAL</b> ${buy ? "📈" : "📉"}`,
    `${sym} · ${label} (${M.eName})`,
    `${buy ? "⤴️" : "⤵️"} <b>${s.side} ${fx(s.entry, sym)}</b>`, "",
    `🛑 SL : <code>${fx(s.sl, sym)}</code>`, "",
    ...(single(M) ? [`🎯 TP : <code>${fx(s.tp1, sym)}</code>  (${rr[0]}R, close all)`] : [
      `🎯 TP 1: <code>${fx(s.tp1, sym)}</code>`,
      `🎯 TP 2: <code>${fx(s.tp2, sym)}</code>`,
      ...(s.tp3 ? [`🎯 TP 3: <code>${fx(s.tp3, sym)}</code>`] : [])]), "",
    `<i>${beta ? "⚠️ BETA · risk 0.5% · " : ""}Entry valid until ${hm.format(new Date(s.validUntil * 1000))} ICT · Not financial advice</i>`,
  ].join("\n");
}
// "Get ready" heads-up: every core rule passes except the trigger candle
function readyText(sym, ev, last, M) {
  const buy = ev.side === "BUY";
  return [
    `⏳ <b>GET READY · ${sym} ${ev.side}</b>  <i>(${esc(NAME[sym] || sym)} · ${MLABEL[M.key]} ${M.eName})</i>`, "",
    `⏱ <b>ENTRY TIMER — WAITING FOR TRIGGER</b>`,
    ...timerLines(ev, buy, null, M),
    `Price <code>${fx(last.c, sym)}</code> is in the pullback zone. ${M.v3 ? "" : ""}Wait for ${M.v3 ? `a ${M.eName} close back at the level or a close beyond the last three closes` : `a ${buy ? "bullish" : "bearish"} engulfing, pin bar or momentum close on ${M.eName}`}, then the A+ signal posts here.`,
    `<i>Not an entry yet, don't front-run the trigger.</i>`,
  ].join("\n");
}
// ---- card data (same facts as the text messages) ----
const SITE_SHORT = SITE.replace(/^https?:\/\//, "") + "/analysis";
const sideDot = (side) => (side === "BUY" ? "🟢" : "🔴");
function signalCardOf(sym, s, ev, src, M, test = false) {
  const buy = s.side === "BUY", n = ev.checks.filter((c) => c.pass).length;
  const caption = [`${sideDot(s.side)} <b>${s.side} · ${sym}</b> — A+ ${MLABEL[M.key]}${test ? "  <i>(sample card, not a signal)</i>" : ""}`,
    `Entry <code>${fx(s.entry, sym)}</code> · SL <code>${fx(s.sl, sym)}</code>`,
    single(M) ? `TP <code>${fx(s.tp1, sym)}</code> (${M.rr[0]}R, close all)` : `TP1 <code>${fx(s.tp1, sym)}</code> · TP2 <code>${fx(s.tp2, sym)}</code>${s.tp3 ? ` · TP3 <code>${fx(s.tp3, sym)}</code>` : ""}`,
    `⌛ Entry window until <b>${hm.format(new Date(s.validUntil * 1000))}</b> ICT`,
    `<a href="${SITE}/analysis#wfPanel">AROM TRADE · Trade Finder</a>`].join("\n");
  return { caption, svg: signalCard({ test, side: s.side, sym, name: NAME[sym] || sym, mode: MLABEL[M.key], hTf: M.hName + (M.daily ? "+D1" : ""), eTf: M.eName, n, total: ev.checks.length,
    entry: fx(s.entry, sym), sl: fx(s.sl, sym), risk: fx(s.risk, sym), tp1: fx(s.tp1, sym), tp2: fx(s.tp2, sym), tp3: s.tp3 ? fx(s.tp3, sym) : null, rr: M.rr,
    until: hm.format(new Date(s.validUntil * 1000)), items: itemsFromLines(timerLines(ev, buy, s, M)), at: ict.format(new Date(s.t * 1000)),
    timeStop: dur(M.maxBars * M.base), site: SITE_SHORT, disclaimer: `Data: ${src}. Algorithmic analysis, not financial advice. Risk only what you can afford to lose.` }) };
}
function readyCardOf(sym, ev, last, M) {
  const buy = ev.side === "BUY";
  return { caption: `⏳ <b>GET READY · ${sym} ${ev.side}</b> (${esc(NAME[sym] || sym)} · ${MLABEL[M.key]} ${M.eName})\nNot an entry yet, don't front-run the trigger.`,
    svg: readyCard({ side: ev.side, sym, name: NAME[sym] || sym, mode: MLABEL[M.key], eTf: M.eName, items: itemsFromLines(timerLines(ev, buy, null, M)), price: fx(last.c, sym),
      hint: `Wait for ${M.v3 ? `a ${M.eName} close back at the level or a close beyond the last three closes` : `a ${buy ? "bullish" : "bearish"} engulfing, pin bar or momentum close on ${M.eName}`}, then the A+ signal posts here.`, at: ict.format(new Date()), site: SITE_SHORT }) };
}
/** follow-up card, chosen from the follow-up text (TP hit / SL / expired / closed) */
function updCardOf(x, sym, row, mk, M, hits) {
  const t = plain(x), rr = M.rr, d = { side: row.side, sym, name: NAME[sym] || sym, mode: MLABEL[mk], modeFull: "A+ " + MLABEL[mk], entry: fx(row.entry, sym), rr, hits, at: ict.format(new Date()), site: SITE_SHORT };
  const tp = /TP(\d) hit \(\+([\d.]+)R\)/.exec(t);
  if (tp) { const k = +tp[1], fin = /target complete/.test(t); Object.assign(d, { kind: fin ? "win" : "tp", title: `TP${k} HIT`, rText: `+${tp[2]}R`, hits: k, sub: k === 1 ? "Move your stop loss to entry" : fin ? "Target complete" : "Runner stays open" }); }
  else if (/^❌/.test(t)) Object.assign(d, { kind: "sl", title: "STOP LOSS", rText: "−1R", hits: 0, sub: "Trade closed at the stop" });
  else if (/^⏱/.test(t)) Object.assign(d, { kind: "expired", title: "EXPIRED", sub: t.replace(/^⏱\s*Expired\s*—\s*/, "").replace(/^./, (c) => c.toUpperCase()) });
  else Object.assign(d, { kind: "closed", title: "CLOSED", sub: `Price returned to the stop after TP${hits}` });
  return { svg: resultCard(d) };
}
function windowCardOf(sym, row, mk, M, until) {
  return { svg: resultCard({ side: row.side, sym, name: NAME[sym] || sym, mode: MLABEL[mk], modeFull: "A+ " + MLABEL[mk], entry: fx(row.entry, sym), kind: "window", title: "WINDOW CLOSED",
    sub: `Entry window ended ${until} ICT`, note: "In the trade? Keep the plan. Not in? Don't chase, wait for the next setup.", at: ict.format(new Date()), site: SITE_SHORT }) };
}
const UPD = (k, rr) => ({ 1: `✅ <b>TP1 hit</b> (+${rr[0]}R) — move SL to entry`, 2: rr.length < 3 ? `🏆 <b>TP2 hit</b> (+${rr[1]}R) — target complete` : `✅✅ <b>TP2 hit</b> (+${rr[1]}R)`, 3: `🏆 <b>TP3 hit</b> (+${rr[2]}R) — target complete` })[k];
const UPDATE = { 1: "✅ <b>TP1 hit</b> (+1R) — move SL to entry", 2: "✅✅ <b>TP2 hit</b> (+2R)", 3: "🏆 <b>TP3 hit</b> (+3R) — target complete" };

Deno.serve(async (req) => {
  const url = new URL(req.url);
  let cfg;
  try { cfg = await config(); } catch (e) { return json({ error: String(e.message || e) }, 500); }
  if (!cfg.cron_secret || (req.headers.get("x-cron-key") || url.searchParams.get("key")) !== cfg.cron_secret) return json({ error: "unauthorized" }, 401);
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  if (!token || !cfg.chat_id) return json({ error: "missing TELEGRAM_BOT_TOKEN secret or chat_id config" }, 500);
  const tg = tgSender(token, cfg.chat_id, cfg.cards !== "off");   // ai_bot_config cards = off → plain text only

  if (url.searchParams.get("test") === "card") {   // posts ONE clearly-labelled sample card so you can see the new design in the channel
    try {
      const sym = "BTCUSD", M = AiEng.MODES.scalp, t = Math.floor(Date.now() / 1000);
      const ev = { checks: [{ key: "bias", pass: true }, { key: "align", pass: true }, { key: "pullback", pass: true, val: "SR" }, { key: "trigger", pass: true, val: "engulf" }, { key: "session", pass: true }, { key: "news", pass: true }, { key: "risk", pass: true, val: 0.91 }, { key: "room", pass: true }, { key: "sr", pass: true }, { key: "retest", pass: true }] };
      const s = { side: "SELL", entry: 66461.46, sl: 66602.52, risk: 141.06, tp1: 66320.40, tp2: 66179.35, tp3: 0, t, validUntil: t + 600, trigger: "engulf" };
      const id = await tg("Sample card", null, signalCardOf(sym, s, ev, "sample data", M, true));
      return json({ ok: true, message_id: id, via: tg.last, error: tg.fail || null });
    } catch (e) { return json({ error: String(e.message || e) }, 500); }
  }
  if (url.searchParams.get("test")) {
    try {
      const id = await tg(`🤖 <b>AROM TRADE AI bot connected</b>\nA+ "Time the trade" signals for Gold, Bitcoin and Nasdaq 100 are posted here automatically in 3 strategies: SCALPING (M5→M1), INTRADAY (H1→M15) and SWING (H4+Daily→H1).\n<a href="${SITE}/analysis">Open AI Desk</a>\n<i>Algorithmic analysis, not financial advice.</i>`);
      return json({ ok: true, message_id: id });
    } catch (e) { return json({ error: String(e.message || e) }, 500); }
  }

  const symbols = String(cfg.symbols || "XAUUSD").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  // shadow modes (research, never posted) trade their own symbol list so they never widen what the public modes cover
  const shadowSyms = String(cfg.shadow_symbols || "BTCUSD").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  // shadow_pairs = "XAUUSD:intraday,…": a public mode keeps running on that symbol but only logs (feat.shadow = true), never posts, until switched back on
  const shadowPairs = new Set(String(cfg.shadow_pairs || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
  // publish_pairs = "XAUUSD:swing_brt,…": a shadow research mode posts for that symbol as BETA (feat.beta = true). It pauses itself (logs only)
  // when its posted results reach −8R, or after 30 closed signals with a negative average.
  const publishPairs = new Set(String(cfg.publish_pairs || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
  // skip_pairs = "NQ:intraday_brt,…": that mode does not run at all on that symbol (no signals, no data calls). Open signals still follow up.
  const skipPairs = new Set(String(cfg.skip_pairs || "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean));
  const modes = String(cfg.modes || "scalp,intraday,swing").split(",").map((s) => s.trim()).filter((m) => AiEng.MODES[m]);
  const nowS = Math.floor(Date.now() / 1000), force = url.searchParams.get("all") === "1";
  // cron runs every minute: M1 scalping every run; M5+ modes on the old :01, :06, :11 … cadence, just after their entry candle closes
  const m5slot = (nowS % 300) >= 60 && (nowS % 300) < 120;
  const due = (M) => force || M.base <= 60 || (m5slot && (M.base <= 300 || (nowS % M.base) < 300));
  const news = await newsFn();
  const report = [];
  const { data: openAll } = await db.from("ai_signals").select("*").eq("status", "open");
  // side_guard = on: one posted trade per symbol + direction at a time across ALL modes. A new signal in the same direction as a posted
  // signal that is still open is logged only (feat.side_guard = true, no post, no follow-ups). Stops several modes stacking the same move
  // (12-month gold backtest of the published set: max drawdown 20R -> 8R, PF 1.50 -> 1.42, about half the signals).
  // side_guard_max = how many posted trades per symbol + direction may be open at once (default 1). 6-month gold backtest of the
  // 7-mode set: no guard n 510, max DD -18R · max 2 n 364, +0.23R/trade, max DD -10R · max 1 n 214, max DD -14R.
  const sideGuard = cfg.side_guard === "on", sideMax = Math.max(1, Math.floor(Number(cfg.side_guard_max) || 1));
  const postedOpen = new Map((openAll || []).filter((r) => r.tg_message_id).map((r) => [r.id, r.symbol + ":" + r.side]));
  // one candle download per symbol + timeframe per run: several modes share the same entry timeframe (protects the data provider quota)
  const cc = new Map(); const getCandles = (sym, M) => { const k = sym + "|" + M.base; if (!cc.has(k)) cc.set(k, candles(sym, M)); return cc.get(k); };
  for (const sym of new Set([...symbols, ...shadowSyms])) for (const mk of modes) {
    const pk = sym + ":" + mk.toUpperCase(), M = AiEng.MODES[mk], beta = !!M.shadow && publishPairs.has(pk);
    let sh = (!!M.shadow && !beta) || shadowPairs.has(pk), betaOff = false;
    if (!(M.shadow && !M.pub ? shadowSyms : symbols).includes(sym)) continue;   // public modes and pub shadow modes: cfg.symbols · other shadow modes: cfg.shadow_symbols
    if (M.only && !M.only.test(sym)) continue;      // e.g. the sweep mode is BTC only
    const open = (openAll || []).filter((r) => r.symbol === sym && (r.mode || "scalp") === mk);
    if (skipPairs.has(pk) && !open.length) continue;
    if (!due(M) && !open.length) continue;
    const out = { symbol: sym, mode: mk, posted: null, updates: [] };
    try {
      const data = await getCandles(sym, M), m = data.candles, P = AiEng.prep(m, null, mk, sym), n = m.length - 1;
      out.lastCandle = ict.format(new Date((m[n].t + M.base) * 1000));
      // 1) follow-ups on running signals
      let openLeft = open.length;   // modes with one:true take a new signal only when none is running (no stacked near-duplicates)
      for (const row of open) {
        const i = m.findIndex((b) => b.t + M.base === Number(row.t));
        if (i < 0) {
          if (nowS - row.t > M.maxBars * M.base + 86400) { await db.from("ai_signals").update({ status: "closed", result: "unknown" }).eq("id", row.id); openLeft--; }
          continue;
        }
        const sim = AiEng.simulate(m, i, { side: row.side, sl: +row.sl, tp1: +row.tp1, tp2: +row.tp2, tp3: +row.tp3 }, M.maxBars);
        const r = sim.res, hits = r === "open" || r === "sl" || r === "expired" ? 0 : +r.slice(2, 3);
        const closed = !(r === "open" || r.endsWith("+"));
        const msgs = [], tag = `${sym} ${row.side} @ ${fx(row.entry, sym)} · ${MLABEL[mk]}`;
        const quiet = (sh && !row.tg_message_id) || (beta && !row.tg_message_id) || !!(row.feat && row.feat.side_guard);   // never posted (shadow / BETA paused / side guard): no follow-ups. A signal that WAS posted keeps its follow-ups even after its strategy is taken off live
        if (!quiet && !row.window_sent && nowS > Number(row.t) + M.valid && r === "open" && hits === 0) {
          try { await tg(`⌛ <b>Entry window closed</b> (${hm.format(new Date((Number(row.t) + M.valid) * 1000))} ICT)\nIn the trade? Keep the plan. Not in? Don't chase, wait for the next setup.\n${tag}`, row.tg_message_id, windowCardOf(sym, row, mk, M, hm.format(new Date((Number(row.t) + M.valid) * 1000)))); } catch (_) { /* keep going */ }
          await db.from("ai_signals").update({ window_sent: true }).eq("id", row.id);
        }
        if (single(M)) { if (hits > (row.hits || 0)) msgs.push(`🏆 <b>Target hit</b> (+${M.rr[0]}R) — trade complete`); }
        else for (let k = (row.hits || 0) + 1; k <= hits; k++) msgs.push(UPD(k, M.rr));
        if (closed && r === "sl") msgs.push("❌ <b>SL hit</b> (−1R)");
        else if (closed && r === "expired" && M.mktExit && sim.exitPx != null) msgs.push(`⏱ <b>Time exit</b> — close at ${fx(sim.exitPx, sym)} after ${dur(M.maxBars * M.base)}`);
        else if (closed && r === "expired") msgs.push(`⏱ <b>Expired</b> — no TP or SL within ${dur(M.maxBars * M.base)}`);
        else if (closed && hits > 0 && hits < (Number(row.tp3) > 0 ? 3 : 2)) msgs.push(`⏹ <b>Closed</b> — price returned to the stop after TP${hits}`);
        for (const x of (quiet ? [] : msgs)) { try { await tg(`${x}\n${tag}`, row.tg_message_id, updCardOf(x, sym, row, mk, M, hits)); } catch (_) { /* keep going */ }
          await push(cfg, { update: true, key: `upd|${sym}|${mk}|${row.t}|${plain(x).slice(0, 24)}`, symbol: sym, mode: mk, title: `${sym} ${row.side} · ${plain(x).split(" — ")[0]}`, body: tag }); }
        if (msgs.length || closed) {
          // realized R (spread excluded), half off at TP1 then stop at entry: SL -1 · TP1 only +rr1/2 · TP2 (rr1+rr2)/2 · expired 0  (scalping 1R/2R: +0.5 / +1.5)
          const rr = M.rr || [1, 2], mkt = M.mktExit && r === "expired" && sim.exitPx != null && +row.risk > 0 ? +(((sim.exitPx - row.entry) * (row.side === "BUY" ? 1 : -1)) / row.risk).toFixed(2) : null;
          const rR = !closed ? null : r === "sl" ? -1 : mkt != null ? mkt : r === "expired" || r === "unknown" ? 0 : hits >= 2 ? (rr[0] + rr[1]) / 2 : hits === 1 ? rr[0] / 2 : 0;   // mktExit modes: time stop closes at the candle close
          await db.from("ai_signals").update({ hits, status: closed ? "closed" : "open", result: closed ? r : null, r_result: rR, updated_at: new Date().toISOString() }).eq("id", row.id);
          out.updates.push({ t: row.t, result: r }); if (closed) { openLeft--; postedOpen.delete(row.id); }
        }
      }
      if (!due(M)) { report.push(out); continue; }
      // feed guard: always reported in the run output (feed). Set ai_bot_config feed_guard = on to ALSO stop posting NEW M1 signals when the candles look unreliable
      const q = M.base <= 60 ? AiEng.feedQuality(m) : null;
      out.feed = q;
      if (q && !q.ok && cfg.feed_guard === "on") { out.skipped = "feed quality (candle opens do not match previous closes)"; report.push(out); continue; }
      // BETA guard: stop posting (log only) once the posted results of this pair fall to −8R, or average below 0 after 30 closed signals
      if (beta && !sh) {
        const { data: done } = await db.from("ai_signals").select("r_result").eq("symbol", sym).eq("mode", mk).eq("status", "closed").not("tg_message_id", "is", null);
        const rs = (done || []).map((x) => Number(x.r_result) || 0), tot = rs.reduce((a, b) => a + b, 0);
        if (tot <= -8 || (rs.length >= 30 && tot / rs.length < 0)) { betaOff = true; sh = true; out.beta = { paused: true, n: rs.length, total: +tot.toFixed(2) }; }
      }
      // 2) new A+ on the last two closed candles; unique (symbol, mode, t) prevents double posts
      for (const i of [n - 1, n]) {
        const ev = AiEng.evalAt(P, i, news);
        if (!ev.signal) continue;
        const s = ev.signal;
        if (nowS > s.validUntil) continue;
        if (M.one && openLeft > 0) continue;
        // the last 40 candles up to the signal bar, stored with the signal so the AI jury (ai-jury function) judges exactly what the engine saw, whenever it runs
        const ctx = { tf: M.base, bars: m.slice(Math.max(0, i - 39), i + 1).map((b) => [b.t, +(+b.o).toFixed(2), +(+b.h).toFixed(2), +(+b.l).toFixed(2), +(+b.c).toFixed(2)]) };
        const of = await orderFlow(sym, M.base, m[i].t, s.side);   // shadow log only
        const { data: ins, error: e2 } = await db.from("ai_signals").upsert(
          { symbol: sym, mode: mk, t: s.t, side: s.side, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, tp3: s.tp3, risk: s.risk, trigger: s.trigger, source: data.source, feat: { ...(sh && !M.shadow ? { ...(s.feat || {}), shadow: true } : beta && !betaOff ? { ...(s.feat || {}), beta: true } : beta ? { ...(s.feat || {}), beta_paused: true } : s.feat || {}), ctx, ...(of ? { of } : {}) } },
          { onConflict: "symbol,mode,t", ignoreDuplicates: true }).select();
        if (e2) throw new Error(e2.message);
        if (!ins || !ins.length) continue;
        openLeft++;
        if (sh) { out.shadow = { side: s.side, entry: s.entry, t: s.t }; continue; }   // shadow: logged to ai_signals only, never posted
        if (sideGuard && [...postedOpen.values()].filter((v) => v === sym + ":" + s.side).length >= sideMax) {
          await db.from("ai_signals").update({ feat: { ...(ins[0].feat || {}), side_guard: true } }).eq("id", ins[0].id);
          out.guarded = { side: s.side, entry: s.entry, t: s.t, reason: `${sideMax === 1 ? "a posted" : sideMax + " posted"} ${sym} ${s.side} signal${sideMax === 1 ? " is" : "s are"} still open` }; continue;
        }
        const mid = await tg(signalText(sym, s, ev, data.source, M), null, signalCardOf(sym, s, ev, data.source, M));
        await db.from("ai_signals").update({ tg_message_id: mid }).eq("id", ins[0].id);
        postedOpen.set(ins[0].id, sym + ":" + s.side);
        out.posted = { side: s.side, entry: s.entry, t: s.t, via: tg.last };
        await push(cfg, { key: `sig|${sym}|${mk}|${s.t}`, symbol: sym, mode: mk, title: `🟢 A+ ${s.side} · ${sym} · ${MLABEL[mk]}`.replace("🟢", s.side === "BUY" ? "🟢" : "🔴"),
          body: `Entry ${fx(s.entry, sym)} · SL ${fx(s.sl, sym)} · TP1 ${fx(s.tp1, sym)} · window until ${hm.format(new Date(s.validUntil * 1000))} ICT` });
      }
      const last = AiEng.evalAt(P, n, news);
      // 3) "Get ready" when every core rule passes except the trigger (once per symbol + mode per slot)
      if (!sh && !last.signal && last.side && !out.posted) {
        const core = last.checks.filter((c) => c.core), miss = core.filter((c) => !c.pass);
        if (miss.length === 1 && miss[0].key === "trigger") {
          const slot = Math.floor(m[n].t / ({ scalp: 7200, intraday: 14400, swing: 43200 })[mk]);
          const { data: ins } = await db.from("ai_ready").upsert({ symbol: sym, mode: mk, slot, side: last.side }, { onConflict: "symbol,mode,slot", ignoreDuplicates: true }).select();
          if (ins && ins.length) { await tg(readyText(sym, last, m[n], M), null, readyCardOf(sym, last, m[n], M)); out.ready = true; }
        }
      }
      out.grade = last.grade; out.bias = last.side;
    } catch (e) { out.error = String(e.message || e); }
    report.push(out);
  }
  return json({ ok: true, at: new Date().toISOString(), report });
});
