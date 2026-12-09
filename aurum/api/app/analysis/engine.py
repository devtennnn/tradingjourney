"""Multi-timeframe analysis D1 → M5 on the market data service's closed candles."""
from app.market.models import STEP, TF, CandleSet, Quality
from app.market.sessions import market_open

from .config import resolve
from .liquidity import reference_levels
from .timeframe import analyze_timeframe

ORDER = (TF.D1, TF.H4, TF.H1, TF.M15, TF.M5)
HTF, LTF = (TF.D1, TF.H4, TF.H1), (TF.M15, TF.M5)
DROP = {"index", "confirmed_index", "break_index"}
MAX_OUT = {"swings": 30, "breaks": 20, "sweeps": 15, "displacement": 15, "fair_value_gaps": 20, "order_blocks": 15,
           "breaker_blocks": 10, "levels": 40, "equal": 10}


def present(v):
    """Internal indexes removed, prices rounded to 3 dp."""
    if isinstance(v, dict):
        return {k: present(x) for k, x in v.items() if k not in DROP}
    if isinstance(v, list):
        return [present(x) for x in v]
    if isinstance(v, float):
        return round(v, 3)
    return v


def reference_source(sets: dict[TF, CandleSet], cfg: dict) -> tuple[str | None, list[dict]]:
    """The finest timeframe whose history covers the previous trading week (session and daily levels need detail)."""
    for tf in (TF.M5, TF.M15, TF.H1):
        cs = sets.get(tf)
        if cs and cs.candles:
            lv = reference_levels(cs.candles, STEP[tf], cfg)
            if any(x["name"] == "PWH" for x in lv):
                return tf.value, lv
    cs = sets.get(TF.H1)
    return (TF.H1.value, reference_levels(cs.candles, STEP[TF.H1], cfg)) if cs and cs.candles else (None, [])


def alignment(trends: dict[str, str]) -> str:
    present_tfs = [tf.value for tf in ORDER if tf.value in trends]
    dirs = [trends[t] for t in present_tfs if trends[t] != "NEUTRAL"]
    if not dirs:
        return "NEUTRAL"
    same = all(d == dirs[0] for d in dirs)
    if same and len(dirs) == len(present_tfs):
        return "ALIGNED"
    return "PARTIAL" if same else "CONFLICTING"


def analyze(sets: dict[TF, CandleSet], now: int, config: dict | None = None) -> dict:
    cfg = resolve(config)
    ref_tf, refs = reference_source(sets, cfg)
    tfs, missing = {}, []
    for tf in ORDER:
        cs = sets.get(tf)
        if not cs or not cs.candles or cs.report is None or cs.report.status == Quality.UNAVAILABLE:
            tfs[tf.value] = {"timeframe": tf.value, "status": "MISSING", "candles": 0}
            missing.append({"timeframe": tf.value, "reason": "no usable candles"})
            continue
        a = analyze_timeframe(tf.value, cs.candles, STEP[tf], cfg, refs)
        a["data_quality"] = cs.report.status.value
        tfs[tf.value] = a
        if a["status"] != "OK":
            missing.append({"timeframe": tf.value, "reason": a.get("reason")})
    ok = [tf.value for tf in ORDER if tfs[tf.value]["status"] == "OK"]
    trends = {t: tfs[t]["trend"]["external"] for t in ok}
    if "H1" not in ok or "M5" not in ok:
        status = "INSUFFICIENT"
    elif any(tfs[t].get("data_quality") == "STALE" for t in ("M5", "M15", "H1") if t in ok):
        status = "STALE"
    elif not market_open(now):
        status = "MARKET_CLOSED"
    elif missing or any(tfs[t].get("data_quality") != "VERIFIED" for t in ok):
        status = "DEGRADED"
    else:
        status = "VALID"
    htf = [trends[t.value] for t in HTF if t.value in trends]
    ltf = [trends[t.value] for t in LTF if t.value in trends]
    return {
        "instrument": "XAUUSD", "as_of": now, "data_status": status,
        "stage": "PHASE_3_ANALYSIS_ONLY",
        "disclaimer": "Market structure analysis only. No BUY / SELL signal, entry, stop or target is produced. Not financial advice.",
        "mtf": {"by_timeframe": trends, "alignment": alignment(trends),
                "htf_bias": _bias(htf), "ltf_bias": _bias(ltf),
                "note": "Trend per timeframe from external (5/5) structure; timeframes are never forced to agree."},
        "reference_source": ref_tf,
        "timeframes": tfs,
        "missing": missing,
    }


def _bias(trends: list[str]) -> str:
    d = [t for t in trends if t != "NEUTRAL"]
    if not d:
        return "NEUTRAL"
    return d[0] if all(x == d[0] for x in d) else "MIXED"


def summary(tf_result: dict) -> dict:
    """The compact per-timeframe view used by the MTF endpoint and dashboard."""
    a = tf_result
    if a["status"] != "OK":
        return {k: a.get(k) for k in ("timeframe", "status", "candles", "reason")}
    lb = a["last_break"]
    return present({
        "timeframe": a["timeframe"], "status": "OK", "data_quality": a.get("data_quality"), "candles": a["candles"],
        "last_close": a["last_close"], "last_price": a["last_price"], "trend": a["trend"], "regime": a["regime"],
        "indicators": a["indicators"], "premium_discount": a["premium_discount"],
        "last_break": lb, "active_fvgs": sum(1 for f in a["fair_value_gaps"] if f["status"] in ("untouched", "partially_mitigated")),
        "active_order_blocks": sum(1 for o in a["order_blocks"] if o["status"] != "invalidated"),
        "recent_sweeps": [s for s in a["sweeps"] if s["status"] == "confirmed"][-3:][::-1],
    })


def detail(tf_result: dict, candles: list | None = None) -> dict:
    """Full detail of one timeframe, newest first and capped, for the chart and the liquidity scanner."""
    a = tf_result
    if a["status"] != "OK":
        return summary(a)
    m = MAX_OUT

    def newest(xs, n):
        return list(reversed(xs[-n:]))
    out = {
        **summary(a),
        "swings": {"internal": newest(a["swings"]["internal"], m["swings"]), "external": newest(a["swings"]["external"], m["swings"])},
        "breaks": newest(sorted(a["breaks"]["internal"] + a["breaks"]["external"], key=lambda b: b["break_index"]), m["breaks"]),
        "liquidity": {
            "reference_levels": a["liquidity"]["reference_levels"],
            "swing_levels": sorted(a["liquidity"]["swing_levels"], key=lambda x: -x["created_at"])[:m["levels"]],
            "equal_highs": newest(a["liquidity"]["equal_highs"], m["equal"]),
            "equal_lows": newest(a["liquidity"]["equal_lows"], m["equal"]),
        },
        "sweeps": newest(a["sweeps"], m["sweeps"]),
        "displacement": newest(a["displacement"], m["displacement"]),
        "fair_value_gaps": newest(a["fair_value_gaps"], m["fair_value_gaps"]),
        "order_blocks": newest(a["order_blocks"], m["order_blocks"]),
        "breaker_blocks": newest(a["breaker_blocks"], m["breaker_blocks"]),
    }
    if candles is not None:
        n = len(candles)
        s = a["series"]
        out["chart"] = {"candles": [[b.t, b.o, b.h, b.l, b.c] for b in candles],
                        "ema20": s["ema20"][-n:], "ema50": s["ema50"][-n:], "ema200": s["ema200"][-n:]}
    return present(out)
