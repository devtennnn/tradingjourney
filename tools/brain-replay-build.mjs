// AROM Market Brain replay set: every signal the REAL ai-telegram engine fires on an M1 gold file, with the brain's market read and the
// anonymised panel prompt built ONLY from candles closed before the signal, plus its realised R (spread charged). Output: JSONL.
// Usage: MODES=intraday,intraday_v2,swing,swing_v2,swing_brt node tools/brain-replay-build.mjs <m1.csv> [spread=0.40] [unused] [out.jsonl]
// M1 candles -> M5 / M15 / H1 (gold market hours only, as /api/candles), every closed candle evaluated as the live bot would, one-at-a-time rule kept,
// realized R exactly as ai-telegram stores r_result, spread charged per trade as spread / risk.
import fs from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSV = process.argv[2], SPREAD = +(process.argv[3] || 0.40), CHECK = +(process.argv[4] || 0), OUT = process.argv[5] || '.';
if (!CSV) { console.error('usage: node tools/brain-replay-build.mjs <m1.csv> [spread] [unused] [out.jsonl]'); process.exit(1); }
const { marketRead, panelPrompt } = await import(path.join(ROOT, 'supabase/functions/ai-brain/brain.mjs'));
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tgbt-')), 'engine.mjs');
fs.writeFileSync(tmp, fs.readFileSync(path.join(ROOT, 'supabase/functions/ai-telegram/engine.ts'), 'utf8'));   // engine.ts is plain JS
const AiEng = (await import(tmp)).default;
const MODES = (process.env.MODES || 'swing,swing_brt,swing_v2,swing_smc,intraday_v2,intraday_pat,intraday_srb,intraday,swing_v2h,intraday_judas,m5,intraday_smc,intraday_lbo,swing_pdb,intraday_ictc,intraday_msnr').split(',');
const KEEP = { 300: 1000, 900: 1500, 3600: 2400 };

// market hours as /api/candles (gold = CME: closed Fri 17:00 -> Sun 18:00 New York + daily 17:00 break)
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
const hourCache = new Map();
function closed(t) {
  const hk = t - (t % 3600); let v = hourCache.get(hk);
  if (v === undefined) { const p = NY.formatToParts(new Date(hk * 1000)), wd = p.find((x) => x.type === 'weekday').value, h = +p.find((x) => x.type === 'hour').value;
    v = wd === 'Sat' || (wd === 'Fri' && h >= 17) || (wd === 'Sun' && h < 18) || h === 17; hourCache.set(hk, v); }
  return v;
}
const m1 = [];
for (const ln of fs.readFileSync(CSV, 'utf8').split('\n')) { const p = ln.split(','); if (p.length < 5) continue;
  const t = +p[0]; if (!isFinite(t) || closed(t)) continue; m1.push({ t, o: +p[1], h: +p[2], l: +p[3], c: +p[4] }); }
m1.sort((a, b) => a.t - b.t);
function agg(step) { const out = []; let cur = null;
  for (const b of m1) { const k = Math.floor(b.t / step) * step;
    if (!cur || cur.t !== k) { if (cur) out.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; } }
  if (cur) out.push(cur); return out; }
const series = {}; for (const s of [300, 900, 3600]) series[s] = agg(s);
const news = () => true;   // past news not replayed: the ±30 min high-impact news gate is treated as clear

const rOf = (M, s, sim) => {
  const r = sim.res, hits = r === 'sl' || r === 'expired' ? 0 : +r.slice(2, 3), rr = M.rr || [1, 2];
  if (r === 'sl') return -1;
  if (M.mktExit && r === 'expired' && sim.exitPx != null && s.risk > 0) return ((sim.exitPx - s.entry) * (s.side === 'BUY' ? 1 : -1)) / s.risk;
  if (r === 'expired') return 0;
  return hits >= 2 ? (rr[0] + rr[1]) / 2 : hits === 1 ? rr[0] / 2 : 0;
};
const sum = (a) => a.reduce((x, y) => x + y, 0);
function boot(a, n = 2000) { if (a.length < 2) return [null, null]; const ms = [];
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < n; k++) { let s = 0; for (let j = 0; j < a.length; j++) s += a[Math.floor(rnd() * a.length)]; ms.push(s / a.length); }
  ms.sort((x, y) => x - y); return [ms[Math.floor(n * 0.025)], ms[Math.floor(n * 0.975)]]; }
function stats(tr, key) { const a = tr.map((x) => x[key]), w = a.filter((x) => x > 0), l = a.filter((x) => x < 0);
  let eq = 0, pk = 0, dd = 0; for (const x of a) { eq += x; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
  const ci = boot(a);
  return { n: a.length, win: a.length ? +(100 * w.length / a.length).toFixed(0) : null, avg: a.length ? +(sum(a) / a.length).toFixed(3) : null, total: +sum(a).toFixed(1),
    pf: l.length ? +(sum(w) / -sum(l)).toFixed(2) : null, maxDD: +dd.toFixed(1), ci95: ci.map((x) => (x == null ? null : +x.toFixed(2))) }; }


/** closed candles of series s at time T (a candle is closed when t + step <= T), last k */
function upTo(s, step, T, k) { let lo = 0, hi = s.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid].t + step <= T) lo = mid + 1; else hi = mid; } return s.slice(Math.max(0, lo - k), lo); }
const lines = []; let skipped = 0;
for (const mk of MODES) {
  const M = AiEng.MODES[mk]; if (!M) continue;
  const m = series[M.base], P = AiEng.prep(m, null, mk, 'XAUUSD');
  let openUntil = -1;
  for (let i = 120; i < m.length - 1; i++) {
    const ev = AiEng.evalAt(P, i, news); if (!ev.signal) continue;
    const s = ev.signal;
    if (M.one && i <= openUntil) continue;
    const sim = AiEng.simulate(m, i, { side: s.side, sl: s.sl, tp1: s.tp1, tp2: s.tp2, tp3: s.tp3 }, M.maxBars);
    if (sim.res === 'open' || sim.res.endsWith('+')) continue;
    const R = rOf(M, s, sim), risk = Math.abs(s.entry - s.sl), cost = risk > 0 ? SPREAD / risk : 0;
    const endI = m.findIndex((b, k) => k > i && b.t >= sim.end); openUntil = endI < 0 ? m.length : endI;
    const T = m[i].t + M.base, h1 = upTo(series[3600], 3600, T, 2400), m15 = upTo(series[900], 900, T, 400);
    const sig = { side: s.side, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, t: T, mode: mk, tf: M.base };
    const read = marketRead(h1, m15, sig); if (!read) { skipped++; continue; }
    lines.push(JSON.stringify({ id: `${mk}:${T}`, mode: mk, side: s.side, t: T, res: sim.res, r: +R.toFixed(3), net: +(R - cost).toFixed(3), read, prompt: panelPrompt(read, h1, m15, s.entry) }));
  }
}
fs.writeFileSync(OUT, lines.join('\n') + '\n');
console.log('rows', lines.length, 'skipped (not enough history)', skipped, '->', OUT);
