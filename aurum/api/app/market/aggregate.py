"""Higher timeframes built from H1 when a provider has none: H4 in UTC 4-hour buckets (the usual broker H4),
D1 by gold trading day (starts 18:00 New York). Only complete buckets are returned."""
from datetime import datetime, timedelta, timezone

from .models import STEP, TF, Candle, CandleSet
from .sessions import NY


def _d1_key(t: int) -> int:
    d = datetime.fromtimestamp(t, timezone.utc).astimezone(NY) + timedelta(hours=6)    # 18:00 NY → next calendar day
    return d.year * 10000 + d.month * 100 + d.day


def aggregate(h1: CandleSet, target: TF, now: int) -> CandleSet:
    assert h1.tf == TF.H1 and target in (TF.H4, TF.D1)
    groups: dict[int, list[Candle]] = {}
    for c in h1.candles:
        k = c.t - c.t % STEP[TF.H4] if target == TF.H4 else _d1_key(c.t)
        groups.setdefault(k, []).append(c)
    out = []
    keys = sorted(groups)
    for i, k in enumerate(keys):
        g = groups[k]
        if i == len(keys) - 1:                                   # newest bucket: keep only if it has ended
            end = (k + STEP[TF.H4]) if target == TF.H4 else None
            if end is not None and end > now:
                continue
            if target == TF.D1 and _d1_key(now) == k:
                continue
        t = k if target == TF.H4 else g[0].t
        out.append(Candle(t, g[0].o, max(c.h for c in g), min(c.l for c in g), g[-1].c, sum(c.v for c in g)))
    return CandleSet(target, out, h1.source, h1.provider, h1.fetched_at, derived=h1.derived, built_from=TF.H1)
