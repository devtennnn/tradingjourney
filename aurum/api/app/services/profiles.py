"""Reads the member's plan from public.profiles (the same row aromx.trade uses) and the admin-editable limits from
aurum.plan_entitlements. Falls back to the code defaults when the table row is missing."""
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


__all__ = ["load_profile", "load_entitlements", "usage_today", "DEFAULTS"]
