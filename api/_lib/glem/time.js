// GLEM time helpers: zone offsets from the IANA database (Intl), so London / New York daylight saving is always right.
// Times inside the engine are unix seconds (UTC). Output also carries the Asia/Phnom_Penh (ICT) form.
'use strict';

const FMT = new Map();
function fmt(tz) {
  if (!FMT.has(tz)) FMT.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' }));
  return FMT.get(tz);
}
/** local calendar parts of a unix time in a zone */
function localParts(t, tz) {
  const p = {}; for (const x of fmt(tz).formatToParts(new Date(t * 1000))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, ss: +p.second, wd: p.weekday };
}
/** zone offset in seconds at that instant (local - UTC) */
function tzOffset(tz, t) {
  const p = localParts(t, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) / 1000 - t;
}
/** unix time of a local wall-clock time in a zone (DST aware; on the spring-forward gap the later valid time is used) */
function zonedToUtc(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm) / 1000;
  let t = guess - tzOffset(tz, guess);
  const t2 = guess - tzOffset(tz, t);
  if (t2 !== t) t = t2;
  return t;
}
const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return { h, m: m || 0 }; };
/** add whole days to a local calendar date */
function addDays(y, m, d, n) { const x = new Date(Date.UTC(y, m - 1, d + n)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; }

/** the window [start, end) of a session on the local date that contains or precedes time t; sessions crossing midnight are supported */
function sessionWindow(sess, localDate) {
  const a = hm(sess.start), b = hm(sess.end);
  const start = zonedToUtc(localDate.y, localDate.m, localDate.d, a.h, a.m, sess.tz);
  const endDay = (b.h * 60 + b.m) <= (a.h * 60 + a.m) ? addDays(localDate.y, localDate.m, localDate.d, 1) : localDate;
  const end = zonedToUtc(endDay.y, endDay.m, endDay.d, b.h, b.m, sess.tz);
  return { start, end };
}
/** last N session windows that started at or before t (newest first) */
function recentSessions(sess, t, n = 3) {
  const out = []; const p = localParts(t, sess.tz);
  for (let k = 0; out.length < n && k < n + 10; k++) {
    const day = addDays(p.y, p.m, p.d, -k), w = sessionWindow(sess, day);
    if (w.start <= t) out.push(w);
  }
  return out;
}

/** gold market hours (New York): closed Fri 17:00 - Sun 18:00 and every day 17:00 - 18:00 */
function goldClosed(t) {
  const p = localParts(t, 'America/New_York');
  if (p.wd === 'Sat') return true;
  if (p.wd === 'Fri' && p.hh >= 17) return true;
  if (p.wd === 'Sun' && p.hh < 18) return true;
  return p.hh === 17;
}
/** start of the gold trading day (NY rollover) that contains t */
function tradingDayStart(t, cfg) {
  const r = hm(cfg.rollover), p = localParts(t, cfg.tz);
  let s = zonedToUtc(p.y, p.m, p.d, r.h, r.m, cfg.tz);
  if (s > t) { const q = addDays(p.y, p.m, p.d, -1); s = zonedToUtc(q.y, q.m, q.d, r.h, r.m, cfg.tz); }
  return s;
}
/** start of the gold trading week (Sunday NY rollover) that contains t */
function tradingWeekStart(t, cfg) {
  const r = hm(cfg.rollover); let p = localParts(t, cfg.tz);
  const back = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.wd];
  let q = addDays(p.y, p.m, p.d, -back), s = zonedToUtc(q.y, q.m, q.d, r.h, r.m, cfg.tz);
  if (s > t) { q = addDays(q.y, q.m, q.d, -7); s = zonedToUtc(q.y, q.m, q.d, r.h, r.m, cfg.tz); }
  return s;
}

const ISO = (t) => (t == null ? null : new Date(t * 1000).toISOString());
/** "2026-12-01 10:15 ICT" style label in the display zone */
function label(t, tz = 'Asia/Phnom_Penh') {
  if (t == null) return null;
  const p = localParts(t, tz), z = (n) => String(n).padStart(2, '0');
  return `${p.y}-${z(p.m)}-${z(p.d)} ${z(p.hh)}:${z(p.mm)} ${tz === 'Asia/Phnom_Penh' ? 'ICT' : tz}`;
}
const stamp = (t, tz) => (t == null ? null : { unix: t, utc: ISO(t), local: label(t, tz) });

module.exports = { localParts, tzOffset, zonedToUtc, sessionWindow, recentSessions, goldClosed, tradingDayStart, tradingWeekStart, ISO, label, stamp };
