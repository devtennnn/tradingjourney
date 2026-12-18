// News Forecast: turn Kalshi prediction markets into the numbers shown on /news (Forecast tab).
// Pure helpers, no network: fed with Kalshi /events?with_nested_markets=true JSON.

// Past gold (XAUUSD) reaction 30 minutes after the release, from AROM's own study
// (Kalshi expectation vs actual, PAXG/USDT 1-minute prices; CPI 45 releases, NFP 42 releases, 2023-01 to 2026-11).
// "hot" = came out above what the market expected, "cool" = below.
export const HISTORY = {
  KXPAYROLLS: { n: 42, from: "2023", to: "2026", hot: { down: 17, n: 22, med: -8 }, cool: { up: 14, n: 14, med: 7 }, range30: 16 },
  KXCPI: { n: 45, from: "2023", to: "2026", hot: { down: 8, n: 10, med: -6 }, cool: { up: 11, n: 13, med: 6 }, range30: 14 },
};

// FOMC: the market's favourite outcome was the actual decision 30 of 30 times (2023-05 to 2026-12), so there is no
// "surprise" split. Gold direction after the statement was close to a coin flip; the size of the move is what is useful.
// range30/range60 = median high-low in 2025-2026 (16 meetings; the press conference starts 30 minutes after the statement).
// Stored as fed_hist (not history) so pages built before this field existed keep working.
export const FED_HISTORY = { n: 30, from: "2023", to: "2026", right: 30, m30: { down: 17, up: 12 }, m60: { down: 17, up: 13 }, range30: 24, range60: 43, recent_n: 16 };

export const SERIES = ["KXPAYROLLS", "KXCPI", "KXFEDDECISION"];

const mid = (m) => {
  const b = parseFloat(m.yes_bid_dollars || 0), a = parseFloat(m.yes_ask_dollars || 0);
  return a > 0 ? (a + b) / 2 : parseFloat(m.last_price_dollars || 0);
};

// value where P(X > k) crosses 50% (linear between strikes)
export function implied(ladder) {
  const L = ladder.slice().sort((a, b) => a.k - b.k);
  for (let i = 0; i < L.length - 1; i++) {
    const a = L[i], b = L[i + 1];
    if (a.p >= 0.5 && b.p <= 0.5 && a.p !== b.p) return a.k + (a.p - 0.5) / (a.p - b.p) * (b.k - a.k);
  }
  return null;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// CPI prints on a 0.1 grid and the market asks "strictly above k": chance of each printed value
function cpiBuckets(L) {
  const out = [{ lo: null, hi: L[0].k, p: 1 - L[0].p }];
  for (let i = 1; i < L.length; i++) {
    const v = L[i].k;
    if (v >= 0.3) { out.push({ lo: 0.3, hi: null, p: L[i - 1].p }); return out; }
    out.push({ v, p: L[i - 1].p - L[i].p });
  }
  out.push({ lo: L[L.length - 1].k + 0.1, hi: null, p: L[L.length - 1].p });
  return out;
}

function nfpBuckets(L) {
  const P = (k) => { const m = L.find((x) => x.k === k); return m ? m.p : null; };
  const cuts = [0, 50000, 100000, 150000].filter((k) => P(k) != null);
  if (cuts.length < 2) return [];
  const out = [{ lo: null, hi: cuts[0], p: 1 - P(cuts[0]) }];
  for (let i = 0; i < cuts.length - 1; i++) out.push({ lo: cuts[i], hi: cuts[i + 1], p: P(cuts[i]) - P(cuts[i + 1]) });
  out.push({ lo: cuts[cuts.length - 1], hi: null, p: P(cuts[cuts.length - 1]) });
  return out;
}

const FED = { "Cut >25bps": "cut_big", "Cut 25bps": "cut", "Fed maintains rate": "hold", "Hike 25bps": "hike", "Hike >25bps": "hike_big" };

// one event (with nested markets) -> stored row; null when it has no usable prices
export function build(series, ev) {
  const ms = (ev.markets || []).filter((m) => m.status !== "settled");
  if (!ms.length) return null;
  const close = ms.map((m) => m.close_time).sort()[0];
  const release = new Date(Math.ceil(Date.parse(close) / 1800000) * 1800000).toISOString();   // closes a minute before the release
  const row = { event: ev.event_ticker, series, release_at: release, title: ev.title || "", payload: { history: HISTORY[series] || null } };
  if (series === "KXFEDDECISION") {
    let opts = ms.map((m) => ({ key: FED[m.yes_sub_title] || m.yes_sub_title, p: mid(m) }));
    const s = opts.reduce((a, o) => a + o.p, 0);
    if (!s) return null;
    const order = ["cut_big", "cut", "hold", "hike", "hike_big"];
    opts = opts.map((o) => ({ ...o, p: r3(o.p / s) })).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    const top = opts.reduce((a, o) => (o.p > a.p ? o : a), opts[0]);
    row.payload = { ...row.payload, kind: "fed", options: opts, expected: top.key, expected_p: top.p, fed_hist: FED_HISTORY };
    return row;
  }
  const L = ms.filter((m) => m.strike_type === "greater" && m.floor_strike != null).map((m) => ({ k: +m.floor_strike, p: mid(m) })).sort((a, b) => a.k - b.k);
  if (L.length < 3) return null;
  let exp = implied(L);
  if (exp == null) return null;
  if (series === "KXCPI") exp = Math.round((exp + 0.05) * 10) / 10;   // middle of the 0.1 grid
  else exp = Math.round(exp / 1000) * 1000;
  const buckets = (series === "KXCPI" ? cpiBuckets(L) : nfpBuckets(L)).map((b) => ({ ...b, p: r3(Math.max(0, b.p)) }));
  row.payload = { ...row.payload, kind: series === "KXCPI" ? "cpi" : "nfp", expected: exp, buckets };
  return row;
}

// from a list of open events, the next one still to be released
export function nextEvent(events, now = Date.now()) {
  const live = (events || []).filter((e) => (e.markets || []).some((m) => Date.parse(m.close_time) > now));
  live.sort((a, b) => Date.parse(a.markets[0].close_time) - Date.parse(b.markets[0].close_time));
  return live[0] || null;
}

// last released value (for "previous"), from settled events
export function lastActual(events) {
  const s = (events || []).slice().sort((a, b) => Date.parse((b.markets || [{}])[0].close_time || 0) - Date.parse((a.markets || [{}])[0].close_time || 0));
  for (const e of s) { const v = parseFloat(String((e.markets || [{}])[0].expiration_value ?? "").replace(/,/g, "")); if (isFinite(v)) return v; }
  return null;
}
