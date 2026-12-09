# AURUM ENGINE: architecture

*Think Beyond the Chart.* Gold (XAUUSD) analysis and decision support for AROM TRADE members.
AURUM analyses the market and explains its decisions. It does **not** place trades. Automatic MT5 execution is left
out of the MVP on purpose; section 7 describes where it would plug in later.

Status: **Phase 1 (foundation)**. Anything this document describes for a later phase does not exist yet.

## 1. Decisions taken with the owner (2026-12-09)

| Question | Decision |
|---|---|
| Stack | New app: Next.js (web) + FastAPI (API) + Redis/Celery workers, deployed with Docker on a VPS. |
| Plans | Keep the AROM TRADE plans: Free, Premium, Elite and Ultra, paid by KHQR. Spec §12's Starter / Pro / Elite tiers become limits on these plans (`aurum.plan_entitlements`). |
| Brand / location | A section inside AROM TRADE, served at `aromx.trade/aurum`. It uses the same login. |
| Market | XAUUSD only. |

## 2. System overview

```
                   aromx.trade (Vercel, existing static site + /api)
                         │  rewrite /aurum/* and /aurum-api/*  (Phase 8)
                         ▼
 Browser ──HTTPS──► Nginx (VPS) ──► web  : Next.js 15, basePath /aurum        (aurum/web)
                         │                 Supabase JS session (shared with aromx.trade, same origin)
                         └────────► api  : FastAPI, Pydantic, SQLAlchemy      (aurum/api)
                                     │   verifies the Supabase JWT, resolves the plan on the server
                                     ├── Postgres (Supabase project sksvwikfyrdhgjngekqp)
                                     │     schema aurum.*   AURUM's own tables (this repo, aurum/db/migrations)
                                     │     schema public.*  reused, read-only for AURUM (see §4)
                                     ├── Redis            queue + cache + shared rate limit       (Phase 2+)
                                     └── Celery workers   scheduled analysis, signal tracking,
                                                          backtests                               (Phase 2+)
```

**Why the same origin matters:** Supabase JS keeps the session in the browser, per origin. Serving AURUM under
`aromx.trade/aurum` means a member who is signed in to AROM TRADE is already signed in to AURUM. There is no second
account system.

## 3. Folder structure

```
aurum/
  api/                    FastAPI service
    app/core/             config, auth (JWT/JWKS), db, entitlements, rate limit
    app/routers/          HTTP endpoints (health, me, meta; later: market, engine, signals, backtests, admin)
    app/schemas/          Pydantic contracts. decision.py is the spec §6 decision object
    app/services/         data access and business logic
    app/engine/           (Phase 3–4) deterministic analysis, agents, decision engine
    app/workers/          (Phase 2+) Celery tasks
    tests/                pytest: unit tests, plus DB integration tests run against a disposable Postgres
  web/                    Next.js app router + TypeScript + Tailwind; shadcn-style UI primitives in src/components/ui
  db/migrations/          numbered SQL migrations for schema aurum (idempotent)
  docs/                   this file, ROADMAP, SECURITY, DEPLOY-VPS, TESTING
  docker-compose.yml      api + web + redis
  .env.example
```

## 4. Data: what is new and what is reused

AROM TRADE already has many of the spec §11 tables in `public`. AURUM reuses them instead of creating copies that
would drift apart.

| Spec table | Where it lives | Notes |
|---|---|---|
| profiles | `public.profiles` (reused) | plan dates (`premium_until`, `elite_until`, `ultra_until`), `is_admin` |
| subscriptions, billing history | `public.payments` (reused) | KHQR checkout and webhook already exist (`supabase/functions/khqr*`) |
| plans | `aurum.plan_entitlements` (new) | limits per existing plan, admin-editable |
| market_candles, market_ticks, market_sessions | `public.*` (reused) | filled every minute by the existing `intel-data` job, with source and quality checks |
| news_events | `public.economic_events` (reused) | |
| trade_journal | `public.trades` (reused) | the same journal members use on aromx.trade |
| notifications, audit_logs | `public.notifications`, `public.audit_log` (reused) | |
| ai_agents | `aurum.agent_configs` (new) | `public.ai_agents` belongs to the old Intelligence engine |
| analysis_runs, agent_results | `aurum.*` (new) | |
| trading_signals, signal_updates | `aurum.*` (new) | the signal's original parameters cannot be changed (enforced by a trigger) |
| strategies, backtest_runs, backtest_trades | `aurum.*` (new) | |
| risk_profiles, usage_logs | `aurum.*` (new) | broker contract size, tick value and precision are set per member |
| (extra) decisions, engine_config | `aurum.*` (new) | every decision including WAIT; configurable weights and hard rules |

`aurum` is not exposed through the Supabase REST API. Only the AURUM API (a server-side database role) reads and
writes it. RLS is on for every table anyway, with owner-only policies where members own rows.

## 5. Decision pipeline (Phases 3–4)

```
candles (verified)  →  deterministic analysis per timeframe (D1 → H4 → H1 → M15 → M5)
                    →  9 agents, each returning the structured result of spec §4
                    →  hard rejection rules ── any hit ──► WAIT / DATA_UNAVAILABLE
                    →  weighted score (20/20/20/15/15/10, aurum.engine_config)
                    →  DecisionObject (validated by app/schemas/decision.py)  →  aurum.decisions
                    →  BUY / SELL only: immutable signal in aurum.trading_signals → tracking → notifications
```

Rules that hold in every phase:
- Prices, levels, indicator values and events come from deterministic code working on stored candles. An LLM may
  only explain or summarise results it was given. Its output is schema-checked, and it can never add a level.
- A hard rejection always wins over a high score. The decision schema already refuses a BUY or SELL that carries
  rejection reasons, unverified data, a stop on the wrong side, or missing evidence.
- Missing or stale data produces WAIT or DATA_UNAVAILABLE. Mock market data is never used outside tests.

## 6. Relation to what AROM TRADE already has

- **AROM Intelligence** (pages removed in PR #164) built a similar engine as Supabase Edge Functions. Its data
  collector `intel-data` is still running every minute, and AURUM Phase 2 will read its candles. Its orchestrator
  `intel-orchestrator` is also still scheduled every 5 minutes; see ROADMAP "Open items".
- **Telegram signal bot** (`ai-telegram`) is separate and keeps running. AURUM does not post to the channel until a
  strategy passes its backtest (owner rule: no unproven strategy goes live).

## 7. Future MT5 execution (not in the MVP)

An `ExecutionAdapter` interface (`place`, `modify`, `close`, `positions`) would sit after the risk agent. It would
only accept a signal whose decision object validates, that passes the member's risk profile, and that the member
confirms manually. No execution code is written in this release.
