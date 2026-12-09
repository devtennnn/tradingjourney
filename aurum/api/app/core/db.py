"""Database access (SQLAlchemy 2, psycopg 3). The API connects with a server-side role; Row Level Security stays on
for defence in depth, and every query that touches member data filters by the verified user id."""
from collections.abc import Iterator
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, Engine

from app.core.config import get_settings


@lru_cache
def get_engine() -> Engine | None:
    url = get_settings().database_url
    if not url:
        return None
    # prepare_threshold=None: the Supabase transaction pooler (port 6543) cannot use server-side prepared statements.
    # Small pool: on Vercel each warm instance keeps at most 2 connections.
    return create_engine(url, pool_pre_ping=True, pool_size=2, max_overflow=2, pool_recycle=300,
                         connect_args={"connect_timeout": 5, "prepare_threshold": None})


def get_conn() -> Iterator[Connection]:
    eng = get_engine()
    if eng is None:
        raise HTTPException(503, "Database not configured")
    with eng.connect() as c:
        yield c


def db_ping() -> tuple[bool, str]:
    eng = get_engine()
    if eng is None:
        return False, "not configured"
    try:
        with eng.connect() as c:
            c.execute(text("select 1"))
        return True, "ok"
    except Exception as e:                      # reported on /health, never with credentials
        return False, type(e).__name__
