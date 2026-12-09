"""Phase 3: deterministic market analysis (structure, liquidity, zones, regime) D1 -> M5. No signals."""
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Query

from app.analysis import engine
from app.core.auth import CurrentUser, current_user
from app.market.models import TF
from app.market.service import MarketDataService

from .market import market_service

router = APIRouter(prefix="/v1/analysis", tags=["analysis"])
_lock = threading.Lock()
_last: dict = {"key": None, "result": None}


def run(svc: MarketDataService) -> tuple[dict, dict]:
    """Analyse every timeframe once per new closed candle (the result is reused until a candle closes)."""
    sets = {tf: svc.candles(tf)[0] for tf in engine.ORDER}
    key = tuple((tf.value, len(cs.candles), cs.candles[-1].t if cs.candles else None,
                 cs.report.status.value if cs.report else None) for tf, cs in sets.items())
    with _lock:
        if _last["key"] == key:
            return _last["result"], sets
    result = engine.analyze(sets, int(time.time()))
    with _lock:
        _last.update(key=key, result=result)
    return result, sets


def _head(r: dict) -> dict:
    return {k: r[k] for k in ("instrument", "as_of", "data_status", "stage", "disclaimer", "reference_source", "missing")}


@router.get("/mtf")
def mtf(_: CurrentUser = Depends(current_user), svc: MarketDataService = Depends(market_service)):
    """Trend, regime, indicators and last structure break per timeframe, plus the multi-timeframe view."""
    r, _sets = run(svc)
    if r["data_status"] == "INSUFFICIENT" and not any(t["status"] == "OK" for t in r["timeframes"].values()):
        raise HTTPException(503, {"status": "DATA_UNAVAILABLE", "missing": r["missing"]})
    return {**_head(r), "mtf": r["mtf"], "timeframes": {tf.value: engine.summary(r["timeframes"][tf.value]) for tf in engine.ORDER}}


@router.get("/timeframe")
def timeframe(tf: TF = Query(...), chart: int = Query(300, ge=0, le=1000),
              _: CurrentUser = Depends(current_user), svc: MarketDataService = Depends(market_service)):
    """Full detail of one timeframe (swings, breaks, liquidity, sweeps, FVG, OB, breakers) with chart candles and EMAs."""
    r, sets = run(svc)
    a = r["timeframes"][tf.value]
    if a["status"] == "MISSING":
        raise HTTPException(503, {"status": "DATA_UNAVAILABLE", "timeframe": tf.value})
    if a["status"] != "OK":
        raise HTTPException(409, {"status": "INSUFFICIENT", "timeframe": tf.value, "reason": a.get("reason")})
    candles = sets[tf].candles[-chart:] if chart else None
    return {**_head(r), "mtf": r["mtf"], "detail": engine.detail(a, candles)}
