"""Liquidity (GLEM rules): reference levels (PDH/PDL, PWH/PWL, Asian / London / New York highs and lows), equal highs /
lows, swing liquidity (buy-side above, sell-side below), sweeps and premium / discount.
A level exists from `created_at` (the moment it is fully known); its status is followed only with later candles."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app.market.models import Candle

from .indicators import atr_before


# ---------------------------------------------------------------- time helpers (DST-safe, zone of each market)
def _local(t: int, tz: str) -> datetime:
    return datetime.fromtimestamp(t, timezone.utc).astimezone(ZoneInfo(tz))


def _at(d: date, hm: tuple[int, int], tz: str) -> int:
    return int(datetime(d.year, d.month, d.day, hm[0], hm[1], tzinfo=ZoneInfo(tz)).timestamp())


def trading_day_start(t: int, td: dict) -> int:
    """Start of the gold trading day (New York 17:00 rollover) that contains t."""
    d = _local(t, td["tz"]).date()
    s = _at(d, td["rollover"], td["tz"])
    return s if s <= t else _at(d - timedelta(days=1), td["rollover"], td["tz"])


def trading_week_start(t: int, td: dict) -> int:
    """Start of the gold trading week (Sunday New York rollover) that contains t."""
    loc = _local(t, td["tz"])
    back = (loc.weekday() + 1) % 7                    # days since Sunday
    d = loc.date() - timedelta(days=back)
    s = _at(d, td["rollover"], td["tz"])
    return s if s <= t else _at(d - timedelta(days=7), td["rollover"], td["tz"])


def session_window(sess: dict, d: date) -> tuple[int, int]:
    start = _at(d, sess["start"], sess["tz"])
    end_day = d + timedelta(days=1) if sess["end"] <= sess["start"] else d
    return start, _at(end_day, sess["end"], sess["tz"])


def recent_sessions(sess: dict, t: int, n: int = 3) -> list[tuple[int, int]]:
    """The last n session windows that started at or before t, newest first."""
    out, d0 = [], _local(t, sess["tz"]).date()
    for k in range(n + 10):
        if len(out) >= n:
            break
        w = session_window(sess, d0 - timedelta(days=k))
        if w[0] <= t:
            out.append(w)
    return out


# ---------------------------------------------------------------- levels
def range_of(c: list[Candle], step: int, frm: int, to: int):
    """(high, low, n) of candles inside [frm, to); None when the data does not reach back to frm."""
    if not c or c[0].t > frm:
        return None
    h, l, n = float("-inf"), float("inf"), 0
    for b in c:
        if b.t >= frm and b.t + step <= to:
            h, l, n = max(h, b.h), min(l, b.l), n + 1
    return (h, l, n) if n else (None, None, 0)


def level_status(c: list[Candle], lv: dict) -> dict:
    """untouched / swept (traded through, closed back) / broken (closed beyond), judged after created_at."""
    for b in c:
        if lv.get("created_at") is None or b.t < lv["created_at"]:
            continue
        through = b.h > lv["price"] if lv["side"] == "BSL" else b.l < lv["price"]
        if not through:
            continue
        beyond = b.c > lv["price"] if lv["side"] == "BSL" else b.c < lv["price"]
        return {"status": "broken" if beyond else "swept", "touched_at": b.t}
    return {"status": "untouched", "touched_at": None}


def reference_levels(c: list[Candle], step: int, cfg: dict) -> list[dict]:
    if not c:
        return []
    last, out, td = c[-1].t, [], cfg["trading_day"]

    def push(name, side, price, frm, to, scope, forming=False):
        out.append({"name": name, "side": side, "price": price, "from": frm, "to": to, "created_at": None if forming else to,
                    "scope": scope, "forming": forming})

    def prev_window(start, back):
        to = start
        for _ in range(6):
            frm = back(to - 1)
            r = range_of(c, step, frm, to)
            if r is None:
                return None
            if r[2]:
                return (*r, frm, to)
            to = frm
        return None

    pd = prev_window(trading_day_start(last, td), lambda t: trading_day_start(t, td))
    if pd:
        push("PDH", "BSL", pd[0], pd[3], pd[4], "external"); push("PDL", "SSL", pd[1], pd[3], pd[4], "external")
    pw = prev_window(trading_week_start(last, td), lambda t: trading_week_start(t, td))
    if pw:
        push("PWH", "BSL", pw[0], pw[3], pw[4], "external"); push("PWL", "SSL", pw[1], pw[3], pw[4], "external")
    for sess in cfg["sessions"].values():
        hi_name, lo_name = sess["names"]
        ws = recent_sessions(sess, last + step, 6)
        cur = next((w for w in ws if w[0] <= last and w[1] > last + step), None)
        done = None
        for w in ws:
            if w[1] <= last + step:
                r = range_of(c, step, w[0], w[1])
                if r and r[2]:
                    done = (w, r); break
        if done:
            (ws_, we), r = done
            push(hi_name, "BSL", r[0], ws_, we, "internal"); push(lo_name, "SSL", r[1], ws_, we, "internal")
        if cur:
            r = range_of(c, step, cur[0], last + step)
            if r and r[2]:
                push(hi_name + " (current)", "BSL", r[0], cur[0], cur[1], "internal", True)
                push(lo_name + " (current)", "SSL", r[1], cur[0], cur[1], "internal", True)
    return [{**lv, **({"status": "forming", "touched_at": None} if lv["forming"] else level_status(c, lv))} for lv in out]


def equal_levels(c: list[Candle], swings: list[dict], A: list, cfg: dict) -> dict:
    """Consecutive confirmed swings of one type within max(tol_atr x ATR, tol_ticks x tick), with nothing traded beyond
    the pair in between (otherwise they are not resting equal levels)."""
    out = {"highs": [], "lows": []}
    frm, eq = len(c) - cfg["equal"]["lookback"], cfg["equal"]
    for typ in ("high", "low"):
        sw = [s for s in swings if s["type"] == typ and s["index"] >= frm]
        for i in range(1, len(sw)):
            a, b = sw[i - 1], sw[i]
            tol = max((atr_before(A, b["confirmed_index"]) or 0) * eq["tol_atr"], cfg["tick"] * eq["tol_ticks"])
            if abs(a["price"] - b["price"]) > tol:
                continue
            between = c[a["index"] + 1:b["index"]]
            hi, lo = max(a["price"], b["price"]), min(a["price"], b["price"])
            if (typ == "high" and any(x.h > hi for x in between)) or (typ == "low" and any(x.l < lo for x in between)):
                continue
            lv = {"type": "EQH" if typ == "high" else "EQL", "side": "BSL" if typ == "high" else "SSL",
                  "price": (a["price"] + b["price"]) / 2, "zone_top": hi, "zone_bottom": lo, "tolerance": tol,
                  "swing_times": [a["time"], b["time"]], "created_at": b["confirmed_at"]}
            st = level_status(c, {**lv, "price": hi if typ == "high" else lo})
            out["highs" if typ == "high" else "lows"].append({**lv, **st})
    return out


def swing_liquidity(c: list[Candle], int_sw: list[dict], ext_sw: list[dict], all_levels: bool = False) -> list[dict]:
    def mk(s, scope):
        lv = {"name": ("External " if scope == "external" else "Internal ") + ("swing high" if s["type"] == "high" else "swing low"),
              "side": "BSL" if s["type"] == "high" else "SSL", "price": s["price"], "from": s["time"], "to": s["confirmed_at"],
              "created_at": s["confirmed_at"], "scope": scope}
        return {**lv, **level_status(c, lv)}
    lv = [mk(s, "external") for s in ext_sw] + [mk(s, "internal") for s in int_sw]
    return lv if all_levels else [x for x in lv if x["status"] == "untouched"]


def detect_sweeps(c: list[Candle], step: int, levels: list[dict], max_bars: int = 3) -> list[dict]:
    """A sweep is a reversal CANDIDATE, never a signal. Price trades through known liquidity and a candle closes back
    within max_bars. confirmed / pending (window still open) / failed (no close back: acceptance, not a sweep)."""
    out = []
    for lv in levels:
        if lv.get("created_at") is None:
            continue
        buy = lv["side"] == "BSL"
        k = next((i for i, b in enumerate(c) if b.t >= lv["created_at"] and (b.h > lv["price"] if buy else b.l < lv["price"])), -1)
        if k < 0:
            continue
        ext, conf = (c[k].h if buy else c[k].l), None
        for j in range(k, min(len(c), k + max_bars + 1)):
            ext = max(ext, c[j].h) if buy else min(ext, c[j].l)
            if (c[j].c < lv["price"]) if buy else (c[j].c > lv["price"]):
                conf = j; break
        window_open = conf is None and k + max_bars >= len(c)
        out.append({"sweep_type": "bearish_reversal_candidate" if buy else "bullish_reversal_candidate",
                    "level": {"name": lv.get("name") or lv.get("type"), "side": lv["side"], "price": lv["price"], "scope": lv.get("scope")},
                    "sweep_extreme": ext, "sweep_time": c[k].t,
                    "confirmation_price": c[conf].c if conf is not None else None,
                    "confirmed_at": c[conf].t + step if conf is not None else None,
                    "status": "confirmed" if conf is not None else "pending" if window_open else "failed"})
    return sorted(out, key=lambda s: s["sweep_time"])


def premium_discount(c: list[Candle], swings: list[dict], source: str = "external") -> dict:
    """Dealing range = the most recent confirmed swing high and swing low. Equilibrium 50 %. Above = premium, below = discount."""
    hs = [s for s in swings if s["type"] == "high"]
    ls = [s for s in swings if s["type"] == "low"]
    if not hs or not ls or not c:
        return {"source": source, "available": False, "reason": "no confirmed swing high and low yet"}
    H, L = hs[-1], ls[-1]
    if H["price"] <= L["price"]:
        return {"source": source, "available": False, "reason": "swing high not above swing low"}
    px = c[-1].c
    eq = (H["price"] + L["price"]) / 2
    pos = (px - L["price"]) / (H["price"] - L["price"])
    zone = "above_range" if pos > 1 else "below_range" if pos < 0 else "premium" if pos > 0.5 else "discount" if pos < 0.5 else "equilibrium"
    return {"source": source, "available": True,
            "range_high": {"price": H["price"], "swing_time": H["time"], "confirmed_at": H["confirmed_at"]},
            "range_low": {"price": L["price"], "swing_time": L["time"], "confirmed_at": L["confirmed_at"]},
            "equilibrium": eq, "current_price": px, "position_pct": round(pos * 1000) / 10, "zone": zone,
            "range_broken": pos > 1 or pos < 0}
