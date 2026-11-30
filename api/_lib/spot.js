// Read the central spot price (table spot_prices, filled by /api/spot-refresh every 5 minutes). Never calls SiftingIO.
// Cached 20 s in memory per server instance, so readers add at most a few Supabase reads a minute.
const SB_URL = (process.env.SUPABASE_URL || 'https://sksvwikfyrdhgjngekqp.supabase.co').replace(/\/$/, '');
const SB_ANON = process.env.SUPABASE_ANON_KEY || 'sb_publishable_9HxgkobAgQtKb2Jx8dkX-A_DxWy_m6e';
const C = {};
async function storedSpot(sym) {
  const now = Date.now(), c = C[sym], age = (v) => (v ? {...v, lag: Math.max(0, Math.round((now - v.tMs) / 1000))} : null);   // age counted at every read
  if (c && now - c.at < 20e3) return age(c.v);
  let v = null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/spot_prices?sym=eq.${sym}&select=price,price_at,source,quota_remaining,status`, {headers: {apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON}, signal: AbortSignal.timeout(2500)});
    const a = await r.json(), row = Array.isArray(a) && a[0];
    if (row) { const t = Date.parse(row.price_at); v = {price: Number(row.price), time: Math.floor(t / 1000), tMs: t, source: row.source || 'SiftingIO', quota_remaining: row.quota_remaining, status: row.status}; }
  } catch (_) { /* table unreachable: callers fall back to gold-api.com */ }
  C[sym] = {at: now, v};
  return age(v);
}
// gold trades Sunday 18:00 to Friday 17:00 New York time, daily break 17:00-18:00 (same rule as /api/candles)
const NY = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23'});
function marketClosed(t) {
  const p = NY.formatToParts(new Date(t * 1000)), wd = p.find(x => x.type === 'weekday').value, h = +p.find(x => x.type === 'hour').value;
  if (wd === 'Sat' || (wd === 'Fri' && h >= 17) || (wd === 'Sun' && h < 18)) return true;
  return h === 17;
}
module.exports = {storedSpot, marketClosed, SB_URL, SB_ANON};
