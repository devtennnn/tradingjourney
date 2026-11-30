// SiftingIO spot price (https://sifting.io/docs/live/trade), key in Vercel env SIFTING_API_KEY (or the older SIFTINGIO_API_KEY). Server only.
// Quota guard: one upstream call per instance at most every SIFTING_MIN_MS (default 2000 ms; the CDN cache in front of /api/live shares
// the answer between all visitors). A 429 (monthly quota or per-second limit) pauses calls for Retry-After seconds (at least 60 s,
// 10 minutes when no header), and 401/403 pause for 30 minutes, so a bad key or an empty quota never turns into a stream of failing calls.
// The last rate-limit headers are kept so /api/live?debug=1 can show the plan's limits without spending an extra call.
const KEY = () => process.env.SIFTING_API_KEY || process.env.SIFTINGIO_API_KEY || '';
const VENUE = {XAUUSD: 'commodities', XAGUSD: 'commodities', EURUSD: 'forex', GBPUSD: 'forex', USDJPY: 'forex', BTCUSD: 'crypto'};
const S = {memo: {}, pauseUntil: 0, last: null, gapMs: 0};
// Quota-aware pace: spread the calls that are left over the rest of the month (the plan's monthly quota, read from the
// x-quota-remaining header of every answer), keeping 10 % in reserve and assuming up to 3 server instances call at once.
// On the Free plan (10,000 calls a month) that is about one call every 5-6 minutes; on Pro (5,000,000) it reaches the 2 s floor.
function paceMs(remaining) {
  if (!isFinite(remaining)) return 0;
  const now = new Date(), end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), left = Math.max(60e3, end - now.getTime());
  return remaining <= 0 ? left : Math.ceil(left / Math.max(1, remaining * 0.9 / 3));
}

async function siftPrice(sym) {
  const key = KEY(), venue = VENUE[sym];
  if (!key) throw new Error('sifting: no key');
  if (!venue) throw new Error('sifting: symbol not mapped');
  const now = Date.now(), m = S.memo[sym], minMs = Math.max(500, Number(process.env.SIFTING_MIN_MS) || 2000, S.gapMs);
  if (m && now - m.fetchedAt < minMs) return {...m.v, lag: Math.max(0, Math.round((now - m.v.tMs) / 1000))};   // cached answer, age counted from the trade time
  if (now < S.pauseUntil) throw new Error('sifting: paused ' + Math.ceil((S.pauseUntil - now) / 1000) + ' s (' + (S.last && S.last.status) + ')');
  const t0 = Date.now();
  const r = await fetch(`https://api.sifting.io/v1/last/trade/${venue}/${sym}`, {headers: {'X-API-Key': key, Accept: 'application/json'}, signal: AbortSignal.timeout(3000)});
  const rl = {}; for (const [k, v] of r.headers.entries()) if (/ratelimit|retry-after|quota|tier/i.test(k)) rl[k] = String(v).slice(0, 40);
  S.last = {status: r.status, ms: Date.now() - t0, at: Math.floor(now / 1000), limits: rl};
  const rem = Number(r.headers.get('x-quota-remaining')); if (isFinite(rem)) S.gapMs = paceMs(rem);
  if (r.status === 429) { const ra = Number(r.headers.get('retry-after')); S.pauseUntil = now + 1000 * (isFinite(ra) && ra > 0 ? Math.max(60, ra) : 600); throw new Error('sifting: 429 rate limit / quota'); }
  if (r.status === 401 || r.status === 403) { S.pauseUntil = now + 30 * 60 * 1000; throw new Error('sifting: ' + r.status + ' key not accepted for ' + venue); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('sifting: ' + r.status + ' ' + (j.error || ''));
  const price = Number(j.p), t = Number(j.t);
  if (!isFinite(price) || price <= 0 || !isFinite(t)) throw new Error('sifting: bad data');
  const v = {price, time: Math.floor(t / 1000), tMs: t, lag: Math.max(0, Math.round((now - t) / 1000)), source: 'SiftingIO'};
  S.memo[sym] = {v, fetchedAt: now};
  return v;
}
const siftInfo = () => ({key_set: !!KEY(), pace_s: Math.round(S.gapMs / 1000), paused_s: Math.max(0, Math.ceil((S.pauseUntil - Date.now()) / 1000)), last_call: S.last});
module.exports = {siftPrice, siftInfo, SIFT_VENUE: VENUE};
