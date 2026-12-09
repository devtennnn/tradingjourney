from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.core import auth
from app.main import create_app
from app.market.models import TF, Quality
from app.market.providers.base import ProviderError
from app.market.service import MarketDataService
from app.routers import market
from tests.market_util import cs, series

NOW = int(datetime(2026, 12, 9, 10, 1, 30, tzinfo=ZoneInfo("UTC")).timestamp())
STEPS = {TF.M1: 60, TF.M5: 300, TF.M15: 900, TF.H1: 3600}


class Fake:
    def __init__(self, name, mode="ok", tfs=(TF.M1, TF.M5, TF.M15, TF.H1)):
        self.name, self.mode, self.tfs, self.calls = name, mode, tfs, 0

    def supports(self, tf):
        return tf in self.tfs

    def fetch(self, tf, limit, now):
        self.calls += 1
        if self.mode == "fail":
            raise ProviderError(self.name + ": down")
        last = now - now % STEPS[tf] - STEPS[tf] - (STEPS[tf] * 10 if self.mode == "stale" else 0)
        n = 2400 if tf == TF.H1 else 300
        return cs(tf, series(tf, last, n), source=self.name, provider=self.name)


def svc(*p, tick=None):
    return MarketDataService(list(p), tick_reader=(lambda: tick), clock=lambda: NOW)


def test_falls_back_when_primary_down():
    a, b = Fake("a", "fail"), Fake("b")
    s, errors = svc(a, b).candles(TF.M15)
    assert s.provider == "b" and s.report.status == Quality.VERIFIED and errors == ["a: down"]


def test_prefers_verified_over_stale():
    s, errors = svc(Fake("a", "stale"), Fake("b")).candles(TF.M15)
    assert s.provider == "b" and errors == ["a: STALE"]


def test_keeps_best_when_nothing_verified():
    s, _ = svc(Fake("a", "stale"), Fake("b", "fail")).candles(TF.M15)
    assert s.report.status == Quality.STALE


def test_all_down_is_unavailable_no_candles():
    s, _ = svc(Fake("a", "fail"), Fake("b", "fail")).candles(TF.M5)
    assert s.report.status == Quality.UNAVAILABLE and s.candles == []


def test_cache():
    a = Fake("a")
    m = svc(a)
    m.candles(TF.M5); m.candles(TF.M5)
    assert a.calls == 1


def test_snapshot_shape_and_spread_unavailable_without_quote():
    snap = svc(Fake("a")).snapshot()
    assert snap["instrument"] == "XAUUSD" and snap["market_open"] is True
    assert set(snap["timeframes"]) == {"M5", "M15", "H1", "H4", "D1"}
    assert snap["timeframes"]["H4"]["built_from"] == "H1"
    assert snap["price"]["kind"] == "last_closed_candle" and snap["price"]["timeframe"] == "M1"
    assert snap["quote"] is None and snap["spread_status"] == "UNAVAILABLE"


def test_snapshot_with_fresh_quote():
    snap = svc(Fake("a"), tick={"t": NOW - 5, "bid": 3700.10, "ask": 3700.35, "source": "MT5"}).snapshot()
    assert snap["quote"]["spread"] == 0.25 and snap["spread_status"] == "OK"
    old = svc(Fake("a"), tick={"t": NOW - 120, "bid": 1, "ask": 2}).snapshot()
    assert old["quote"] is None


def test_snapshot_unavailable_when_all_down():
    snap = svc(Fake("a", "fail")).snapshot()
    assert snap["price"] is None and snap["data_quality"] == "UNAVAILABLE" and snap["analysis_ready"] is False


def _client(service):
    app = create_app()
    app.dependency_overrides[auth.current_user] = lambda: auth.CurrentUser("u", None, "authenticated")
    app.dependency_overrides[market.market_service] = lambda: service
    return TestClient(app)


def test_market_endpoints_need_login():
    c = TestClient(create_app())
    assert c.get("/v1/market/snapshot").status_code == 401
    assert c.get("/v1/market/candles?tf=M15").status_code == 401


def test_candles_endpoint():
    c = _client(svc(Fake("a")))
    j = c.get("/v1/market/candles?tf=M15&limit=50").json()
    assert j["tf"] == "M15" and len(j["candles"]) == 50 and j["quality"]["status"] == "VERIFIED"
    assert c.get("/v1/market/candles?tf=W1").status_code == 422
    down = _client(svc(Fake("a", "fail"))).get("/v1/market/candles?tf=M15")
    assert down.status_code == 503 and down.json()["detail"]["status"] == "DATA_UNAVAILABLE"
