// AROM INTELLIGENCE · Phase 7 · 100-point score, hard gates, decision, signal (pure, deterministic, no network, no AI).
//
// Score per side (BULLISH / BEARISH), every point with its evidence:
//   htf      20  H4 + H1 trend agree with the side
//   sweep    20  liquidity taken on the opposite side (sweep / stop hunt / turtle soup / sweep + MSS), recent
//   shift    20  displacement / market-structure shift in the side's direction on M15 / M5, recent
//   poi      15  price at a live FVG / IFVG / order block / breaker / mitigation block of the side (halved against premium / discount)
//   crt      15  a fresh, valid, confirmed CRT plan of the side (7 while it is still forming)
//   context  10  news clear and an executable broker quote (5 when the quote is missing but news is clear)
// Grades: >= 85 A_PLUS, 70-84 WATCHLIST, < 70 REJECT.
// Hard gates override any score: analysis errors, closed market, news window, no executable quote, extreme volatility,
// H1 against the side, no plan with a liquidity target at >= minRR, and a strong opposite side (conflict).
// Decisions: BUY | SELL | WAIT | REJECT | SYSTEM_ERROR. WAIT is the normal outcome. Nothing here sizes or places orders.

const r = (x, dp = 2) => (x == null || !Number.isFinite(+x) ? null : +(+x).toFixed(dp));
const STEP = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400 };
const LC = { BULLISH: "bullish", BEARISH: "bearish" }, DIR = { BULLISH: "up", BEARISH: "down" }, OPP = { BULLISH: "BEARISH", BEARISH: "BULLISH" };
const POI = new Set(["FVG", "IFVG", "ORDER_BLOCK", "BREAKER", "MITIGATION_BLOCK"]);

export const SCORE_DEFAULT = {
  aPlus: 85, watch: 70, minRR: 2, stopBufferAtr: 0.1, maxRiskAtr: 3, validBars: 8,   // validBars of M15 (2 h)
  sweepBars: { M15: 12, H1: 6 }, shiftBars: { M5: 12, M15: 8 }, setupBars: { M15: 4, H1: 3 },
  gates: { news: true, executable: true, volatility: true },
};

const recent = (now, t, tf, bars) => t != null && now - t <= bars * STEP[tf] && now >= t - STEP[tf];
const atrOf = (s, tf) => s?.structure?.timeframes?.[tf]?.indicators?.atr14 || null;

function htf(s, side) {
  const T = s.structure?.timeframes || {}, h4 = T.H4?.trend, h1 = T.H1?.trend, opp = OPP[side];
  const pts = h1 === side && h4 === side ? 20 : h1 === side && h4 !== opp ? 14 : h1 === side ? 8 : h4 === side && h1 !== opp ? 6 : 0;
  return { pts, max: 20, evidence: `H4 ${h4 ?? "?"}, H1 ${h1 ?? "?"}`, h1_opposed: h1 === opp };
}

function sweep(s, side, now, o) {
  let best = { pts: 0, max: 20, evidence: "no recent liquidity sweep for this side" };
  const take = (pts, evidence, ref) => { if (pts > best.pts) best = { pts, max: 20, evidence, ref }; };
  for (const tf of ["H1", "M15"]) {
    const x = s.smc?.[tf]; if (!x?.ok) continue;
    for (const w of x.liquidity?.recent_sweeps || []) if (w.side === LC[side] && recent(now, w.detected_at, tf, o.sweepBars[tf]))
      take(w.scope === "external" ? 20 : 12, `${tf} ${w.kind} (${w.scope}): ${w.evidence}`, { tf, kind: w.kind, t: w.t, price: w.price, extreme: w.extreme, invalidation: w.invalidation });
    for (const u of x.setups || []) if ((u.kind === "TURTLE_SOUP" || u.kind === "SWEEP_MSS") && u.side === LC[side] && recent(now, u.detected_at, tf, o.setupBars[tf]))
      take(20, `${tf} ${u.kind}: ${u.evidence}`, { tf, kind: u.kind, t: u.t, invalidation: u.invalidation });
  }
  return best;
}

function shift(s, side, now, o) {
  let best = { pts: 0, max: 20, evidence: "no recent structure shift for this side" };
  for (const tf of ["M15", "M5"]) {
    const a = s.structure?.timeframes?.[tf]; if (!a) continue;
    for (const b of [a.last_internal_break, a.last_external_break]) {
      if (!b || b.dir !== DIR[side] || !recent(now, b.detected_at, tf, o.shiftBars[tf])) continue;
      const disp = /displacement/i.test(b.evidence || "");
      const pts = b.kind === "MSS" ? 20 : b.kind === "CHoCH" ? (disp ? 18 : 16) : disp ? 14 : 10;
      if (pts > best.pts) best = { pts, max: 20, evidence: `${tf} ${b.kind} ${b.dir} at ${b.price} (${b.scope}): ${b.evidence}`, ref: { tf, kind: b.kind, price: b.price, t: b.t } };
    }
  }
  return best;
}

function poi(s, side) {
  let best = { pts: 0, max: 15, evidence: "price not at a live zone of this side" };
  const px = s.price, pd = s.structure?.timeframes?.M15?.dealing_range?.zone || null;
  const against = pd && ((side === "BULLISH" && pd === "PREMIUM") || (side === "BEARISH" && pd === "DISCOUNT"));
  for (const tf of ["H1", "M15"]) {
    const x = s.smc?.[tf], atr = atrOf(s, tf); if (!x?.ok || !atr) continue;
    for (const z of x.zones || []) {
      if (z.side !== LC[side] || z.state === "INVALIDATED" || !POI.has(z.kind)) continue;
      const inside = px >= z.bottom && px <= z.top, dist = inside ? 0 : Math.min(Math.abs(px - z.top), Math.abs(px - z.bottom));
      let pts = inside ? 15 : dist <= 0.5 * atr ? 10 : 0;
      if (!pts) continue;
      if (against) pts = Math.round(pts / 2);
      if (pts > best.pts) best = { pts, max: 15, evidence: `${tf} ${z.state} ${z.kind} ${z.bottom}-${z.top} (${inside ? "price inside" : `${r(dist)} away`})${against ? `, against M15 ${pd}` : ""}`, ref: { tf, kind: z.kind, top: z.top, bottom: z.bottom, invalidation: z.invalidation } };
    }
  }
  return { ...best, pd };
}

function crtPts(s, side, now) {
  let best = { pts: 0, max: 15, evidence: "no CRT for this side" };
  for (const [pair, list] of Object.entries(s.crt || {})) for (const x of list || []) {
    if (x.side !== LC[side]) continue;
    const fresh = now - (x.detected_at || 0) <= 2 * (STEP[x.ref_tf] || 3600);
    const pts = x.stage === "CONFIRMED" && x.plan?.valid && fresh ? 15 : x.stage === "SWEPT" || x.stage === "RECLAIMED" ? 7 : 0;
    if (pts > best.pts) best = { pts, max: 15, evidence: `${pair} CRT ${x.stage}: ${x.evidence}`, ref: x };
  }
  return best;
}

function context(s) {
  const clear = !!s.news?.trade_allowed;
  const pts = clear && s.executable ? 10 : clear ? 5 : 0;
  return { pts, max: 10, evidence: `news ${s.news?.state ?? "UNKNOWN"}, ${s.executable ? "executable broker quote" : "no executable broker quote"}` };
}

/** All targets for a side beyond the entry: liquidity pools and unswept reference levels */
function targets(s, side, entry) {
  const out = [];
  for (const tf of ["M15", "H1"]) for (const p of s.smc?.[tf]?.liquidity?.pools || []) if ((side === "BULLISH" && p.kind === "BSL") || (side === "BEARISH" && p.kind === "SSL")) out.push({ price: p.price, label: `${tf} ${p.kind} (${p.scope})` });
  for (const l of s.structure?.levels || []) if (!l.swept) out.push({ price: l.price, label: l.kind });
  return out.filter((x) => Number.isFinite(x.price) && (side === "BULLISH" ? x.price > entry : x.price < entry)).sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
}

/** Deterministic plan from the strongest evidence of the side: a valid CRT plan, else a recent SMC setup. MARKET entry at the current price. */
export function buildPlan(s, side, comps, now, o = SCORE_DEFAULT) {
  const atr = atrOf(s, "M15"), px = s.price;
  if (!atr || !Number.isFinite(px)) return { valid: false, reason: "no ATR / price" };
  let source = null, stop = null;
  const c = comps.crt.ref;
  if (comps.crt.pts === 15 && c?.plan?.valid) { source = { kind: "CRT", tf: `${c.ref_tf}/${c.entry_tf}`, t: c.sweep_t, evidence: c.evidence }; stop = c.plan.stop; }
  else {
    for (const tf of ["M15", "H1"]) {
      const u = (s.smc?.[tf]?.setups || []).find((u) => u.side === LC[side] && u.invalidation?.price != null && recent(now, u.detected_at, tf, o.setupBars[tf]) && u.pd_ok !== false);
      if (u) { source = { kind: u.kind, tf, t: u.t, evidence: u.evidence }; stop = side === "BULLISH" ? u.invalidation.price - o.stopBufferAtr * atr : u.invalidation.price + o.stopBufferAtr * atr; break; }
    }
  }
  if (!source) return { valid: false, reason: "no setup candidate (CRT plan or SMC setup) for this side" };
  const entry = px, risk = side === "BULLISH" ? entry - stop : stop - entry;
  if (!(risk > 0)) return { valid: false, source, reason: "price is already beyond the setup's invalidation" };
  if (risk > o.maxRiskAtr * atr) return { valid: false, source, reason: `stop ${r(risk / atr, 1)} ATR away (max ${o.maxRiskAtr})` };
  const T = targets(s, side, entry), tp = T.find((x) => Math.abs(x.price - entry) / risk >= o.minRR);
  if (!tp) return { valid: false, source, reason: `no liquidity target at >= ${o.minRR}R` };
  const tp1 = T.find((x) => Math.abs(x.price - entry) / risk >= 1 && Math.abs(x.price - entry) < Math.abs(tp.price - entry));
  return { valid: true, source, entry_type: "MARKET", entry: r(entry), stop: r(stop), tp1: tp1 ? r(tp1.price) : null, tp1_label: tp1?.label || null, tp: r(tp.price), tp_label: tp.label,
    risk: r(risk), rr: r(Math.abs(tp.price - entry) / risk), valid_until: now + o.validBars * STEP.M15, note: "spread not included: no broker quote in the price" };
}

export function scoreSide(s, side, now, o = SCORE_DEFAULT) {
  const comps = { htf: htf(s, side), sweep: sweep(s, side, now, o), shift: shift(s, side, now, o), poi: poi(s, side), crt: crtPts(s, side, now), context: context(s) };
  const score = Object.values(comps).reduce((n, c) => n + c.pts, 0);
  return { side, score, grade: score >= o.aPlus ? "A_PLUS" : score >= o.watch ? "WATCHLIST" : "REJECT", components: comps };
}

/**
 * @param s  the market snapshot (intel-data)   @param a  the orchestrator analysis (agents.mjs orchestrate)
 * @returns { decision, side, score, grade, reason, gates[], sides{}, plan, signal, setup_decision }
 *          setup_decision = the decision with only the setup gates (no news / quote / volatility gates): used by the history replay.
 */
export function decide(s, a, now, opt = {}) {
  const o = { ...SCORE_DEFAULT, ...opt, gates: { ...SCORE_DEFAULT.gates, ...(opt.gates || {}) } };
  const base = (decision, reason, extra = {}) => ({ decision, side: null, score: null, grade: null, reason, gates: [], sides: null, plan: null, signal: null, setup_decision: decision, ...extra });
  if (!a || a.status === "SYSTEM_ERROR" || a.runs?.some((u) => u.status === "ERROR")) return base("SYSTEM_ERROR", "an agent failed: no decision on partial analysis");
  if (!s || a.status === "DATA_UNAVAILABLE") return base("WAIT", "market data unavailable: " + (a?.reason || "no snapshot"));
  if (s.market_open === false) return base("WAIT", "market closed");

  const sides = { BULLISH: scoreSide(s, "BULLISH", now, o), BEARISH: scoreSide(s, "BEARISH", now, o) };
  const best = sides.BULLISH.score === sides.BEARISH.score ? null : sides.BULLISH.score > sides.BEARISH.score ? sides.BULLISH : sides.BEARISH;
  const summary = Object.fromEntries(Object.entries(sides).map(([k, v]) => [k, { score: v.score, grade: v.grade, components: Object.fromEntries(Object.entries(v.components).map(([n, c]) => [n, { pts: c.pts, max: c.max, evidence: c.evidence }])) }]));
  if (!best) return base("WAIT", `no side leads (both ${sides.BULLISH.score})`, { sides: summary });

  const plan = buildPlan(s, best.side, best.components, now, o), other = sides[OPP[best.side]];
  const g = (code, pass, detail, kind) => ({ code, pass, detail, kind });
  const setupGates = [
    g("HTF_NOT_OPPOSED", !best.components.htf.h1_opposed, best.components.htf.evidence, "setup"),
    g("PLAN_VALID", plan.valid, plan.valid ? `${plan.source.kind} · RR ${plan.rr}` : plan.reason, "setup"),
    g("NO_CONFLICT", other.score < o.watch, `opposite side ${other.score}`, "setup"),
  ];
  const vol = s.structure?.timeframes?.M15?.indicators?.volatility?.regime;
  const marketGates = [
    o.gates.news && g("NEWS_CLEAR", !!s.news?.trade_allowed, s.news ? `${s.news.state}: ${s.news.reason}` : "news unknown", "market"),
    o.gates.executable && g("EXECUTABLE_QUOTE", !!s.executable, s.executable ? "broker quote fresh, spread ok" : `data ${s.status}: no executable broker quote`, "market"),
    o.gates.volatility && g("VOLATILITY_OK", vol !== "EXTREME", `M15 volatility ${vol ?? "?"}`, "market"),
  ].filter(Boolean);
  const gates = [...setupGates, ...marketGates];
  const head = { side: best.side, score: best.score, grade: best.grade, gates, sides: summary, plan };
  const act = best.side === "BULLISH" ? "BUY" : "SELL";

  // setup decision (score + setup gates only)
  const setupFail = setupGates.find((x) => !x.pass);
  const setup_decision = best.grade === "REJECT" ? (plan.source ? "REJECT" : "WAIT") : best.grade === "WATCHLIST" || setupFail ? "WAIT" : act;

  let decision, reason, status = null;
  if (best.grade === "REJECT") { decision = plan.source ? "REJECT" : "WAIT"; reason = plan.source ? `setup scored ${best.score} < ${o.watch}` : `no setup (best side ${best.score})`; }
  else if (setupFail) { decision = "WAIT"; reason = `${best.grade} ${best.side} ${best.score} but ${setupFail.code} failed: ${setupFail.detail}`; status = plan.valid ? "BLOCKED" : null; }
  else if (best.grade === "WATCHLIST") { decision = "WAIT"; reason = `${best.side} ${best.score}: watchlist (needs ${o.aPlus})`; status = "WATCHLIST"; }
  else {
    const mf = marketGates.find((x) => !x.pass);
    if (mf) { decision = "WAIT"; reason = `A+ ${best.side} ${best.score} blocked by ${mf.code}: ${mf.detail}`; status = "BLOCKED"; }
    else { decision = act; reason = `A+ ${best.side} ${best.score}; all gates passed; waiting for the risk engine`; status = "PENDING_RISK"; }
  }
  const signal = status && plan.valid ? {
    side: act, grade: best.grade, score: best.score, status, entry_type: plan.entry_type, entry: plan.entry, stop: plan.stop, tp1: plan.tp1, tp: plan.tp, rr: plan.rr,
    valid_until: plan.valid_until, source: plan.source, dedupe_key: `${s.symbol}|${act}|${plan.source.kind}|${plan.source.tf}|${plan.source.t}`,
    reason, gates: gates.filter((x) => !x.pass).map((x) => x.code),
  } : null;
  return { decision, reason, ...head, signal, setup_decision };
}

/** Lifecycle of an open signal at the latest price: INVALIDATED (stop touched), TARGET_PASSED (tp reached before any fill), EXPIRED (time). */
export function signalUpdate(sig, price, now) {
  if (!["PENDING_RISK", "WATCHLIST", "BLOCKED", "RISK_APPROVED"].includes(sig.status) || !Number.isFinite(price)) return null;
  const long = sig.side === "BUY";
  if (long ? price <= sig.stop : price >= sig.stop) return { status: "INVALIDATED", note: `price ${r(price)} reached the stop ${sig.stop}` };
  if (long ? price >= sig.tp : price <= sig.tp) return { status: "TARGET_PASSED", note: `price ${r(price)} reached the target ${sig.tp} before any fill` };
  if (now >= sig.valid_until) return { status: "EXPIRED", note: "validity window ended" };
  return null;
}
