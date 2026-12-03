// node --test tools/intel/*.test.js   ·   AROM INTELLIGENCE Layer C: News Intelligence
const test = require('node:test'), assert = require('node:assert/strict');
let N; test.before(async () => { N = await import('../../supabase/functions/_shared/intel/news.mjs'); });
const T = Date.UTC(2026, 11, 4, 13, 30) / 1000;            // an event time (13:30 UTC)
const ev = (title, cur = 'USD', impact = 'High', extra = {}) => N.normalizeEvent({ title, country: cur, impact, ms: T * 1000, ...extra });

test('classification: tier-1, speeches, ADP and holidays', () => {
  assert.equal(ev('CPI m/m').category, 'CPI');
  assert.equal(ev('Core CPI m/m').category, 'CORE_CPI');
  assert.equal(ev('Non-Farm Employment Change').category, 'NFP');
  assert.equal(ev('Non-Farm Employment Change').tier1, true);
  assert.equal(ev('ADP Non-Farm Employment Change').category, 'OTHER');
  assert.equal(ev('Federal Funds Rate').category, 'FOMC');
  assert.equal(ev('FOMC Member Waller Speaks', 'USD', 'Medium').category, 'FED_SPEECH');
  assert.equal(ev('ECB President Lagarde Speaks', 'EUR').category, 'SPEECH');
  assert.equal(ev('Unemployment Claims', 'USD', 'Medium').category, 'UNEMPLOYMENT');
  assert.equal(N.normalizeEvent({ title: 'Bank Holiday', country: 'USD', impact: 'Holiday', ms: T * 1000 }), null);
  assert.equal(ev('Main Refinancing Rate', 'EUR').relevance, 'INDIRECT');
  assert.equal(ev('German ZEW', 'EUR').relevance, null);
  // stored-copy shape {time, currency}
  const s = N.normalizeEvent({ time: T, title: 'CPI y/y', impact: 'High', currency: 'USD' });
  assert.equal(s.t, T); assert.equal(s.forecast, null); assert.equal(s.key, 'USD|CPI y/y|' + T);
});

test('windows and states: tier-1 60/30, high 30/15, medium 10/5, low none', () => {
  const cpi = ev('CPI m/m'), retail = ev('Retail Sales m/m'), ism = ev('ISM Services PMI', 'USD', 'Medium'), low = ev('Wholesale Inventories', 'USD', 'Low');
  assert.deepEqual(N.windowFor(cpi), [60, 30]);
  assert.deepEqual(N.windowFor(retail), [30, 15]);
  assert.deepEqual(N.windowFor(ism), [10, 5]);
  assert.deepEqual(N.windowFor(low), [0, 0]);
  assert.equal(N.eventState(cpi, T - 61 * 60), 'CLEAR');
  assert.equal(N.eventState(cpi, T - 59 * 60), 'PRE_NEWS');
  assert.equal(N.eventState(cpi, T + 60), 'NEWS_LIVE');
  assert.equal(N.eventState(cpi, T + 10 * 60), 'POST_NEWS');
  assert.equal(N.eventState(cpi, T + 31 * 60), 'CLEAR');
  assert.equal(N.eventState(low, T), 'CLEAR');
});

test('parseValue: %, K/M/B, signs, junk', () => {
  assert.deepEqual(N.parseValue('0.3%'), { v: 0.3, unit: '%' });
  assert.equal(N.parseValue('215K').v, 215000);
  assert.equal(N.parseValue('-1.2B').v, -1.2e9);
  assert.equal(N.parseValue('<0.1%').v, 0.1);
  assert.equal(N.parseValue('n/a'), null);
  assert.equal(N.parseValue(''), null);
});

test('surprise: never guessed without an actual; inverse indicators; usual gold reaction', () => {
  assert.equal(N.surprise(ev('CPI m/m', 'USD', 'High', { forecast: '0.3%' })).status, 'ACTUAL_UNAVAILABLE');
  const hot = N.surprise(ev('CPI m/m', 'USD', 'High', { forecast: '0.3%', actual: '0.5%' }));
  assert.equal(hot.status, 'ABOVE_FORECAST'); assert.equal(hot.usd, 'USD_POSITIVE'); assert.equal(hot.gold_usually, 'DOWN');
  assert.match(hot.note, /not guaranteed/);
  const claims = N.surprise(ev('Unemployment Claims', 'USD', 'Medium', { forecast: '220K', actual: '250K' }));
  assert.equal(claims.usd, 'USD_NEGATIVE'); assert.equal(claims.gold_usually, 'UP');
  assert.equal(N.surprise(ev('CPI m/m', 'USD', 'High', { forecast: '0.3%', actual: '0.3%' })).status, 'IN_LINE');
  assert.equal(N.surprise(ev('CPI m/m', 'USD', 'High', { actual: '0.3%' })).status, 'FORECAST_UNAVAILABLE');
  assert.equal(N.surprise(ev('FOMC Member Waller Speaks', 'USD', 'Medium', { actual: '1' })).status, 'NOT_NUMERIC');
});

test('post-news volatility: needs bars on both sides, measures the range expansion', () => {
  const m1 = [];
  for (let i = -20; i < 20; i++) { const w = i < 0 ? 1 : 3; m1.push({ t: T + i * 60, o: 100, h: 100 + w, l: 100 - w, c: 100 + (i >= 0 ? 2 : 0) }); }
  const v = N.postNewsVolatility(m1, T);
  assert.equal(v.ratio, 3); assert.equal(v.regime, 'EXPANDED'); assert.equal(v.move, 2);
  assert.equal(N.postNewsVolatility(m1.filter((b) => b.t < T + 3 * 60), T), null);
});

test('newsRead: unavailable / stale calendar blocks (UNKNOWN), live event blocks, clear allows', () => {
  const now = T - 20 * 60;
  const u = N.newsRead({ events: null, now });
  assert.equal(u.status, 'NEWS_DATA_UNAVAILABLE'); assert.equal(u.state, 'UNKNOWN'); assert.equal(u.trade_allowed, false);
  const st = N.newsRead({ events: [], calendarAt: now - 80 * 3600, now, headlines: [] });
  assert.equal(st.state, 'UNKNOWN'); assert.match(st.reason, /stale/);
  const evs = [ev('CPI m/m', 'USD', 'High', { forecast: '0.3%' }), ev('German ZEW', 'EUR')];
  const pre = N.newsRead({ events: evs, calendarAt: now - 600, now, headlines: [] });
  assert.equal(pre.state, 'PRE_NEWS'); assert.equal(pre.trade_allowed, false); assert.equal(pre.active_event.minutes_to, 20);
  assert.equal(pre.next_high.title, 'CPI m/m'); assert.equal(pre.upcoming.length, 1); assert.equal(pre.status, 'OK');
  assert.equal(pre.macro.treasury_yields, 'UNAVAILABLE');
  const clear = N.newsRead({ events: evs, calendarAt: now - 600, now: T + 3 * 3600, headlines: null });
  assert.equal(clear.state, 'CLEAR'); assert.equal(clear.trade_allowed, true); assert.equal(clear.status, 'DEGRADED');
  assert.ok(clear.issues.includes('NEWSWIRE_UNAVAILABLE'));
  assert.equal(clear.recent[0].surprise.status, 'ACTUAL_UNAVAILABLE');
});

test('headlines: keyword flags only, recent only, source and link kept', () => {
  const now = T, items = [
    { title: 'Missile attack reported near the border', link: 'https://investinglive.com/a', t: (now - 300) * 1000 },
    { title: 'Gold climbs to a session high', link: 'https://investinglive.com/b', t: (now - 600) * 1000 },
    { title: 'Company earnings beat', link: 'https://investinglive.com/c', t: (now - 600) * 1000 },
    { title: 'Fed rate cut bets rise', link: 'https://investinglive.com/d', t: (now - 2 * 3600) * 1000 },
  ];
  const h = N.flagHeadlines(items, now);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0].flags, ['GEOPOLITICAL']); assert.equal(h[0].source, 'investinglive.com'); assert.equal(h[0].link, 'https://investinglive.com/a');
  assert.deepEqual(h[1].flags, ['GOLD']);
});

test('ICT display time is UTC+7', () => {
  assert.equal(N.ict(T), '2026-12-04 20:30 ICT');
});

test('same release time: the tier-1 event is reported first', () => {
  const now = T - 3600 * 5;
  const evs = [ev('Average Hourly Earnings m/m'), ev('Non-Farm Employment Change'), ev('Unemployment Rate')];
  const x = N.newsRead({ events: evs, calendarAt: now - 60, now, headlines: [] });
  assert.equal(x.next_high.title, 'Non-Farm Employment Change');
});
