from app.market.models import STEP, TF, Candle, CandleSet
from app.market.sessions import market_open


def series(tf: TF, end_open: int, n: int, start_price: float = 3700.0) -> list[Candle]:
    """n closed candles ending with the candle that opens at end_open, open-market times only (test data)."""
    step, out, t, p = STEP[tf], [], end_open, start_price
    while len(out) < n:
        if market_open(t):
            out.append(Candle(t, p, p + 2, p - 2, p + 0.5, 10))
            p += 0.1
        t -= step
    return list(reversed(out))


def cs(tf, candles, **kw):
    return CandleSet(tf, candles, kw.pop("source", "test"), kw.pop("provider", "test"), kw.pop("fetched_at", 0), **kw)
