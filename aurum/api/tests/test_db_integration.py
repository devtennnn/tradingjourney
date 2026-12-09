"""Runs only when AURUM_TEST_DATABASE_URL points at a disposable Postgres that has the 0001 migration and a
public.profiles table (see aurum/docs/TESTING.md). Never point it at production."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

URL = os.environ.get("AURUM_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="AURUM_TEST_DATABASE_URL not set")


@pytest.fixture
def client(monkeypatch):
    from app.core import auth, db
    from app.main import create_app
    eng = create_engine(URL)
    monkeypatch.setattr(db, "get_engine", lambda: eng)
    uid = str(uuid.uuid4())
    app = create_app()
    app.dependency_overrides[auth.current_user] = lambda: auth.CurrentUser(uid, "t@x.y", "authenticated")
    yield TestClient(app), eng, uid
    with eng.begin() as c:
        c.execute(text("delete from aurum.usage_logs where user_id = :u"), {"u": uid})
        c.execute(text("delete from public.profiles where id = :u"), {"u": uid})


def test_me_reads_real_tables(client):
    c, eng, uid = client
    with eng.begin() as conn:
        conn.execute(text("insert into public.profiles (id, elite_until) values (:u, :t)"),
                     {"u": uid, "t": datetime.now(timezone.utc) + timedelta(days=2)})
        conn.execute(text("insert into aurum.usage_logs (user_id, kind, units) values (:u, 'analysis', 2), (:u, 'backtest', 1)"), {"u": uid})
        conn.execute(text("update aurum.plan_entitlements set daily_analyses = 51 where plan = 'elite'"))
    try:
        j = c.get("/v1/me").json()
        assert j["plan"] == "elite" and j["entitlements"]["daily_analyses"] == 51
        assert j["usage_today"] == {"analyses": 2, "backtests": 1}
    finally:
        with eng.begin() as conn:
            conn.execute(text("update aurum.plan_entitlements set daily_analyses = 50 where plan = 'elite'"))


def test_unknown_member_is_free(client):
    c, _, _ = client
    assert c.get("/v1/me").json()["plan"] == "free"


def test_health_ok_with_database(client):
    c, _, _ = client
    assert c.get("/health").json()["checks"]["database"] == "ok"
