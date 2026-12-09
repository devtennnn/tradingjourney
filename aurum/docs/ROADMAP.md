# AURUM ENGINE: roadmap

Each phase follows the same order: inspect, plan, build, migrate, test, fix and document. A phase counts as done only
when its tests pass and its feature works end to end.

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, folder structure, `aurum` schema, FastAPI foundation (auth, plans, rate limit, health, decision contract), Next.js shell with the 11 sections, Docker | **Done (2026-12-09)**: see "Phase 1 delivered" |
| 2 | Market data service: provider adapters (primary: the existing `public.market_candles` feed; fallback: a direct provider), candle normalisation, gap, duplicate, stale and timestamp checks, spread monitor, real-time / delayed / historical labels; Redis + Celery workers; `/v1/market/*`; live price on the Dashboard | Not started |
| 3 | Deterministic analysis: swings, BOS / CHoCH / MSS, regime, liquidity, sweeps, FVG, order and breaker blocks, premium / discount, displacement, EMA 20/50/200, RSI, ATR, sessions; multi-timeframe D1→M5; Market Analysis chart + Liquidity Scanner | Not started |
| 4 | 9 agents + chief decision agent, hard rules, weighted score, decision history, AI Engine page; LLM provider abstraction used only for explanations | Not started |
| 5 | Signals (lifecycle, immutable snapshots, outcome tracking), risk intelligence (position size from member broker specs, daily loss / drawdown / open-risk limits), news intelligence, in-app + Telegram notifications, journal link, Performance | Not started |
| 6 | Strategy Lab + backtesting (no look-ahead, spread / slippage / commission, out-of-sample, walk-forward) | Not started |
| 7 | Admin dashboard (users, plans, agent / strategy / provider config, AI cost, health, logs), quotas enforcement end to end, billing views on the existing KHQR payments | Not started |
| 8 | Security testing, performance, VPS + Nginx + HTTPS deployment, `aromx.trade/aurum` rewrite | Not started |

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

## Not done / open items

- **Not applied to Supabase yet:** the `aurum` migration was tested on a local Postgres 16 only. It is applied when
  the API is first deployed, so no unused schema sits in production.
- **Docker not built here:** this environment has no Docker daemon. `docker compose build` still has to run on the VPS.
- **VPS needed:** Phase 8 needs a server (or the API moves to Vercel's Python runtime; that choice is yours).
- **English only:** Khmer UI text is still to do (AROM TRADE is bilingual). It will be added with the Phase 2 UI work.
- **Old engine still running:** the AROM Intelligence orchestrator (`intel-orchestrator-run`, every 5 min) still runs
  and may spend AI credits, even though its pages are gone. It should be paused or reused, which is the owner's call.
