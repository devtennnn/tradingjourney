"""Market regime from facts already computed: structure trend, EMA 20/50/200 stack and ATR percentile."""


def ema_stack(price: float, e20, e50, e200) -> str:
    if None in (e20, e50, e200):
        return "INSUFFICIENT"
    if price > e20 > e50 > e200:
        return "BULLISH"
    if price < e20 < e50 < e200:
        return "BEARISH"
    return "MIXED"


def atr_percentile(A: list, window: int) -> float | None:
    vals = [a for a in A[-window:] if a is not None]
    if len(vals) < max(20, window // 4):
        return None
    last = vals[-1]
    return round(100 * sum(1 for v in vals if v <= last) / len(vals), 1)


def classify(trend: str, stack: str, atr_pct: float | None, cfg: dict) -> dict:
    """TRENDING_UP / TRENDING_DOWN when structure and the EMA stack agree; RANGING when structure is neutral and the
    stack mixed; otherwise TRANSITION. Volatility HIGH / NORMAL / LOW from the ATR percentile."""
    if trend == "BULLISH" and stack == "BULLISH":
        regime = "TRENDING_UP"
    elif trend == "BEARISH" and stack == "BEARISH":
        regime = "TRENDING_DOWN"
    elif trend == "NEUTRAL" and stack in ("MIXED", "INSUFFICIENT"):
        regime = "RANGING"
    else:
        regime = "TRANSITION"
    if atr_pct is None:
        vol = "UNKNOWN"
    else:
        vol = "HIGH" if atr_pct >= cfg["high_pct"] else "LOW" if atr_pct <= cfg["low_pct"] else "NORMAL"
    return {"regime": regime, "volatility": vol, "atr_percentile": atr_pct, "ema_stack": stack}
