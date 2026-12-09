# AURUM ENGINE: roadmap

Each phase follows the same order: inspect, plan, build, migrate, test, fix and document. A phase counts as done only
when its tests pass and its feature works end to end.

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, folder structure, `aurum` schema, FastAPI foundation (auth, plans, rate limit, health, decision contract), Next.js shell with the 11 sections, Docker | **Done (2026-12-09)**: see "Phase 1 delivered" |
| 2 | Market data service: provider adapters, candle normalisation, gap, duplicate, stale and timestamp checks, real-time / delayed / historical labels, `/v1/market/*`, market card on the Dashboard, English / Khmer UI | **Code done (2026-12-09), not deployed**: see "Phase 2 delivered" |
| 3 | Deterministic analysis: swings, BOS / CHoCH / MSS, regime, liquidity, sweeps, FVG, order and breaker blocks, premium / discount, displacement, EMA 20/50/200, RSI, ATR, sessions; multi-timeframe D1→M5; Market Analysis chart + Liquidity Scanner | Done (served from aromx.trade/aurum after merge) |
| 4 | 9 agents + chief decision agent, hard rules, weighted score, decision history, AI Engine page; LLM provider abstraction used only for explanations | Not started |
| 5 | Signals (lifecycle, immutable snapshots, outcome tracking), risk intelligence (position size from member broker specs, daily loss / drawdown / open-risk limits), news intelligence, in-app + Telegram notifications, journal link, Performance | Not started |
| 6 | Strategy Lab + backtesting (no look-ahead, spread / slippage / commission, out-of-sample, walk-forward) | Not started |
| 7 | Admin dashboard (users, plans, agent / strategy / provider config, AI cost, health, logs), quotas enforcement end to end, billing views on the existing KHQR payments | Not started |
| 8 | Security testing, performance, hosting on Vercel (no VPS), `aromx.trade/aurum` rewrite | Not started |

## Phase 1 delivered

- `aurum/api`
  - **Auth:** verifies the Supabase access token through JWKS (ES256 / RS256) or the legacy HS256 secret. It checks
    signature, issuer, audience and expiry, and rejects `alg: none` and service-role tokens.
  - **Plans:** resolved on the server from `public.profiles`. A header sent by the browser cannot change the plan.
    Limits are read from `aurum.plan_entitlements`.
  - **Endpoints:** `/health` reports the real state of the database and lists the parts that are not built yet.
    `/v1/me` returns plan, limits and today's usage. `/v1/meta/decision-schema` returns the decision contract.
  - **Decision object (spec §6):** a strict Pydantic schema. It refuses a BUY or SELL with a missing level, a stop on
    the wrong side, rejection reasons, unverified data or missing evidence.
  - **Defences:** a fixed-window rate limit and security headers. API docs are off in production.
- `aurum/db/migrations/0001_aurum_foundation.sql`
  - 13 tables in schema `aurum`, with RLS on and no grants to `anon` or `authenticated`.
  - Seeded with plan limits, decision weights, hard rules and the 9 agents.
  - A trigger keeps a signal's original parameters immutable, and a closed signal cannot reopen.
- `aurum/web`
  - Next.js 15, TypeScript, Tailwind, shadcn-style primitives, TanStack Query and Zustand.
  - The 11 sections are in place. Sections that are not built yet say so and show no placeholder numbers.
  - Sign-in uses the AROM TRADE account. The plan card and system card read the API.
  - Responsive layout, checked at 1280 px and 390 px.
- **Docker:** a Dockerfile for the API and one for the web app, plus `docker-compose.yml` (api, web, redis) and
  `.env.example`.

**Tests:** 41 pytest tests (unit tests, plus DB integration tests against Postgres 16), 2 web unit tests, a
production build, and a browser check on desktop and phone. See TESTING.md.

## Phase 2 delivered

- **Market data (`aurum/api/app/market`):**
  - Providers in order: the aromx.trade candles API (`/api/candles`), then the stored `public.market_candles`
    (only when a database role is configured).
  - Checks: duplicates, wrong order, misaligned or future timestamps, invalid OHLC, candles in closed-market hours,
    gaps, spikes, short history and stale data, giving VERIFIED / DEGRADED / STALE / UNAVAILABLE plus
    REALTIME / DELAYED / HISTORICAL.
  - H4 and D1 are built from H1 (D1 on the 18:00 New York trading day). Market hours and sessions follow CME / New York.
  - Endpoints: `/v1/market/snapshot` and `/v1/market/candles` (sign-in required). When nothing usable exists the
    answer is DATA_UNAVAILABLE, never a guess.
- **Honest labels:** every feed today is XAUT/USDT shifted to spot, so prices carry a `derived_price` flag and the
  UI says it is not a broker quote. Spread is UNAVAILABLE because no broker bid / ask feed exists yet.
- **Runs without a database password:** with no `AURUM_DATABASE_URL`, `/v1/me` reads the member's own profile through
  Supabase REST with their own token (RLS "read own profile") and uses the plan limits in code.
- **Web:** dashboard market card (price from the last closed candle, open / closed, sessions, spread, data quality,
  per-timeframe status) and an English / Khmer switch that is remembered.
- **Database (production):** migrations 0001 and 0002 are applied. 0002 creates the `aurum_api` role (read-only on
  `profiles` / `market_candles` / `market_ticks`); it is not used yet and can be dropped if the API stays DB-less.

**Tests:** 76 pytest tests (71 without the local Postgres), 5 web unit tests, production build, and a browser check on
desktop (English) and phone (Khmer) with data generated by the real service.

## Phase 3 delivered

- **Analysis core (`aurum/api/app/analysis`):** a Python port of the AROM GLEM rules (`api/_lib/glem`).
  - Swings: internal 2/2 and external 5/5, confirmed only after the right-side candles close.
  - Structure: BOS, CHoCH and MSS. A break needs a candle CLOSE beyond the swing by 0.05 × ATR; a wick never counts.
    CHoCH is the first counter-trend break; it is called MSS when a displacement candle drove it.
  - Displacement, fair value gaps (with fill status), order blocks, and breaker blocks (an order block a candle closed
    through, flipped).
  - Liquidity: previous day / week, session highs and lows (Asia, London, New York), equal highs and lows, swing
    liquidity, and sweeps (confirmed / pending / failed; a sweep is a candidate, never a signal).
  - Premium / discount, EMA 20/50/200, RSI 14, ATR 14 (Wilder), and a regime (trending / ranging / transition, with
    a volatility level from the ATR percentile).
  - Multi-timeframe D1 → M5: each timeframe is analysed on its own and never forced to agree with the others.
- **Same results as GLEM:** on real H1 (2400 candles) and M5 (1000 candles) data, the Python output matches the JS
  engine exactly for every detector (the parity test runs node against `api/_lib/glem`). A no-repaint test checks that
  adding future candles never changes what was already confirmed.
- **Endpoints:** `/v1/analysis/mtf` and `/v1/analysis/timeframe?tf=` (sign-in required). They return
  `stage: PHASE_3_ANALYSIS_ONLY` and a disclaimer: no BUY / SELL, entry, stop or target is produced. With no usable
  candles the answer is DATA_UNAVAILABLE (503); with too few it is INSUFFICIENT (409). Results are reused until a new
  candle closes (about 0.2 s per full run).
- **Web:** a Market Analysis page (chart with candles, EMA 20/50/200, FVG / order block / breaker zones, BOS / CHoCH
  markers, liquidity lines, and layer toggles), a Liquidity Scanner page (buy-side / sell-side levels, distances,
  statuses, recent sweeps), and multi-timeframe structure on the dashboard. English and Khmer.
- **Not built:** inducement detection (moved to Phase 4) and alerts (Phase 5).

**Tests:** 93 pytest tests (+5 that need local Postgres), 6 web unit tests, production build, and a browser check on
desktop (English) and phone (Khmer) using output from the real engine.

## Not done / open items

- **Hosting (one site):** AURUM is part of aromx.trade, with no separate Vercel project.
  - Pages: `aromx.trade/aurum`, built as static files into `aurum-app/` by `aurum/web/scripts/build-site.sh`.
    Re-run that script after any change in `aurum/web` and commit `aurum-app/`.
  - API: one Python function, `api/aurum.py`, at `aromx.trade/api/aurum/...`. The code lives in `api/_aurum`,
    which Vercel never serves as files; the tests stay in `aurum/api/tests`.
  - No secret is needed: the API uses the public Supabase URL and publishable key and the member's own token.
  - The project now has 12 functions, which is the Hobby plan limit. A new function needs a plan change or a merge
    of existing functions.
- **No broker feed:** price is derived from XAUT, spread is unknown. Analysis must stay in DATA_UNAVAILABLE / WAIT
  until a broker quote source exists or the owner accepts the derived feed.

- **Docker not built here:** this environment has no Docker daemon. `docker compose build` still has to run on the VPS.
- **Hosting:** the owner has no VPS, so AURUM is meant for Vercel (Python runtime for the API).
- **Old engine paused:** `intel-orchestrator-run` was paused by the owner's decision; `intel-data-collect` still runs
  because AURUM uses its data.
