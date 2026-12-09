"""StoreProvider against a disposable Postgres (AURUM_TEST_DATABASE_URL), with the real public.market_candles shape."""
import os
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import create_engine, text

from app.market.models import TF, Quality
from app.market.providers.store import StoreProvider, latest_tick
from app.market.quality import check

URL = os.environ.get("AURUM_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="AURUM_TEST_DATABASE_URL not set")
NOW = int(datetime(2026, 12, 9, 10, 1, 30, tzinfo=ZoneInfo("UTC")).timestamp())


@pytest.fixture
def eng():
    e = create_engine(URL)
    with e.begin() as c:
        c.execute(text("delete from public.market_candles; delete from public.market_ticks"))
    yield e
    with e.begin() as c:
        c.execute(text("delete from public.market_candles; delete from public.market_ticks"))


def test_newest_copy_per_candle_wins(eng):
    last = NOW - NOW % 900 - 900
    with eng.begin() as c:
        for i in range(250):
            t = last - i * 900
            c.execute(text("insert into public.market_candles (symbol, tf, t, o, h, l, c, v, source, fetched_at) values "
                           "('XAUUSD', 900, to_timestamp(:t), 100, 102, 99, 101, 1, 'Binance · XAUT shifted (+16.00)', to_timestamp(:t + 960))"), {"t": t})
        c.execute(text("insert into public.market_candles (symbol, tf, t, o, h, l, c, v, source, fetched_at) values "
                       "('XAUUSD', 900, to_timestamp(:t), 101, 103, 100, 102, 1, 'Binance · XAUT shifted (+17.00)', to_timestamp(:t + 1000))"), {"t": last})
    s = StoreProvider(lambda: eng).fetch(TF.M15, 300, NOW)
    assert len(s.candles) == 250 and s.candles[-1].c == 102.0 and s.derived
    assert "(+1 earlier shifts)" in s.source
    s = check(s, NOW)
    assert s.report.status == Quality.VERIFIED, s.report.issues     # 250 rows over open-market hours only? (weekend rows dropped)


def test_latest_tick(eng):
    assert latest_tick(lambda: eng) is None
    with eng.begin() as c:
        c.execute(text("insert into public.market_ticks (symbol, source, t, bid, ask) values ('XAUUSD', 'MT5', to_timestamp(:t), 3700.1, 3700.3)"), {"t": NOW})
    assert float(latest_tick(lambda: eng)["ask"]) == 3700.3
