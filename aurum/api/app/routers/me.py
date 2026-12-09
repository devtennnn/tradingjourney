from dataclasses import asdict
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException

from app.core.auth import CurrentUser, current_user
from app.core.config import Settings, get_settings
from app.core import db
from app.core.entitlements import entitlements_for, resolve_plan
from app.services.profiles import load_entitlements, load_profile, load_profile_as_member, usage_today

router = APIRouter(prefix="/v1", tags=["account"])


def _ts(v):
    return datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) else v


@router.get("/me")
def me(user: CurrentUser = Depends(current_user), settings: Settings = Depends(get_settings)):
    """The signed-in member, their plan (resolved on the server) and today's usage against its limits."""
    eng = db.get_engine()
    if eng is not None:
        with eng.connect() as conn:
            profile = load_profile(conn, user.id)
            overrides = load_entitlements(conn)
            used = usage_today(conn, user.id)
    else:
        # No database role: plan from the member's own profile row (RLS-scoped), limits from the code defaults.
        if not (settings.supabase_url and settings.supabase_anon_key):
            raise HTTPException(503, "Account service not configured")
        profile = load_profile_as_member(settings.supabase_url, settings.supabase_anon_key, user.id, user.token)
        if profile:
            profile = {k: _ts(v) if k.endswith("_until") else v for k, v in profile.items()}
        overrides, used = {}, {}
    plan, admin = resolve_plan(profile)
    ent = entitlements_for(plan, overrides)
    e = asdict(ent); e["plan"] = plan.value
    return {"id": user.id, "email": user.email, "is_admin": admin, "plan": plan.value, "entitlements": e,
            "usage_today": {"analyses": used.get("analysis", 0), "backtests": used.get("backtest", 0)}}
