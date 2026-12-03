// AROM INTELLIGENCE · the deterministic read on one snapshot (Layers B + C), shared by intel-data (live) and the history replay,
// so both run exactly the same code. Pure: no network, no database. Errors are returned, never swallowed silently.
import { aggregate, TF } from "./data.mjs";
import { topDown } from "./structure.mjs";
import { smcRead } from "./smc.mjs";
import { crt } from "./crt.mjs";

export function enrich(snap, feed, now, symbol = "XAUUSD") {
  const errors = {};
  if (snap.status === "DATA_UNAVAILABLE") return errors;
  try {
    const h1 = feed.H1.candles, td = topDown({ H4: aggregate(h1, TF.H1, TF.H4), H1: h1.slice(-1000), M15: feed.M15.candles.slice(-1000), M5: feed.M5.candles.slice(-1000) }, symbol, now);
    const slim = (a) => a.ok ? { trend: a.trend, internal_trend: a.internal_trend, last_external_break: a.last_external_break, last_internal_break: a.last_internal_break, dealing_range: a.dealing_range, indicators: a.indicators } : { ok: false, reason: a.reason };
    snap.structure = { macro_h4: td.macro_h4, bias_h1: td.bias_h1, structure_m15: td.structure_m15, entry_m5: td.entry_m5, alignment: td.alignment, levels: td.levels,
      timeframes: Object.fromEntries(Object.entries(td.timeframes).map(([k, v]) => [k, slim(v)])) };
  } catch (e) { snap.structure = null; errors.structure = String(e?.message || e).slice(0, 200); }
  // ICT / SMC zones, liquidity and setup candidates (M15, H1) + CRT (H1 range → M5 entry, H4 range → M15 entry)
  try {
    const h1 = feed.H1.candles.slice(-1000), h4 = aggregate(feed.H1.candles, TF.H1, TF.H4), m15 = feed.M15.candles.slice(-1000), m5 = feed.M5.candles.slice(-1000);
    const pd = (k) => snap.structure?.timeframes?.[k]?.dealing_range?.zone;
    const live = (a) => a.filter((x) => !["INVALIDATED", "FAILED"].includes(x.stage));
    snap.smc = { M15: smcRead(m15, { pdZone: pd("M15") }), H1: smcRead(h1, { pdZone: pd("H1") }) };
    snap.crt = { H1_M5: live(crt(h1, m5, { lookback: 6 })), H4_M15: live(crt(h4, m15, { lookback: 4 })) };
  } catch (e) { snap.smc = null; snap.crt = null; errors.smc = String(e?.message || e).slice(0, 200); }
  return errors;
}
