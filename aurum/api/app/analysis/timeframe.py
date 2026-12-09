"""Every detector on one timeframe's closed candles. Each timeframe is analysed on its own; nothing is forced to agree."""
from app.market.models import Candle

from . import regime as rg
from .indicators import atr, ema, rsi
from .liquidity import detect_sweeps, equal_levels, level_status, premium_discount, swing_liquidity
from .structure import detect_breaks, trend_of
from .swings import detect_swings, label_swings
from .zones import detect_displacement, detect_fvgs, detect_order_blocks


def _last(xs):
    return xs[-1] if xs else None


def analyze_timeframe(tf: str, c: list[Candle], step: int, cfg: dict, ref_levels: list[dict] | None = None) -> dict:
    need = max(cfg["min_candles"].get(tf, 0), cfg["atr_period"] + cfg["swing"]["external_left"] + cfg["swing"]["external_right"] + 1)
    base = {"timeframe": tf, "candles": len(c), "first_open": c[0].t if c else None, "last_close": c[-1].t + step if c else None}
    if len(c) < need:
        return {**base, "status": "INSUFFICIENT" if c else "MISSING", "reason": f"{len(c)} closed candles, need {need}"}
    sw, st = cfg["swing"], cfg["structure"]
    A = atr(c, cfg["atr_period"])
    closes = [b.c for b in c]
    disp = detect_displacement(c, step, A, cfg["displacement"])
    disp_idx = {d["index"] for d in disp}
    int_sw = label_swings(detect_swings(c, step, sw["left"], sw["right"]))
    ext_sw = label_swings(detect_swings(c, step, sw["external_left"], sw["external_right"]))
    int_br = detect_breaks(c, step, int_sw, A, st["min_break_atr"], "internal", disp_idx)
    ext_br = detect_breaks(c, step, ext_sw, A, st["min_break_atr"], "external", disp_idx)
    eq = equal_levels(c, int_sw, A, cfg)
    sw_all = swing_liquidity(c, int_sw, ext_sw, all_levels=True)
    refs = [lv if lv.get("forming") else {**lv, **level_status(c, lv)} for lv in (ref_levels or [])]
    sweep_levels = refs + [{**e, "name": "Equal highs", "price": e["zone_top"], "scope": "internal"} for e in eq["highs"]] \
        + [{**e, "name": "Equal lows", "price": e["zone_bottom"], "scope": "internal"} for e in eq["lows"]] + sw_all
    seen, uniq = set(), []
    for lv in sweep_levels:                                   # one level per side and price; external wins (listed first)
        key = (lv["side"], lv["price"])
        if key not in seen:
            seen.add(key); uniq.append(lv)
    sweeps = detect_sweeps(c, step, uniq, cfg["sweep"]["max_bars"])
    fvgs = detect_fvgs(c, step, A, disp, cfg["fvg"]["min_size_atr"])
    obs, breakers = detect_order_blocks(c, step, disp, sorted(int_br + ext_br, key=lambda b: b["break_index"]), cfg["ob"])
    pd_src = int_sw if cfg["premium_discount"]["source"] == "internal" else ext_sw
    pd = premium_discount(c, pd_src, cfg["premium_discount"]["source"])
    e20, e50, e200 = (ema(closes, p) for p in cfg["ema_periods"])
    r = rsi(closes, cfg["rsi_period"])
    trend = {"external": trend_of(ext_br, ext_sw), "internal": trend_of(int_br, int_sw)}
    last = c[-1]
    stack = rg.ema_stack(last.c, e20[-1], e50[-1], e200[-1])
    return {
        **base, "status": "OK", "last_price": last.c, "atr": A[-1],
        "indicators": {"ema20": e20[-1], "ema50": e50[-1], "ema200": e200[-1], "rsi14": r[-1], "atr14": A[-1]},
        "series": {"ema20": e20, "ema50": e50, "ema200": e200},
        "trend": trend,
        "regime": rg.classify(trend["external"], stack, rg.atr_percentile(A, cfg["regime"]["atr_window"]), cfg["regime"]),
        "swings": {"internal": int_sw, "external": ext_sw},
        "breaks": {"internal": int_br, "external": ext_br},
        "last_break": _last(sorted(int_br + ext_br, key=lambda b: b["break_index"])),
        "liquidity": {"swing_levels": [x for x in sw_all if x["status"] == "untouched"], "reference_levels": refs,
                      "equal_highs": eq["highs"], "equal_lows": eq["lows"]},
        "sweeps": sweeps, "displacement": disp, "fair_value_gaps": fvgs, "order_blocks": obs, "breaker_blocks": breakers,
        "premium_discount": pd,
    }
