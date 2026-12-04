// Vercel serverless function: GET /api/spot-refresh?key=<cron_secret>
// The ONLY place that calls SiftingIO. Called every 5 minutes by the Supabase cron job "arom-spot-refresh" (supabase/sql/spot-prices.sql).
// 1) checks the secret against Supabase first (so a stranger cannot spend the quota), 2) skips while the gold market is closed or when
// the stored price is younger than 4 minutes, 3) asks SiftingIO for the last gold trade, 4) stores it with spot_put().
const {siftPrice, siftInfo} = require('./_lib/sifting');
const {SB_URL, SB_ANON, marketClosed} = require('./_lib/spot');
const rpc = (fn, body) => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {method: 'POST', headers: {apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON, 'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(5000)});

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = String((req.headers && req.headers['x-cron-key']) || (req.query && req.query.key) || '');   // header first: a query key ends up in request logs
  if (!key) return res.status(401).json({error: 'unauthorized'});
  const ok = await rpc('spot_secret_ok', {p_key: key}).then(r => r.json()).catch(() => false);
  if (ok !== true) return res.status(401).json({error: 'unauthorized'});
  const sym = 'XAUUSD', now = Math.floor(Date.now() / 1000);
  if (marketClosed(now)) return res.status(200).json({ok: true, skipped: 'gold market closed'});
  // a second trigger within 4 minutes (retries, manual runs) must not spend another call
  const cur = await fetch(`${SB_URL}/rest/v1/spot_prices?sym=eq.${sym}&select=fetched_at`, {headers: {apikey: SB_ANON, Authorization: 'Bearer ' + SB_ANON}, signal: AbortSignal.timeout(4000)}).then(r => r.json()).catch(() => []);
  if (Array.isArray(cur) && cur[0] && Date.now() - Date.parse(cur[0].fetched_at) < 240e3) return res.status(200).json({ok: true, skipped: 'fresh enough'});
  let v = null, status = 'ok';
  try { v = await siftPrice(sym); } catch (e) { status = String(e.message || e).slice(0, 80); }
  const lim = (siftInfo().last_call || {}).limits || {}, int = (x) => (isFinite(Number(x)) ? Number(x) : null);
  const put = await rpc('spot_put', {p_key: key, p_sym: sym, p_price: v ? v.price : null, p_at: v ? new Date(v.tMs).toISOString() : null,
    p_limit: int(lim['x-quota-limit']), p_remaining: int(lim['x-quota-remaining']), p_status: status});
  const pj = await put.json().catch(() => ({}));
  return res.status(put.ok ? 200 : 502).json({ok: put.ok, stored: !!pj.stored, status, price: v && v.price, lag: v && v.lag, quota_remaining: int(lim['x-quota-remaining'])});
};
