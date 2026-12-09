from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.schemas.decision import DecisionObject

T0 = datetime(2026, 12, 9, 8, tzinfo=timezone.utc)


def buy(**kw):
    d = dict(decision="BUY", setup_score=82, entry_zone={"low": 2650.0, "high": 2652.0}, stop_loss=2645.0,
             take_profit=[2660.0, 2668.0], risk_reward=1.8, market_bias="BULLISH", strategy="fvg_retest",
             evidence=["H1 bullish BOS", "M15 FVG retest"], invalidation_conditions=["M15 close below 2645"],
             created_at=T0, expires_at=T0 + timedelta(minutes=45))
    d.update(kw)
    return d


def test_default_wait_matches_spec():
    d = DecisionObject(decision="WAIT")
    assert d.instrument == "XAUUSD" and d.entry_zone is None and d.take_profit == [] and d.data_quality == "VERIFIED"


def test_valid_buy_and_sell():
    DecisionObject(**buy())
    DecisionObject(**buy(decision="SELL", market_bias="BEARISH", stop_loss=2657.0, take_profit=[2640.0]))


@pytest.mark.parametrize("change", [
    {"stop_loss": 2655.0},                       # stop inside / above a BUY zone
    {"take_profit": [2649.0]},                   # target below a BUY zone
    {"take_profit": []},
    {"entry_zone": None},
    {"evidence": []},
    {"invalidation_conditions": []},
    {"strategy": None},
    {"rejection_reasons": ["news lock"]},        # a hard rejection can never be a trade
    {"data_quality": "STALE"},
    {"expires_at": T0},
    {"risk_reward": -1},
    {"setup_score": 101},
    {"instrument": "EURUSD"},
    {"entry_zone": {"low": 2653.0, "high": 2652.0}},
])
def test_broken_trades_rejected(change):
    with pytest.raises(ValidationError):
        DecisionObject(**buy(**change))


def test_data_unavailable_cannot_be_verified():
    with pytest.raises(ValidationError):
        DecisionObject(decision="DATA_UNAVAILABLE")
    DecisionObject(decision="DATA_UNAVAILABLE", data_quality="UNAVAILABLE", rejection_reasons=["no M5 candles"])
