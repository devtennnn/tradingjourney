from datetime import datetime
from zoneinfo import ZoneInfo

from app.market.sessions import candle_in_session, last_open_minute_before, market_open, sessions_at

NY = ZoneInfo("America/New_York")


def ts(y, m, d, h, mi=0, tz=NY):
    return int(datetime(y, m, d, h, mi, tzinfo=tz).timestamp())


def test_weekly_close_and_open():
    assert market_open(ts(2026, 12, 11, 16, 59))          # Friday 16:59 NY
    assert not market_open(ts(2026, 12, 11, 17, 0))       # Friday close
    assert not market_open(ts(2026, 12, 12, 12))          # Saturday
    assert not market_open(ts(2026, 12, 13, 17, 59))      # Sunday before open
    assert market_open(ts(2026, 12, 13, 18, 0))           # Sunday open


def test_daily_break_and_dst():
    assert not market_open(ts(2026, 12, 8, 17, 30))       # Tuesday break (winter)
    assert not market_open(ts(2026, 7, 7, 17, 30))        # Tuesday break (summer, DST)
    assert market_open(ts(2026, 7, 7, 18, 0))


def test_sessions():
    utc = ZoneInfo("UTC")
    assert sessions_at(ts(2026, 12, 9, 13, tz=utc)) == ["LONDON", "NEW_YORK", "LONDON_NY_OVERLAP"]
    assert sessions_at(ts(2026, 12, 9, 2, tz=utc)) == ["ASIA"]
    assert sessions_at(ts(2026, 12, 12, 13, tz=utc)) == []          # Saturday


def test_h4_candle_straddling_break_is_in_session():
    assert candle_in_session(ts(2026, 12, 8, 16), 14400)
    assert not candle_in_session(ts(2026, 12, 12, 8), 14400)        # Saturday


def test_last_open_minute_on_weekend():
    assert last_open_minute_before(ts(2026, 12, 12, 12)) == ts(2026, 12, 11, 16, 59)
