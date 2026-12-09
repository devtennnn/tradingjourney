// The 11 sections of spec §10, and the build phase that delivers each one (aurum/docs/ROADMAP.md).
// A section whose phase is not done shows what is planned, never placeholder numbers.
export type Section = { slug: string; label: string; phase: number; summary: string; planned: string[] };

export const CURRENT_PHASE = 1;

export const SECTIONS: Section[] = [
  { slug: "", label: "Dashboard", phase: 1, summary: "Your account, plan and system status.",
    planned: ["XAUUSD live price, market status, data source and freshness (Phase 2)", "D1 / H4 / H1 / M15 bias (Phase 3)",
              "Engine status, agent activity and latest decision (Phase 4)", "Active signals, news and signal performance (Phase 5)"] },
  { slug: "engine", label: "AI Engine", phase: 4, summary: "Nine agents analyse gold; the chief agent decides BUY, SELL, WAIT or DATA_UNAVAILABLE.",
    planned: ["Status of each agent", "Analysis progress", "Findings, supporting and contradicting evidence", "Final decision and decision history"] },
  { slug: "signals", label: "Signal Center", phase: 5, summary: "Every signal with its full lifecycle, from PENDING to TP / SL / EXPIRED.",
    planned: ["Active and historical signals", "BUY / SELL / WAIT filters", "Signal details and evidence", "Transparent performance"] },
  { slug: "analysis", label: "Market Analysis", phase: 3, summary: "Interactive XAUUSD chart with structure and liquidity drawn on it.",
    planned: ["Candles on M5 / M15 / H1 / H4 / D1", "EMA 20 / 50 / 200", "FVG, order blocks, liquidity levels", "BOS / CHoCH markers"] },
  { slug: "liquidity", label: "Liquidity Scanner", phase: 3, summary: "Buy-side and sell-side liquidity, sweeps and inducement across timeframes.",
    planned: ["Equal highs / lows and session extremes", "Recent sweeps", "Premium / discount zones"] },
  { slug: "news", label: "News Intelligence", phase: 5, summary: "CPI, NFP, FOMC, PCE and Fed decisions, with the trading restrictions they cause.",
    planned: ["Economic calendar with impact", "News lock windows", "USD strength context"] },
  { slug: "strategy-lab", label: "Strategy Lab", phase: 6, summary: "Pick a strategy, set its parameters and compare it with others.",
    planned: ["ICT, SMC, trend and reversal strategies with explicit rules", "Parameter configuration", "Side-by-side comparison"] },
  { slug: "backtesting", label: "Backtesting", phase: 6, summary: "Historical simulation with spread, slippage and commission, no look-ahead.",
    planned: ["Win rate, profit factor, expectancy, max drawdown, average R", "Trade-by-trade review", "Out-of-sample and walk-forward runs"] },
  { slug: "journal", label: "Trading Journal", phase: 5, summary: "Your AROM TRADE journal, linked to AURUM signals.",
    planned: ["Same journal as aromx.trade/journey", "Link a trade to the signal it came from"] },
  { slug: "performance", label: "Performance", phase: 5, summary: "How the engine's signals and your own trades really performed.",
    planned: ["Signal results by strategy and session", "Your R curve and drawdown"] },
  { slug: "settings", label: "Settings", phase: 1, summary: "Account, plan and risk profile.",
    planned: ["Broker contract size, tick value and precision (Phase 5)", "Telegram notifications (Phase 5)"] },
];

export const sectionBySlug = (slug: string) => SECTIONS.find((s) => s.slug === slug);
export const hrefOf = (s: Section) => "/" + s.slug;
