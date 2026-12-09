"""Plans and what they unlock. AURUM keeps the existing AROM TRADE plans (Free / Premium / Elite / Ultra, paid by KHQR);
the plan is always resolved on the server from public.profiles, never taken from the browser.
Limits below are the defaults; production reads them from aurum.plan_entitlements (admin-editable)."""
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from typing import Any


class Plan(str, Enum):
    FREE = "free"
    PREMIUM = "premium"
    ELITE = "elite"
    ULTRA = "ultra"


@dataclass(frozen=True)
class Entitlements:
    plan: Plan
    daily_analyses: int
    daily_backtests: int
    signal_history_days: int
    news_intelligence: bool
    performance_analytics: bool
    strategy_lab: bool
    advanced_risk: bool
    priority: int                   # higher = served first by the queue (Phase 4)


DEFAULTS: dict[Plan, Entitlements] = {
    Plan.FREE:    Entitlements(Plan.FREE,    3,   0,   7,   False, False, False, False, 0),
    Plan.PREMIUM: Entitlements(Plan.PREMIUM, 10,  0,   30,  True,  True,  False, False, 1),
    Plan.ELITE:   Entitlements(Plan.ELITE,   50,  10,  365, True,  True,  True,  True,  2),
    Plan.ULTRA:   Entitlements(Plan.ULTRA,   200, 50,  365, True,  True,  True,  True,  3),
}


def _after(v: Any, now: datetime) -> bool:
    if not v:
        return False
    if isinstance(v, str):
        v = datetime.fromisoformat(v.replace("Z", "+00:00"))
    if v.tzinfo is None:
        v = v.replace(tzinfo=timezone.utc)
    return v > now


def resolve_plan(profile: dict | None, now: datetime | None = None) -> tuple[Plan, bool]:
    """(plan, is_admin) from a public.profiles row. Highest active plan wins; admins get Ultra."""
    now = now or datetime.now(timezone.utc)
    if not profile:
        return Plan.FREE, False
    admin = profile.get("is_admin") is True
    if admin or _after(profile.get("ultra_until"), now):
        return Plan.ULTRA, admin
    if _after(profile.get("elite_until"), now):
        return Plan.ELITE, admin
    pu = profile.get("premium_until")
    if _after(pu, now) or (profile.get("is_premium") is True and not pu):
        return Plan.PREMIUM, admin
    return Plan.FREE, admin


def entitlements_for(plan: Plan, overrides: dict[str, Entitlements] | None = None) -> Entitlements:
    return (overrides or {}).get(plan.value) or DEFAULTS[plan]
