from datetime import datetime, timezone

from fastapi import APIRouter

from app import __version__
from app.core.db import db_ping

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    """Liveness plus the real state of each dependency. Nothing is reported as up unless it answered."""
    db_ok, db_msg = db_ping()
    return {
        "service": "aurum-api",
        "version": __version__,
        "time": datetime.now(timezone.utc).isoformat(),
        "status": "ok" if db_ok or db_msg == "not configured" else "degraded",
        "checks": {"database": db_msg},
        # Components that do not exist yet are listed so nobody mistakes them for working ones.
        "not_built_yet": ["analysis (Phase 3)", "agents / decision engine (Phase 4)",
                          "signals / notifications (Phase 5)", "backtesting (Phase 6)"],
    }
