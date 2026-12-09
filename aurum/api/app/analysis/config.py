"""Every threshold the detectors use. Same defaults as GLEM (api/_lib/glem/config.js) so both engines agree."""
import copy

DEFAULTS: dict = {
    "tick": 0.01,
    "atr_period": 14,
    "ema_periods": (20, 50, 200),
    "rsi_period": 14,
    # fractal swings, confirmed only after `right` candles have CLOSED (no repainting)
    "swing": {"left": 2, "right": 2, "external_left": 5, "external_right": 5},
    # a structure break needs a CLOSE beyond the confirmed swing by at least min_break_atr x ATR
    "structure": {"min_break_atr": 0.05},
    "equal": {"tol_atr": 0.1, "tol_ticks": 10, "lookback": 150},
    "sweep": {"max_bars": 3},
    "displacement": {"min_body_atr": 1.2, "min_body_range": 0.65, "close_zone": 0.25},
    "fvg": {"min_size_atr": 0.0},
    "ob": {"max_bars_to_break": 5, "lookback": 5, "use_body": False},
    "premium_discount": {"source": "external"},
    # sessions for liquidity levels, each in its own city time (DST-safe)
    "sessions": {
        "asia": {"tz": "Asia/Phnom_Penh", "start": (7, 0), "end": (15, 0), "names": ("Asian High", "Asian Low")},
        "london": {"tz": "Europe/London", "start": (8, 0), "end": (16, 30), "names": ("London High", "London Low")},
        "new_york": {"tz": "America/New_York", "start": (8, 0), "end": (17, 0), "names": ("New York High", "New York Low")},
    },
    "trading_day": {"tz": "America/New_York", "rollover": (17, 0)},
    "min_candles": {"M5": 120, "M15": 120, "H1": 120, "H4": 60, "D1": 30},
    # regime: ATR percentile window
    "regime": {"atr_window": 100, "high_pct": 80, "low_pct": 20},
}


def resolve(over: dict | None = None) -> dict:
    cfg = copy.deepcopy(DEFAULTS)

    def merge(a, b):
        for k, v in (b or {}).items():
            if isinstance(v, dict) and isinstance(a.get(k), dict):
                merge(a[k], v)
            else:
                a[k] = v
    merge(cfg, over)
    return cfg
