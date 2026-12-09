"""Displacement, fair value gaps, order blocks and breaker blocks (GLEM rules; breakers are AURUM's addition)."""
from app.market.models import Candle

from .indicators import atr_before


def is_displacement(c: list[Candle], i: int, A: list, d: dict) -> dict | None:
    """Body >= min_body_atr x ATR (of the candles BEFORE it), body >= min_body_range of the range, close in the outer
    close_zone of the range. Volume is not used: XAUT / tick volume is not centralised gold volume."""
    b, a = c[i], atr_before(A, i)
    rng, body = b.h - b.l, abs(b.c - b.o)
    if a is None or rng <= 0 or body == 0:
        return None
    direction = "bullish" if b.c > b.o else "bearish"
    loc = (b.c - b.l) / rng if direction == "bullish" else (b.h - b.c) / rng
    if body < d["min_body_atr"] * a or body < d["min_body_range"] * rng or loc < 1 - d["close_zone"]:
        return None
    return {"direction": direction, "body_atr": body / a, "body_range": body / rng, "close_location": loc}


def detect_displacement(c: list[Candle], step: int, A: list, d: dict) -> list[dict]:
    out = []
    for i in range(1, len(c)):
        x = is_displacement(c, i, A, d)
        if x:
            out.append({"index": i, "time": c[i].t, "confirmed_at": c[i].t + step, "open": c[i].o, "high": c[i].h,
                        "low": c[i].l, "close": c[i].c, **x})
    return out


def detect_fvgs(c: list[Candle], step: int, A: list, displacements: list[dict], min_size_atr: float = 0.0) -> list[dict]:
    """3-candle imbalance. Bullish: candle 3 low > candle 1 high. Bearish: candle 3 high < candle 1 low.
    Exists from the CLOSE of candle 3. Status from later candles: untouched / partially_mitigated / fully_mitigated /
    invalidated (a candle CLOSED beyond the far edge)."""
    disp_at = {x["index"]: x["direction"] for x in displacements}
    out = []
    for k in range(2, len(c)):
        c1, c3 = c[k - 2], c[k]
        if c3.l > c1.h:
            typ, lower, upper = "bullish", c1.h, c3.l
        elif c3.h < c1.l:
            typ, lower, upper = "bearish", c3.h, c1.l
        else:
            continue
        a, size = atr_before(A, k), upper - lower
        if a and size < min_size_atr * a:
            continue
        deepest = mitigated_at = invalidated_at = None
        for j in range(k + 1, len(c)):
            b = c[j]
            if typ == "bullish":
                if b.l <= upper:
                    deepest = b.l if deepest is None else min(deepest, b.l)
                    mitigated_at = mitigated_at or b.t
                if b.c < lower:
                    invalidated_at = b.t; break
            else:
                if b.h >= lower:
                    deepest = b.h if deepest is None else max(deepest, b.h)
                    mitigated_at = mitigated_at or b.t
                if b.c > upper:
                    invalidated_at = b.t; break
        if invalidated_at:
            status = "invalidated"
        elif deepest is not None:
            full = deepest <= lower if typ == "bullish" else deepest >= upper
            status = "fully_mitigated" if full else "partially_mitigated"
        else:
            status = "untouched"
        filled = 0 if deepest is None else min(1, (upper - deepest if typ == "bullish" else deepest - lower) / size)
        out.append({"type": typ, "upper": upper, "lower": lower, "midpoint": (upper + lower) / 2, "size": size,
                    "size_atr": size / a if a else None, "candle1_time": c1.t, "created_at": c3.t + step, "index": k,
                    "displacement": disp_at.get(k - 1) == typ, "status": status, "filled_pct": round(filled * 100),
                    "mitigated_at": mitigated_at, "invalidated_at": invalidated_at})
    return out


def _follow(c: list[Candle], start: int, direction: str, top: float, bottom: float):
    """(mitigated_at, invalidated_at, invalidated_index) for a demand (bullish) or supply (bearish) zone after `start`."""
    mit = None
    for j in range(start, len(c)):
        x = c[j]
        if direction == "bullish":
            if mit is None and x.l <= top:
                mit = x.t
            if x.c < bottom:
                return mit, x.t, j
        else:
            if mit is None and x.h >= bottom:
                mit = x.t
            if x.c > top:
                return mit, x.t, j
    return mit, None, None


def detect_order_blocks(c: list[Candle], step: int, displacements: list[dict], breaks: list[dict], ob: dict) -> tuple[list, list]:
    """Bullish OB = the last BEARISH candle before a bullish displacement that leads to a bullish break (and the mirror).
    The displacement is at most max_bars_to_break candles before (or on) the breaking candle; the OB candle at most
    `lookback` candles before the displacement. It exists from the close of the breaking candle.
    Breaker = an OB that a candle CLOSED through: the zone flips direction from that close."""
    obs, breakers, used = [], [], set()
    for br in breaks:
        ds = [x for x in displacements if x["direction"] == br["direction"]
              and br["break_index"] - ob["max_bars_to_break"] <= x["index"] <= br["break_index"]]
        if not ds:
            continue
        d = ds[-1]
        obi = -1
        for j in range(d["index"] - 1, max(0, d["index"] - ob["lookback"]) - 1, -1):
            opposite = c[j].c < c[j].o if br["direction"] == "bullish" else c[j].c > c[j].o
            if opposite:
                obi = j; break
        if obi < 0 or obi in used:
            continue
        used.add(obi)
        b = c[obi]
        top = max(b.o, b.c) if ob["use_body"] else b.h
        bottom = min(b.o, b.c) if ob["use_body"] else b.l
        mit, inv, inv_i = _follow(c, br["break_index"] + 1, br["direction"], top, bottom)
        status = "invalidated" if inv else "mitigated" if mit else "untouched"
        obs.append({"direction": br["direction"], "top": top, "bottom": bottom, "midpoint": (top + bottom) / 2,
                    "candle_time": b.t, "displacement_time": d["time"],
                    "structure": {"kind": br["kind"], "scope": br["scope"], "level": br["level"], "break_time": br["break_time"]},
                    "created_at": br["confirmed_at"], "status": status, "mitigated_at": mit, "invalidated_at": inv})
        if inv_i is not None:
            flipped = "bearish" if br["direction"] == "bullish" else "bullish"
            bmit, binv, _ = _follow(c, inv_i + 1, flipped, top, bottom)
            breakers.append({"direction": flipped, "top": top, "bottom": bottom, "midpoint": (top + bottom) / 2,
                             "from_order_block": obs[-1]["candle_time"], "created_at": c[inv_i].t + step,
                             "status": "invalidated" if binv else "mitigated" if bmit else "untouched",
                             "mitigated_at": bmit, "invalidated_at": binv})
    return obs, breakers
