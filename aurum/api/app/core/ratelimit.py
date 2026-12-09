"""Fixed-window rate limit per user / IP. In-process for Phase 1 (one API worker); moves to Redis when the API
runs more than one process (Phase 2), keeping the same interface."""
import threading
import time

from fastapi import HTTPException, Request

from app.core.config import get_settings


class FixedWindowLimiter:
    def __init__(self, limit: int, window_s: int = 60):
        self.limit, self.window = limit, window_s
        self._hits: dict[str, tuple[int, int]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, now: float | None = None) -> tuple[bool, int]:
        """(allowed, seconds until the window resets)."""
        now = time.time() if now is None else now
        win = int(now // self.window)
        with self._lock:
            w, n = self._hits.get(key, (win, 0))
            if w != win:
                w, n = win, 0
            n += 1
            self._hits[key] = (w, n)
            if len(self._hits) > 50_000:            # drop old windows
                self._hits = {k: v for k, v in self._hits.items() if v[0] == win}
        return n <= self.limit, int(self.window - now % self.window)


_limiter: FixedWindowLimiter | None = None


def limiter() -> FixedWindowLimiter:
    global _limiter
    if _limiter is None:
        _limiter = FixedWindowLimiter(get_settings().rate_limit_per_minute)
    return _limiter


def rate_limit(request: Request) -> None:
    auth = request.headers.get("authorization", "")
    key = "t:" + auth[-32:] if auth else "ip:" + (request.client.host if request.client else "?")
    ok, retry = limiter().hit(key)
    if not ok:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(retry)})
