// AROM INTELLIGENCE · Phase 10 · performance metrics (pure). Used by the backtest / walk-forward tool and by the paper account view.
// Every number is computed from closed trades only. Small samples are labelled, never dressed up.

const num = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

/** Wilson 95 % interval for a win rate (how wide the uncertainty is with few trades). */
export function wilson(wins, n, z = 1.96) {
  if (!n) return null;
  const p = wins / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [r2(((c - m) / d) * 100), r2(((c + m) / d) * 100)];
}

/**
 * metrics(trades): trades need { status: CLOSED, pnl, r_multiple, closed_at (s), side?, source? }.
 * Returns counts, win rate (+ 95 % interval), expectancy in R, profit factor, max drawdown (R and money),
 * longest losing streak, and breakdowns by month / side / setup source.
 */
export function metrics(trades, opt = {}) {
  const closed = (trades || []).filter((t) => t.status === "CLOSED" && Number.isFinite(num(t.r_multiple))).sort((a, b) => num(a.closed_at) - num(b.closed_at));
  const n = closed.length;
  const base = { trades: n, sample_note: n < 30 ? "fewer than 30 trades: no conclusion possible" : n < 100 ? "fewer than 100 trades: treat as indicative only" : null };
  if (!n) return { ...base, win_rate: null };
  const R = closed.map((t) => num(t.r_multiple)), P = closed.map((t) => (Number.isFinite(num(t.pnl)) ? num(t.pnl) : 0));
  const wins = R.filter((x) => x > 0).length, gw = R.filter((x) => x > 0).reduce((s, x) => s + x, 0), gl = -R.filter((x) => x < 0).reduce((s, x) => s + x, 0);
  let eqR = 0, peakR = 0, ddR = 0, eq = 0, peak = 0, dd = 0, streak = 0, worst = 0;
  for (let i = 0; i < n; i++) {
    eqR += R[i]; peakR = Math.max(peakR, eqR); ddR = Math.max(ddR, peakR - eqR);
    eq += P[i]; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq);
    streak = R[i] < 0 ? streak + 1 : 0; worst = Math.max(worst, streak);
  }
  const group = (key) => {
    const g = {};
    for (const t of closed) { const k = key(t); if (k == null) continue; (g[k] ||= []).push(num(t.r_multiple)); }
    return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { trades: v.length, win_rate: r2((v.filter((x) => x > 0).length / v.length) * 100), total_r: r2(v.reduce((s, x) => s + x, 0)) }]));
  };
  return {
    ...base, wins, losses: n - wins, win_rate: r2((wins / n) * 100), win_rate_95: wilson(wins, n),
    expectancy_r: r2(R.reduce((s, x) => s + x, 0) / n), total_r: r2(eqR), profit_factor: gl > 0 ? r2(gw / gl) : null,
    max_drawdown_r: r2(ddR), net_pnl: r2(eq), max_drawdown_money: r2(dd),
    max_drawdown_pct: opt.startBalance > 0 ? r2((dd / opt.startBalance) * 100) : null, longest_losing_streak: worst,
    by_month: group((t) => new Date(num(t.closed_at) * 1000).toISOString().slice(0, 7)),
    by_side: group((t) => t.side || null), by_source: group((t) => t.source || null),
    exits: closed.reduce((o, t) => ((o[t.close_reason || "?"] = (o[t.close_reason || "?"] || 0) + 1), o), {}),
  };
}

/**
 * Anchored walk-forward choice: for each test fold, pick the parameter set with the best expectancy on all earlier folds
 * (at least minTrades trades there, else the default set), then record only the test fold's trades for that choice.
 *   foldsBySet: { setName: [tradesFold0, tradesFold1, ...] }
 */
export function walkForward(foldsBySet, defaultSet, minTrades = 10) {
  const names = Object.keys(foldsBySet), k = foldsBySet[defaultSet].length, steps = [], oos = [];
  for (let i = 1; i < k; i++) {
    let pick = defaultSet, best = -Infinity, why = "default (no set had enough earlier trades)";
    for (const s of names) {
      const past = foldsBySet[s].slice(0, i).flat(), m = metrics(past);
      if (m.trades >= minTrades && m.expectancy_r > best) { best = m.expectancy_r; pick = s; why = `best earlier expectancy ${m.expectancy_r} R over ${m.trades} trades`; }
    }
    const test = foldsBySet[pick][i], mt = metrics(test);
    steps.push({ fold: i, chosen: pick, why, test_trades: mt.trades, test_expectancy_r: mt.expectancy_r ?? null, test_total_r: mt.total_r ?? null });
    oos.push(...test);
  }
  return { steps, out_of_sample: metrics(oos) };
}
