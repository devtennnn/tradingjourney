"""Candle normalisation and quality checks. Nothing is repaired by inventing data: bad candles are dropped and
reported, missing ones are only counted."""
import statistics

from .models import STEP, TF, Candle, CandleSet, Freshness, Quality, QualityReport
from .sessions import candle_in_session, last_open_minute_before, market_open

# seconds since the newest closed candle CLOSED before the timeframe counts as stale (market open)
STALE_LIMIT_S = {TF.M1: 180, TF.M5: 420, TF.M15: 1200, TF.H1: 4200, TF.H4: 15000, TF.D1: 90000}
MIN_CANDLES = {TF.M1: 60, TF.M5: 200, TF.M15: 200, TF.H1: 200, TF.H4: 100, TF.D1: 60}
SPIKE_X = 12          # range > 12x the median range of the last 100 candles
RECENT = 3            # a problem inside the newest 3 candles degrades the set


def _valid(c: Candle) -> bool:
    vals = (c.o, c.h, c.l, c.c)
    return all(v == v and v > 0 for v in vals) and c.h >= max(c.o, c.c) and c.l <= min(c.o, c.c) and c.v >= 0


def normalize(cs: CandleSet, now: int) -> tuple[list[Candle], list[str]]:
    """Sort, de-duplicate (last copy wins), drop invalid, forming, future and closed-market candles."""
    step, issues = STEP[cs.tf], []
    raw = cs.candles
    if any(raw[i].t > raw[i + 1].t for i in range(len(raw) - 1)):
        issues.append("out_of_order")
    by_t: dict[int, Candle] = {}
    dups = 0
    for c in raw:
        if c.t in by_t:
            dups += 1
        by_t[c.t] = c
    if dups:
        issues.append(f"duplicate:{dups}")
    out, bad, misaligned, future = [], [], 0, 0
    for t in sorted(by_t):
        c = by_t[t]
        if t > now or (cs.built_from is None and t + step > now):   # forming (aggregates drop their own forming bucket)
            future += t > now
            continue
        if cs.tf != TF.D1 and cs.built_from is None and t % step:
            misaligned += 1
            continue
        if not _valid(c):
            bad.append(t)
            continue
        if not candle_in_session(t, step):
            continue
        out.append(c)
    if misaligned:
        issues.append(f"misaligned:{misaligned}")
    if future:
        issues.append(f"future_timestamp:{future}")
    if bad:
        issues.append(f"invalid_ohlc:{len(bad)}")
        if out and any(t >= out[-min(RECENT, len(out))].t for t in bad):
            issues.append("invalid_recent")
    return out, issues


def count_gaps(candles: list[Candle], tf: TF) -> tuple[int, bool]:
    """(missing candles during open market, whether one is among the newest RECENT). H4 / D1 are built, not checked."""
    if tf in (TF.H4, TF.D1) or len(candles) < 2:
        return 0, False
    step, missing, recent = STEP[tf], 0, False
    recent_from = candles[-min(RECENT, len(candles))].t
    for a, b in zip(candles, candles[1:]):
        for t in range(a.t + step, b.t, step):
            if market_open(t):
                missing += 1
                if t >= recent_from - step * RECENT:
                    recent = True
    return missing, recent


def check(cs: CandleSet, now: int) -> CandleSet:
    """Normalise cs.candles in place and attach a QualityReport."""
    candles, issues = normalize(cs, now)
    cs.candles = candles
    tf, step = cs.tf, STEP[cs.tf]
    if not candles:
        cs.report = QualityReport(Quality.UNAVAILABLE, None, issues + ["no_candles"])
        return cs
    degraded = "invalid_recent" in issues
    gaps, gap_recent = count_gaps(candles, tf)
    if gaps:
        issues.append(f"gap:{gaps}")
        degraded = degraded or gap_recent
    tail = candles[-100:]
    med = statistics.median([c.h - c.l for c in tail]) if len(tail) >= 20 else 0
    if med > 0 and any(c.h - c.l > SPIKE_X * med for c in candles[-RECENT:]):
        issues.append("spike_recent")
        degraded = True
    if len(candles) < MIN_CANDLES[tf]:
        issues.append(f"insufficient_history:{len(candles)}<{MIN_CANDLES[tf]}")
        degraded = True
    if cs.derived:
        issues.append("derived_price")       # shown to members; not a reason to block on its own (see docs/DATA.md)

    last = candles[-1]
    lag = now - (last.t + step)
    is_open = market_open(now)
    ref = now if is_open else (last_open_minute_before(now) or now) + 60      # when the market closed
    behind = ref - (last.t + step)                                             # how far behind the last open minute
    if behind > STALE_LIMIT_S[tf]:
        issues.append(f"stale:{behind}s")
        cs.report = QualityReport(Quality.STALE, Freshness.HISTORICAL if not is_open else Freshness.DELAYED, issues, last.t, lag)
        return cs
    fresh = Freshness.HISTORICAL if not is_open else (Freshness.REALTIME if lag <= step + 90 else Freshness.DELAYED)
    cs.report = QualityReport(Quality.DEGRADED if degraded else Quality.VERIFIED, fresh, issues, last.t, lag)
    return cs
