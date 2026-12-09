"""Gold market hours and trading sessions, in the exchanges' own time zones so daylight saving is handled.
CME gold: closed Friday 17:00 → Sunday 18:00 New York, plus the daily 17:00–18:00 New York break."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

NY, LDN, TOKYO = ZoneInfo("America/New_York"), ZoneInfo("Europe/London"), ZoneInfo("Asia/Tokyo")


def _ny(t: int) -> datetime:
    return datetime.fromtimestamp(t, timezone.utc).astimezone(NY)


def market_open(t: int) -> bool:
    d = _ny(t)
    wd, h = d.weekday(), d.hour                     # Mon=0 … Sun=6
    if wd == 5:
        return False
    if wd == 4 and h >= 17:
        return False
    if wd == 6:
        return h >= 18
    return h != 17


def candle_in_session(t: int, step: int) -> bool:
    """A candle belongs to the market if any minute of it is open (H1/H4/D1 candles straddle the 17:00 break)."""
    if step <= 3600:
        return market_open(t)
    return any(market_open(t + k) for k in range(0, step, 1800))


def sessions_at(t: int) -> list[str]:
    """Named sessions active at t: ASIA (Tokyo 09–18), LONDON (08–17 London), NEW_YORK (08–17 NY); OVERLAP when both LDN and NY."""
    if not market_open(t):
        return []
    u = datetime.fromtimestamp(t, timezone.utc)
    out = []
    if 9 <= u.astimezone(TOKYO).hour < 18:
        out.append("ASIA")
    ldn = 8 <= u.astimezone(LDN).hour < 17
    ny = 8 <= u.astimezone(NY).hour < 17
    if ldn:
        out.append("LONDON")
    if ny:
        out.append("NEW_YORK")
    if ldn and ny:
        out.append("LONDON_NY_OVERLAP")
    return out


def last_open_minute_before(t: int, max_back_s: int = 4 * 86400) -> int | None:
    """Newest minute <= t when the market was open (to know how old the last candle may legitimately be)."""
    m = t - t % 60
    for k in range(0, max_back_s, 60):
        if market_open(m - k):
            return m - k
    return None
