// AROM INTELLIGENCE · Phase 6 · Agents + orchestrator (pure, no network).
// Every agent reads the SAME stored market snapshot (intel-data) and returns one standard object:
//   { agent, status: OK | DEGRADED | NO_DATA, bias: BULLISH | BEARISH | NEUTRAL | UNKNOWN, blocking, findings[], summary }
// Deterministic agents only report what the engines found (each finding keeps its level, timeframe, time, evidence, invalidation).
// The AI reviewer may only interpret: it cannot create entries, stops, targets or prices that are not in its input, and an
// answer that breaks the schema is rejected (SCHEMA_REJECTED), never repaired. No agent places or sizes orders.

const r = (x, dp = 2) => (x == null || !Number.isFinite(+x) ? null : +(+x).toFixed(dp));
const BIASES = ["BULLISH", "BEARISH", "NEUTRAL"];
const sideOf = (x) => (x === "bullish" || x === "up" ? "BULLISH" : x === "bearish" || x === "down" ? "BEARISH" : null);
const out = (agent, o) => ({ agent, status: "OK", bias: "NEUTRAL", blocking: false, findings: [], summary: "", ...o });
const F = (kind, o = {}) => ({ kind, side: null, tf: null, level: null, t: null, evidence: "", invalidation: null, ...o });
const TFS = { M5: 300, M15: 900, H1: 3600, H4: 14400 };

/** 1 · market data: is the data usable at all? (a gate, not a direction) */
export function marketDataAgent(s) {
  if (!s) return out("market_data", { status: "NO_DATA", bias: "UNKNOWN", blocking: true, summary: "no market snapshot" });
  const crit = (s.issues || []).filter((i) => i.critical), blocking = s.status === "DATA_UNAVAILABLE" || s.market_open === false;
  return out("market_data", {
    status: s.status === "OK" ? "OK" : s.status === "DATA_UNAVAILABLE" ? "NO_DATA" : "DEGRADED", blocking,
    findings: (s.issues || []).slice(0, 10).map((i) => F("DATA_ISSUE", { tf: i.tf || null, evidence: i.code + (i.detail ? `: ${i.detail}` : ""), critical: !!i.critical })),
    summary: `${s.status}${s.market_open === false ? " (market closed)" : ""}; price ${r(s.price)} from ${s.price_source || "?"}; ${s.bid != null ? `broker spread ${s.spread}` : "no broker quote"}; executable ${!!s.executable}` + (crit.length ? `; critical: ${crit.map((i) => i.code).join(", ")}` : ""),
    executable: !!s.executable, session: s.session || null, price: r(s.price),
  });
}

/** 2 · market structure: top-down H4 → H1 → M15 → M5 */
export function structureAgent(s) {
  const st = s?.structure;
  if (!st) return out("structure", { status: "NO_DATA", bias: "UNKNOWN", summary: "structure not computed" });
  const bias = /BULLISH/.test(st.alignment) ? "BULLISH" : /BEARISH/.test(st.alignment) ? "BEARISH" : "NEUTRAL", f = [];
  for (const tf of ["H4", "H1", "M15", "M5"]) {
    const a = st.timeframes?.[tf]; if (!a || a.ok === false) continue;
    const b = a.last_external_break;
    if (b) f.push(F(b.kind, { side: sideOf(b.dir), tf, level: r(b.price), t: b.t, evidence: b.evidence, invalidation: b.invalidation || null }));
    if (a.dealing_range) f.push(F("DEALING_RANGE", { tf, level: r(a.dealing_range.equilibrium), evidence: `${a.dealing_range.zone} (position ${a.dealing_range.position}) of ${a.dealing_range.low}-${a.dealing_range.high}` }));
  }
  const px = s.price, lv = (st.levels || []).filter((l) => !l.swept && Number.isFinite(l.price));
  const above = lv.filter((l) => l.price > px).sort((a, b) => a.price - b.price)[0], below = lv.filter((l) => l.price < px).sort((a, b) => b.price - a.price)[0];
  for (const l of [above, below].filter(Boolean)) f.push(F("REFERENCE_LEVEL", { level: r(l.price), evidence: `${l.kind} not yet swept, ${l.price > px ? "above" : "below"} price` }));
  return out("structure", { bias, findings: f, summary: `H4 ${st.macro_h4 ?? "?"}, H1 ${st.bias_h1 ?? "?"}, M15 ${st.structure_m15 ?? "?"}, M5 ${st.entry_m5 ?? "?"} → ${st.alignment}` });
}

/** 3 · quant: EMA stack, RSI, volatility, candle patterns */
export function quantAgent(s) {
  const T = s?.structure?.timeframes;
  if (!T) return out("quant", { status: "NO_DATA", bias: "UNKNOWN", summary: "indicators not computed" });
  const f = [], ind = (tf) => T[tf]?.indicators;
  for (const tf of ["H1", "M15", "M5"]) {
    const i = ind(tf); if (!i) continue;
    if (i.volatility?.regime === "EXTREME" || i.volatility?.regime === "HIGH") f.push(F("VOLATILITY_" + i.volatility.regime, { tf, level: r(i.atr14), evidence: `ATR ${i.atr14} at the ${i.volatility.pct}th percentile of the last 100` }));
    if (i.rsi14 >= 70) f.push(F("RSI_OVERBOUGHT", { tf, level: null, evidence: `RSI14 ${i.rsi14}` }));
    if (i.rsi14 != null && i.rsi14 <= 30) f.push(F("RSI_OVERSOLD", { tf, level: null, evidence: `RSI14 ${i.rsi14}` }));
    for (const p of i.patterns || []) f.push(F(p.kind, { side: sideOf(p.side), tf, level: r(p.price), t: p.t, evidence: p.evidence }));
  }
  const h1 = ind("H1")?.trend, m15 = ind("M15")?.trend;
  const bias = h1 === "BULLISH" && m15 === "BULLISH" ? "BULLISH" : h1 === "BEARISH" && m15 === "BEARISH" ? "BEARISH" : "NEUTRAL";
  return out("quant", { bias, findings: f.slice(0, 12), summary: `EMA stack H1 ${h1 ?? "?"}, M15 ${m15 ?? "?"}; RSI H1 ${ind("H1")?.rsi14 ?? "?"}, M15 ${ind("M15")?.rsi14 ?? "?"}; volatility M15 ${ind("M15")?.volatility?.regime ?? "?"}` });
}

/** 4 · ICT / SMC: setup candidates (recent, confirmed) and live zones near price */
export function smcAgent(s, now, opt = {}) {
  const S = s?.smc;
  if (!S) return out("smc", { status: "NO_DATA", bias: "UNKNOWN", summary: "SMC not computed" });
  const f = [], sides = [], px = s.price, recentBars = opt.recentBars ?? 4;
  for (const tf of ["H1", "M15"]) {
    const x = S[tf]; if (!x || !x.ok) continue;
    const atr = s.structure?.timeframes?.[tf]?.indicators?.atr14 || 0;
    for (const u of x.setups || []) {
      if (!u.confirmed || now - u.detected_at > recentBars * TFS[tf]) continue;
      f.push(F(u.kind, { side: sideOf(u.side), tf, level: r(u.invalidation?.price), t: u.t, evidence: u.evidence + (u.pd_ok === false ? " (against premium / discount)" : ""), invalidation: u.invalidation, candidate: true, pd_ok: u.pd_ok }));
      if (u.pd_ok !== false) sides.push(sideOf(u.side));
    }
    for (const z of (x.zones || []).filter((z) => z.state !== "INVALIDATED" && atr && Math.min(Math.abs(px - z.top), Math.abs(px - z.bottom)) <= 2 * atr).slice(0, 4))
      f.push(F(z.kind, { side: sideOf(z.side), tf, level: r((z.top + z.bottom) / 2), t: z.t, evidence: `${z.state} ${z.kind} ${z.bottom}-${z.top}: ${z.evidence}`, invalidation: z.invalidation, zone: [r(z.bottom), r(z.top)] }));
    for (const w of (x.liquidity?.recent_sweeps || []).filter((w) => now - w.detected_at <= recentBars * TFS[tf]))
      f.push(F(w.kind, { side: sideOf(w.side), tf, level: r(w.price), t: w.t, evidence: w.evidence, invalidation: w.invalidation }));
  }
  const u = [...new Set(sides.filter(Boolean))];
  return out("smc", { bias: u.length === 1 ? u[0] : "NEUTRAL", findings: f, candidates: f.filter((x) => x.candidate).length,
    summary: (() => { const c = f.filter((x) => x.candidate); return c.length ? `${c.length} recent setup candidate(s): ${c.map((x) => `${x.tf} ${x.kind} ${x.side}${x.pd_ok === false ? " (against premium / discount, not counted)" : ""}`).join(", ")}${u.length > 1 ? " (conflicting sides)" : ""}` : "no recent confirmed setup candidate"; })() });
}

/** 5 · CRT: live, valid Candle Range Theory plans */
export function crtAgent(s, now) {
  const C = s?.crt;
  if (!C) return out("crt", { status: "NO_DATA", bias: "UNKNOWN", summary: "CRT not computed" });
  const f = [], sides = [];
  for (const [pair, list] of Object.entries(C)) for (const x of list || []) {
    const refStep = TFS[x.ref_tf] || 3600, fresh = now - (x.detected_at || 0) <= 2 * refStep, valid = x.stage === "CONFIRMED" && x.plan?.valid === true && fresh;
    f.push(F("CRT_" + x.stage, { side: sideOf(x.side), tf: pair, level: r(x.range_mid), t: x.sweep_t, evidence: x.evidence + (x.plan && !x.plan.valid ? `; plan not valid: ${x.plan.reason}` : ""), invalidation: x.invalidation || null, candidate: valid, range: [x.range_low, x.range_high] }));
    if (valid) sides.push(sideOf(x.side));
  }
  const u = [...new Set(sides)];
  return out("crt", { bias: u.length === 1 ? u[0] : "NEUTRAL", findings: f, candidates: sides.length, summary: sides.length ? `${sides.length} valid confirmed CRT plan(s)` : f.length ? `${f.length} CRT read(s), none valid to act on` : "no CRT in progress" });
}

/** 6 · news: the news gate */
export function newsAgent(s) {
  const n = s?.news;
  if (!n) return out("news", { status: "NO_DATA", bias: "UNKNOWN", blocking: true, summary: "news state not computed: treated as unknown" });
  const f = [];
  if (n.active_event) f.push(F("NEWS_" + n.state, { evidence: `${n.active_event.currency} ${n.active_event.title} at ${n.active_event.time_ict} (${n.active_event.impact})`, t: n.active_event.t }));
  if (n.next_high) f.push(F("NEXT_HIGH_IMPACT", { evidence: `${n.next_high.currency} ${n.next_high.title} at ${n.next_high.time_ict}, in ${n.next_high.minutes_to} min`, t: n.next_high.t }));
  for (const h of (n.headlines || []).slice(0, 5)) f.push(F("HEADLINE", { evidence: `[${h.flags.join(", ")}] ${h.title} (${h.source})`, t: h.t, link: h.link }));
  return out("news", { status: n.status === "OK" ? "OK" : n.status === "NEWS_DATA_UNAVAILABLE" ? "NO_DATA" : "DEGRADED", bias: "NEUTRAL", blocking: !n.trade_allowed, findings: f, summary: `${n.state}: ${n.reason}` });
}

export const DETERMINISTIC = [
  ["market_data", (s) => marketDataAgent(s)], ["structure", (s) => structureAgent(s)], ["quant", (s) => quantAgent(s)],
  ["smc", (s, now) => smcAgent(s, now)], ["crt", (s, now) => crtAgent(s, now)], ["news", (s) => newsAgent(s)],
];
const DIRECTIONAL = new Set(["structure", "quant", "smc", "crt"]);

/** Every price an agent reported (the only prices the AI reviewer may cite). */
export function knownLevels(runs, s) {
  const set = new Set();
  const add = (x) => { const v = r(x); if (v != null && v > 0) set.add(v); };
  add(s?.price);
  for (const u of runs) for (const f of u.output?.findings || []) { add(f.level); add(f.invalidation?.price); (f.zone || []).forEach(add); (f.range || []).forEach(add); }
  for (const l of s?.structure?.levels || []) add(l.price);
  return [...set];
}

/**
 * Run all deterministic agents on one snapshot. A crashing agent becomes an ERROR run; the others still run.
 * @returns { status, runs[], agreement, blocking[], candidates, levels[] }   — no BUY / SELL decision here (Phase 7).
 */
export function orchestrate(s, now, { snapshotMaxAge = 180, clock = () => Date.now() } = {}) {
  const age = s?.checked_at ? now - s.checked_at : null;
  if (!s || age == null || age > snapshotMaxAge) {
    const why = !s ? "no snapshot" : `snapshot ${age} s old (collector stale)`;
    return { status: "DATA_UNAVAILABLE", reason: why, snapshot_age_s: age, runs: DETERMINISTIC.map(([a]) => ({ agent: a, kind: "deterministic", status: "SKIPPED", ms: 0, error: why, output: null })), agreement: null, blocking: [{ agent: "market_data", reason: why }], candidates: 0, levels: [] };
  }
  const runs = DETERMINISTIC.map(([agent, fn]) => {
    const t0 = clock();
    try { const o = fn(s, now); return { agent, kind: "deterministic", status: o.status === "OK" ? "OK" : o.status === "NO_DATA" ? "NO_DATA" : "DEGRADED", ms: clock() - t0, output: o }; }
    catch (e) { return { agent, kind: "deterministic", status: "ERROR", ms: clock() - t0, error: String(e?.message || e).slice(0, 200), output: null }; }
  });
  const ok = runs.filter((u) => u.output);
  const agreement = { BULLISH: [], BEARISH: [], NEUTRAL: [], UNKNOWN: [] };
  for (const u of ok) if (DIRECTIONAL.has(u.agent)) agreement[u.output.bias].push(u.agent);
  const blocking = ok.filter((u) => u.output.blocking).map((u) => ({ agent: u.agent, reason: u.output.summary }));
  const candidates = ok.reduce((n, u) => n + (u.output.candidates || 0), 0);
  return { status: runs.some((u) => u.status === "ERROR") ? "PARTIAL" : "COMPLETE", snapshot_age_s: age, runs, agreement, blocking, candidates, levels: knownLevels(ok, s) };
}

// ── AI reviewer ───────────────────────────────────────────────────────────────────────────────────────────────────
export const REVIEW_SYS = `You review the findings of a deterministic XAUUSD market-analysis engine. You are NOT a trader and you do NOT place, size or plan orders.
Rules: use only the data given; never invent prices (every number in key_levels must be copied exactly from the input); no entry, stop loss, take profit or lot size;
say NEUTRAL when the evidence is mixed. Reply with ONE JSON object and nothing else:
{"bias":"BULLISH|BEARISH|NEUTRAL","agrees_with_engine":true|false,"key_levels":[numbers from the input, max 4],"conflicts":["max 3 short items"],"risks":["max 3 short items"],"summary":"max 60 words"}`;

/** compact reviewer input: the agents' own outputs, nothing else */
export function reviewInput(a, s) {
  return {
    symbol: s.symbol, price: r(s.price), session: s.session, data_status: s.status,
    engine_agreement: Object.fromEntries(Object.entries(a.agreement || {}).map(([k, v]) => [k, v.length])),
    blocking: a.blocking.map((b) => b.agent),
    agents: a.runs.filter((u) => u.output).map((u) => ({ agent: u.agent, bias: u.output.bias, summary: u.output.summary,
      findings: u.output.findings.slice(0, 6).map((f) => ({ kind: f.kind, side: f.side, tf: f.tf, level: f.level, evidence: String(f.evidence || "").slice(0, 160) })) })),
  };
}

const ORDER_KEYS = /^(entry|entry_price|sl|stop|stop_loss|tp|tp1|tp2|take_profit|target|lot|lots|size|volume|order)$/i;
/** Strict schema check. Rejects (never repairs): bad JSON, wrong enums, order fields, and any level not present in the input. */
export function validateReview(text, levels, tol = 0.05) {
  const errors = [];
  let o = null;
  const m = String(text || "").match(/\{[\s\S]*\}/);
  try { o = m ? JSON.parse(m[0]) : null; } catch (_) { o = null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, errors: ["not a JSON object"] };
  for (const k of Object.keys(o)) if (ORDER_KEYS.test(k)) errors.push(`order field not allowed: ${k}`);
  if (!BIASES.includes(o.bias)) errors.push("bias must be BULLISH, BEARISH or NEUTRAL");
  if (typeof o.agrees_with_engine !== "boolean") errors.push("agrees_with_engine must be true or false");
  const kl = o.key_levels ?? [];
  if (!Array.isArray(kl) || kl.length > 4) errors.push("key_levels must be an array of at most 4 numbers");
  else for (const x of kl) { const v = Number(x); if (!Number.isFinite(v)) errors.push(`key level not a number: ${x}`); else if (!levels.some((l) => Math.abs(l - v) <= tol)) errors.push(`invented level: ${v}`); }
  const strs = (a, n, len, name) => { if (a == null) return []; if (!Array.isArray(a) || a.length > n || a.some((x) => typeof x !== "string")) { errors.push(`${name} must be up to ${n} strings`); return []; } return a.map((x) => x.slice(0, len)); };
  const conflicts = strs(o.conflicts, 3, 200, "conflicts"), risks = strs(o.risks, 3, 200, "risks");
  if (typeof o.summary !== "string" || !o.summary.trim()) errors.push("summary missing");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { bias: o.bias, agrees_with_engine: o.agrees_with_engine, key_levels: kl.map(Number), conflicts, risks, summary: o.summary.trim().split(/\s+/).slice(0, 80).join(" ") } };
}

/** Which engine bias does the reviewer compare against: the majority of directional agents, NEUTRAL on a tie */
export function engineBias(agreement) {
  if (!agreement) return "UNKNOWN";
  const b = agreement.BULLISH.length, s = agreement.BEARISH.length;
  return b > s ? "BULLISH" : s > b ? "BEARISH" : "NEUTRAL";
}
