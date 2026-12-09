from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.auth import CurrentUser, current_user
from app.core.config import get_settings
from app.core.db import get_engine
from app.market.models import STEP, TF
from app.market.providers.arom_api import AromCandlesProvider
from app.market.providers.store import StoreProvider, latest_tick
from app.market.service import MarketDataService, report_dict

router = APIRouter(prefix="/v1/market", tags=["market"])


@lru_cache
def market_service() -> MarketDataService:
    s = get_settings()
    providers = [AromCandlesProvider(s.arom_candles_url)]
    if get_engine() is not None:                 # the stored-candle fallback needs the database role
        providers.append(StoreProvider(get_engine))
    return MarketDataService(providers, tick_reader=(lambda: latest_tick(get_engine)) if get_engine() else None,
                             cache_s=s.market_cache_s)


@router.get("/snapshot")
def snapshot(_: CurrentUser = Depends(current_user), svc: MarketDataService = Depends(market_service)):
    """XAUUSD price, market status, sessions and the quality / freshness of every analysis timeframe."""
    return svc.snapshot()


@router.get("/candles")
def candles(tf: TF = Query(...), limit: int = Query(300, ge=1, le=2400),
            _: CurrentUser = Depends(current_user), svc: MarketDataService = Depends(market_service)):
    """Closed candles only, oldest first, with the quality report. 503 when no provider has usable data."""
    cs, errors = svc.candles(tf)
    if not cs.candles:
        raise HTTPException(503, {"status": "DATA_UNAVAILABLE", "issues": cs.report.issues, "provider_errors": errors})
    rows = cs.candles[-limit:]
    return {"instrument": "XAUUSD", "tf": tf.value, "step_s": STEP[tf], "source": cs.source, "provider": cs.provider,
            "derived": cs.derived, "built_from": cs.built_from.value if cs.built_from else None,
            "quality": report_dict(cs.report), "provider_errors": errors,
            "candles": [[c.t, c.o, c.h, c.l, c.c, c.v] for c in rows]}
