// GLEM candle data service: the only place candles enter the engine.
// Real candles come from the site's own provider route (/api/candles: Binance XAUT shifted to verified spot). Nothing is generated:
// invalid candles are dropped and reported, gaps are reported (not filled), the still-forming candle is never used.
'use strict';
const { goldClosed } = require('./time');

/** normalise one provider array into sorted, validated, de-duplicated closed candles + a quality report */
function normalize(raw, step, opts = {}) {
  const now = opts.now != null ? opts.now : Math.floor(Date.now() / 1000);
  const report = { received: Array.isArray(raw) ? raw.length : 0, invalid: [], misaligned: 0, duplicates: 0, incompleteDropped: 0, gaps: [], missingCandles: 0, stale: false, lastClose: null, ageSec: null };
  if (!Array.isArray(raw)) return { candles: [], report };
  const byT = new Map();
  for (const r of raw) {
    let t = Number(r && (r.t ?? r.time ?? r.timestamp));
    if (t > 1e12) t = Math.floor(t / 1000);              // milliseconds -> seconds
    const o = Number(r.o ?? r.open), h = Number(r.h ?? r.high), l = Number(r.l ?? r.low), c = Number(r.c ?? r.close), v = Number(r.v ?? r.volume ?? 0);
    const ok = [t, o, h, l, c].every(Number.isFinite) && o > 0 && l > 0 && h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
    if (!ok) { report.invalid.push({ t: Number.isFinite(t) ? t : null, reason: 'bad OHLC' }); continue; }
    if (t % step !== 0) { report.misaligned++; continue; }    // not on this timeframe's grid: rejected, never snapped
    if (byT.has(t)) report.duplicates++;
    byT.set(t, { t, o, h, l, c, v: Number.isFinite(v) ? v : 0 });
  }
  let candles = [...byT.values()].sort((a, b) => a.t - b.t);
  // the candle still forming (its close is in the future) is never used for structure
  while (candles.length && candles[candles.length - 1].t + step > now) { candles.pop(); report.incompleteDropped++; }
  // gaps during open market hours (weekends and the daily break are expected)
  for (let i = 1; i < candles.length; i++) {
    const d = candles[i].t - candles[i - 1].t;
    if (d > step) {
      let miss = 0; for (let t = candles[i - 1].t + step; t < candles[i].t; t += step) if (!goldClosed(t)) miss++;
      if (miss > 0) { report.gaps.push({ from: candles[i - 1].t + step, to: candles[i].t, missing: miss }); report.missingCandles += miss; }
    }
  }
  if (candles.length) {
    const last = candles[candles.length - 1]; report.lastClose = last.t + step; report.ageSec = now - report.lastClose;
    // stale: the last close is several candles old while the market was open in between
    const staleAfter = (opts.staleCandles || 3) * step;
    if (report.ageSec > staleAfter) { let open = false; for (let t = report.lastClose; t < now; t += Math.max(60, Math.floor(step / 4))) if (!goldClosed(t)) { open = true; break; } report.stale = open; }
  }
  return { candles, report };
}

/** build higher-timeframe candles from closed lower ones (H4 from H1). Buckets on the UTC grid (00, 04, 08 … UTC);
    a bucket is returned only once its last source candle has closed, so the H4 candle still forming is never used. */
function aggregate(candles, fromStep, toStep) {
  const out = []; let cur = null;
  for (const b of candles) {
    const t = b.t - (b.t % toStep);
    if (!cur || cur.t !== t) { if (cur) out.push(cur); cur = { t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; }
  }
  if (cur) out.push(cur);
  const lastSrcClose = candles.length ? candles[candles.length - 1].t + fromStep : 0;
  return out.filter((b) => b.t + toStep <= lastSrcClose);
}

/** align all timeframes to one moment without throwing away closed lower-timeframe candles.
    A feed whose last candle closed at L (step s) is known complete only up to L + s - 1 (its next candle has not closed yet);
    the common bound is the earliest of those, so no feed may hold a candle that closed after another feed stopped reporting.
    (A slow timeframe whose next candle is simply still forming does not hold the fast ones back.) asOf = latest kept close. */
function synchronize(byTf, steps) {
  const live = Object.entries(byTf).filter(([, c]) => c && c.length);
  if (!live.length) return { asOf: null, byTf, trimmed: {} };
  const bound = Math.min(...live.map(([tf, c]) => c[c.length - 1].t + 2 * steps[tf] - 1));
  const out = {}, trimmed = {}; let asOf = null;
  for (const [tf, c] of Object.entries(byTf)) {
    const keep = (c || []).filter((b) => b.t + steps[tf] <= bound);
    trimmed[tf] = (c || []).length - keep.length; out[tf] = keep;
    if (keep.length) asOf = Math.max(asOf || 0, keep[keep.length - 1].t + steps[tf]);
  }
  return { asOf, byTf: out, trimmed };
}

/** fetch real candles from the site's own provider route (fixed origin, never built from a request header) */
async function fetchCandles(origin, tfMinutes, { full = false, fetchFn = fetch, timeoutMs = 15000 } = {}) {
  const url = `${origin.replace(/\/+$/, '')}/api/candles?symbol=XAUUSD&tf=${tfMinutes}${full ? '&full=1' : ''}`;
  const r = await fetchFn(url, { headers: { 'User-Agent': 'arom-glem/1.0' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`candles tf=${tfMinutes}: HTTP ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j.candles)) throw new Error(`candles tf=${tfMinutes}: no candles`);
  return { candles: j.candles, source: j.source || null, delayed: !!j.delayed };
}

/** load and clean every timeframe: M1, M5, M15, H1 from the provider, H4 built from H1 */
async function loadMarketData(origin, cfg, { now = Math.floor(Date.now() / 1000), fetchFn = fetch } = {}) {
  const want = { M1: [1, false], M5: [5, false], M15: [15, false], H1: [60, true] };
  if (!cfg.includeM1) delete want.M1;
  const res = await Promise.allSettled(Object.entries(want).map(([, [m, full]]) => fetchCandles(origin, m, { full, fetchFn })));
  const raw = {}, sources = {}, errors = [];
  Object.keys(want).forEach((tf, i) => {
    if (res[i].status === 'fulfilled') { raw[tf] = res[i].value.candles; sources[tf] = { source: res[i].value.source, delayed: res[i].value.delayed }; }
    else errors.push({ timeframe: tf, error: String(res[i].reason && res[i].reason.message || res[i].reason) });
  });
  return { raw, sources, errors, now };
}

module.exports = { normalize, aggregate, synchronize, fetchCandles, loadMarketData };
