// KEYZONE morning post: the 3 nearest live supply zones above price, the 3 nearest live demand zones below, and the H4 / H1 bias.
// The post shows each zone as one level (its midpoint): supply zones as Resistance R1–R3, demand zones as Support S1–S3.
// Pure functions (no I/O) so they run the same in Deno and in node tests.
import { zones } from "../_shared/intel/smc.mjs";
import { analyzeTF } from "../_shared/intel/structure.mjs";
import { aggregate, TF } from "../_shared/intel/data.mjs";
import { atrA } from "../arom-llm/ctx.mjs";

const KINDS = { ORDER_BLOCK: "OB", BREAKER: "Breaker", FVG: "FVG", IFVG: "iFVG", MITIGATION_BLOCK: "MB" };

/** nearest-first pick: a zone that overlaps one already picked only adds its label to it */
function pick(list, dist, n) {
  const out = [];
  for (const z of [...list].sort((a, b) => dist(a) - dist(b))) {
    const hit = out.find((p) => z.bottom <= p.top && z.top >= p.bottom);
    const tag = `${z.tf} ${KINDS[z.kind]}`;
    if (hit) { if (!hit.tags.includes(tag)) hit.tags.push(tag); hit.t = Math.min(hit.t, z.t); continue; }
    if (out.length < n) out.push({ top: z.top, bottom: z.bottom, tags: [tag], t: z.t });
  }
  return out;
}

/** h1: closed H1 candles {t,o,h,l,c}, oldest first. Returns null when there is not enough data. */
export function keyZones(h1, n = 3) {
  if (!Array.isArray(h1) || h1.length < 300) return null;
  const h4 = aggregate(h1, TF.H1, TF.H4);
  if (h4.length < 60) return null;
  const price = h1[h1.length - 1].c;
  const as_of = h1[h1.length - 1].t + 3600, atr4 = atrA(h4, 14).at(-1);
  // live zones found in the last 30 days, no wider than 1 H4 ATR (wide gaps are not usable levels)
  const live = [...zones(h4), ...zones(h1)].filter((z) => KINDS[z.kind] && z.state !== "INVALIDATED"
    && z.detected_at >= as_of - 30 * 86400 && z.top - z.bottom <= atr4);
  const supply = pick(live.filter((z) => z.side === "bearish" && z.bottom > price), (z) => z.bottom - price, n);
  const demand = pick(live.filter((z) => z.side === "bullish" && z.top < price), (z) => price - z.top, n);
  const t4 = analyzeTF(h4).trend, t1 = analyzeTF(h1).trend;
  const bias = t4 === t1 && t4 !== "RANGE" ? t4 : "MIXED";
  return { price, as_of, bias, h4: t4, h1: t1, supply, demand };
}

/** the single price shown for a zone: its midpoint */
export const level = (z) => Math.round((z.top + z.bottom) * 50) / 100;

const f = (x) => Number(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ICON = { BULLISH: "🟢", BEARISH: "🔴", MIXED: "⚪", RANGE: "⚪" };

export function formatPost(k, dayLabel) {
  const row = (p) => (z, i) => `${p}${i + 1}  <b>${f(level(z))}</b>  <i>${z.tags.slice(0, 3).join(", ")}</i>`;
  return [
    `🗝 <b>KEYZONE · XAUUSD</b> · ${dayLabel}`,
    `💰 Price: <b>${f(k.price)}</b>`,
    `🧭 Bias: <b>${k.bias}</b> ${ICON[k.bias]}  (H4 ${k.h4} · H1 ${k.h1})`,
    "",
    "🔴 <b>RESISTANCE</b>",
    ...(k.supply.length ? k.supply.map(row("R")).reverse() : ["— គ្មាន resistance ខាងលើនៅពេលនេះ"]),
    "",
    "🟢 <b>SUPPORT</b>",
    ...(k.demand.length ? k.demand.map(row("S")) : ["— គ្មាន support ខាងក្រោមនៅពេលនេះ"]),
    "",
    "ℹ️ Resistance / Support ជាកម្រិតយោងប៉ុណ្ណោះ មិនមែន signal ទិញ/លក់ទេ។ រង់ចាំការបញ្ជាក់នៅលើក្រាហ្វ។",
    "មិនមែនជាដំបូន្មានហិរញ្ញវត្ថុទេ។",
    "",
    "📢 Join: https://t.me/aromxtrade",
  ].join("\n");
}
