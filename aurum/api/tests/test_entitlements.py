from datetime import datetime, timedelta, timezone

from app.core.entitlements import DEFAULTS, Plan, entitlements_for, resolve_plan

NOW = datetime(2026, 12, 9, tzinfo=timezone.utc)
LATER, EARLIER = (NOW + timedelta(days=3)).isoformat(), (NOW - timedelta(days=3)).isoformat()


def test_no_profile_is_free():
    assert resolve_plan(None, NOW) == (Plan.FREE, False)


def test_highest_active_plan_wins():
    p = {"premium_until": LATER, "elite_until": LATER, "ultra_until": None}
    assert resolve_plan(p, NOW)[0] == Plan.ELITE
    p["ultra_until"] = LATER
    assert resolve_plan(p, NOW)[0] == Plan.ULTRA


def test_expired_plans_fall_back():
    assert resolve_plan({"elite_until": EARLIER, "premium_until": EARLIER}, NOW)[0] == Plan.FREE
    assert resolve_plan({"elite_until": EARLIER, "premium_until": LATER}, NOW)[0] == Plan.PREMIUM


def test_legacy_premium_flag_without_date():
    assert resolve_plan({"is_premium": True, "premium_until": None}, NOW)[0] == Plan.PREMIUM
    assert resolve_plan({"is_premium": True, "premium_until": EARLIER}, NOW)[0] == Plan.FREE


def test_admin_gets_ultra():
    assert resolve_plan({"is_admin": True}, NOW) == (Plan.ULTRA, True)


def test_naive_datetime_treated_as_utc():
    assert resolve_plan({"elite_until": datetime(2026, 12, 10)}, NOW)[0] == Plan.ELITE


def test_overrides_and_defaults():
    assert entitlements_for(Plan.FREE) == DEFAULTS[Plan.FREE]
    custom = DEFAULTS[Plan.FREE].__class__(Plan.FREE, 99, 0, 7, False, False, False, False, 0)
    assert entitlements_for(Plan.FREE, {"free": custom}).daily_analyses == 99
    assert not DEFAULTS[Plan.PREMIUM].strategy_lab and DEFAULTS[Plan.ELITE].strategy_lab
