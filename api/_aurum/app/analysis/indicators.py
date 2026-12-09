"""Indicators. The value at index i uses candles 0..i only (no look-ahead)."""
from app.market.models import Candle


def atr(c: list[Candle], period: int = 14) -> list[float | None]:
    """Wilder ATR; None until `period` candles exist."""
    out: list[float | None] = [None] * len(c)
    a, s = None, 0.0
    for i, b in enumerate(c):
        tr = b.h - b.l if i == 0 else max(b.h - b.l, abs(b.h - c[i - 1].c), abs(b.l - c[i - 1].c))
        if i < period:
            s += tr
            if i == period - 1:
                a = s / period
                out[i] = a
        else:
            a = (a * (period - 1) + tr) / period
            out[i] = a
    return out


def atr_before(A: list[float | None], i: int) -> float | None:
    """ATR known BEFORE candle i closes (value of i-1): used to judge candle i itself."""
    return A[i - 1] if i > 0 and A[i - 1] is not None else None


def ema(values: list[float], period: int) -> list[float | None]:
    """EMA seeded with the SMA of the first `period` values; None before that."""
    out: list[float | None] = [None] * len(values)
    if len(values) < period:
        return out
    k = 2 / (period + 1)
    e = sum(values[:period]) / period
    out[period - 1] = e
    for i in range(period, len(values)):
        e = values[i] * k + e * (1 - k)
        out[i] = e
    return out


def rsi(values: list[float], period: int = 14) -> list[float | None]:
    """Wilder RSI; None until period + 1 values exist."""
    out: list[float | None] = [None] * len(values)
    if len(values) <= period:
        return out
    gains = losses = 0.0
    for i in range(1, period + 1):
        d = values[i] - values[i - 1]
        gains += max(d, 0); losses += max(-d, 0)
    ag, al = gains / period, losses / period

    def val(g, l):
        return 100.0 if l == 0 else 100 - 100 / (1 + g / l)
    out[period] = val(ag, al)
    for i in range(period + 1, len(values)):
        d = values[i] - values[i - 1]
        ag = (ag * (period - 1) + max(d, 0)) / period
        al = (al * (period - 1) + max(-d, 0)) / period
        out[i] = val(ag, al)
    return out
