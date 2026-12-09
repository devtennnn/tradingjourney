// @ts-nocheck
// Supabase Edge Function: intel-orchestrator  (AROM INTELLIGENCE · Phase 6; deploy with verify_jwt = false, it checks callers itself)
//   GET ?run=1          (x-cron-key, pg_cron every 5 minutes) one analysis session on the latest stored market snapshot:
//                       6 deterministic agents → market_analyses + agent_runs + agent_findings; the AI reviewer runs only when it is
//                       enabled in ai_agents, a setup candidate exists, news allows trading, and the cooldown / daily caps leave room.
//   GET ?test=review    (x-cron-key) one forced reviewer call on the latest snapshot (still bound by the daily caps), to verify the path.
//   GET ?latest=1       (Ultra / admin JWT, or the cron key) the latest analysis with its runs and findings; model names removed.
// Phase 7: after the agents, the deterministic score / gates / decision (score.mjs) is stored in intel_decisions, and A+ / watchlist
// setups become deduplicated intel_signals with a lifecycle (INVALIDATED / TARGET_PASSED / EXPIRED). The AI reviewer cannot change
// the decision. Phase 8: each PENDING_RISK signal is assessed by the risk engine (risk.mjs) with a fresh bid / ask quote (SiftingIO via
// market-data, called only when a signal waits), the contract specification from the owner's settings and the paper account; it becomes
// RISK_APPROVED (with a lot size) or RISK_REJECTED. Missing data means RISK_REJECTED. Nothing here places an order (Phase 9).
// Phase 9: an approved signal becomes a paper trade (intel_trades, signal EXECUTED); open trades are managed every run on the stored M1
// candles (stop, target, break-even after +1R, 24 h time stop). No order ever reaches a broker.
// In PAPER_TRADING the Phase 7 EXECUTABLE_QUOTE gate is replaced by the risk engine's QUOTE / SPREAD checks (no broker terminal is used).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { orchestrate, reviewInput, validateReview, engineBias, REVIEW_SYS } from "../_shared/intel/agents.mjs";
import { chat } from "../_shared/intel/llm.mjs";
import { decide, signalUpdate } from "../_shared/intel/score.mjs";
import { assess, assessSignal, riskConfig, tradeState, paperSpec, quoteFromMarket } from "../_shared/intel/risk.mjs";
import { openTrade, openSignalTrack, manage, pickBars, paperStats } from "../_shared/intel/paper.mjs";
import { metrics } from "../_shared/intel/performance.mjs";

const env = (k, d = "") => Deno.env.get(k) ?? d;
const SYMBOL = env("AROM_MARKET_SYMBOL", "XAUUSD");
const BASE = env("JURY_BASE_URL", "https://ai-gateway.vercel.sh/v1"), KEY = env("JURY_API_KEY").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-key" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const iso = (t) => (t ? new Date(t * 1000).toISOString() : null);

async function cfg(keys) {
  const { data } = await db.from("ai_bot_config").select("key,value").in("key", keys);
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
async function event(level, code, message, detail = null) {
  await db.from("system_events").insert({ component: "orchestrator", level, code, message, detail });
}

/** may the reviewer run now? returns null when yes, else the reason it is skipped */
async function reviewGate(a, snap, agentsCfg, c, force) {
  const rv = agentsCfg.reviewer;
  if (!rv) return "reviewer not registered";
  if (!KEY) return "no AI gateway key configured";
  if (!force) {
    if (!rv.enabled) return "reviewer disabled";
    if (a.status === "DATA_UNAVAILABLE") return "data unavailable";
    if (snap?.market_open === false) return "market closed";
    if (a.blocking.length) return "blocked by " + a.blocking.map((b) => b.agent).join(", ");
    if (!a.candidates) return "no setup candidate";
  }
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  const { data: today } = await db.from("agent_runs").select("started_at,cost_usd").eq("agent", "reviewer").gte("started_at", day.toISOString());
  const n = (today || []).length, spent = (today || []).reduce((s, r) => s + (Number(r.cost_usd) || 0), 0);
  if (n >= (Number(c.intel_review_daily_max) || 40)) return `daily call cap reached (${n})`;
  if (spent >= (Number(c.intel_review_daily_usd) || 1)) return `daily cost cap reached ($${spent.toFixed(4)})`;
  if (!force) {
    const last = (today || []).map((r) => Date.parse(r.started_at)).sort((x, y) => y - x)[0];
    const cool = (Number(c.intel_review_cooldown_min) || 15) * 60_000;
    if (last && Date.now() - last < cool) return "cooldown";
  }
  return null;
}

async function runReview(a, snap, agentsCfg, c) {
  const models = String(c.intel_review_models || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 3);
  const input = JSON.stringify(reviewInput(a, snap)), timeoutMs = agentsCfg.reviewer?.timeout_ms || 30000;
  const results = await Promise.all(models.map(async (model) => {
    const started = new Date().toISOString();
    const r = await chat({ base: BASE, key: KEY, model, timeoutMs, max: 1200, messages: [{ role: "system", content: REVIEW_SYS }, { role: "user", content: input }] });
    if (!r.ok) return { agent: "reviewer", kind: "llm", model, started, status: r.status, ms: r.ms, tin: r.tin ?? null, tout: r.tout ?? null, cost: r.cost ?? null, error: r.error, output: r.text ? { cut_text: r.text } : null };
    const v = validateReview(r.text, a.levels);
    return { agent: "reviewer", kind: "llm", model, started, status: v.ok ? "OK" : "SCHEMA_REJECTED", ms: r.ms, tin: r.tin, tout: r.tout, cost: r.cost,
      error: v.ok ? null : v.errors.join("; ").slice(0, 300), output: v.ok ? v.value : { rejected_text: r.text.slice(0, 600) }, usage_keys: r.usage_keys };
  }));
  const ok = results.filter((x) => x.status === "OK");
  const eb = engineBias(a.agreement);
  const counts = { BULLISH: 0, BEARISH: 0, NEUTRAL: 0 }; ok.forEach((x) => counts[x.output.bias]++);
  const review = ok.length ? {
    answered: ok.length, asked: results.length, engine_bias: eb, biases: counts,
    agree_with_engine: ok.filter((x) => x.output.bias === eb).length,
    summaries: ok.map((x) => x.output.summary), risks: [...new Set(ok.flatMap((x) => x.output.risks))].slice(0, 5),
    conflicts: [...new Set(ok.flatMap((x) => x.output.conflicts))].slice(0, 5), key_levels: [...new Set(ok.flatMap((x) => x.output.key_levels))].slice(0, 6),
  } : { answered: 0, asked: results.length, engine_bias: eb, note: "no valid reviewer answer" };
  return { results, review };
}

async function store(a, snap, review, reviewRuns, t0) {
  const cost = reviewRuns.map((x) => x.cost).filter((x) => Number.isFinite(x));
  const { data: an, error } = await db.from("market_analyses").insert({
    symbol: SYMBOL, snapshot_at: iso(snap?.checked_at), status: a.status, data_status: snap?.status ?? null, news_state: snap?.news?.state ?? null,
    price: snap?.price ?? null, agreement: a.agreement, blocking: a.blocking, candidates: a.candidates || 0, review: review || null,
    cost_usd: cost.length ? cost.reduce((s, x) => s + x, 0) : null, ms: Date.now() - t0,
  }).select("id").single();
  if (error) throw new Error("analysis insert: " + error.message);
  const runs = [
    // every row lists every column: a bulk insert fills missing keys with null (not the column default)
    ...a.runs.map((u) => ({ analysis_id: an.id, agent: u.agent, kind: "deterministic", model: null, status: u.status, started_at: new Date(t0).toISOString(), ms: u.ms, tokens_in: null, tokens_out: null, cost_usd: null, error: u.error || null, output: u.output })),
    ...reviewRuns.map((u) => ({ analysis_id: an.id, agent: "reviewer", kind: "llm", model: u.model, status: u.status, started_at: u.started, ms: u.ms, tokens_in: u.tin, tokens_out: u.tout, cost_usd: Number.isFinite(u.cost) ? u.cost : null, error: u.error, output: u.output })),
  ];
  const { data: ins, error: re } = await db.from("agent_runs").insert(runs).select("id,agent,kind");
  if (re) {   // keep the session honest: it exists, but its runs could not be stored
    await db.from("market_analyses").update({ status: "SYSTEM_ERROR", review: { ...(review || {}), error: "runs insert failed: " + re.message.slice(0, 160) } }).eq("id", an.id);
    throw new Error("runs insert: " + re.message);
  }
  const idOf = Object.fromEntries((ins || []).filter((x) => x.kind === "deterministic").map((x) => [x.agent, x.id]));
  const findings = a.runs.filter((u) => u.output).flatMap((u) => u.output.findings.slice(0, 20).map((f) => ({
    analysis_id: an.id, run_id: idOf[u.agent] || null, agent: u.agent, kind: String(f.kind).slice(0, 40), side: f.side, tf: f.tf, level: f.level,
    t: iso(f.t), evidence: String(f.evidence || "").slice(0, 400), invalidation: f.invalidation || null, candidate: !!f.candidate,
  })));
  if (findings.length) { const { error: fe } = await db.from("agent_findings").insert(findings); if (fe) throw new Error("findings insert: " + fe.message); }
  return an.id;
}

// Phase 7: decision + signal lifecycle. A failure here is logged and reported; it never turns into a trade.
async function decision(analysisId, a, snap, now) {
  try {
    const { intel_trading_mode: mode } = await cfg(["intel_trading_mode"]);
    // PAPER_TRADING and SIGNAL_ONLY: the risk engine checks the live bid / ask itself (QUOTE / SPREAD), so the MT5-only gate is not used
    const d = decide(snap, a, now, ["PAPER_TRADING", "SIGNAL_ONLY"].includes(mode || "PAPER_TRADING") ? { gates: { executable: false } } : {});
    const { data: row, error } = await db.from("intel_decisions").insert({ analysis_id: analysisId, symbol: SYMBOL, decision: d.decision, setup_decision: d.setup_decision, side: d.side,
      score: d.score, grade: d.grade, reason: d.reason, gates: d.gates, sides: d.sides, plan: d.plan }).select("id").single();
    if (error) throw new Error("decision insert: " + error.message);
    // lifecycle of open signals at the latest snapshot price
    const changed = [];
    const { data: open } = await db.from("intel_signals").select("id,side,stop,tp,valid_until,status").eq("symbol", SYMBOL).in("status", ["PENDING_RISK", "WATCHLIST", "BLOCKED", "RISK_APPROVED"]);
    for (const x of open || []) {
      const u = signalUpdate({ ...x, stop: Number(x.stop), tp: Number(x.tp), valid_until: Math.floor(Date.parse(x.valid_until) / 1000) }, snap?.price, now);
      if (u) { await db.from("intel_signals").update({ status: u.status, closed_note: u.note + (snap?.price_source ? ` (price: ${snap.price_source})` : ""), updated_at: new Date().toISOString() }).eq("id", x.id); changed.push(u.status); }
    }
    let signal = null;
    if (d.signal) {
      const g = d.signal;
      const { data: ex } = await db.from("intel_signals").select("id,status").eq("dedupe_key", g.dedupe_key).maybeSingle();
      if (!ex) {
        const { data: ins, error: se } = await db.from("intel_signals").insert({ symbol: SYMBOL, dedupe_key: g.dedupe_key, decision_id: row.id, side: g.side, grade: g.grade, score: g.score, status: g.status,
          entry_type: g.entry_type, entry: g.entry, stop: g.stop, tp1: g.tp1, tp: g.tp, rr: g.rr, source: g.source, reason: g.reason, failed_gates: g.gates, valid_until: iso(g.valid_until) }).select("id").single();
        if (se) throw new Error("signal insert: " + se.message);
        signal = { id: ins.id, new: true, status: g.status };
      } else if (["PENDING_RISK", "WATCHLIST", "BLOCKED"].includes(ex.status)) {
        // the same setup seen again: its grade / status may change; entry, stop and target stay as first recorded
        await db.from("intel_signals").update({ grade: g.grade, score: g.score, status: g.status, reason: g.reason, failed_gates: g.gates, decision_id: row.id, updated_at: new Date().toISOString() }).eq("id", ex.id);
        signal = { id: ex.id, new: false, status: g.status };
      } else signal = { id: ex.id, new: false, status: ex.status, note: "already closed: not reopened" };
    }
    return { id: row.id, decision: d.decision, side: d.side, score: d.score, grade: d.grade, reason: d.reason, failed_gates: (d.gates || []).filter((x) => !x.pass).map((x) => x.code), signal, lifecycle: changed };
  } catch (e) {
    await event("error", "DECISION_FAILED", String(e?.message || e).slice(0, 300), { analysis_id: analysisId });
    return { error: "decision_failed" };
  }
}

// Phase 8: risk assessment of open PENDING_RISK signals. A failure is logged; the signal then stays PENDING_RISK (never approved by default).
async function marketQuote(symbol) {
  const r = await fetch(`${env("SUPABASE_URL")}/functions/v1/market-data`, { method: "POST", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", "x-cron-key": (await cfg(["cron_secret"])).cron_secret || "", Authorization: `Bearer ${env("SUPABASE_ANON_KEY")}` },
    body: JSON.stringify({ action: "quote", symbol }) });
  const j = await r.json().catch(() => null);
  return r.ok && j ? j : { error: `${r.status} ${String(j?.error || "").slice(0, 80)}` };
}
async function riskStep(now) {
  const { data: pend } = await db.from("intel_signals").select("id,side,status,stop,tp,valid_until,dedupe_key").eq("symbol", SYMBOL).eq("status", "PENDING_RISK").order("created_at", { ascending: false }).limit(3);
  if (!pend || !pend.length) return null;
  try {
    const c = await cfg(["intel_trading_mode", "intel_kill_switch", "intel_risk_pct", "intel_max_risk_pct", "intel_daily_loss_pct", "intel_max_positions", "intel_min_rr",
      "intel_max_consec_losses", "intel_commission_per_lot", "intel_paper_balance", "intel_contract_size", "intel_tick_size", "intel_volume_min", "intel_volume_max",
      "intel_volume_step", "intel_stops_level", "intel_leverage"]);
    const o = riskConfig(c);
    if (o.mode === "ANALYSIS_ONLY") return { skipped: "ANALYSIS_ONLY: no signals are published" };
    if (o.mode === "SIGNAL_ONLY") return await signalOnlyStep(pend, o, now);
    const { spec, leverage, tickValue } = paperSpec(c, now);
    const [ans, { data: trades, error: te }] = await Promise.all([
      marketQuote(SYMBOL).catch((e) => ({ error: String(e?.message || e).slice(0, 120) })),
      db.from("intel_trades").select("status,pnl,closed_at,dedupe_key").eq("mode", o.mode).in("status", ["OPEN", "CLOSED"]),
    ]);
    const { quote, error: qe } = quoteFromMarket(ans, tickValue);
    const st = te ? null : tradeState((trades || []).map((t) => ({ ...t, pnl: t.pnl === null ? null : Number(t.pnl), closed_at: t.closed_at ? Math.floor(Date.parse(t.closed_at) / 1000) : null })), now);
    const paper = Number(c.intel_paper_balance);
    const account = o.mode === "PAPER_TRADING" && paper > 0 && st
      ? { source: "paper", balance: paper + st.realizedTotal, equity: paper + st.realizedTotal, freeMargin: paper + st.realizedTotal, currency: "USD", leverage }
      : null;
    const out = [];
    for (const x of pend) {
      const signal = { ...x, stop: Number(x.stop), tp: Number(x.tp), valid_until: Math.floor(Date.parse(x.valid_until) / 1000) };
      const res = assess({ signal, account, spec, quote, state: st, config: o, now });
      const inputs = { spec, quote, quote_error: qe || null, account, state: st && { ...st, openKeys: undefined } };
      const { error: ie } = await db.from("intel_risk_assessments").insert({ signal_id: x.id, mode: o.mode, status: res.status, failed: res.failed, checks: res.checks, size: res.size, exec: res.exec, inputs });
      if (ie) throw new Error("assessment insert: " + ie.message);
      let status = res.status === "APPROVED" ? "RISK_APPROVED" : "RISK_REJECTED", trade = null;
      let note = res.status === "APPROVED" ? `risk approved: ${res.size.lots} lots, risk ${res.size.risk_amount} USD (${res.size.risk_pct}%)` : `risk rejected: ${res.failed.join(", ")}`;
      if (res.status === "APPROVED") {   // Phase 9: paper fill at the executable price the risk engine used
        const ot = openTrade({ signal: x, res, spec, tickValue, commissionPerLot: o.commissionPerLot, mode: o.mode, symbol: SYMBOL, now });
        if (ot.trade) {
          const row = { ...ot.trade, opened_at: new Date(now * 1000).toISOString(), last_checked_at: new Date(now * 1000).toISOString() };
          const { data: tr, error: te2 } = await db.from("intel_trades").insert(row).select("id").single();
          if (te2) note += ` · not executed: ${te2.message.slice(0, 80)}`;
          else { status = "EXECUTED"; trade = tr.id; note += ` · paper fill ${row.side} ${row.lots} @ ${row.entry}`; st.openPositions++; st.openKeys.push(x.dedupe_key);
            await event("info", "TRADE_OPENED", `${row.side} ${row.lots} @ ${row.entry} stop ${row.stop} target ${row.tp}`, { trade_id: tr.id, signal_id: x.id }); }
        } else note += ` · not executed: ${ot.error}`;
      }
      await db.from("intel_signals").update({ status, closed_note: note.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", x.id).eq("status", "PENDING_RISK");
      out.push({ signal_id: x.id, status: res.status, failed: res.failed, lots: res.size?.lots ?? null, trade_id: trade });
    }
    return { mode: o.mode, assessed: out };
  } catch (e) {
    await event("error", "RISK_FAILED", String(e?.message || e).slice(0, 300), null);
    return { error: "risk_failed" };
  }
}

// AI Desk v2: SIGNAL_ONLY publishes BUY / SELL ideas without sizing (no lot, margin, contract specification or account needed).
async function signalOnlyStep(pend, o, now) {
  const [ans, { data: act, error: ae }, { data: trk, error: te }] = await Promise.all([
    marketQuote(SYMBOL).catch((e) => ({ error: String(e?.message || e).slice(0, 120) })),
    db.from("intel_signals").select("dedupe_key").eq("symbol", SYMBOL).eq("status", "RISK_APPROVED"),
    db.from("intel_trades").select("dedupe_key").eq("mode", "SIGNAL_ONLY").eq("status", "OPEN"),
  ]);
  const { quote, error: qe } = quoteFromMarket(ans, null);
  const st = ae || te ? null : { activeKeys: [...(act || []), ...(trk || [])].map((r) => r.dedupe_key).filter(Boolean), openSignals: (trk || []).length };
  const out = [];
  for (const x of pend) {
    const signal = { ...x, stop: Number(x.stop), tp: Number(x.tp), valid_until: Math.floor(Date.parse(x.valid_until) / 1000) };
    const res = assessSignal({ signal, quote, state: st, config: o, now });
    const { error: ie } = await db.from("intel_risk_assessments").insert({ signal_id: x.id, mode: o.mode, status: res.status, failed: res.failed, checks: res.checks, size: null, exec: res.exec,
      inputs: { quote, quote_error: qe || null, active_signals: st ? st.activeKeys.length : null } });
    if (ie) throw new Error("assessment insert: " + ie.message);
    const ok = res.status === "APPROVED";
    let status = ok ? "RISK_APPROVED" : "RISK_REJECTED", track = null;
    let note = ok ? `signal approved: ${x.side} entry ${res.exec.entry}, stop ${res.exec.stop}, target ${res.exec.tp}, RR ${res.exec.rr} after spread ${res.exec.spread}` : `signal rejected: ${res.failed.join(", ")}`;
    if (ok) {   // Phase 3: track the outcome in R from the price the check used (no money, no broker)
      const ot = openSignalTrack({ signal: x, res, symbol: SYMBOL, now });
      if (ot.trade) {
        const row = { ...ot.trade, opened_at: new Date(now * 1000).toISOString(), last_checked_at: new Date(now * 1000).toISOString() };
        const { data: tr, error: te2 } = await db.from("intel_trades").insert(row).select("id").single();
        if (te2) note += ` · not tracked: ${te2.message.slice(0, 80)}`;
        else { status = "EXECUTED"; track = tr.id; note += " · tracking"; st.openSignals++;
          await event("info", "SIGNAL_TRACKED", `${row.side} @ ${row.entry} stop ${row.stop} target ${row.tp}`, { trade_id: tr.id, signal_id: x.id }); }
      } else note += ` · not tracked: ${ot.error}`;
    }
    await db.from("intel_signals").update({ status, closed_note: note.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", x.id).eq("status", "PENDING_RISK");
    if (ok && st) st.activeKeys.push(x.dedupe_key);
    out.push({ signal_id: x.id, status: res.status, failed: res.failed, rr: res.exec?.rr ?? null, track_id: track });
  }
  return { mode: o.mode, assessed: out };
}

// Phase 9: manage open paper trades on the closed M1 candles intel-data stores (no extra provider calls).
const sec = (x) => (x ? Math.floor(Date.parse(x) / 1000) : null);
async function manageTrades(now) {
  const { data: open, error } = await db.from("intel_trades").select("*").in("mode", ["PAPER_TRADING", "SIGNAL_ONLY"]).eq("status", "OPEN");
  if (error) { await event("error", "TRADES_READ_FAILED", error.message.slice(0, 200)); return { error: "trades_read_failed" }; }
  if (!open || !open.length) return null;
  try {
    const from = Math.min(...open.map((t) => sec(t.last_checked_at))) - 120;
    const { data: rows } = await db.from("market_candles").select("t,o,h,l,c,source").eq("symbol", SYMBOL).eq("tf", 60).gte("t", new Date(from * 1000).toISOString()).order("t", { ascending: true }).limit(5000);
    const bars = pickBars((rows || []).map((r) => ({ ...r, t: sec(r.t) })));
    const out = [];
    for (const r of open) {
      const tr = { ...r, entry: +r.entry, stop: +r.stop, initial_stop: +r.initial_stop, tp: +r.tp, lots: +r.lots, risk_amount: +r.risk_amount, tick_size: +r.tick_size, tick_value: +r.tick_value,
        commission: +r.commission || 0, spread: +r.spread || 0, opened_at: sec(r.opened_at), last_checked_at: sec(r.last_checked_at) };
      const sigMode = r.mode === "SIGNAL_ONLY";
      const { trade: t, events } = manage(tr, bars, now, sigMode ? { beAtR: 0 } : {});
      const upd = { stop: t.stop, be_moved: t.be_moved, last_checked_at: new Date(t.last_checked_at * 1000).toISOString(), bars_source: bars.at(-1)?.source || null };
      if (t.status === "CLOSED") Object.assign(upd, { status: "CLOSED", closed_at: new Date(t.closed_at * 1000).toISOString(), close_price: t.close_price, close_reason: t.close_reason, pnl: t.pnl, r_multiple: t.r_multiple });
      const { error: ue } = await db.from("intel_trades").update(upd).eq("id", r.id).eq("status", "OPEN");
      if (ue) throw new Error("trade update: " + ue.message);
      for (const e of events) await event(e.code === "TIME_STOP_NO_PRICE" ? "warn" : "info", sigMode && e.code === "TRADE_CLOSED" ? "SIGNAL_CLOSED" : e.code,
        e.code === "TRADE_CLOSED" ? (sigMode ? `${r.side} signal closed ${e.reason} @ ${e.price}, ${t.r_multiple} R` : `${r.side} ${r.lots} closed ${e.reason} @ ${e.price}, P&L ${e.pnl} USD`) : (e.detail || e.code), { trade_id: r.id });
      if (!bars.length && now - tr.last_checked_at > 1800) await event("warn", "TRADE_NO_BARS", "no M1 candles to manage an open paper trade for 30 min", { trade_id: r.id });
      out.push({ trade_id: r.id, status: t.status, reason: t.close_reason || null, pnl: t.pnl ?? null, be: t.be_moved });
    }
    return { managed: out };
  } catch (e) {
    await event("error", "TRADE_MANAGE_FAILED", String(e?.message || e).slice(0, 300), null);
    return { error: "manage_failed" };
  }
}

async function session({ force = false } = {}) {
  const t0 = Date.now(), now = Math.floor(t0 / 1000);
  const { data: row } = await db.from("market_sessions").select("snapshot").eq("symbol", SYMBOL).order("checked_at", { ascending: false }).limit(1).maybeSingle();
  const snap = row?.snapshot || null, a = orchestrate(snap, now);
  const [{ data: ag }, c] = await Promise.all([db.from("ai_agents").select("id,enabled,timeout_ms"), cfg(["intel_review_models", "intel_review_cooldown_min", "intel_review_daily_max", "intel_review_daily_usd"])]);
  const agentsCfg = Object.fromEntries((ag || []).map((x) => [x.id, x]));
  // a disabled deterministic agent is recorded as SKIPPED (its output is not used)
  for (const u of a.runs) if (agentsCfg[u.agent] && !agentsCfg[u.agent].enabled) { u.status = "SKIPPED"; u.error = "disabled"; u.output = null; }
  const skip = await reviewGate(a, snap, agentsCfg, c, force);
  let review = null, reviewRuns = [];
  if (!skip) { const r = await runReview(a, snap, agentsCfg, c); review = r.review; reviewRuns = r.results; }
  else review = { skipped: skip };
  const id = await store(a, snap, review, reviewRuns, t0);
  const dec = await decision(id, a, snap, now);
  const trades = await manageTrades(now);
  const risk = await riskStep(now);
  for (const u of reviewRuns) if (u.status === "SCHEMA_REJECTED") await event("warn", "REVIEW_SCHEMA_REJECTED", u.error, { analysis_id: id });
  if (a.runs.some((u) => u.status === "ERROR")) await event("error", "AGENT_ERROR", a.runs.filter((u) => u.status === "ERROR").map((u) => `${u.agent}: ${u.error}`).join("; ").slice(0, 300), { analysis_id: id });
  return { ok: true, analysis_id: id, status: a.status, agreement: a.agreement && Object.fromEntries(Object.entries(a.agreement).map(([k, v]) => [k, v])),
    blocking: a.blocking.map((b) => b.agent), candidates: a.candidates, decision: dec, trades, risk, review: review?.skipped ? { skipped: review.skipped } : review,
    reviewer_runs: reviewRuns.map((u) => ({ status: u.status, ms: u.ms, tokens: [u.tin, u.tout], cost: u.cost ?? null, error: u.error, usage_keys: u.usage_keys })), ms: Date.now() - t0 };
}

async function latest(who) {
  const { data: an } = await db.from("market_analyses").select("*").eq("symbol", SYMBOL).order("at", { ascending: false }).limit(1).maybeSingle();
  if (!an) return { status: "NO_ANALYSIS" };
  const [{ data: runs }, { data: findings }] = await Promise.all([
    db.from("agent_runs").select("agent,kind,status,started_at,ms,error,output").eq("analysis_id", an.id),   // no model column: never shown
    db.from("agent_findings").select("agent,kind,side,tf,level,t,evidence,invalidation,candidate").eq("analysis_id", an.id),
  ]);
  const [{ data: dec }, { data: sig }, { data: rk }, { data: trs }, c] = await Promise.all([
    db.from("intel_decisions").select("decision,side,score,grade,reason,gates,sides,plan,at").eq("analysis_id", an.id).maybeSingle(),
    db.from("intel_signals").select("id,side,grade,score,status,entry_type,entry,stop,tp1,tp,rr,source,reason,failed_gates,valid_until,created_at,updated_at,closed_note").eq("symbol", SYMBOL).order("created_at", { ascending: false }).limit(10),
    db.from("intel_risk_assessments").select("signal_id,at,mode,status,failed,checks,size,exec").order("at", { ascending: false }).limit(10),
    db.from("intel_trades").select("id,signal_id,mode,side,lots,entry,stop,initial_stop,tp,status,opened_at,closed_at,close_price,close_reason,pnl,r_multiple,risk_amount,be_moved").eq("mode", "PAPER_TRADING").order("opened_at", { ascending: false }).limit(500),
    cfg(["intel_paper_balance", "intel_trading_mode", "intel_kill_switch", "intel_risk_pct", "intel_max_risk_pct", "intel_daily_loss_pct", "intel_max_positions", "intel_min_rr",
      "intel_max_consec_losses", "intel_commission_per_lot", "intel_contract_size", "intel_tick_size", "intel_volume_min", "intel_volume_max", "intel_volume_step", "intel_leverage"]),
  ]);
  // engine status for the dashboard: settings in force and whether paper sizing can run (no secrets, no model names)
  const o = riskConfig(c), ps = paperSpec(c, Math.floor(Date.now() / 1000));
  const missing = [["contract_size", ps.spec.contractSize], ["tick_size", ps.spec.tickSize], ["volume_min", ps.spec.minVolume], ["volume_max", ps.spec.maxVolume],
    ["volume_step", ps.spec.volumeStep], ["leverage", ps.leverage]].filter(([, v]) => !v).map(([k]) => k);
  // recent warnings / errors: code and time only (messages can carry provider text, so they stay server-side)
  const { data: ev } = await db.from("system_events").select("at,component,level,code").in("level", ["warn", "error", "critical"]).order("at", { ascending: false }).limit(12);
  const engine = { mode: o.mode, kill_switch: o.killSwitch, live_enabled: false, risk_pct: o.riskPct, max_risk_pct: o.maxRiskPct, daily_loss_pct: o.dailyLossPct,
    max_positions: o.maxPositions, min_rr: o.minRR, max_consec_losses: o.maxConsecLosses, spec_ready: missing.length === 0, spec_missing: missing, events: ev || [] };
  const age = Math.round((Date.now() - Date.parse(an.at)) / 1000);
  // before a strategy passes the live gate, BUY / SELL ideas are for the owner (admin) only: members see the analysis, not the signals
  if (who !== "admin") return { ...an, age_s: age, stale: age > 900, engine: { ...engine, spec_missing: [] }, signals_hidden: true,
    runs: (() => { let k = 0; return (runs || []).map((r) => (r.kind === "llm" ? { ...r, agent: `AROM reviewer ${++k}` } : r)); })(), findings: findings || [],
    decision: null, signals: [], risk: [], paper: null };
  // Phase 3: SIGNAL_ONLY outcomes in R (admin only)
  const { data: st } = await db.from("intel_trades").select("id,signal_id,side,entry,stop,tp,status,opened_at,closed_at,close_price,close_reason,r_multiple,pnl,risk_amount")
    .eq("mode", "SIGNAL_ONLY").order("opened_at", { ascending: false }).limit(500);
  const sigRows = (st || []).map((t) => ({ ...t, pnl: t.pnl === null ? null : Number(t.pnl), r_multiple: t.r_multiple === null ? null : Number(t.r_multiple), closed_at: t.closed_at ? Math.floor(Date.parse(t.closed_at) / 1000) : null }));
  const signal_track = { performance: metrics(sigRows, {}), open: sigRows.filter((t) => t.status === "OPEN"), recent: (st || []).slice(0, 20) };
  return { ...an, age_s: age, stale: age > 900, engine, signal_track, runs: (() => { let k = 0; return (runs || []).map((r) => (r.kind === "llm" ? { ...r, agent: `AROM reviewer ${++k}` } : r)); })(), findings: findings || [], decision: dec || null, signals: sig || [], risk: rk || [],
    paper: { ...paperStats(trs || [], Number(c.intel_paper_balance) || 0), trades: (trs || []).slice(0, 20),
      performance: metrics((trs || []).map((t) => ({ ...t, pnl: t.pnl === null ? null : Number(t.pnl), r_multiple: t.r_multiple === null ? null : Number(t.r_multiple),
        closed_at: t.closed_at ? Math.floor(Date.parse(t.closed_at) / 1000) : null })), { startBalance: Number(c.intel_paper_balance) || 0 }) } };
}

async function allowed(req) {
  const key = req.headers.get("x-cron-key") || "";
  if (key) { const c = await cfg(["cron_secret"]); return !!c.cron_secret && key.length === c.cron_secret.length && key === c.cron_secret ? "cron" : null; }
  const uc = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await uc.auth.getUser();
  if (!user) return null;
  const { data: p } = await db.from("profiles").select("is_admin,ultra_until").eq("id", user.id).maybeSingle();
  if (p && p.is_admin === true) return "admin";
  return p && p.ultra_until && new Date(p.ultra_until) > new Date() ? "member" : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url), who = await allowed(req);
  if (!who) return json({ error: "unauthorized" }, 401);
  try {
    if (url.searchParams.get("run")) { if (who !== "cron") return json({ error: "cron_only" }, 403); return json(await session()); }
    if (url.searchParams.get("test") === "review") { if (who !== "cron") return json({ error: "cron_only" }, 403); return json(await session({ force: true })); }
    if (url.searchParams.get("latest")) return json(await latest(who === "cron" ? "admin" : who));
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    await event("error", "ORCHESTRATOR_CRASH", String(e?.message || e).slice(0, 300)).catch(() => {});
    return json({ error: "internal" }, 500);
  }
});
