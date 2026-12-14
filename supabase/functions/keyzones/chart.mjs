// KEYZONE chart card: a pure function that returns an SVG string (1080 x 760). index.ts turns it into a PNG for Telegram.
// Draws the last H1 candles, the resistance (red) and support (green) lines from keyZones() (one line per zone, at its midpoint),
// the live price line and the bias.
// Only Latin text: the PNG renderer has Inter fonts only (no Khmer, no colour emoji). The Khmer text stays in the caption.

import { level } from "./lib.mjs";

const W = 1080, H = 760;
const C = { bg1: "#0a1a13", bg2: "#06100b", grid: "#ffffff10", line: "#23443a", text: "#eaf5ee", muted: "#8fa89a", dim: "#5f7a6c",
  lime: "#b9f25a", up: "#2ee6a0", down: "#ff5d73", res: "#ff5d73", sup: "#2ee6a0", gray: "#9aa7a0" };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f2 = (x) => Number(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 22}" font-weight="${o.w || 600}" fill="${o.fill || C.text}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.ls ? ` letter-spacing="${o.ls}"` : ""}>${esc(s)}</text>`;
const R = (x, y, w, h, o = {}) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="${o.rx ?? 0}" fill="${o.fill || "none"}"${o.fo != null ? ` fill-opacity="${o.fo}"` : ""}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw || 1.5}"` : ""}${o.so != null ? ` stroke-opacity="${o.so}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}/>`;

/** spread label centres so no two are closer than gap, keeping them inside [lo, hi] */
function spread(ys, gap, lo, hi) {
  const idx = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]), out = new Array(ys.length);
  let prev = -Infinity;
  for (const [y, i] of idx) { const v = Math.max(y, prev + gap, lo); out[i] = v; prev = v; }
  // push back up if the last ones ran past the bottom
  let next = Infinity;
  for (let j = idx.length - 1; j >= 0; j--) { const i = idx[j][1]; out[i] = Math.min(out[i], next - gap, hi); next = out[i]; }
  return out;
}

/** k: keyZones() result. h1: the same closed H1 candles. dayLabel: e.g. "Mon 14 Dec". bars: how many H1 candles to show. */
export function chartSvg(k, h1, dayLabel, bars = 96) {
  const cs = h1.slice(-bars);
  const L = 40, Rt = 830, Tp = 168, Bt = 688; // chart box; labels live right of Rt
  const zs = [...k.supply.map((z, i) => ({ ...z, side: "R", n: i + 1 })), ...k.demand.map((z, i) => ({ ...z, side: "S", n: i + 1 }))];
  zs.forEach((z) => { z.lv = level(z); });
  let lo = Math.min(...cs.map((c) => c.l), ...zs.map((z) => z.lv), k.price), hi = Math.max(...cs.map((c) => c.h), ...zs.map((z) => z.lv), k.price);
  const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const y = (p) => Tp + (hi - p) / (hi - lo) * (Bt - Tp);
  const step = (Rt - L) / cs.length, x = (i) => L + step * (i + 0.5), bw = Math.max(2, step * 0.62);
  const t0 = cs[0].t, tEnd = cs[cs.length - 1].t + 3600;
  const xt = (t) => t <= t0 ? L : t >= tEnd ? Rt : L + (t - t0) / (tEnd - t0) * (Rt - L);

  // grid + price axis
  let grid = "", ticks = "";
  const span = hi - lo, raw = span / 6, mag = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw);
  for (let p = Math.ceil(lo / st) * st; p <= hi; p += st) grid += `<line x1="${L}" x2="${Rt}" y1="${y(p).toFixed(1)}" y2="${y(p).toFixed(1)}" stroke="${C.grid}"/>`, ticks += T(L + 4, y(p) - 6, f2(p).replace(/\.00$/, ""), { size: 15, w: 500, fill: C.muted });
  // day separators
  for (let i = 1; i < cs.length; i++) if (new Date((cs[i].t + 7 * 3600) * 1000).getUTCDate() !== new Date((cs[i - 1].t + 7 * 3600) * 1000).getUTCDate())
    grid += `<line x1="${(L + step * i).toFixed(1)}" x2="${(L + step * i).toFixed(1)}" y1="${Tp}" y2="${Bt}" stroke="${C.grid}" stroke-dasharray="4 6"/>`;

  // resistance / support lines (behind candles), labels on the right
  let zones = "", lines = "";
  const ys = spread(zs.map((z) => y(z.lv)), 30, Tp + 12, Bt - 12);
  zs.forEach((z, i) => {
    const col = z.side === "R" ? C.res : C.sup, ly0 = y(z.lv).toFixed(1), ly = ys[i];
    lines += `<line x1="${L}" x2="${Rt}" y1="${ly0}" y2="${ly0}" stroke="${col}" stroke-width="2.4" stroke-opacity=".9"/>`;
    zones += `<path d="M ${Rt} ${ly0} L ${Rt + 10} ${ly.toFixed(1)}" stroke="${col}" stroke-opacity=".7" stroke-width="1.5" fill="none"/>`;
    zones += R(Rt + 12, ly - 13, 40, 26, { rx: 6, fill: col, fo: 0.9 }) + T(Rt + 32, ly + 6, `${z.side}${z.n}`, { size: 16, w: 800, fill: "#06100b", anchor: "middle" });
    zones += T(Rt + 62, ly + 7, f2(z.lv), { size: 19, w: 700, fill: C.text });
  });

  // candles
  let candles = "";
  cs.forEach((c, i) => {
    const col = c.c >= c.o ? C.up : C.down, cx = x(i).toFixed(1), top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    candles += `<line x1="${cx}" x2="${cx}" y1="${y(c.h).toFixed(1)}" y2="${y(c.l).toFixed(1)}" stroke="${col}" stroke-width="1.4"/>`;
    candles += R(x(i) - bw / 2, top, bw, Math.max(1.2, bot - top), { fill: col });
  });

  // live price line + tag
  const py = y(k.price);
  const price = `<line x1="${L}" x2="${Rt}" y1="${py.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${C.lime}" stroke-width="1.6" stroke-dasharray="7 6"/>`
    + R(L + 6, py - 15, 120, 30, { rx: 7, fill: C.lime }) + T(L + 66, py + 6, f2(k.price), { size: 17, w: 800, fill: "#06100b", anchor: "middle" });

  // header
  const biasCol = k.bias === "BULLISH" ? C.up : k.bias === "BEARISH" ? C.down : C.gray;
  const logo = `<g transform="translate(40,34) scale(0.1115) translate(-196,-205)">
    <path d="M 295 240 H 712 V 618 H 604 V 348 H 295 Z" fill="${C.lime}"/>
    <path d="M 658 294 L 327 572 A 79 79 0 0 0 378 708 H 750" fill="none" stroke="${C.lime}" stroke-width="108" stroke-linejoin="round"/></g>`;
  const bw2 = 46 + String(k.bias).length * 15;
  const head = logo + T(126, 78, "AROM TRADE", { size: 30, w: 800, fill: C.lime, ls: 3 })
    + T(W - 40, 62, "KEYZONE · XAUUSD", { size: 30, w: 800, anchor: "end", ls: 1 })
    + T(W - 40, 94, `${dayLabel} · H1 chart · zones H4 + H1`, { size: 18, w: 500, fill: C.muted, anchor: "end" })
    + R(40, 116, bw2, 36, { rx: 18, fill: biasCol, fo: 0.15, stroke: biasCol, sw: 1.5 }) + T(40 + bw2 / 2, 140, `BIAS ${k.bias}`, { size: 17, w: 800, fill: biasCol, anchor: "middle", ls: 1 })
    + T(56 + bw2, 140, `H4 ${k.h4} · H1 ${k.h1}`, { size: 17, w: 600, fill: C.muted })
    + `<circle cx="${W - 260}" cy="134" r="7" fill="${C.res}"/>` + T(W - 246, 140, "Resistance", { size: 17, w: 600, fill: C.muted })
    + `<circle cx="${W - 125}" cy="134" r="7" fill="${C.sup}"/>` + T(W - 111, 140, "Support", { size: 17, w: 600, fill: C.muted });
  const foot = T(40, 730, "Levels are reference areas, not buy / sell signals. Not financial advice.", { size: 16, w: 500, fill: C.dim })
    + T(W - 40, 730, "aromx.trade", { size: 18, w: 700, fill: C.lime, anchor: "end" });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg1}"/><stop offset="1" stop-color="${C.bg2}"/></linearGradient>
<clipPath id="plot"><rect x="${L}" y="${Tp}" width="${Rt - L}" height="${Bt - Tp}"/></clipPath></defs>
${R(0, 0, W, H, { fill: "url(#bg)" })}${R(1, 1, W - 2, H - 2, { stroke: C.line, sw: 2 })}
${head}
${R(L, Tp, Rt - L, Bt - Tp, { rx: 0, fill: "#000", fo: 0.18, stroke: C.line, sw: 1 })}
<g clip-path="url(#plot)">${grid}${lines}${candles}<g stroke="#06100b" stroke-width="4" paint-order="stroke">${ticks}</g>${price}</g>
${zones}
${foot}
</svg>`;
}
