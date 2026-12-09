"""Fractal swings. A swing at candle i needs `left` candles before it and `right` CLOSED candles after it; it is confirmed
at the close of candle i + right (confirmed_at), never earlier. Ties: strictly beyond the left side, at least as extreme
as the right side (a double top yields one swing, the first)."""
from app.market.models import Candle


def detect_swings(c: list[Candle], step: int, left: int = 2, right: int = 2) -> list[dict]:
    out = []
    for i in range(left, len(c) - right):
        hi = all(c[i].h > c[i - k].h for k in range(1, left + 1)) and all(c[i].h >= c[i + k].h for k in range(1, right + 1))
        lo = all(c[i].l < c[i - k].l for k in range(1, left + 1)) and all(c[i].l <= c[i + k].l for k in range(1, right + 1))
        ci = i + right
        meta = {"index": i, "time": c[i].t, "confirmed_index": ci, "confirmed_at": c[ci].t + step}
        if hi:
            out.append({"type": "high", "price": c[i].h, **meta})
        if lo:
            out.append({"type": "low", "price": c[i].l, **meta})
    return sorted(out, key=lambda s: (s["index"], 0 if s["type"] == "high" else 1))


def label_swings(swings: list[dict]) -> list[dict]:
    """HH / LH for highs and HL / LL for lows against the previous swing of the same type (EQH / EQL when equal)."""
    ph = pl = None
    out = []
    for s in swings:
        label = None
        if s["type"] == "high":
            if ph:
                label = "HH" if s["price"] > ph["price"] else "LH" if s["price"] < ph["price"] else "EQH"
            ph = s
        else:
            if pl:
                label = "HL" if s["price"] > pl["price"] else "LL" if s["price"] < pl["price"] else "EQL"
            pl = s
        out.append({**s, "label": label})
    return out
