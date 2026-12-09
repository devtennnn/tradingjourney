"""AURUM ENGINE API. Phase 1: auth, plans, health, decision contract. Phase 2: market data. Phase 3: analysis (no signals)."""
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.core.config import get_settings
from app.core.ratelimit import rate_limit
from app.routers import analysis, health, market, me, meta


def create_app() -> FastAPI:
    s = get_settings()
    prod = s.env == "production"
    app = FastAPI(title="AURUM ENGINE API", version=__version__, dependencies=[Depends(rate_limit)],
                  docs_url=None if prod else "/docs", redoc_url=None, openapi_url=None if prod else "/openapi.json")
    app.add_middleware(CORSMiddleware, allow_origins=s.cors_origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])

    @app.middleware("http")
    async def security_headers(request, call_next):
        r = await call_next(request)
        r.headers.setdefault("X-Content-Type-Options", "nosniff")
        r.headers.setdefault("Referrer-Policy", "no-referrer")
        r.headers.setdefault("Cache-Control", "no-store")
        return r

    app.include_router(health.router)
    app.include_router(me.router)
    app.include_router(meta.router)
    app.include_router(market.router)
    app.include_router(analysis.router)
    return app


app = create_app()
