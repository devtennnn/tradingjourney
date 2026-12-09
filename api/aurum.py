"""AURUM ENGINE API on aromx.trade (one Vercel function). Requests to /api/aurum/<path> are rewritten here
(vercel.json) and routed to the FastAPI app in api/_aurum/app with the prefix removed.
Only public values are set below (the same Supabase URL and publishable key that index.html already ships);
no secret is stored here, and Vercel environment variables override them."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "_aurum"))
os.environ.setdefault("AURUM_ENV", "production")
os.environ.setdefault("AURUM_SUPABASE_URL", "https://sksvwikfyrdhgjngekqp.supabase.co")
os.environ.setdefault("AURUM_SUPABASE_ANON_KEY", "sb_publishable_9HxgkobAgQtKb2Jx8dkX-A_DxWy_m6e")
os.environ.setdefault("AURUM_CORS_ORIGINS", '["https://aromx.trade","https://www.aromx.trade"]')

from app.main import create_app  # noqa: E402

PREFIX = "/api/aurum"
_inner = create_app()


async def app(scope, receive, send):
    """Strip /api/aurum so the FastAPI routes (/health, /v1/...) match whether or not the platform keeps the prefix."""
    if scope["type"] in ("http", "websocket"):
        path = scope.get("path", "")
        if path == PREFIX or path.startswith(PREFIX + "/"):
            scope = {**scope, "path": path[len(PREFIX):] or "/", "raw_path": (path[len(PREFIX):] or "/").encode(), "root_path": ""}
    await _inner(scope, receive, send)
