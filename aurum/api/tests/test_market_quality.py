from datetime import datetime
from zoneinfo import ZoneInfo

from app.market.models import TF, Candle, Freshness, Quality
from app.market.quality import check
from tests.market_util import cs, series

UTC = ZoneInfo("UTC")
NOW = int(datetime(2026, 12, 9, 10, 1, 30, tzinfo=UTC).timestamp())      # Wednesday, market open
LAST = NOW - NOW % 900 - 900                                              # newest closed M15 candle


def test_clean_series_verified_realtime():
    r = check(cs(TF.M15, series(TF.M15, LAST, 300)), NOW).report
    assert r.status == Quality.VERIFIED and r.freshness == Freshness.REALTIME and r.issues == []


def test_forming_candle_dropped():
    c = series(TF.M15, LAST, 300)
    c.append(Candle(LAST + 900, 1, 1, 1, 1))
    s = check(cs(TF.M15, c), NOW)
    assert s.candles[-1].t == LAST and s.report.status == Quality.VERIFIED


def test_duplicates_and_order():
    c = series(TF.M15, LAST, 300)
    c = c[:150] + [c[100]] + list(reversed(c[150:]))
    s = check(cs(TF.M15, c), NOW)
    assert "duplicate:1" in s.report.issues and "out_of_order" in s.report.issues
    assert [x.t for x in s.candles] == sorted({x.t for x in s.candles})


def test_invalid_recent_degrades():
    c = series(TF.M15, LAST, 300)
    bad = c[-1]
    c[-1] = Candle(bad.t, bad.o, bad.l - 5, bad.l, bad.c)          # high below low
    r = check(cs(TF.M15, c), NOW).report
    assert r.status == Quality.DEGRADED and "invalid_recent" in r.issues


def test_recent_gap_degrades_old_gap_only_reported():
    c = series(TF.M15, LAST, 300)
    old = check(cs(TF.M15, c[:100] + c[101:]), NOW).report
    assert old.status == Quality.VERIFIED and "gap:1" in old.issues
    new = check(cs(TF.M15, c[:-2] + c[-1:]), NOW).report
    assert new.status == Quality.DEGRADED and "gap:1" in new.issues


def test_stale_when_market_open():
    r = check(cs(TF.M15, series(TF.M15, LAST - 900 * 3, 300)), NOW).report
    assert r.status == Quality.STALE and any(i.startswith("stale:") for i in r.issues)


def test_weekend_last_friday_candle_is_historical_not_stale():
    sat = int(datetime(2026, 12, 12, 12, tzinfo=UTC).timestamp())
    fri_last = int(datetime(2026, 12, 11, 21, 45, tzinfo=UTC).timestamp())   # 16:45 NY, closes 17:00 NY
    r = check(cs(TF.M15, series(TF.M15, fri_last, 300)), sat).report
    assert r.status == Quality.VERIFIED and r.freshness == Freshness.HISTORICAL


def test_insufficient_history_and_spike():
    assert "insufficient_history:50<200" in check(cs(TF.M15, series(TF.M15, LAST, 50)), NOW).report.issues
    c = series(TF.M15, LAST, 300)
    x = c[-1]
    c[-1] = Candle(x.t, x.o, x.o + 200, x.o - 200, x.c)
    assert "spike_recent" in check(cs(TF.M15, c), NOW).report.issues


def test_empty_unavailable_and_derived_flag():
    assert check(cs(TF.M15, []), NOW).report.status == Quality.UNAVAILABLE
    r = check(cs(TF.M15, series(TF.M15, LAST, 300), derived=True), NOW).report
    assert r.status == Quality.VERIFIED and "derived_price" in r.issues
