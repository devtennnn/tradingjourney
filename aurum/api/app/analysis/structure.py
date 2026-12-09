"""Market structure: BOS (break in the direction of the last break) and CHoCH / MSS (first break against it).
- only a swing CONFIRMED before the breaking candle can be broken (confirmed_index < k);
- the breaking candle must CLOSE beyond the swing by at least min_break_atr x ATR (a wick never counts);
- each swing breaks once; the level watched is the most recent unbroken confirmed swing on each side.
AURUM reports the first counter-trend break as CHoCH, and as MSS when a displacement candle drove it."""
from app.market.models import Candle

from .indicators import atr_before


def detect_breaks(c: list[Candle], step: int, swings: list[dict], A: list, min_break_atr: float = 0.05,
                  scope: str = "internal", displacement_idx: set[int] | None = None) -> list[dict]:
    highs = [s for s in swings if s["type"] == "high"]
    lows = [s for s in swings if s["type"] == "low"]
    out, last_dir, hi, lo = [], None, -1, -1
    act_h = act_l = None
    disp = displacement_idx or set()
    for k in range(1, len(c)):
        while hi + 1 < len(highs) and highs[hi + 1]["confirmed_index"] < k:
            hi += 1; act_h = {**highs[hi], "broken": False}
        while lo + 1 < len(lows) and lows[lo + 1]["confirmed_index"] < k:
            lo += 1; act_l = {**lows[lo], "broken": False}
        pad = (atr_before(A, k) or 0) * min_break_atr
        for sw, d in ((act_h, "bullish"), (act_l, "bearish")):
            if not sw or sw["broken"]:
                continue
            beyond = c[k].c > sw["price"] + pad if d == "bullish" else c[k].c < sw["price"] - pad
            if not beyond:
                continue
            sw["broken"] = True
            counter = last_dir is not None and last_dir != d
            # displacement on the breaking candle or the one before it
            displaced = bool(disp & {k, k - 1})
            kind = ("MSS" if displaced else "CHOCH") if counter else "BOS"
            out.append({"kind": kind, "counter_trend": counter, "displacement": displaced, "direction": d, "scope": scope,
                        "level": sw["price"], "swing_time": sw["time"], "swing_confirmed_at": sw["confirmed_at"],
                        "break_index": k, "break_time": c[k].t, "confirmed_at": c[k].t + step, "close": c[k].c})
            last_dir = d
    return out


def trend_of(breaks: list[dict], labeled: list[dict]) -> str:
    """Trend from the latest break, backed by the last two swing labels; never forced."""
    last = breaks[-1] if breaks else None
    hs = [s for s in labeled if s["type"] == "high" and s["label"]]
    ls = [s for s in labeled if s["type"] == "low" and s["label"]]
    h, l = (hs[-1] if hs else None), (ls[-1] if ls else None)
    seq_up = bool(h and l and h["label"] == "HH" and l["label"] == "HL")
    seq_dn = bool(h and l and h["label"] == "LH" and l["label"] == "LL")
    if not last:
        return "BULLISH" if seq_up else "BEARISH" if seq_dn else "NEUTRAL"
    if last["direction"] == "bullish":
        return "NEUTRAL" if seq_dn else "BULLISH"
    return "NEUTRAL" if seq_up else "BEARISH"
