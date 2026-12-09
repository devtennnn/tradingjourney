from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core import auth, db
from app.core.ratelimit import FixedWindowLimiter
from app.main import create_app
from app.services import profiles


def test_health_reports_missing_database():
    r = TestClient(create_app()).get("/health")
    assert r.status_code == 200
    j = r.json()
    assert j["status"] == "degraded" and j["checks"]["database"] == "not configured"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_decision_schema_endpoint():
    j = TestClient(create_app()).get("/v1/meta/decision-schema").json()
    assert "decision" in j["properties"]


def test_me_plan_resolved_on_server(monkeypatch):
    app = create_app()
    uid = "22222222-2222-2222-2222-222222222222"
    app.dependency_overrides[auth.current_user] = lambda: auth.CurrentUser(uid, "m@x.y", "authenticated")
    app.dependency_overrides[db.get_conn] = lambda: object()
    later = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    monkeypatch.setattr("app.routers.me.load_profile", lambda c, u: {"id": u, "elite_until": later})
    monkeypatch.setattr("app.routers.me.load_entitlements", lambda c: {})
    monkeypatch.setattr("app.routers.me.usage_today", lambda c, u: {"analysis": 4})
    j = TestClient(app).get("/v1/me", headers={"X-Plan": "ultra"}).json()   # a client header cannot change the plan
    assert j["plan"] == "elite" and j["entitlements"]["strategy_lab"] is True
    assert j["usage_today"] == {"analyses": 4, "backtests": 0}


def test_rate_limiter_window():
    lim = FixedWindowLimiter(2, 60)
    assert lim.hit("k", 0)[0] and lim.hit("k", 1)[0]
    ok, retry = lim.hit("k", 2)
    assert not ok and retry == 58
    assert lim.hit("k", 61)[0]              # next window
    assert lim.hit("other", 2)[0]


def test_rate_limit_returns_429(monkeypatch):
    from app.core import ratelimit
    monkeypatch.setattr(ratelimit, "_limiter", FixedWindowLimiter(1, 60))
    c = TestClient(create_app())
    assert c.get("/health").status_code == 200
    r = c.get("/health")
    assert r.status_code == 429 and "retry-after" in r.headers
