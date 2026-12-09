"""Reads the member's plan from public.profiles (the same row aromx.trade uses) and the admin-editable limits from
aurum.plan_entitlements. Falls back to the code defaults when the table row is missing."""
import httpx
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.entitlements import DEFAULTS, Entitlements, Plan


def load_profile(conn: Connection, user_id: str) -> dict | None:
    row = conn.execute(text("select id, is_admin, is_premium, premium_until, elite_until, ultra_until "
                            "from public.profiles where id = :id"), {"id": user_id}).mappings().first()
    return dict(row) if row else None


def load_entitlements(conn: Connection) -> dict[str, Entitlements]:
    rows = conn.execute(text("select plan, daily_analyses, daily_backtests, signal_history_days, news_intelligence, "
                             "performance_analytics, strategy_lab, advanced_risk, priority from aurum.plan_entitlements")).mappings()
    out = {}
    for r in rows:
        try:
            out[r["plan"]] = Entitlements(Plan(r["plan"]), r["daily_analyses"], r["daily_backtests"], r["signal_history_days"],
                                          r["news_intelligence"], r["performance_analytics"], r["strategy_lab"],
                                          r["advanced_risk"], r["priority"])
        except ValueError:
            continue
    return out


def usage_today(conn: Connection, user_id: str) -> dict[str, int]:
    rows = conn.execute(text("select kind, coalesce(sum(units), 0)::int n from aurum.usage_logs "
                             "where user_id = :id and at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' "
                             "group by kind"), {"id": user_id}).mappings()
    return {r["kind"]: r["n"] for r in rows}


PROFILE_COLS = "id,is_admin,is_premium,premium_until,elite_until,ultra_until"


def load_profile_as_member(supabase_url: str, apikey: str, user_id: str, token: str) -> dict | None:
    """No database role configured: read the member's own profile row through Supabase REST with their own token.
    Row Level Security ("read own profile") guarantees they can only ever get their own row."""
    try:
        r = httpx.get(supabase_url.rstrip("/") + "/rest/v1/profiles", timeout=5,
                      params={"select": PROFILE_COLS, "id": "eq." + user_id},
                      headers={"apikey": apikey, "Authorization": "Bearer " + token, "Accept": "application/json"})
    except httpx.HTTPError:
        return None
    if r.status_code != 200:
        return None
    rows = r.json()
    return rows[0] if rows and rows[0].get("id") == user_id else None


__all__ = ["load_profile_as_member", "load_profile", "load_entitlements", "usage_today", "DEFAULTS"]
