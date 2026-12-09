# AURUM ENGINE

*Think Beyond the Chart.* Gold (XAUUSD) analysis and decision support for AROM TRADE.
It decides BUY, SELL, WAIT or DATA_UNAVAILABLE, with the evidence behind each decision. It never places trades.

**Status: Phase 1 (foundation).** There is no market analysis yet. See [docs/ROADMAP.md](docs/ROADMAP.md).

| Part | Path | Run |
|---|---|---|
| API (FastAPI) | `api/` | `uvicorn app.main:app --reload` (after `pip install -r requirements-dev.txt`) |
| Web (Next.js) | `web/` | `npm ci && npm run dev`, then open http://localhost:3000/aurum |
| Database | `db/migrations/` | run in order with `psql` or the Supabase SQL editor |
| Everything | `docker-compose.yml` | `docker compose up -d --build` |

Docs: [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Security](docs/SECURITY.md) ·
[Testing](docs/TESTING.md) · [VPS deploy](docs/DEPLOY-VPS.md). Configuration: `.env.example`.

For education and decision support only. Signals can be wrong. Not financial advice.
