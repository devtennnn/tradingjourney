from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core import auth, db
from app.core.config import get_settings
from app.core.ratelimit import FixedWindowLimiter
from app.main import create_app
from app.services import profiles


def test_health_without_database_role_is_ok():
    r = TestClient(create_app()).get("/health")
    assert r.status_code == 200
    j = r.json()
    assert j["status"] == "ok" and j["checks"]["database"] == "not configured"   # no DB role is a supported mode
    assert r.headers["x-content-type-options"] == "nosniff"


def test_decision_schema_endpoint():
    j = TestClient(create_app()).get("/v1/meta/decision-schema").json()
    assert "decision" in j["properties"]


class _Settings:
    supabase_url, supabase_anon_key = "https://p.supabase.co", "pk"


def test_me_plan_resolved_on_server_without_db_role(monkeypatch):
    app = create_app()
    uid = "22222222-2222-2222-2222-222222222222"
    app.dependency_overrides[auth.current_user] = lambda: auth.CurrentUser(uid, "m@x.y", "authenticated", "tok")
    app.dependency_overrides[get_settings] = lambda: _Settings()
    later = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    seen = {}
    def fake(url, key, u, token):
        seen.update(url=url, key=key, u=u, token=token)
        return {"id": u, "elite_until": later}
    monkeypatch.setattr("app.routers.me.load_profile_as_member", fake)
    j = TestClient(app).get("/v1/me", headers={"X-Plan": "ultra"}).json()   # a client header cannot change the plan
    assert j["plan"] == "elite" and j["entitlements"]["strategy_lab"] is True
    assert j["usage_today"] == {"analyses": 0, "backtests": 0}
    assert seen == {"url": "https://p.supabase.co", "key": "pk", "u": uid, "token": "tok"}   # the member's own token


def test_profile_as_member_rest_call(monkeypatch):
    calls = []
    class R:
        def __init__(self, code, body): self.status_code, self._b = code, body
        def json(self): return self._b
    def get(url, **kw):
        calls.append((url, kw)); return R(200, [{"id": "u1", "is_admin": False}])
    monkeypatch.setattr(profiles.httpx, "get", get)
    assert profiles.load_profile_as_member("https://p.supabase.co/", "pk", "u1", "tok") == {"id": "u1", "is_admin": False}
    url, kw = calls[0]
    assert url == "https://p.supabase.co/rest/v1/profiles" and kw["params"]["id"] == "eq.u1"
    assert kw["headers"]["Authorization"] == "Bearer tok" and kw["headers"]["apikey"] == "pk"
    monkeypatch.setattr(profiles.httpx, "get", lambda url, **kw: R(200, [{"id": "someone-else"}]))
    assert profiles.load_profile_as_member("https://p", "pk", "u1", "tok") is None      # never trust a mismatched row
    monkeypatch.setattr(profiles.httpx, "get", lambda url, **kw: R(401, {}))
    assert profiles.load_profile_as_member("https://p", "pk", "u1", "tok") is None      # unknown -> Free, never higher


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
