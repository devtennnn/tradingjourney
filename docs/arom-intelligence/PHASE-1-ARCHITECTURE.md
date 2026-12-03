# AROM INTELLIGENCE — Phase 1: inspection and integration plan

Status: Phase 1 (inspection + design). Nothing in this document is built yet unless it says "exists".
Date of inspection: 2026-12-03. Repository: devtennnn/tradingjourney. Supabase project: sksvwikfyrdhgjngekqp.

Rule used everywhere below: reuse what exists and works, add only what is missing, never replace a working
part without a measured reason. Performance numbers are not claimed anywhere in this document.

---

## 1. Current project architecture

```
Browser (static pages, one big index.html + sub pages, PWA service worker sw.js)
   │
   ├── Vercel serverless functions  /api/*.js  (Node)      market data, news, live price, signal cron
   │
   └── Supabase
         ├── Auth (email / Google)  → public.profiles (plan dates, is_admin)
         ├── Postgres + RLS (55 tables)                      journal, signals, payments, broker sync, AI logs
         ├── Edge Functions (Deno / TypeScript, 25)          AI, signals, Telegram, payments, broker sync, MT5 price
         └── pg_cron + pg_net                                 every-minute / 5-minute jobs call the functions
```

- Frontend: hand-written HTML / CSS / vanilla JS. `index.html` (≈1.5 MB) holds the journal, AI Desk, chart terminal,
  academy, pricing; `tools/build_pages.py` generates the other pages and the Khmer copies under `km/`.
- There is no Next.js, React, Tailwind, Python, FastAPI or Redis in the project.
- Deploy: GitHub `main` → Vercel (site + `/api`). Edge functions are deployed separately to Supabase.

## 2. Existing technologies

| Area | In use |
|---|---|
| Frontend | HTML, CSS, vanilla JS, canvas chart terminal, i18n EN / KM |
| Server | Vercel Node functions, Supabase Edge Functions (Deno TS) |
| Database | Supabase Postgres, RLS on every public table, pg_cron, pg_net |
| AI | Vercel AI Gateway (OpenAI-compatible) multi-model panel; OpenAI Responses API in `arom-ai` / `arom-chart` |
| Tests | `node --test tools/glem/*.test.js` (81 tests: engine, signal, panel, consensus) |
| Notifications | Telegram bot + channel, Web Push |
| Payments | KHQR (KHQRPay / Anajak) |

## 3. Existing database schema (relevant tables)

| Group | Tables |
|---|---|
| Users / plans | `profiles` (is_premium, elite_until, ultra_until, is_admin …), `user_settings` |
| Journal | `trades`, `notes` |
| Signals (engine) | `ai_signals`, `ai_ready`, `ai_signal_votes`, `signals`, `glem_signals`, `glem_signal_events`, `glem_calendar`, `signal_unlocks` |
| AI usage | `llm_log`, `llm_usage`, `ai_usage_log`, `ai_reports`, `ai_conversations`, `ai_messages`, `intelligence_chart_uses` |
| Broker (read only) | `broker_accounts`, `broker_positions`, `broker_deals`, `broker_snapshots` |
| Market data | `market_cache`, `spot_prices` |
| News | `news_alerts`, `news_tr` |
| System | `ai_bot_config` (key/value config, cron secret), `integration_health`, `audit_log`, `site_maintenance` |

Missing from the target list: `market_ticks`, `market_candles` (stored), `economic_events` (stored), `ai_agents`,
`agent_runs`, `agent_findings`, `market_analyses`, `trading_setups`, `risk_assessments`, `trading_accounts`
(execution), `trade_orders`, `trade_executions`, `strategy_versions`, `backtest_runs`, `system_events`.

## 4. Existing authentication

- Supabase Auth. Plan access is read from `profiles` dates (Premium / Elite / Ultra) and `is_admin`.
- Edge functions check the member JWT themselves; cron calls use the `x-cron-key` header (value in `ai_bot_config`).
- Broker EA uses a per-account sync token (only its SHA-256 is stored).
- Plan: reuse all of this. No second auth system.

## 5. Existing API integrations

| Integration | Where | Use |
|---|---|---|
| Twelve Data | `/api/candles`, `/api/live` | XAU/USD candles, 1-minute data |
| SiftingIO | `market-data`, `/api/live` | spot gold |
| Binance (public) | browser WebSocket, `/api/live` | XAUT / PAXG ticks shifted to spot |
| MetaApi (cloud MT5) | `mt-price`, `broker-sync` | live **bid / ask from a real MT5 account** (read-only investor password); member account sync |
| Economic calendar | `/api/news`, `/api/market-news`, `news-alerts` | USD events, Telegram alerts |
| investinglive RSS | `newswire` | headlines |
| Vercel AI Gateway | `arom-llm`, `ai-jury` | 5-model panel, jury |
| OpenAI | `arom-ai`, `arom-chart`, `arom-strategy` | explanations, chart reading, strategy lab |
| Telegram, Web Push, KHQR | various | delivery, payments |

## 6. Existing market data capability

| Requirement | Status |
|---|---|
| Live price | exists (`/api/live`, `mt-price`) |
| Broker bid / ask / spread | exists for the AROM price account via MetaApi (`mt-price`); not stored |
| Ticks | browser stream only; not stored, no duplicate-tick check |
| OHLC M1 / M5 / M15 / H1 / H4 | exists (fetched on demand, cached in `market_cache` for 3 days) |
| Historical candles | `data/xauusd_m1.csv`, backtest tools |
| Sessions | exists (engine session filter) |
| Volume | tick volume only (no real gold volume exists for spot) |
| Source + timestamp + freshness | partly (`/api/live` returns `source`, `time`, `lag`) |
| Missing candle / invalid price / feed-down detection | **missing** as a formal module |

## 7. Already built that the master prompt asks for (reuse, do not rebuild)

- **Deterministic engine `AiEng`** (index.html, copied to `supabase/functions/ai-telegram/engine.ts`): EMA, RSI, ATR,
  swings, BOS / CHoCH / MSS, OB, FVG, IFVG, liquidity sweep, premium / discount, sessions, 20+ setup modes
  (scalp, intraday, swing, SMC, ICT Silver Bullet, MSS+OTE, Judas, Turtle-soup-like sweep, QM, SNR+ICT combo …),
  each with entry, SL, TP, R:R, expiry. Covered by tests and backtest tools.
- **Signal lifecycle**: `ai_signals` with tracking of TP / SL / expiry, Telegram publishing, shadow modes.
- **Multi-model AI layer**: `arom-llm` panel (5 models, need 3 to agree, plan re-checked by code, cost logged in `llm_log`),
  `ai-jury` shadow reviewer. Already follows "AI interprets, code calculates".
- **AROM Intelligence page** (`intelligence.html`): brief, analyst, chart reader, strategy lab, news, journal, chat.
- **Broker sync** (read-only) and **journal**.

## 8. Missing trading infrastructure

1. Formal **market data validation** module (freshness, gaps, invalid / duplicate ticks, DATA_UNAVAILABLE).
2. **CRT** (Candle Range Theory) detector, H1 / H4 reference candles.
3. **100-point scoring + hard gates** consensus engine with BUY / SELL / WAIT / REJECT / SYSTEM_ERROR and a reason.
4. **Agent run records** (`agent_runs`, `agent_findings`, `market_analyses`) with correlation id, timeouts, cost.
5. **Risk engine** using real broker contract specs (contract size, tick value, tick size, account currency, margin),
   daily loss, consecutive-loss lock, kill switch.
6. **Execution engine** (paper first, MT5 later), duplicate-order protection, broker-side SL / TP verification, reconciliation.
7. **Trade management** (break-even, partials, trailing) — none today.
8. **Performance engine**: profit factor, expectancy, drawdown per strategy version; walk-forward / out-of-sample runs.
9. **Safety engine**: health of data, agents, providers, broker; emergency stop.
10. The new **dashboard** pages.

## 9. Decisions where this plan adapts the master prompt (needs owner approval)

| Prompt says | Plan | Why |
|---|---|---|
| Python + FastAPI + Pandas for calculations | Keep the existing **TypeScript** deterministic engine; add new detectors in TS with unit tests | The engine already runs in production with tests and backtests. A Python rewrite would create two engines that can disagree. Prompt §2/§21 says adapt to the existing stack. Python on Vercel stays an option for research / backtests only. |
| Windows VPS running MT5 + `MetaTrader5` Python package | Use **MetaApi** (already paid and connected) for bid/ask, contract specs and, later, order execution | No VPS to maintain; MetaApi already reads the AROM MT5 account. A VPS bridge can be added later behind the same execution interface. |
| Redis + background workers | pg_cron + pg_net + Postgres tables as the queue / cache | Already in use, no new service to run. |
| Next.js `/dashboard/intelligence/*` | Static pages on the existing site, routed with `vercel.json` rewrites to `/intelligence/...` | Same look, no new framework. |
| OpenAI primary, Anthropic review | Keep the **provider layer** configurable by task (gateway ids in `ai_bot_config`); model names never shown in the app | Already works; the owner does not want provider names visible. |
| Live trading engine | Default **PAPER_TRADING**. Live only on the **owner's own account**, after explicit approval | Trading member funds automatically can need a licence (account management). Owner account only until legal advice says otherwise. |
| Old AI Desk | Keep it running until the new dashboard reaches the same features, then retire it | Prompt §2: do not delete working functionality. |

## 10. Proposed file and folder structure

```
docs/arom-intelligence/            this plan, module contracts, runbooks
supabase/functions/
  _shared/intel/                   shared TS modules (one file per concern, imported by functions)
    data.ts        A  market data: fetch, validate, freshness, DATA_UNAVAILABLE
    quant.ts       B  EMA / RSI / MACD / ATR / Fibonacci / candle patterns (re-exports AiEng where it exists)
    structure.ts   C  swings, BOS / CHoCH / MSS, dealing range, PDH / PDL, PWH / PWL, session highs / lows
    smc.ts         C  liquidity, sweeps, EQH / EQL, FVG / IFVG, OB / breaker / mitigation
    crt.ts         C  Candle Range Theory
    news.ts        C  event classification, pre / post news windows
    score.ts       D  100-point score + hard gates + decision
    risk.ts        E  position size from broker specs, limits, locks
    signal.ts      D  signal object + statuses
    exec.ts        F  execution interface (paper | metaapi), idempotency keys
    manage.ts      F  break-even / partial / trailing rules
    perf.ts        G  stats, expectancy, profit factor, drawdown
    safety.ts      H  health checks, kill switch
    agents.ts      C  AI agent prompts, schema validation, timeouts, cost
  intel-orchestrator/              runs one analysis session end to end, writes agent_runs / findings / analyses
  intel-exec/                      paper (later live) execution + trade management (cron)
  intel-api/                       authenticated read / settings endpoints for the dashboard
tools/intel/*.test.js              unit tests per module (node --test), fixtures from real candles
intelligence/ (pages)              dashboard: overview, analysis, agents, signals, auto-trading, accounts, journal, backtesting, settings
supabase/migrations/               versioned SQL for the new tables + RLS
```

## 11. Implementation plan (phases, each ends with tests + owner review)

| Phase | Deliverable | Done when |
|---|---|---|
| 1 | This document | owner approves the adaptations in §9 |
| 2 | Market data module + tables (`market_candles`, `market_ticks` (sampled), `economic_events`, `system_events`) | data quality report: gaps, stale, invalid detected on real feed; DATA_UNAVAILABLE path tested |
| 3 | Quant + structure modules (reuse AiEng) | unit tests on fixed candle fixtures |
| 4 | SMC + CRT detectors | each finding has level, timeframe, timestamp, confirmation, invalidation; tests |
| 5 | News module | stored events with actual / forecast / previous, Asia/Phnom_Penh display, NEWS_DATA_UNAVAILABLE |
| 6 | Agents + orchestrator | `agent_runs` show real calls, timeouts, cost; schema-failed answers rejected |
| 7 | Score + decision + signal | gates override score; WAIT is common; replayed on history |
| 8 | Risk engine | sizes match broker specs from MetaApi for the owner account; limits and locks tested |
| 9 | Paper execution + trade management | paper trades opened / managed / closed from signals; no duplicates; reconciliation |
| 10 | Backtest + performance | walk-forward and out-of-sample per strategy version; results stored |
| 11 | Dashboard | live / historical / demo data visibly labelled; no fake data |
| 12 | Integration, security review, forward test | several weeks of paper results reviewed |
| 13 | Live execution | only after explicit owner approval, owner account only, kill switch tested |

## 12. Open questions for the owner

1. Approve the adaptations in §9 (TypeScript engine, MetaApi, no Redis, static pages, paper default, owner-only live)?
2. Which MT5 account should Phase 8–9 use for contract specs and paper fills (the existing AROM price account)?
3. Who can see the dashboard: Ultra members, admins only, or Elite too?
4. Keep the old AI Desk until the new dashboard is ready (recommended), or hide it now?
