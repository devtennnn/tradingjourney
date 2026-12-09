import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.core import auth
from app.main import create_app
from app.market.models import STEP, TF, Candle, CandleSet, Quality, QualityReport
from app.market.quality import check
from app.routers import analysis
from app.routers.market import market_service

HERE = Path(__file__).parent


class FakeSvc:
    def __init__(self, names):
        self.sets = {}
        for tf in TF:
            name = names.get(tf)
            if not name:
                self.sets[tf] = CandleSet(tf, [], "none", "none", 0, report=QualityReport(Quality.UNAVAILABLE, None, ["x"]))
                continue
            fx = json.load(open(HERE / "fixtures" / f"arom_candles_{name}.json"))
            cs = CandleSet(tf, [Candle(**{k: b[k] for k in "tohlcv"}) for b in fx["candles"]], "test", "test", 0)
            self.sets[tf] = check(cs, cs.candles[-1].t + STEP[tf] + 30)

    def candles(self, tf):
        return self.sets[tf], []


def client(svc, auth_ok=True):
    analysis._last.update(key=None, result=None)
    app = create_app()
    app.dependency_overrides[market_service] = lambda: svc
    if auth_ok:
        app.dependency_overrides[auth.current_user] = lambda: auth.CurrentUser("u", "m@x.y", "authenticated", "t")
    return TestClient(app)


def test_analysis_requires_login():
    assert client(FakeSvc({}), auth_ok=False).get("/v1/analysis/mtf").status_code == 401


def test_mtf_and_timeframe_on_real_candles():
    c = client(FakeSvc({TF.H1: "h1", TF.M5: "m5"}))
    j = c.get("/v1/analysis/mtf").json()
    assert j["stage"] == "PHASE_3_ANALYSIS_ONLY" and j["timeframes"]["H1"]["status"] == "OK"
    assert j["timeframes"]["D1"]["status"] == "MISSING" and set(j["mtf"]["by_timeframe"]) == {"H1", "M5"}
    d = c.get("/v1/analysis/timeframe", params={"tf": "M5", "chart": 200}).json()["detail"]
    assert len(d["chart"]["candles"]) == 200 and "order_blocks" in d and "liquidity" in d
    assert c.get("/v1/analysis/timeframe", params={"tf": "H4"}).status_code == 503
    assert c.get("/v1/analysis/timeframe", params={"tf": "X"}).status_code == 422


def test_no_data_is_503():
    r = client(FakeSvc({})).get("/v1/analysis/mtf")
    assert r.status_code == 503 and r.json()["detail"]["status"] == "DATA_UNAVAILABLE"
