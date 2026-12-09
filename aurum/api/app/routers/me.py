from dataclasses import asdict

from fastapi import APIRouter, Depends
from sqlalchemy.engine import Connection

from app.core.auth import CurrentUser, current_user
from app.core.db import get_conn
from app.core.entitlements import entitlements_for, resolve_plan
from app.services.profiles import load_entitlements, load_profile, usage_today

router = APIRouter(prefix="/v1", tags=["account"])


@router.get("/me")
def me(user: CurrentUser = Depends(current_user), conn: Connection = Depends(get_conn)):
    """The signed-in member, their plan (resolved on the server) and today's usage against its limits."""
    profile = load_profile(conn, user.id)
    plan, admin = resolve_plan(profile)
    ent = entitlements_for(plan, load_entitlements(conn))
    used = usage_today(conn, user.id)
    e = asdict(ent); e["plan"] = plan.value
    return {"id": user.id, "email": user.email, "is_admin": admin, "plan": plan.value, "entitlements": e,
            "usage_today": {"analyses": used.get("analysis", 0), "backtests": used.get("backtest", 0)}}
